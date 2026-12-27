// ABOUTME: Tests for deleteAccount — deletes the user row while anonymizing shared
// ABOUTME: session_members/movie_sessions records instead of cascading their deletion.

import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { NextRequest } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import * as keepRoute from "@/app/api/evening/keep/route";
import * as eveningsRoute from "@/app/api/evenings/route";
import { createFakeD1, loadMigration } from "@/test/fake-d1";
import type { EveningResult } from "@/types/evening";
import type { MatchingResponse } from "@/types/matching";
import { deleteAccount, DELETED_USER_LABEL } from "./account";
import { createJWT } from "./auth";
import {
  EVENING_LIFETIME_MS,
  joinEvening,
  keepEvening,
  listKeptEvenings,
  startEvening,
  submitAnswers,
  sweepExpiredEvenings,
  viewEvening,
} from "./guest-evenings";
import { RATE_LIMITS } from "./rate-limit";

vi.mock("@opennextjs/cloudflare", () => ({ getCloudflareContext: vi.fn() }));

const NOW = "2026-01-01T00:00:00.000Z";

function seedUser(db: D1Database, id: string, email: string, name: string = id) {
  return db
    .prepare("INSERT INTO users (id, google_id, email, name, created_at) VALUES (?, ?, ?, ?, ?)")
    .bind(id, `g-${id}`, email, name, NOW)
    .run();
}

function seedGroup(db: D1Database, id: string, inviteCode: string) {
  return db
    .prepare("INSERT INTO groups (id, name, invite_code, created_at) VALUES (?, ?, ?, ?)")
    .bind(id, `Group ${id}`, inviteCode, NOW)
    .run();
}

function seedGroupMember(db: D1Database, id: string, groupId: string, userId: string) {
  return db
    .prepare("INSERT INTO group_members (id, group_id, user_id, joined_at) VALUES (?, ?, ?, ?)")
    .bind(id, groupId, userId, NOW)
    .run();
}

function seedProfile(db: D1Database, userId: string) {
  return db
    .prepare("INSERT INTO profiles (user_id, updated_at) VALUES (?, ?)")
    .bind(userId, NOW)
    .run();
}

function seedMovieSession(db: D1Database, id: string, groupId: string, initiatedBy: string) {
  return db
    .prepare(
      "INSERT INTO movie_sessions (id, group_id, initiated_by_user_id, created_at) VALUES (?, ?, ?, ?)"
    )
    .bind(id, groupId, initiatedBy, NOW)
    .run();
}

function seedSessionMember(db: D1Database, id: string, sessionId: string, userId: string) {
  return db
    .prepare("INSERT INTO session_members (id, session_id, user_id) VALUES (?, ?, ?)")
    .bind(id, sessionId, userId)
    .run();
}

function seedRecommendation(
  db: D1Database,
  id: string,
  sessionId: string,
  aiResponse: string
) {
  return db
    .prepare(
      `INSERT INTO recommendations (id, session_id, round_number, ai_response, kept_tmdb_ids, removed_tmdb_ids,
         steering_feedback, model, prompt_version, candidate_snapshot, created_at)
       VALUES (?, ?, 1, ?, '[]', '[]', '', 'm', 'p', '[]', ?)`
    )
    .bind(id, sessionId, aiResponse, NOW)
    .run();
}

interface RoundOverrides {
  memberNames?: [string, string];
  memberSummaries?: [string, string];
  overlapSummary?: string;
  explanation?: string;
  conversational?: string;
}

/** A two-member round: u1 and u2, each named in the structured map and in prose. */
function round(overrides: RoundOverrides = {}): MatchingResponse {
  const [nameA, nameB] = overrides.memberNames ?? ["Alice", "Bob"];
  const [summaryA, summaryB] = overrides.memberSummaries ?? [
    `${nameA} reaches for precise films.`,
    `${nameB} wants warmth.`,
  ];
  return {
    tasteMap: {
      members: [
        { userId: "u1", name: nameA, summary: summaryA, primaryVibes: ["Cerebral"], genreAffinities: ["Sci-Fi"] },
        { userId: "u2", name: nameB, summary: summaryB, primaryVibes: ["Cozy"], genreAffinities: ["Comedy"] },
      ],
      overlap: {
        summary: overrides.overlapSummary ?? `${nameA} and ${nameB} both like a heist.`,
        sharedVibes: ["Witty"],
        tensionPoints: ["One sits with ambiguity longer."],
      },
    },
    recommendations: [
      { tmdbId: 27205, matchScore: 92, explanation: overrides.explanation ?? `A grief-shaped hole for ${nameA}.` },
    ],
    conversational: overrides.conversational ?? `Tonight leans toward ${nameA} and ${nameB}.`,
  };
}

/** Seeds a two-member session (u1, u2) carrying one persisted round. */
async function seedTwoMemberRound(
  db: D1Database,
  nameA: string,
  response: MatchingResponse,
  nameB = "Bob"
) {
  await seedUser(db, "u1", "u1@example.com", nameA);
  await seedUser(db, "u2", "u2@example.com", nameB);
  await seedGroup(db, "grp1", "CODE0001");
  await seedGroupMember(db, "gm1", "grp1", "u1");
  await seedGroupMember(db, "gm2", "grp1", "u2");
  await seedMovieSession(db, "sess1", "grp1", "u1");
  await seedSessionMember(db, "sm1", "sess1", "u1");
  await seedSessionMember(db, "sm2", "sess1", "u2");
  await seedRecommendation(db, "rec1", "sess1", JSON.stringify(response));
}

