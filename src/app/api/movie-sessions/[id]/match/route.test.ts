// ABOUTME: Tests for POST /api/movie-sessions/[id]/match — round/monthly caps, validation,
// ABOUTME: the full engine flow against a mocked Anthropic client, and the error taxonomy contract.

import { describe, it, expect, beforeEach, vi } from "vitest";
import { NextRequest } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import Anthropic, { APIError, APIConnectionError } from "@anthropic-ai/sdk";
import type { Message, MessageCreateParamsNonStreaming } from "@anthropic-ai/sdk/resources/messages";
import { createFakeD1, loadMigration, withFailingStatement, injectedFailureCount } from "@/test/fake-d1";
import { apiMessage, modelReply, type ModelReply } from "@/test/model-reply";
import { recordStatements } from "@/test/statement-recorder";
import { createJWT, sha256 } from "@/lib/auth";
import { createMovieSession, insertRecommendation } from "@/lib/movie-sessions";
import { deleteAccount } from "@/lib/account";
import { leaveGroup } from "@/lib/groups";
import { PROMPT_VERSION } from "@/lib/matching";
import type { MatchingResponse } from "@/types/matching";

vi.mock("@opennextjs/cloudflare", () => ({
  getCloudflareContext: vi.fn(),
}));

// Mock ONLY the Anthropic client class (the network boundary). Error classes
// and everything else stay real so instanceof checks keep working.
vi.mock("@anthropic-ai/sdk", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@anthropic-ai/sdk")>();
  return { ...actual, default: vi.fn() };
});

const JWT_SECRET = "test-jwt-secret";

function fakeEnv(db: D1Database, monthlyLimit?: string): CloudflareEnv {
  return {
    DB: db,
    GOOGLE_CLIENT_ID: "test-client-id",
    GOOGLE_CLIENT_SECRET: "test-client-secret",
    JWT_SECRET,
    ANTHROPIC_API_KEY: "test-anthropic-key",
    TMDB_API_TOKEN: "test-tmdb-token",
    ...(monthlyLimit !== undefined ? { MONTHLY_MATCH_LIMIT: monthlyLimit } : {}),
  };
}

function seedUser(db: D1Database, id: string, name: string) {
  return db
    .prepare("INSERT INTO users (id, google_id, email, name, created_at) VALUES (?, ?, ?, ?, ?)")
    .bind(id, `g-${id}`, `${id}@example.com`, name, "2026-01-01T00:00:00.000Z")
    .run();
}

async function seedGroupWithMembers(db: D1Database, groupId: string, memberIds: string[]) {
  await db
    .prepare("INSERT INTO groups (id, name, invite_code, created_at) VALUES (?, 'Test Group', ?, ?)")
    .bind(groupId, `code-${groupId}`, "2026-01-01T00:00:00.000Z")
    .run();
  for (const userId of memberIds) {
    await db
      .prepare("INSERT INTO group_members (id, group_id, user_id, joined_at) VALUES (?, ?, ?, ?)")
      .bind(crypto.randomUUID(), groupId, userId, "2026-01-01T00:00:00.000Z")
      .run();
  }
}

function seedProfile(db: D1Database, userId: string, comfortTitles: string, watchlist: string) {
  return db
    .prepare(
      `INSERT INTO profiles (user_id, comfort_titles, watchlist, vibes, dealbreakers, streaming_services, updated_at)
       VALUES (?, ?, ?, '["Cozy"]', '[]', '["Netflix"]', '2026-01-01T00:00:00.000Z')`
    )
    .bind(userId, comfortTitles, watchlist)
    .run();
}

function seedTitle(db: D1Database, tmdbId: number, title: string, popularity = 50) {
  return db
    .prepare(
      `INSERT INTO titles (tmdb_id, content_type, title, year, genres, synopsis, poster_path, popularity, streaming, last_refreshed_at, created_at)
       VALUES (?, 'movie', ?, 2020, '["Drama"]', 'Synopsis.', '/p.jpg', ?, '{"flatrate":["Netflix"]}', '2026-07-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`
    )
    .bind(tmdbId, title, popularity)
    .run();
}

const FIVE_TITLES: Array<[number, string]> = [
  [27205, "Inception"],
  [155, "The Dark Knight"],
  [603, "The Matrix"],
  [550, "Fight Club"],
  [680, "Pulp Fiction"],
];

async function setup(db: D1Database): Promise<string> {
  await seedUser(db, "u1", "Sam");
  await seedUser(db, "u2", "Alex");
  await seedGroupWithMembers(db, "grp1", ["u1", "u2"]);
  for (const [id, title, pop] of FIVE_TITLES.map(([id, t], i) => [id, t, 100 - i] as [number, string, number])) {
    await seedTitle(db, id, title, pop);
  }
  const { sessionId } = await createMovieSession(db, {
    userId: "u1",
    groupId: "grp1",
    moodVibes: ["Cozy"],
    moodText: "",
    discoverNew: false,
    isQuickMatch: false,
    roughDay: false,
  });
  return sessionId;
}

function validResponse(tmdbIds: number[]): MatchingResponse {
  return {
    tasteMap: {
      members: [
        { userId: "u1", name: "Sam", summary: "s", primaryVibes: ["Cozy"], genreAffinities: ["Drama"] },
        { userId: "u2", name: "Alex", summary: "s", primaryVibes: ["Funny"], genreAffinities: ["Comedy"] },
      ],
      overlap: { summary: "o", sharedVibes: [], tensionPoints: [] },
    },
    recommendations: tmdbIds.map((id) => ({ tmdbId: id, matchScore: 90, explanation: "e" })),
    conversational: "Try **Inception**.",
  };
}

type CreateStub = ReturnType<typeof vi.fn>;

function stubAnthropic(outcomes: Array<Message | Error | ModelReply>): CreateStub {
  let call = 0;
  const create = vi.fn(async (params: MessageCreateParamsNonStreaming) => {
    const outcome = outcomes[Math.min(call, outcomes.length - 1)];
    call++;
    if (outcome instanceof Error) throw outcome;
    return typeof outcome === "function" ? outcome(params) : outcome;
  });
  // Must be a `function` (not an arrow) so `new Anthropic(...)` can construct it.
  vi.mocked(Anthropic).mockImplementation(function (this: unknown) {
    return { messages: { create } } as unknown as Anthropic;
  } as never);
  return create;
}