async function storedRound(db: D1Database, id = "rec1"): Promise<MatchingResponse> {
  const row = await db
    .prepare("SELECT ai_response FROM recommendations WHERE id = ?")
    .bind(id)
    .first<{ ai_response: string }>();
  return JSON.parse(row!.ai_response) as MatchingResponse;
}

describe("deleteAccount", () => {
  it("deletes the users row, cascading sessions/profile/group_members", async () => {
    const db = createFakeD1(loadMigration());
    await seedUser(db, "u1", "u1@example.com");
    await seedProfile(db, "u1");
    await seedGroup(db, "grp1", "CODE0001");
    await seedGroup(db, "grp2", "CODE0002");
    await seedGroupMember(db, "gm1", "grp1", "u1");
    await seedGroupMember(db, "gm2", "grp2", "u1");

    await deleteAccount(db, "u1");

    const user = await db.prepare("SELECT * FROM users WHERE id = ?").bind("u1").first();
    expect(user).toBeNull();

    const profile = await db.prepare("SELECT * FROM profiles WHERE user_id = ?").bind("u1").first();
    expect(profile).toBeNull();

    const { results: memberships } = await db
      .prepare("SELECT * FROM group_members WHERE user_id = ?")
      .bind("u1")
      .all();
    expect(memberships).toHaveLength(0);
  });

  it("anonymizes session_members with a per-row random sentinel instead of deleting the row", async () => {
    const db = createFakeD1(loadMigration());
    await seedUser(db, "u1", "u1@example.com");
    await seedGroup(db, "grp1", "CODE0001");
    await seedGroupMember(db, "gm1", "grp1", "u1");
    await seedMovieSession(db, "sess1", "grp1", "u1");
    await seedSessionMember(db, "sm1", "sess1", "u1");

    await deleteAccount(db, "u1");

    const member = await db
      .prepare("SELECT * FROM session_members WHERE id = ?")
      .bind("sm1")
      .first<{ user_id: string }>();
    expect(member).not.toBeNull();
    expect(member!.user_id).toMatch(/^deleted-[0-9a-f]{8}$/);
    expect(member!.user_id).not.toBe("u1");
  });

  it("sets movie_sessions.initiated_by_user_id to the fixed 'deleted' sentinel", async () => {
    const db = createFakeD1(loadMigration());
    await seedUser(db, "u1", "u1@example.com");
    await seedGroup(db, "grp1", "CODE0001");
    await seedGroupMember(db, "gm1", "grp1", "u1");
    await seedMovieSession(db, "sess1", "grp1", "u1");
    await seedSessionMember(db, "sm1", "sess1", "u1");

    await deleteAccount(db, "u1");

    const session = await db
      .prepare("SELECT initiated_by_user_id FROM movie_sessions WHERE id = ?")
      .bind("sess1")
      .first<{ initiated_by_user_id: string }>();
    expect(session!.initiated_by_user_id).toBe("deleted");
  });

  it("leaves other members' session_members and group_members rows untouched", async () => {
    const db = createFakeD1(loadMigration());
    await seedUser(db, "u1", "u1@example.com");
    await seedUser(db, "u2", "u2@example.com");
    await seedGroup(db, "grp1", "CODE0001");
    await seedGroupMember(db, "gm1", "grp1", "u1");
    await seedGroupMember(db, "gm2", "grp1", "u2");
    await seedMovieSession(db, "sess1", "grp1", "u1");
    await seedSessionMember(db, "sm1", "sess1", "u1");
    await seedSessionMember(db, "sm2", "sess1", "u2");

    await deleteAccount(db, "u1");

    const u2Membership = await db
      .prepare("SELECT * FROM group_members WHERE group_id = ? AND user_id = ?")
      .bind("grp1", "u2")
      .first();
    expect(u2Membership).not.toBeNull();

    const u2SessionMember = await db
      .prepare("SELECT user_id FROM session_members WHERE id = ?")
      .bind("sm2")
      .first<{ user_id: string }>();
    expect(u2SessionMember!.user_id).toBe("u2");

    const u2User = await db.prepare("SELECT * FROM users WHERE id = ?").bind("u2").first();
    expect(u2User).not.toBeNull();
  });

  it("handles two members of the same session both deleting their accounts without a UNIQUE constraint violation", async () => {
    const db = createFakeD1(loadMigration());
    await seedUser(db, "u1", "u1@example.com");
    await seedUser(db, "u2", "u2@example.com");
    await seedGroup(db, "grp1", "CODE0001");
    await seedGroupMember(db, "gm1", "grp1", "u1");
    await seedGroupMember(db, "gm2", "grp1", "u2");
    await seedMovieSession(db, "sess1", "grp1", "u1");
    await seedSessionMember(db, "sm1", "sess1", "u1");
    await seedSessionMember(db, "sm2", "sess1", "u2");

    await deleteAccount(db, "u1");
    // A fixed 'deleted' sentinel would collide here on UNIQUE(session_id, user_id)
    // once a second member of the same session deletes their account — this must
    // not throw.
    await expect(deleteAccount(db, "u2")).resolves.toBeUndefined();

    const { results: members } = await db
      .prepare("SELECT user_id FROM session_members WHERE session_id = ? ORDER BY id")
      .bind("sess1")
      .all<{ user_id: string }>();
    expect(members).toHaveLength(2);
    for (const m of members) {
      expect(m.user_id).toMatch(/^deleted-[0-9a-f]{8}$/);
    }
    // Distinct sentinels — the whole point of the per-row random suffix.
    expect(members[0].user_id).not.toBe(members[1].user_id);

    const users = await db.prepare("SELECT id FROM users").all();
    expect(users.results).toHaveLength(0);
  });
});

describe("deleteAccount — records nobody else shares", () => {
  async function seedSoloEvening(db: D1Database) {
    await seedUser(db, "u1", "u1@example.com", "Alice");
    await db
      .prepare("INSERT INTO groups (id, name, invite_code, created_at) VALUES ('solo-u1', '__solo__', 'solo-u1', ?)")
      .bind(NOW)
      .run();
    await seedGroupMember(db, "gm-solo", "solo-u1", "u1");
    await seedMovieSession(db, "solo-sess", "solo-u1", "u1");
    await seedSessionMember(db, "sm-solo", "solo-sess", "u1");
    await seedRecommendation(db, "solo-rec", "solo-sess", JSON.stringify(round()));
  }

  it("deletes the solo group with its sessions and rounds", async () => {
    const db = createFakeD1(loadMigration());
    await seedSoloEvening(db);

    await deleteAccount(db, "u1");

    for (const table of ["groups", "group_members", "movie_sessions", "session_members", "recommendations"]) {
      const { results } = await db.prepare(`SELECT * FROM ${table}`).all();
      expect(results, table).toEqual([]);
    }
  });

  it("leaves another user's solo group alone", async () => {
    const db = createFakeD1(loadMigration());
    await seedSoloEvening(db);
    await seedUser(db, "u2", "u2@example.com", "Bob");

    await deleteAccount(db, "u2");

    expect(await db.prepare("SELECT id FROM recommendations WHERE id = 'solo-rec'").first()).not.toBeNull();
  });

  it("blanks what was typed: the mood on sessions they started, steering in any they joined", async () => {
    const db = createFakeD1(loadMigration());
    await seedTwoMemberRound(db, "Alice", round());
    await seedMovieSession(db, "sess2", "grp1", "u2");
    await seedSessionMember(db, "sm3", "sess2", "u2");
    await seedRecommendation(db, "rec2", "sess2", JSON.stringify(round()));
    await db.prepare("UPDATE movie_sessions SET mood_text = 'private'").run();
    await db.prepare("UPDATE recommendations SET steering_feedback = 'private'").run();

    await deleteAccount(db, "u1");

    const moods = await db.prepare("SELECT id, mood_text FROM movie_sessions ORDER BY id").all();
    expect(moods.results).toEqual([
      { id: "sess1", mood_text: "" },
      { id: "sess2", mood_text: "private" },
    ]);
    const steering = await db.prepare("SELECT id, steering_feedback FROM recommendations ORDER BY id").all();
    expect(steering.results).toEqual([
      { id: "rec1", steering_feedback: "" },
      { id: "rec2", steering_feedback: "private" },
    ]);
  });

  it("drops the mood tags they typed on evenings they started, keeping the presets", async () => {
    const db = createFakeD1(loadMigration());
    await seedTwoMemberRound(db, "Alice", round());
    await seedMovieSession(db, "sess2", "grp1", "u2");
    await seedMovieSession(db, "sess3", "grp1", "u1");
    await db.prepare("UPDATE movie_sessions SET mood_vibes = ?").bind('["Cozy","alice\'s birthday week","Drama"]').run();
    await db.prepare("UPDATE movie_sessions SET mood_vibes = 'not json' WHERE id = 'sess3'").run();

    await deleteAccount(db, "u1");

    const { results } = await db.prepare("SELECT id, mood_vibes FROM movie_sessions ORDER BY id").all();
    expect(results).toEqual([
      { id: "sess1", mood_vibes: '["Cozy","Drama"]' },
      { id: "sess2", mood_vibes: '["Cozy","alice\'s birthday week","Drama"]' },
      { id: "sess3", mood_vibes: "[]" },
    ]);
  });

  it("deletes the user's rate-limit rows and nobody else's", async () => {
    const db = createFakeD1(loadMigration());
    await seedUser(db, "u1", "u1@example.com");
    for (const { scope } of Object.values(RATE_LIMITS)) {
      for (const key of ["u1", "u2"]) {
        await db
          .prepare("INSERT INTO rate_limit_log (scope, key, at) VALUES (?, ?, ?)")
          .bind(scope, key, NOW)
          .run();
      }
    }

    await deleteAccount(db, "u1");

    const { results } = await db.prepare("SELECT DISTINCT key FROM rate_limit_log").all();
    expect(results).toEqual([{ key: "u2" }]);
  });
});