async function postMatch(sessionId: string, userId: string, body: unknown = {}): Promise<Response> {
  const jwt = await createJWT({ userId, email: `${userId}@example.com` }, JWT_SECRET);
  const { POST } = await import("./route");
  return POST(
    new NextRequest(`https://example.com/api/movie-sessions/${sessionId}/match`, {
      method: "POST",
      headers: { cookie: `mn-session=${jwt}`, "content-type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: sessionId }) }
  );
}

describe("POST /api/movie-sessions/[id]/match", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when unauthenticated", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);

    const { POST } = await import("./route");
    const response = await POST(
      new NextRequest("https://example.com/api/movie-sessions/s1/match", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      }),
      { params: Promise.resolve({ id: "s1" }) }
    );
    expect(response.status).toBe(401);
  });

  it("returns 404 for non-members and unknown sessions, without calling the model", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    const sessionId = await setup(db);
    await seedUser(db, "outsider", "Mallory");
    const create = stubAnthropic([modelReply(validResponse([27205, 155, 603]))]);

    expect((await postMatch(sessionId, "outsider")).status).toBe(404);
    expect((await postMatch("no-such-session", "u1")).status).toBe(404);
    expect(create).not.toHaveBeenCalled();
  });

  it("returns 400 for invalid bodies (bad JSON, non-int ids, oversized lists, 10k-char steering)", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    const sessionId = await setup(db);
    const create = stubAnthropic([modelReply(validResponse([27205, 155, 603]))]);

    expect((await postMatch(sessionId, "u1", "broken{{{")).status).toBe(400);
    expect((await postMatch(sessionId, "u1", "null")).status).toBe(400);
    expect((await postMatch(sessionId, "u1", { keptTmdbIds: ["27205"] })).status).toBe(400);
    expect((await postMatch(sessionId, "u1", { removedTmdbIds: [1.5] })).status).toBe(400);
    expect(
      (await postMatch(sessionId, "u1", { keptTmdbIds: Array.from({ length: 51 }, (_, i) => i) })).status
    ).toBe(400);
    expect(
      (await postMatch(sessionId, "u1", { steeringFeedback: "s".repeat(10_000) })).status
    ).toBe(400);
    expect(create).not.toHaveBeenCalled();
  });

  it("accepts an exactly-300-char steeringFeedback (boundary)", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    const sessionId = await setup(db);
    stubAnthropic([modelReply(validResponse([27205, 155, 603]))]);
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    const response = await postMatch(sessionId, "u1", { steeringFeedback: "s".repeat(300) });
    logSpy.mockRestore();

    expect(response.status).toBe(200);
  });

  it("runs the engine and returns { round, response, titles } with hydrated titles incl. lastRefreshedAt", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    const sessionId = await setup(db);
    const engineResponse = validResponse([27205, 155, 603]);
    const create = stubAnthropic([modelReply(engineResponse)]);
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    const response = await postMatch(sessionId, "u1");

    expect(response.status).toBe(200);
    const body = await response.json<Record<string, any>>();
    expect(body.round).toBe(1);
    expect(body.response).toEqual(engineResponse);
    expect(Object.keys(body.titles).map(Number).sort((a, b) => a - b)).toEqual([155, 603, 27205]);
    expect(body.titles[27205]).toEqual({
      title: "Inception",
      year: 2020,
      posterPath: "/p.jpg",
      genres: ["Drama"],
      streaming: { flatrate: ["Netflix"] },
      lastRefreshedAt: "2026-07-01T00:00:00.000Z",
    });
    expect(create).toHaveBeenCalledTimes(1);

    // The matching_call structured log line was emitted (default logger).
    const matchingLines = logSpy.mock.calls.filter(([line]) =>
      typeof line === "string" && line.includes('"event":"matching_call"')
    );
    expect(matchingLines).toHaveLength(1);
    logSpy.mockRestore();

    // The round row is persisted with the model + prompt version + snapshot.
    const row = await db
      .prepare("SELECT * FROM recommendations WHERE session_id = ?")
      .bind(sessionId)
      .first<Record<string, unknown>>();
    expect(row).toMatchObject({
      round_number: 1,
      model: "claude-sonnet-5",
      prompt_version: PROMPT_VERSION,
    });
    expect(JSON.parse(row!.candidate_snapshot as string).sort((a: number, b: number) => a - b)).toEqual(
      [155, 550, 603, 680, 27205]
    );
    expect(JSON.parse(row!.ai_response as string)).toEqual(engineResponse);
  });

  it("stores a round that account deletion can remove a member from completely", async () => {
    // The whole path on purpose. The scrub finds a person by the userId in the
    // stored round, so it is only as good as what the match route wrote there.
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    const sessionId = await setup(db);
    const written = validResponse([27205, 155, 603]);
    written.tasteMap.overlap = {
      summary: "Alex and Sam agree on heists.",
      sharedVibes: ["Alex-approved"],
      tensionPoints: ["Alex wants an ending; Sam wants a question."],
    };
    written.conversational = "Alex, this one is yours.";
    stubAnthropic([modelReply(written)]);
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    expect((await postMatch(sessionId, "u1")).status).toBe(200);
    await deleteAccount(db, "u2");
    logSpy.mockRestore();

    const row = await db
      .prepare("SELECT ai_response FROM recommendations WHERE session_id = ?")
      .bind(sessionId)
      .first<{ ai_response: string }>();
    expect(row!.ai_response).not.toContain("Alex");
    expect(row!.ai_response).not.toContain('"u2"');
    expect(row!.ai_response).toContain("Sam wants a question");
  });

  it("accumulates removed ids across rounds and passes kept/removed titles to the prompt", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    const sessionId = await setup(db);
    await insertRecommendation(db, {
      sessionId,
      roundNumber: 1,
      aiResponse: validResponse([27205, 155, 603]),
      keptTmdbIds: [],
      removedTmdbIds: [155],
      steeringFeedback: "",
      candidateSnapshot: [27205, 155, 603],
    });
    // 155 and 603 are excluded from the pool, so the model can only name the
    // three titles that survive the removal filter.
    const create = stubAnthropic([modelReply(validResponse([27205, 550, 680]))]);
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    // 603 and 27205 both appeared in round 1's recommendations, so they are ids
    // this client could really have kept or rejected.
    const response = await postMatch(sessionId, "u1", {
      keptTmdbIds: [27205],
      removedTmdbIds: [603],
      steeringFeedback: "less gloomy",
    });
    logSpy.mockRestore();

    expect(response.status).toBe(200);
    const body = await response.json<Record<string, any>>();
    expect(body.round).toBe(2);

    const params = create.mock.calls[0][0] as { system: string };
    expect(params.system).toContain("Inception (tmdbId 27205)");
    // Removed list = prior round's 155 plus this round's 603, by title.
    expect(params.system).toContain("The Dark Knight (tmdbId 155)");
    expect(params.system).toContain("The Matrix (tmdbId 603)");
    expect(params.system).toContain(
      "Their feedback on the previous recommendations (verbatim, one line): less gloomy"
    );

    const row = await db
      .prepare("SELECT removed_tmdb_ids, kept_tmdb_ids FROM recommendations WHERE session_id = ? AND round_number = 2")
      .bind(sessionId)
      .first<{ removed_tmdb_ids: string; kept_tmdb_ids: string }>();
    expect(JSON.parse(row!.removed_tmdb_ids)).toEqual([603]);
    expect(JSON.parse(row!.kept_tmdb_ids)).toEqual([27205]);
  });

  it("leaves the refresh token unspent, because the reply can take longer than its grace", async () => {
    // Rotating here would send the replacement only when the model answers. By
    // then the old token's 30 seconds are over, and a second tab is signed out.
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    const sessionId = await setup(db);
    await db
      .prepare(
        "INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, 'u1', ?, ?)"
      )
      .bind(
        await sha256("refresh"),
        new Date(Date.now() + 86_400_000).toISOString(),
        new Date().toISOString()
      )
      .run();
    stubAnthropic([modelReply(validResponse([27205, 155, 603]))]);
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    const { POST } = await import("./route");
    const response = await POST(
      new NextRequest(`https://example.com/api/movie-sessions/${sessionId}/match`, {
        method: "POST",
        headers: { cookie: "mn-refresh=refresh", "content-type": "application/json" },
        body: "{}",
      }),
      { params: Promise.resolve({ id: sessionId }) }
    );
    logSpy.mockRestore();

    expect(response.status).toBe(200);
    expect(response.headers.getSetCookie()).toEqual([]);
    const { results } = await db.prepare("SELECT rotated_at FROM sessions").all();
    expect(results).toEqual([{ rotated_at: null }]);
  });

  it("refuses a body too large to be a real request, before spending anything", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    const sessionId = await setup(db);
    const create = stubAnthropic([modelReply(validResponse([27205, 155, 603]))]);

    const response = await postMatch(sessionId, "u1", { padding: "x".repeat(70_000) });

    expect(response.status).toBe(413);
    expect(create).not.toHaveBeenCalled();
  });

  it("tells the model what it already showed when nothing was rated", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    const sessionId = await setup(db);
    const create = stubAnthropic([
      modelReply(validResponse([27205, 155, 603])),
      modelReply(validResponse([550, 680, 155])),
      modelReply(validResponse([27205, 155, 603])),
    ]);
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    for (let round = 1; round <= 3; round++) {
      expect((await postMatch(sessionId, "u1")).status).toBe(200);
    }
    logSpy.mockRestore();

    const [first, second, third] = create.mock.calls.map(
      ([params]) => (params as { system: string }).system
    );
    expect(first).not.toContain("previous round");
    expect(second).toContain(
      "The previous round recommended, best match first: Inception (tmdbId 27205), The Dark Knight (tmdbId 155), The Matrix (tmdbId 603)"
    );
    // A film shown in both rounds is listed once, under the later one.
    expect(third).toContain(
      "The previous round recommended, best match first: Fight Club (tmdbId 550), Pulp Fiction (tmdbId 680), The Dark Knight (tmdbId 155)"
    );
    expect(third).toContain(
      "Rounds before that also showed: Inception (tmdbId 27205), The Matrix (tmdbId 603)"
    );
  });

  it("does not ask to keep a film the session has already rejected", async () => {
    // Two people on one results link: the second screen is a round behind and
    // still offers a heart for something the first one removed.
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    const sessionId = await setup(db);
    const create = stubAnthropic([
      modelReply(validResponse([27205, 155, 603])),
      modelReply(validResponse([155, 603, 550])),
    ]);
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    await postMatch(sessionId, "u1");
    await postMatch(sessionId, "u1", { removedTmdbIds: [27205] });
    await postMatch(sessionId, "u2", { keptTmdbIds: [27205, 155] });
    logSpy.mockRestore();

    const { system } = create.mock.calls[2][0] as { system: string };
    const keepLine = system.split("\n").find((line) => line.includes("KEEP"))!;
    expect(keepLine).toContain("The Dark Knight (tmdbId 155)");
    expect(keepLine).not.toContain("Inception");
  });

  it("does not ask to keep a film that a dealbreaker added since has ruled out", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    const sessionId = await setup(db);
    await db.prepare("UPDATE titles SET genres = '[\"Horror\"]' WHERE tmdb_id = 27205").run();
    const create = stubAnthropic([
      modelReply(validResponse([27205, 155, 603])),
      modelReply(validResponse([155, 603, 550])),
    ]);
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    await postMatch(sessionId, "u1");
    await seedProfile(db, "u2", "[]", "[]");
    await db.prepare("UPDATE profiles SET dealbreakers = '[\"Horror\"]' WHERE user_id = 'u2'").run();
    const response = await postMatch(sessionId, "u1", { keptTmdbIds: [27205, 155] });
    logSpy.mockRestore();

    expect(response.status).toBe(200);
    const { system } = create.mock.calls[1][0] as { system: string };
    const keepLine = system.split("\n").find((line) => line.includes("KEEP"))!;
    expect(keepLine).toContain("The Dark Knight (tmdbId 155)");
    expect(keepLine).not.toContain("Inception");
  });

  it("rejects round 11 with 429 round_limit and the locked message, without calling the model", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    const sessionId = await setup(db);
    for (let round = 1; round <= 10; round++) {
      await insertRecommendation(db, {
        sessionId,
        roundNumber: round,
        aiResponse: validResponse([27205, 155, 603]),
        keptTmdbIds: [],
        removedTmdbIds: [],
        steeringFeedback: "",
        candidateSnapshot: [],
      });
    }
    const create = stubAnthropic([modelReply(validResponse([27205, 155, 603]))]);

    const response = await postMatch(sessionId, "u1");
    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({
      error: "You've hit tonight's refinement limit",
      kind: "round_limit",
    });
    expect(create).not.toHaveBeenCalled();
  });

  describe("the global monthly cap", () => {
    it("counts rounds that were paid for and failed, across every session", async () => {
      const db = createFakeD1(loadMigration());
      vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db, "1"), ctx: {} } as never);
      const sessionId = await setup(db);
      const { sessionId: otherSession } = await createMovieSession(db, {
        userId: "u2",
        groupId: "grp1",
        moodVibes: [],
        moodText: "",
        discoverNew: false,
        isQuickMatch: false,
        roughDay: false,
      });
      const create = stubAnthropic([modelReply(validResponse([27205, 155]))]);
      const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

      const first = await postMatch(otherSession, "u2");
      const second = await postMatch(sessionId, "u1");
      logSpy.mockRestore();

      expect((await first.json<Record<string, string>>()).kind).toBe("thin_results");
      expect(second.status).toBe(429);
      expect((await second.json<Record<string, string>>()).kind).toBe("monthly_cap");
      expect(create).toHaveBeenCalledTimes(1);
    });

    it("does not use up anyone's own daily allowance when it refuses them", async () => {
      const db = createFakeD1(loadMigration());
      vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db, "0"), ctx: {} } as never);
      const sessionId = await setup(db);
      const earlier = new Date(Date.now() - 60_000).toISOString();
      await db.prepare("INSERT INTO rate_limit_log (scope, key, at) VALUES ('match', 'u1', ?)").bind(earlier).run();

      expect((await postMatch(sessionId, "u1")).status).toBe(429);

      const { results } = await db.prepare("SELECT scope, key, at FROM rate_limit_log").all();
      expect(results).toEqual([{ scope: "match", key: "u1", at: earlier }]);
    });

    it("is not drawn down by someone already over their own daily limit", async () => {
      const db = createFakeD1(loadMigration());
      vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db, "1"), ctx: {} } as never);
      const sessionId = await setup(db);
      stubAnthropic([modelReply(validResponse([27205, 155, 603]))]);
      const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
      for (let i = 0; i < 30; i++) {
        await db
          .prepare("INSERT INTO rate_limit_log (scope, key, at) VALUES ('match', 'u1', ?)")
          .bind(new Date().toISOString())
          .run();
      }

      expect((await postMatch(sessionId, "u1")).status).toBe(429);
      const other = await postMatch(sessionId, "u2");
      logSpy.mockRestore();

      expect(other.status).toBe(200);
    });
  });

  it("answers thin_results without paying for a call when too few candidates remain", async () => {
    // Three picks have to survive validation against the candidate list, so with
    // fewer than three candidates no reply could succeed.
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    const sessionId = await setup(db);
    await db.prepare("DELETE FROM titles WHERE tmdb_id NOT IN (27205, 155)").run();
    const create = stubAnthropic([modelReply(validResponse([27205, 155]))]);

    const response = await postMatch(sessionId, "u1");

    expect(response.status).toBe(502);
    expect((await response.json<Record<string, string>>()).kind).toBe("thin_results");
    expect(create).not.toHaveBeenCalled();
    const { results } = await db.prepare("SELECT * FROM rate_limit_log").all();
    expect(results).toEqual([]);
  });

  describe("per-user daily match limit", () => {
    function seedMatchAttempts(db: D1Database, key: string, count: number, at: string) {
      const rows = [];
      for (let i = 0; i < count; i++) {
        rows.push(
          db
            .prepare("INSERT INTO rate_limit_log (scope, key, at) VALUES ('match', ?, ?)")
            .bind(key, at)
            .run()
        );
      }
      return Promise.all(rows);
    }

    it("rejects with 429 daily_limit once the caller has spent 30 matches in the last 24 hours", async () => {
      const db = createFakeD1(loadMigration());
      vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
      const sessionId = await setup(db);
      const create = stubAnthropic([modelReply(validResponse([27205, 155, 603]))]);
      await seedMatchAttempts(db, "u1", 30, new Date(Date.now() - 60 * 60 * 1000).toISOString());

      const response = await postMatch(sessionId, "u1");

      expect(response.status).toBe(429);
      expect((await response.json<Record<string, string>>()).kind).toBe("daily_limit");
      expect(create).not.toHaveBeenCalled();
    });

    it("does not count another user's spend, or this user's spend from outside the window", async () => {
      const db = createFakeD1(loadMigration());
      vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
      const sessionId = await setup(db);
      stubAnthropic([modelReply(validResponse([27205, 155, 603]))]);
      const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
      await seedMatchAttempts(db, "u2", 30, new Date(Date.now() - 60 * 60 * 1000).toISOString());
      await seedMatchAttempts(db, "u1", 30, new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString());

      const response = await postMatch(sessionId, "u1");
      logSpy.mockRestore();

      expect(response.status).toBe(200);
    });

    it("records the caller's spend before the model call, so a failed round still counts", async () => {
      const db = createFakeD1(loadMigration());
      vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
      const sessionId = await setup(db);
      stubAnthropic([new APIConnectionError({ message: "network down" })]);

      const response = await postMatch(sessionId, "u1");

      expect(response.status).toBe(503);
      const row = await db
        .prepare("SELECT COUNT(*) as count FROM rate_limit_log WHERE scope = 'match' AND key = ?")
        .bind("u1")
        .first<{ count: number }>();
      expect(row?.count).toBe(1);
    });
  });

  describe("MONTHLY_MATCH_LIMIT parsing", () => {
    async function attempt(monthlyLimit?: string): Promise<Response> {
      const db = createFakeD1(loadMigration());
      vi.mocked(getCloudflareContext).mockResolvedValue({
        env: fakeEnv(db, monthlyLimit),
        ctx: {},
      } as never);
      const sessionId = await setup(db);
      stubAnthropic([modelReply(validResponse([27205, 155, 603]))]);
      const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
      const response = await postMatch(sessionId, "u1");
      logSpy.mockRestore();
      return response;
    }

    it("0 disables matching outright — it is the kill switch, not a missing value", async () => {
      const db = createFakeD1(loadMigration());
      vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db, "0"), ctx: {} } as never);
      const sessionId = await setup(db);
      const create = stubAnthropic([modelReply(validResponse([27205, 155, 603]))]);

      const response = await postMatch(sessionId, "u1");

      expect(response.status).toBe(429);
      expect((await response.json<Record<string, string>>()).kind).toBe("monthly_cap");
      expect(create).not.toHaveBeenCalled();
      const { results } = await db
        .prepare("SELECT * FROM recommendations WHERE session_id = ?")
        .bind(sessionId)
        .all();
      expect(results).toHaveLength(0);
    });

    it("a negative limit falls back to the default rather than reading as unlimited", async () => {
      expect((await attempt("-1")).status).toBe(200);
    });

    it("a non-numeric limit falls back to the default", async () => {
      expect((await attempt("abc")).status).toBe(200);
    });

    it("an empty limit falls back to the default", async () => {
      expect((await attempt("")).status).toBe(200);
    });

    it("an absent limit falls back to the default", async () => {
      expect((await attempt()).status).toBe(200);
    });
  });

  it("maps a refusal (after one retry) to 502 kind malformed with the locked message", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    const sessionId = await setup(db);
    const create = stubAnthropic([apiMessage("", "refusal")]);
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    const response = await postMatch(sessionId, "u1");
    logSpy.mockRestore();

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      error: "Our movie brain got confused — try again",
      kind: "malformed",
    });
    expect(create).toHaveBeenCalledTimes(2); // retried once
  });

  it("maps thin results to 502 kind thin_results", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    const sessionId = await setup(db);
    stubAnthropic([modelReply(validResponse([27205, 155]))]);
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    const response = await postMatch(sessionId, "u1");
    logSpy.mockRestore();

    expect(response.status).toBe(502);
    const body = await response.json<Record<string, string>>();
    expect(body.kind).toBe("thin_results");
  });

  it("maps connection errors to 503 timeout and 529/5xx to 503 overloaded", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    const sessionId = await setup(db);

    stubAnthropic([new APIConnectionError({ message: "down" })]);
    let response = await postMatch(sessionId, "u1");
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: "Our movie brain is taking a nap — try again in a moment",
      kind: "timeout",
    });

    stubAnthropic([new APIError(529, { type: "error" }, "overloaded", new Headers())]);
    response = await postMatch(sessionId, "u1");
    expect(response.status).toBe(503);
    expect((await response.json<Record<string, string>>()).kind).toBe("overloaded");
  });

  it("maps an Anthropic 401 to 503 provider_auth without naming the credential", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    const sessionId = await setup(db);
    stubAnthropic([new APIError(401, { type: "error" }, "invalid x-api-key", new Headers())]);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await postMatch(sessionId, "u1");
    errorSpy.mockRestore();

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: "Our movie brain is taking a nap — try again in a moment",
      kind: "provider_auth",
    });
    const { results } = await db
      .prepare("SELECT * FROM recommendations WHERE session_id = ?")
      .bind(sessionId)
      .all();
    expect(results).toHaveLength(0);
  });

  it("maps Anthropic 429 to 429 rate_limited with the locked message", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    const sessionId = await setup(db);
    stubAnthropic([new APIError(429, { type: "error" }, "rate limited", new Headers())]);

    const response = await postMatch(sessionId, "u1");
    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({
      error: "We're getting a lot of requests right now, try again in a moment",
      kind: "rate_limited",
    });
  });

  it("failed rounds are not persisted (no recommendations row)", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    const sessionId = await setup(db);
    stubAnthropic([new APIConnectionError({ message: "down" })]);

    await postMatch(sessionId, "u1");

    const { results } = await db
      .prepare("SELECT * FROM recommendations WHERE session_id = ?")
      .bind(sessionId)
      .all();
    expect(results).toHaveLength(0);
  });

  describe("group membership gates the spend path", () => {
    it("refuses a new round for someone who has left the group", async () => {
      const db = createFakeD1(loadMigration());
      vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
      const sessionId = await setup(db);
      const create = stubAnthropic([modelReply(validResponse([27205, 155, 603]))]);

      await leaveGroup(db, "u2", "grp1");
      const response = await postMatch(sessionId, "u2");

      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({
        error: "You've left this group — you can still read this evening, but not run it again",
        kind: "left_group",
      });
      expect(create).not.toHaveBeenCalled();
      const { results } = await db
        .prepare("SELECT * FROM recommendations WHERE session_id = ?")
        .bind(sessionId)
        .all();
      expect(results).toHaveLength(0);
    });

    it("still lets a current member of the same group run a round", async () => {
      const db = createFakeD1(loadMigration());
      vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
      const sessionId = await setup(db);
      stubAnthropic([modelReply(validResponse([27205, 155, 603]))]);
      const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

      await leaveGroup(db, "u2", "grp1");
      const response = await postMatch(sessionId, "u1");
      logSpy.mockRestore();

      expect(response.status).toBe(200);
    });

    it("keeps someone who has left out of the prompt, and matches for whoever is still there", async () => {
      const db = createFakeD1(loadMigration());
      vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
      const sessionId = await setup(db);
      await seedProfile(db, "u1", "[27205]", "[]");
      await seedProfile(db, "u2", "[603]", "[]");
      const create = stubAnthropic([modelReply(validResponse([27205, 155, 603]))]);
      const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

      await leaveGroup(db, "u2", "grp1");
      await db.prepare("UPDATE profiles SET vibes = '[\"Post-Split\"]' WHERE user_id = 'u2'").run();
      const response = await postMatch(sessionId, "u1");
      logSpy.mockRestore();

      expect(response.status).toBe(200);
      const params = create.mock.calls[0][0] as { system: string; messages: Array<{ content: string }> };
      const user = params.messages[0].content;
      expect(user).toContain("Member: Sam");
      expect(user).not.toContain("Alex");
      expect(user).not.toContain("Post-Split");
      // One member left means the solo brief: a group prompt would ask the
      // model for overlap with nobody.
      expect(params.system).toContain("solo movie night");
      const body = await response.json<Record<string, any>>();
      expect(body.response.tasteMap.members.map((m: { userId: string }) => m.userId)).toEqual(["u1"]);
    });

    it("lets a solo session's creator match — they always hold their own __solo__ membership", async () => {
      const db = createFakeD1(loadMigration());
      vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
      await seedUser(db, "u1", "Sam");
      for (const [id, title] of FIVE_TITLES) await seedTitle(db, id, title);
      const { sessionId } = await createMovieSession(db, {
        userId: "u1",
        groupId: null,
        moodVibes: [],
        moodText: "",
        discoverNew: false,
        isQuickMatch: true,
        roughDay: false,
      });
      stubAnthropic([modelReply(validResponse([27205, 155, 603]))]);
      const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

      const response = await postMatch(sessionId, "u1");
      logSpy.mockRestore();

      expect(response.status).toBe(200);
    });
  });

  it("keeps this round's removal in the prompt when the exclusion list overflows its cap", async () => {
    // Nine prior rounds carry 15 removals each — 135 accumulated ids, well past
    // the 100-entry prompt cap. The id removed on THIS request is the one a user
    // would notice coming back, so it is the one that must survive truncation,
    // and the earliest rounds are the ones that fall off.
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(db, "u1", "Sam");
    await seedUser(db, "u2", "Alex"); // Named in the stored rounds; not in this group.
    await seedGroupWithMembers(db, "grp1", ["u1"]);
    // formatTitleRefs drops any id with no titles row, so the catalog must hold
    // every removed id or the list never reaches the cap.
    for (let id = 1; id <= 135; id++) await seedTitle(db, id, `Bulk ${id}`, 200 - id);
    await seedTitle(db, 500, "Just Rejected", 1000);
    for (const [id, title] of FIVE_TITLES) await seedTitle(db, id, title, 5);
    const { sessionId } = await createMovieSession(db, {
      userId: "u1",
      groupId: "grp1",
      moodVibes: [],
      moodText: "",
      discoverNew: false,
      isQuickMatch: false,
      roughDay: false,
    });
    for (let round = 1; round <= 9; round++) {
      await insertRecommendation(db, {
        sessionId,
        roundNumber: round,
        // Round 9 recommends 500, which is what makes removing it this round legitimate.
        aiResponse: validResponse(round === 9 ? [500, 27205, 155] : [27205, 155, 603]),
        keptTmdbIds: [],
        removedTmdbIds: Array.from({ length: 15 }, (_, i) => (round - 1) * 15 + i + 1),
        steeringFeedback: "",
        candidateSnapshot: [],
      });
    }
    const create = stubAnthropic([modelReply(validResponse([27205, 155, 603]))]);
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    const response = await postMatch(sessionId, "u1", { removedTmdbIds: [500] });
    logSpy.mockRestore();

    expect(response.status).toBe(200);
    const params = create.mock.calls[0][0] as { system: string };
    const exclusionLine = params.system.split("\n").find((l) => l.includes("Do NOT recommend"))!;
    expect(exclusionLine).toContain("Just Rejected (tmdbId 500)");
    // The cap bit: round 9's removals survive, rounds 1 and 2's are dropped.
    expect(exclusionLine).toContain("Bulk 135 (tmdbId 135)");
    expect(exclusionLine).not.toContain("Bulk 15 (tmdbId 15)");
    expect(exclusionLine).not.toContain("Bulk 30 (tmdbId 30)");
    expect(exclusionLine.split("(tmdbId ")).toHaveLength(101);
  });

  it("keeps removed titles out of the candidate pool the model is given", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    const sessionId = await setup(db);
    await insertRecommendation(db, {
      sessionId,
      roundNumber: 1,
      aiResponse: validResponse([27205, 155, 603]),
      keptTmdbIds: [],
      removedTmdbIds: [155],
      steeringFeedback: "",
      candidateSnapshot: [27205, 155, 603],
    });
    const create = stubAnthropic([modelReply(validResponse([27205, 550, 680]))]);
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    const response = await postMatch(sessionId, "u1", { removedTmdbIds: [603] });
    logSpy.mockRestore();

    expect(response.status).toBe(200);
    const params = create.mock.calls[0][0] as { messages: Array<{ content: string }> };
    const candidateBlock = params.messages[0].content.split("CANDIDATES (recommend only from this list):")[1];
    expect(candidateBlock).not.toContain("155 | ");
    expect(candidateBlock).not.toContain("603 | ");
    expect(candidateBlock).toContain("27205 | ");
    // The persisted snapshot is the same filtered pool, so parseMatchingResponse
    // and any later audit agree on what the model was allowed to name.
    const row = await db
      .prepare("SELECT candidate_snapshot FROM recommendations WHERE session_id = ? AND round_number = 2")
      .bind(sessionId)
      .first<{ candidate_snapshot: string }>();
    expect(JSON.parse(row!.candidate_snapshot).sort((a: number, b: number) => a - b)).toEqual([550, 680, 27205]);
  });

  describe("removed/kept id provenance", () => {
    it("drops removed ids this session never recommended", async () => {
      const db = createFakeD1(loadMigration());
      vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
      const sessionId = await setup(db);
      await insertRecommendation(db, {
        sessionId,
        roundNumber: 1,
        aiResponse: validResponse([27205, 155, 603]),
        keptTmdbIds: [],
        removedTmdbIds: [],
        steeringFeedback: "",
        candidateSnapshot: [27205, 155, 603],
      });
      stubAnthropic([modelReply(validResponse([27205, 603, 550]))]);
      const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

      const response = await postMatch(sessionId, "u1", { removedTmdbIds: [155, 999] });
      logSpy.mockRestore();

      expect(response.status).toBe(200);
      const row = await db
        .prepare("SELECT removed_tmdb_ids FROM recommendations WHERE session_id = ? AND round_number = 2")
        .bind(sessionId)
        .first<{ removed_tmdb_ids: string }>();
      expect(JSON.parse(row!.removed_tmdb_ids)).toEqual([155]);
    });

    it("accepts no removals on round 1 — nothing has been shown yet", async () => {
      const db = createFakeD1(loadMigration());
      vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
      const sessionId = await setup(db);
      stubAnthropic([modelReply(validResponse([27205, 155, 603]))]);
      const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

      const response = await postMatch(sessionId, "u1", { removedTmdbIds: [27205, 155] });
      logSpy.mockRestore();

      expect(response.status).toBe(200);
      const row = await db
        .prepare("SELECT removed_tmdb_ids FROM recommendations WHERE session_id = ? AND round_number = 1")
        .bind(sessionId)
        .first<{ removed_tmdb_ids: string }>();
      expect(JSON.parse(row!.removed_tmdb_ids)).toEqual([]);
    });

    it("keeps removals of ids the session did recommend", async () => {
      const db = createFakeD1(loadMigration());
      vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
      const sessionId = await setup(db);
      await insertRecommendation(db, {
        sessionId,
        roundNumber: 1,
        aiResponse: validResponse([27205, 155, 603]),
        keptTmdbIds: [],
        removedTmdbIds: [],
        steeringFeedback: "",
        candidateSnapshot: [27205, 155, 603],
      });
      stubAnthropic([modelReply(validResponse([550, 680, 603]))]);
      const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

      await postMatch(sessionId, "u1", { removedTmdbIds: [27205, 155] });
      logSpy.mockRestore();

      const row = await db
        .prepare("SELECT removed_tmdb_ids FROM recommendations WHERE session_id = ? AND round_number = 2")
        .bind(sessionId)
        .first<{ removed_tmdb_ids: string }>();
      expect(JSON.parse(row!.removed_tmdb_ids)).toEqual([27205, 155]);
    });

    it("filters keptTmdbIds the same way, so only shown titles reach the prompt", async () => {
      const db = createFakeD1(loadMigration());
      vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
      const sessionId = await setup(db);
      await insertRecommendation(db, {
        sessionId,
        roundNumber: 1,
        aiResponse: validResponse([27205]),
        keptTmdbIds: [],
        removedTmdbIds: [],
        steeringFeedback: "",
        candidateSnapshot: [27205],
      });
      const create = stubAnthropic([modelReply(validResponse([27205, 155, 603]))]);
      const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

      await postMatch(sessionId, "u1", { keptTmdbIds: [27205, 680] });
      logSpy.mockRestore();

      const params = create.mock.calls[0][0] as { system: string };
      expect(params.system).toContain("Inception (tmdbId 27205)");
      expect(params.system).not.toContain("Pulp Fiction (tmdbId 680)");
      const row = await db
        .prepare("SELECT kept_tmdb_ids FROM recommendations WHERE session_id = ? AND round_number = 2")
        .bind(sessionId)
        .first<{ kept_tmdb_ids: string }>();
      expect(JSON.parse(row!.kept_tmdb_ids)).toEqual([27205]);
    });

    it("logs a structured line naming how many ids were dropped", async () => {
      const db = createFakeD1(loadMigration());
      vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
      const sessionId = await setup(db);
      await insertRecommendation(db, {
        sessionId,
        roundNumber: 1,
        aiResponse: validResponse([27205, 155, 603]),
        keptTmdbIds: [],
        removedTmdbIds: [],
        steeringFeedback: "",
        candidateSnapshot: [27205, 155, 603],
      });
      stubAnthropic([modelReply(validResponse([550, 680, 603]))]);
      const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

      await postMatch(sessionId, "u1", { removedTmdbIds: [155, 999] });

      const filtered = logSpy.mock.calls
        .map(([line]) => line)
        .filter((line): line is string => typeof line === "string" && line.includes("removed_ids_filtered"))
        .map((line) => JSON.parse(line));
      logSpy.mockRestore();

      expect(filtered).toHaveLength(1);
      expect(filtered[0]).toMatchObject({
        event: "removed_ids_filtered",
        session_id: sessionId,
        submitted: 2,
        accepted: 1,
      });
    });
  });

  it("does not store a round about someone who deleted their account while it was running", async () => {
    // The scrub has already run by the time the reply lands, so storing it
    // would put the name straight back.
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    const sessionId = await setup(db);
    const reply = modelReply(validResponse([27205, 155, 603]));
    const create = stubAnthropic([reply]);
    create.mockImplementationOnce(async (params: MessageCreateParamsNonStreaming) => {
      await deleteAccount(db, "u2");
      return reply(params);
    });
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    const response = await postMatch(sessionId, "u1");

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: "Someone in this group just deleted their account — try again without them",
      kind: "member_deleted",
    });
    const rows = await db.prepare("SELECT id FROM recommendations").all();
    expect(rows.results).toEqual([]);

    // The retry the message offers has to work.
    expect((await postMatch(sessionId, "u1")).status).toBe(200);
    logSpy.mockRestore();
  });

  describe("a D1 failure after the billed call", () => {
    it("returns the paid round with an empty titles map when hydration fails", async () => {
      // Not a concurrency test: withFailingStatement makes one already-reached
      // statement throw, sequentially. The fixture's members have no comfort or
      // watchlist ids, so getTitlesMap short-circuits everywhere earlier in the
      // route and the trailing hydration is the first execution of this SQL.
      const db = createFakeD1(loadMigration());
      const sessionId = await setup(db);
      const failing = withFailingStatement(db, {
        match: "SELECT tmdb_id, title, year, poster_path, genres, streaming",
      });
      vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(failing), ctx: {} } as never);
      const engineResponse = validResponse([27205, 155, 603]);
      stubAnthropic([modelReply(engineResponse)]);
      const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

      const response = await postMatch(sessionId, "u1");
      logSpy.mockRestore();
      errorSpy.mockRestore();

      expect(injectedFailureCount(failing)).toBe(1);
      expect(response.status).toBe(200);
      const body = await response.json<Record<string, any>>();
      expect(body.round).toBe(1);
      expect(body.response).toEqual(engineResponse);
      expect(body.titles).toEqual({});
      const { results } = await db
        .prepare("SELECT * FROM recommendations WHERE session_id = ?")
        .bind(sessionId)
        .all();
      expect(results).toHaveLength(1);
    });

    it("logs enough to re-run a round it could not persist, and no personal data", async () => {
      const db = createFakeD1(loadMigration());
      const sessionId = await setup(db);
      const failing = withFailingStatement(db, { match: "INSERT INTO recommendations" });
      vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(failing), ctx: {} } as never);
      stubAnthropic([modelReply(validResponse([27205, 155, 603]))]);
      const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

      const response = await postMatch(sessionId, "u1");
      logSpy.mockRestore();
      const errorCalls = errorSpy.mock.calls;
      const errorOutput = errorCalls.map((args) => args.map(String).join(" ")).join("\n");
      const persistLine = errorCalls
        .map(([line]) => line)
        .filter((line): line is string => typeof line === "string" && line.includes("round_persist_failed"))
        .map((line) => JSON.parse(line));
      errorSpy.mockRestore();

      expect(injectedFailureCount(failing)).toBe(1);
      expect(response.status).toBe(500);
      expect(persistLine).toHaveLength(1);
      expect(persistLine[0]).toMatchObject({
        event: "round_persist_failed",
        session_id: sessionId,
        round: 1,
        tmdb_ids: [27205, 155, 603],
        prompt_version: PROMPT_VERSION,
      });
      // Invocation logs are retained, and the response carries member names,
      // per-member taste summaries and the conversational write-up.
      expect(errorOutput).not.toContain("Try **Inception**");
      expect(errorOutput).not.toContain("Sam");
      expect(errorOutput).not.toContain("Alex");
    });
  });

  it("never leaks any member's rough-day flag in the match response", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(db, "u1", "Sam");
    await seedUser(db, "u2", "Alex");
    await seedGroupWithMembers(db, "grp1", ["u1", "u2"]);
    for (const [id, title] of FIVE_TITLES) await seedTitle(db, id, title);
    const { sessionId } = await createMovieSession(db, {
      userId: "u1",
      groupId: "grp1",
      moodVibes: [],
      moodText: "",
      discoverNew: false,
      isQuickMatch: false,
      roughDay: false,
      memberFlags: { u2: { roughDay: true } },
    });
    stubAnthropic([modelReply(validResponse([27205, 155, 603]))]);
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    const response = await postMatch(sessionId, "u1");
    logSpy.mockRestore();

    expect(response.status).toBe(200);
    const serialized = JSON.stringify(await response.json());
    expect(serialized).not.toContain("roughDay");
    expect(serialized).not.toContain("rough_day");
  });

  describe("D1 round trips", () => {
    /**
     * A second round with nothing short-circuiting: both members carry profile
     * title ids, a first round supplies the kept/removed provenance, and the
     * request both keeps and rejects one of that round's picks. Every read on
     * the path therefore does real work. The catalog is far under
     * selectCandidates' 250-row pool, so its referenced-id chunk query — the
     * one read whose count varies with catalog size — never fires.
     */
    async function setupSecondRound(db: D1Database): Promise<string> {
      const sessionId = await setup(db);
      await seedProfile(db, "u1", "[27205]", "[155]");
      await seedProfile(db, "u2", "[603]", "[550]");
      await insertRecommendation(db, {
        sessionId,
        roundNumber: 1,
        aiResponse: validResponse([27205, 155, 603]),
        keptTmdbIds: [],
        removedTmdbIds: [680],
        steeringFeedback: "",
        candidateSnapshot: [27205, 155, 603, 550, 680],
      });
      return sessionId;
    }

    const secondRoundBody = { keptTmdbIds: [27205], removedTmdbIds: [155] };

    it("costs one round trip per read the round genuinely needs", async () => {
      // The reads are cheap and the SQL is microseconds; what a match request
      // spends in production is the number of times it goes to D1 and waits.
      // The synchronous fake cannot show that as wall clock, so the budget is
      // the count itself.
      const base = createFakeD1(loadMigration());
      const { db, roundTrips } = recordStatements(base);
      vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
      const sessionId = await setupSecondRound(base);
      stubAnthropic([modelReply(validResponse([27205, 603, 550]))]);
      const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

      const response = await postMatch(sessionId, "u1", secondRoundBody);
      logSpy.mockRestore();

      expect(response.status).toBe(200);
      // The session lookup and the live-membership probe (which needs the
      // session's group id), the four reads that depend on nothing but the
      // session id, the candidate pool, one title hydration for every name the
      // prompt needs, the per-user and the monthly claim with a prune each, the
      // insert, and the response hydration.
      expect(roundTrips).toHaveLength(11);
      expect(Math.max(...roundTrips.map((trip) => trip.length))).toBe(4);
    });

    it("returns the same round, response and titles it did before the reads were collapsed", async () => {
      const db = createFakeD1(loadMigration());
      vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
      const sessionId = await setupSecondRound(db);
      const engineResponse = validResponse([27205, 603, 550]);
      const create = stubAnthropic([modelReply(engineResponse)]);
      const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

      const response = await postMatch(sessionId, "u1", secondRoundBody);
      logSpy.mockRestore();

      expect(response.status).toBe(200);
      const body = await response.json<Record<string, unknown>>();
      expect(body.round).toBe(2);
      expect(body.response).toEqual(engineResponse);
      expect(Object.keys(body.titles as Record<string, unknown>).sort()).toEqual(["27205", "550", "603"]);

      // Every title name the prompt carries comes from those same hydrations:
      // the members' own lists, the kept pick, and the rejections this round
      // and last round together.
      const params = create.mock.calls[0][0] as {
        system: string;
        messages: Array<{ content: string }>;
      };
      expect(params.system).toContain(
        "KEEP these movies in your recommendations (they liked them): Inception (tmdbId 27205)"
      );
      expect(params.system).toContain(
        "Do NOT recommend any of these movies (already rejected): The Dark Knight (tmdbId 155), Pulp Fiction (tmdbId 680)"
      );
      expect(params.messages[0].content).toContain(
        "Member: Sam\n- Id: m1\n- Comfort movies: Inception\n- Watchlist: The Dark Knight"
      );
      expect(params.messages[0].content).toContain(
        "Member: Alex\n- Id: m2\n- Comfort movies: The Matrix\n- Watchlist: Fight Club"
      );
    });
  });
});