describe("deleteAccount — groups the user leaves behind", () => {
  it("leaves a group intact when its last member deletes their account", async () => {
    // Deliberately NOT cascaded. "Empty" is defined by group_members, but a
    // member who left via leaveGroup keeps their session_members rows and a
    // legitimate read of that history — so "A leaves, B deletes" would destroy
    // every session A can still read. groups -> movie_sessions ->
    // recommendations all CASCADE, and none of it is recoverable.
    const db = createFakeD1(loadMigration());
    await seedUser(db, "u1", "u1@example.com");
    await seedGroup(db, "grp1", "CODE0001");
    await seedGroupMember(db, "gm1", "grp1", "u1");
    await seedMovieSession(db, "sess1", "grp1", "u1");
    await seedSessionMember(db, "sm1", "sess1", "u1");
    await seedRecommendation(db, "rec1", "sess1", JSON.stringify(round()));

    await deleteAccount(db, "u1", () => {});

    expect(await db.prepare("SELECT id FROM groups WHERE id = ?").bind("grp1").first()).not.toBeNull();
    expect(
      await db.prepare("SELECT id FROM movie_sessions WHERE id = ?").bind("sess1").first()
    ).not.toBeNull();
    expect(
      await db.prepare("SELECT id FROM recommendations WHERE id = ?").bind("rec1").first()
    ).not.toBeNull();
    // The membership itself is gone — that is what the copy now promises.
    const { results: memberships } = await db
      .prepare("SELECT * FROM group_members WHERE group_id = ?")
      .bind("grp1")
      .all();
    expect(memberships).toHaveLength(0);
  });
});

describe("deleteAccount — scrubbing the deleted name from persisted rounds", () => {
  it("replaces the deleted member's name in tasteMap.members and leaves the survivor's alone", async () => {
    const db = createFakeD1(loadMigration());
    await seedTwoMemberRound(db, "Alice", round());

    await deleteAccount(db, "u1");

    const doc = await storedRound(db);
    expect(doc.tasteMap.members[0].name).toBe(DELETED_USER_LABEL);
    expect(doc.tasteMap.members[1].name).toBe("Bob");
  });

  it("replaces the deleted member's name in the conversational prose, including a possessive", async () => {
    const db = createFakeD1(loadMigration());
    await seedTwoMemberRound(
      db,
      "Alice",
      round({ conversational: "Tonight leans warm for Alice. Alice's pick is the heist." })
    );

    await deleteAccount(db, "u1");

    const doc = await storedRound(db);
    expect(doc.conversational).toBe(
      `Tonight leans warm for ${DELETED_USER_LABEL}. ${DELETED_USER_LABEL}'s pick is the heist.`
    );
  });

  it("scrubs the overlap summary, member summaries, and recommendation explanations", async () => {
    const db = createFakeD1(loadMigration());
    await seedTwoMemberRound(
      db,
      "Alice",
      round({
        memberSummaries: ["Alice reaches for precise films.", "Bob wants warmth, unlike Alice."],
        overlapSummary: "Alice and Bob both like a heist.",
        explanation: "A grief-shaped hole, aimed at Alice.",
      })
    );

    await deleteAccount(db, "u1");

    const doc = await storedRound(db);
    expect(doc.tasteMap.members[0].summary).toBe(`${DELETED_USER_LABEL} reaches for precise films.`);
    expect(doc.tasteMap.members[1].summary).toBe(`Bob wants warmth, unlike ${DELETED_USER_LABEL}.`);
    expect(doc.tasteMap.overlap.summary).toBe(`${DELETED_USER_LABEL} and Bob both like a heist.`);
    expect(doc.recommendations[0].explanation).toBe(`A grief-shaped hole, aimed at ${DELETED_USER_LABEL}.`);
  });

  it("scrubs every other string the model wrote, wherever in the round it sits", async () => {
    const db = createFakeD1(loadMigration());
    const response = round();
    response.tasteMap.overlap.tensionPoints = ["Alice rules out horror while Bob rules out war."];
    response.tasteMap.overlap.sharedVibes = ["Alice-friendly"];
    response.tasteMap.members[1].primaryVibes = ["Cozier than Alice"];
    response.tasteMap.members[1].genreAffinities = ["Whatever Alice skips"];
    await seedTwoMemberRound(db, "Alice", response);

    await deleteAccount(db, "u1");

    const doc = await storedRound(db);
    expect(JSON.stringify(doc)).not.toContain("Alice");
    expect(doc.tasteMap.overlap.tensionPoints).toEqual([
      `${DELETED_USER_LABEL} rules out horror while Bob rules out war.`,
    ]);
  });

  it("removes the deleted user's id from the round without disturbing the survivor's", async () => {
    const db = createFakeD1(loadMigration());
    await seedTwoMemberRound(db, "Alice", round());

    await deleteAccount(db, "u1");

    const doc = await storedRound(db);
    expect(doc.tasteMap.members[0].userId).toMatch(/^deleted-[0-9a-f]{8}$/);
    expect(doc.tasteMap.members[1].userId).toBe("u2");
  });

  it("scrubs the name the round was written with as well as the current one", async () => {
    // Google refreshes users.name on every sign-in; stored prose does not follow.
    const db = createFakeD1(loadMigration());
    await seedTwoMemberRound(db, "Alicia", round());

    await deleteAccount(db, "u1");

    const doc = await storedRound(db);
    expect(JSON.stringify(doc)).not.toContain("Alice");
    expect(doc.conversational).toBe(`Tonight leans toward ${DELETED_USER_LABEL} and Bob.`);
  });

  describe("a multi-word name", () => {
    it("is scrubbed in full, and by first name where the prose shortens it", async () => {
      const db = createFakeD1(loadMigration());
      await seedTwoMemberRound(
        db,
        "Alice Calloway",
        round({
          memberNames: ["Alice Calloway", "Bob"],
          conversational: "Alice Calloway gets the heist. Alice, this one is yours.",
        })
      );

      await deleteAccount(db, "u1");

      const doc = await storedRound(db);
      expect(doc.conversational).toBe(
        `${DELETED_USER_LABEL} gets the heist. ${DELETED_USER_LABEL}, this one is yours.`
      );
    });

    it("matches the first name's own capitalisation, so an ordinary word survives", async () => {
      const db = createFakeD1(loadMigration());
      await seedTwoMemberRound(
        db,
        "Will Byers",
        round({ memberNames: ["Will Byers", "Bob"], conversational: "Will picked it, and it will land." })
      );

      await deleteAccount(db, "u1");

      expect((await storedRound(db)).conversational).toBe(
        `${DELETED_USER_LABEL} picked it, and it will land.`
      );
    });

    it("leaves the first name alone when a surviving member shares it", async () => {
      const db = createFakeD1(loadMigration());
      const lines: string[] = [];
      await seedTwoMemberRound(
        db,
        "Alice Calloway",
        round({
          memberNames: ["Alice Calloway", "Alice Jones"],
          conversational: "Alice Calloway gets the heist. Alice gets the romance.",
        }),
        "Alice Jones"
      );

      await deleteAccount(db, "u1", (line) => lines.push(line));

      const doc = await storedRound(db);
      expect(doc.conversational).toBe(
        `${DELETED_USER_LABEL} gets the heist. Alice gets the romance.`
      );
      expect(doc.tasteMap.members[1].name).toBe("Alice Jones");
      expect(lines.map((line) => JSON.parse(line))).toContainEqual({
        event: "scrub_name_shared_with_member",
        recommendation_id: "rec1",
      });
    });
  });

  it("decides who survives from the session's members, not from the stored entries", async () => {
    // An entry whose userId matches nobody must not pass for a surviving
    // namesake: that would leave the whole round unscrubbed.
    const db = createFakeD1(loadMigration());
    const lines: string[] = [];
    const response = round();
    response.tasteMap.members[0].userId = "alice";
    response.tasteMap.members[1].userId = "bob";
    await seedTwoMemberRound(db, "Alice", response);

    await deleteAccount(db, "u1", (line) => lines.push(line));

    expect(JSON.stringify(await storedRound(db))).not.toContain("Alice");
    expect(lines).toEqual([]);
  });

  it("does not replace a name that appears as a substring of another word", async () => {
    // "Al" is exactly at the two-character boundary, so it IS scrubbed where it
    // stands alone — but "Alfredo" must survive intact.
    const db = createFakeD1(loadMigration());
    await seedTwoMemberRound(
      db,
      "Al",
      round({ conversational: "Al picked Big Night. Alfredo is the point of that film." })
    );

    await deleteAccount(db, "u1");

    const doc = await storedRound(db);
    expect(doc.conversational).toBe(
      `${DELETED_USER_LABEL} picked Big Night. Alfredo is the point of that film.`
    );
  });

  it("does not replace a name that ends another word", async () => {
    const db = createFakeD1(loadMigration());
    await seedTwoMemberRound(
      db,
      "Al",
      round({ conversational: "Al liked The Royal and the Musical." })
    );

    await deleteAccount(db, "u1");

    expect((await storedRound(db)).conversational).toBe(
      `${DELETED_USER_LABEL} liked The Royal and the Musical.`
    );
  });

  it("skips the free-text replacement for a one-character name but still scrubs the structured field", async () => {
    const db = createFakeD1(loadMigration());
    await seedTwoMemberRound(db, "A", round({ conversational: "A wants a comedy. A lot of them." }));

    await deleteAccount(db, "u1");

    const doc = await storedRound(db);
    expect(doc.tasteMap.members[0].name).toBe(DELETED_USER_LABEL);
    expect(doc.conversational).toBe("A wants a comedy. A lot of them.");
  });

  it("does not rewrite JSON keys when the name collides with one", async () => {
    // The scrub operates on the parsed object, so a user called "name" cannot
    // rewrite the document's keys and break deserialization.
    const db = createFakeD1(loadMigration());
    await seedTwoMemberRound(db, "name", round({ conversational: "name and Bob agreed." }));

    await deleteAccount(db, "u1");

    const doc = await storedRound(db);
    expect(doc.tasteMap.members[0]).toHaveProperty("name");
    expect(doc.tasteMap.members[0].name).toBe(DELETED_USER_LABEL);
    expect(doc.tasteMap.members[0]).toHaveProperty("summary");
    expect(doc.recommendations[0]).toHaveProperty("explanation");
    expect(doc.conversational).toBe(`${DELETED_USER_LABEL} and Bob agreed.`);
  });

  it("leaves a same-named surviving member alone, scrubbing only the structured field", async () => {
    const db = createFakeD1(loadMigration());
    const lines: string[] = [];
    await seedTwoMemberRound(
      db,
      "Sam",
      round({
        memberNames: ["Sam", "sam"],
        conversational: "Sam and sam are the same word tonight.",
      }),
      "sam"
    );

    await deleteAccount(db, "u1", (line) => lines.push(line));

    const doc = await storedRound(db);
    expect(doc.tasteMap.members[0].name).toBe(DELETED_USER_LABEL);
    // A literal replacement here would scrub the SURVIVOR out of their own record.
    expect(doc.tasteMap.members[1].name).toBe("sam");
    expect(doc.tasteMap.members[1].summary).toBe("sam wants warmth.");
    expect(doc.tasteMap.overlap.summary).toBe("Sam and sam both like a heist.");
    expect(doc.conversational).toBe("Sam and sam are the same word tonight.");
    expect(lines.map((line) => JSON.parse(line))).toContainEqual({
      event: "scrub_name_shared_with_member",
      recommendation_id: "rec1",
    });
  });

  it("also replaces a film title that happens to match the name — the accepted collateral", async () => {
    // A literal replacement cannot tell the member "Carrie" from the film
    // "Carrie". This test exists to make that visible rather than surprising.
    const db = createFakeD1(loadMigration());
    await seedTwoMemberRound(
      db,
      "Carrie",
      round({
        explanation: "Carrie is the obvious pick for a prom-night horror.",
        conversational: "Carrie asked for something with teeth.",
      })
    );

    await deleteAccount(db, "u1");

    const doc = await storedRound(db);
    expect(doc.conversational).toBe(`${DELETED_USER_LABEL} asked for something with teeth.`);
    expect(doc.recommendations[0].explanation).toBe(
      `${DELETED_USER_LABEL} is the obvious pick for a prom-night horror.`
    );
  });

  it("handles a hyphenated name without throwing", async () => {
    // Escaping "-" for the RegExp is a SyntaxError under the "u" flag, which
    // would turn deleteAccount into a 500 for this user.
    const db = createFakeD1(loadMigration());
    await seedTwoMemberRound(
      db,
      "Anne-Marie",
      round({ conversational: "Anne-Marie wanted something quiet." })
    );

    await expect(deleteAccount(db, "u1")).resolves.toBeUndefined();

    const doc = await storedRound(db);
    expect(doc.conversational).toBe(`${DELETED_USER_LABEL} wanted something quiet.`);
  });

  it("reads the punctuation in a name literally", async () => {
    // An unescaped "(" is a SyntaxError that would refuse the deletion, and an
    // unescaped "." would take "JAR" for "J.R".
    const unbalanced = createFakeD1(loadMigration());
    await seedTwoMemberRound(
      unbalanced,
      "Sam (he",
      round({ conversational: "Sam (he wanted something noir." })
    );
    await deleteAccount(unbalanced, "u1");
    expect((await storedRound(unbalanced)).conversational).toBe(
      `${DELETED_USER_LABEL} wanted something noir.`
    );

    const dotted = createFakeD1(loadMigration());
    await seedTwoMemberRound(dotted, "J.R", round({ conversational: "J.R and JAR agreed." }));
    await deleteAccount(dotted, "u1");
    expect((await storedRound(dotted)).conversational).toBe(
      `${DELETED_USER_LABEL} and JAR agreed.`
    );
  });

  it("scrubs before the batch anonymizes the join key it needs", async () => {
    // The scrub finds rows via session_members.user_id and reads the name from
    // the users row — the batch destroys both. Running it after would silently
    // scrub nothing.
    const db = createFakeD1(loadMigration());
    await seedTwoMemberRound(db, "Alice", round());

    await deleteAccount(db, "u1");

    const doc = await storedRound(db);
    expect(doc.tasteMap.members[0].name).toBe(DELETED_USER_LABEL);
    expect(doc.conversational).not.toContain("Alice");

    // The batch still ran: the join key is gone and the user row with it.
    const member = await db
      .prepare("SELECT user_id FROM session_members WHERE id = ?")
      .bind("sm1")
      .first<{ user_id: string }>();
    expect(member!.user_id).toMatch(/^deleted-[0-9a-f]{8}$/);
    expect(await db.prepare("SELECT id FROM users WHERE id = ?").bind("u1").first()).toBeNull();
  });

  it("scrubs a round that was stored while the deletion was running", async () => {
    const db = createFakeD1(loadMigration());
    await seedTwoMemberRound(db, "Alice Calloway", round());
    const batch = db.batch.bind(db);
    db.batch = (async (statements: D1PreparedStatement[]) => {
      await seedRecommendation(
        db,
        "rec-late",
        "sess1",
        JSON.stringify(round({ memberNames: ["Alice Calloway", "Bob"], conversational: "Alice, this one is yours." }))
      );
      return batch(statements);
    }) as typeof db.batch;

    await deleteAccount(db, "u1");

    const late = await storedRound(db, "rec-late");
    expect(JSON.stringify(late)).not.toMatch(/Alice|Calloway|"u1"/);
    expect(late.conversational).toBe(`${DELETED_USER_LABEL}, this one is yours.`);
    expect(late.tasteMap.members[1].name).toBe("Bob");
  });

  it("completes, and logs, when the pass after the deletion fails", async () => {
    const db = createFakeD1(loadMigration());
    await seedTwoMemberRound(db, "Alice", round());
    const { batch, prepare } = { batch: db.batch.bind(db), prepare: db.prepare.bind(db) };
    db.batch = (async (statements: D1PreparedStatement[]) => {
      const result = await batch(statements);
      db.prepare = () => {
        throw new Error("D1 unavailable");
      };
      return result;
    }) as typeof db.batch;
    const lines: string[] = [];

    await deleteAccount(db, "u1", (line) => lines.push(line));

    expect(lines.map((line) => JSON.parse(line).event)).toEqual(["scrub_after_deletion_failed"]);
    expect(await prepare("SELECT id FROM users WHERE id = 'u1'").first()).toBeNull();
  });

  it.each([
    ["alice calloway", "Alice"],
    ["ALICE CALLOWAY", "Alice"],
    ["anne-marie calloway", "Anne-Marie"],
  ])("replaces a first name written in title case when the account says %s", async (stored, written) => {
    const db = createFakeD1(loadMigration());
    await seedTwoMemberRound(
      db,
      stored,
      round({ memberNames: [stored, "Bob"], conversational: `${written}, this one is yours.` })
    );

    await deleteAccount(db, "u1");

    expect((await storedRound(db)).conversational).toBe(`${DELETED_USER_LABEL}, this one is yours.`);
  });

  it("tolerates an unparseable ai_response row, scrubbing the rest and completing", async () => {
    const db = createFakeD1(loadMigration());
    const lines: string[] = [];
    await seedTwoMemberRound(db, "Alice", round());
    await seedRecommendation(db, "rec-corrupt", "sess1", "{not json");

    await expect(deleteAccount(db, "u1", (line) => lines.push(line))).resolves.toBeUndefined();

    const doc = await storedRound(db);
    expect(doc.tasteMap.members[0].name).toBe(DELETED_USER_LABEL);
    expect(lines.map((line) => JSON.parse(line))).toContainEqual({
      event: "scrub_unparseable_round",
      recommendation_id: "rec-corrupt",
    });
    const corrupt = await db
      .prepare("SELECT ai_response FROM recommendations WHERE id = ?")
      .bind("rec-corrupt")
      .first<{ ai_response: string }>();
    expect(corrupt!.ai_response).toBe("{not json");
  });

  it("tolerates a parseable round that is not a MatchingResponse", async () => {
    // Every prose field is read behind a typeof check and both arrays behind an
    // Array.isArray, so a document missing tasteMap entirely is a no-op rather
    // than a throw that would abort the whole deletion.
    const db = createFakeD1(loadMigration());
    await seedTwoMemberRound(db, "Alice", round());
    await seedRecommendation(db, "rec-partial", "sess1", '{"ok":true}');

    await expect(deleteAccount(db, "u1", () => {})).resolves.toBeUndefined();

    const partial = await db
      .prepare("SELECT ai_response FROM recommendations WHERE id = ?")
      .bind("rec-partial")
      .first<{ ai_response: string }>();
    expect(partial!.ai_response).toBe('{"ok":true}');
    expect((await storedRound(db)).tasteMap.members[0].name).toBe(DELETED_USER_LABEL);
  });

  it("scrubs every round of every session the deleted user belonged to", async () => {
    const db = createFakeD1(loadMigration());
    await seedTwoMemberRound(db, "Alice", round());
    await seedRecommendation(db, "rec2", "sess1", JSON.stringify(round()));

    await deleteAccount(db, "u1");

    for (const id of ["rec1", "rec2"]) {
      const doc = await storedRound(db, id);
      expect(doc.tasteMap.members[0].name).toBe(DELETED_USER_LABEL);
      expect(doc.conversational).not.toContain("Alice");
    }
  });

  it("leaves rounds from sessions the deleted user was never a member of untouched", async () => {
    const db = createFakeD1(loadMigration());
    await seedTwoMemberRound(db, "Alice", round());
    await seedMovieSession(db, "sess2", "grp1", "u2");
    await seedSessionMember(db, "sm3", "sess2", "u2");
    await seedRecommendation(db, "rec-other", "sess2", JSON.stringify(round()));

    await deleteAccount(db, "u1");

    const doc = await storedRound(db, "rec-other");
    expect(doc.tasteMap.members[0].name).toBe("Alice");
    expect(doc.conversational).toContain("Alice");
  });
});

describe("deleteAccount — evenings kept from a guest evening", () => {
  const HOST_KEY = "11111111-1111-4111-8111-111111111111";
  const GUEST_KEY = "22222222-2222-4222-8222-222222222222";
  const RESULT: EveningResult = {
    film: { id: "Q1", title: "The Middle Film", year: 1999, minutes: 101, genres: [], directors: [], reason: "Short." },
    alternatives: [],
    gap: "mood",
  };
  const JWT_SECRET = "test-jwt-secret";

  let db: D1Database;

  beforeEach(async () => {
    vi.useFakeTimers({ now: new Date("2026-12-27T19:30:00.000Z"), toFake: ["Date"] });
    db = createFakeD1(loadMigration());
    await seedUser(db, "u1", "u1@example.com");
    await seedUser(db, "u2", "u2@example.com");
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** An evening two phones finished: HOST_KEY holds seat 1 and GUEST_KEY seat 2. */
  async function finishedEvening(hostKey = HOST_KEY, guestKey = GUEST_KEY) {
    await startEvening(db, { key: hostKey, currentKey: null, perHour: 100 });
    const view = await viewEvening(db, hostKey);
    if (view.stage !== "inviting") throw new Error(`expected inviting, got ${view.stage}`);
    await joinEvening(db, { code: view.code, key: guestKey, currentKey: null });
    const answers = { length: "short", mood: "laugh", familiarity: "familiar", veto: "none" } as const;
    await submitAnswers(db, hostKey, answers, () => RESULT);
    await submitAnswers(db, guestKey, answers, () => RESULT);
  }

  const passADay = () => vi.setSystemTime(Date.now() + EVENING_LIFETIME_MS + 1);
  const seats = async () =>
    (await db.prepare("SELECT seat, key_hash, user_id FROM guest_seats ORDER BY seat").all()).results;

  it("leaves the evening with the other person who kept it", async () => {
    await finishedEvening();
    await keepEvening(db, HOST_KEY, "u1");
    await keepEvening(db, GUEST_KEY, "u2");
    const before = await listKeptEvenings(db, "u2");
    const [, guestSeat] = await seats();

    await deleteAccount(db, "u1");

    expect(await viewEvening(db, HOST_KEY)).toEqual({ stage: "none" });
    expect(await viewEvening(db, GUEST_KEY)).toMatchObject({ stage: "revealed", kept: true });
    expect((await seats())[1]).toEqual(guestSeat);
    passADay();
    expect(await sweepExpiredEvenings(db)).toBe(0);
    expect(before).toHaveLength(1);
    expect(await listKeptEvenings(db, "u2")).toEqual(before);
  });

  it("leaves it on the other phone for the rest of its day when only the deleted account kept it", async () => {
    await finishedEvening();
    await keepEvening(db, HOST_KEY, "u1");

    await deleteAccount(db, "u1");

    expect(await viewEvening(db, HOST_KEY)).toEqual({ stage: "none" });
    expect(await viewEvening(db, GUEST_KEY)).toMatchObject({ stage: "revealed", kept: false });
    expect(await keepEvening(db, GUEST_KEY, "u2")).toBe(true);
  });

  it("lets the next sweep delete an older evening nobody else kept", async () => {
    await finishedEvening();
    await keepEvening(db, HOST_KEY, "u1");
    passADay();
    expect(await sweepExpiredEvenings(db)).toBe(0);

    await deleteAccount(db, "u1");

    expect(await sweepExpiredEvenings(db)).toBe(1);
    expect(await seats()).toEqual([]);
  });

  it("clears both seats when one account kept both", async () => {
    await finishedEvening();
    await keepEvening(db, HOST_KEY, "u1");
    await keepEvening(db, GUEST_KEY, "u1");

    await deleteAccount(db, "u1");

    expect(await seats()).toEqual([
      { seat: 1, key_hash: expect.stringMatching(/^deleted-[0-9a-f]{32}$/), user_id: null },
      { seat: 2, key_hash: expect.stringMatching(/^deleted-[0-9a-f]{32}$/), user_id: null },
    ]);
    passADay();
    expect(await sweepExpiredEvenings(db)).toBe(1);
  });

  it("changes nobody else's kept evenings", async () => {
    await finishedEvening();
    await keepEvening(db, HOST_KEY, "u1");
    const [otherHost, otherGuest] = [HOST_KEY.replaceAll("1", "3"), GUEST_KEY.replaceAll("2", "5")];
    await finishedEvening(otherHost, otherGuest);
    await keepEvening(db, otherHost, "u2");
    const before = await listKeptEvenings(db, "u2");

    await deleteAccount(db, "u1");

    expect(before).toHaveLength(1);
    expect(await listKeptEvenings(db, "u2")).toEqual(before);
    expect(await viewEvening(db, otherHost)).toMatchObject({ stage: "revealed", kept: true });
    expect(await viewEvening(db, otherGuest)).toMatchObject({ stage: "revealed", kept: false });
  });

  it("cannot be undone with a sign-in cookie that outlives the account", async () => {
    // The access cookie is a signed token, good for 15 minutes whatever happens to the account.
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: { DB: db, JWT_SECRET }, ctx: {} } as never);
    await finishedEvening();
    await keepEvening(db, HOST_KEY, "u1");
    const jwt = await createJWT({ userId: "u1", email: "u1@example.com" }, JWT_SECRET);
    const request = (key: string, method: string) =>
      new NextRequest("https://example.com/api/x", {
        method,
        headers: { cookie: `mn-session=${jwt}; mn-guest=${key}` },
      });

    await deleteAccount(db, "u1");

    // Their own phone's key, then the other phone's, whose seat is still live.
    for (const key of [HOST_KEY, GUEST_KEY]) {
      const refused = await keepRoute.POST(request(key, "POST"));
      expect([refused.status, await refused.json()]).toEqual([404, { refusal: "no_evening" }]);
    }
    expect(await (await eveningsRoute.GET(request(HOST_KEY, "GET"))).json()).toEqual({ evenings: [] });
    expect(await db.prepare("SELECT 1 FROM guest_seats WHERE user_id IS NOT NULL").first()).toBeNull();
  });
});
