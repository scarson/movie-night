// ABOUTME: Tests for group lifecycle (create/join/leave) and invite-code
// ABOUTME: generation — all exercised against the real-SQL fake D1.

import { describe, it, expect } from "vitest";
import { createFakeD1, loadMigration } from "@/test/fake-d1";
import {
  createGroup,
  joinGroup,
  getGroupsForUser,
  leaveGroup,
  isGroupMember,
  ReservedGroupNameError,
  SOLO_GROUP_NAME,
} from "./groups";

const NOW = "2026-01-01T00:00:00.000Z";
const INVITE_CODE_RE = /^[2-9A-Za-z]{8}$/;

function seedUser(db: D1Database, id: string, name: string, avatarUrl: string | null = null) {
  return db
    .prepare("INSERT INTO users (id, google_id, email, name, avatar_url, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(id, `g-${id}`, `${id}@example.com`, name, avatarUrl, NOW)
    .run();
}

function seedGroup(db: D1Database, id: string, name: string, inviteCode: string) {
  return db
    .prepare("INSERT INTO groups (id, name, invite_code, created_at) VALUES (?, ?, ?, ?)")
    .bind(id, name, inviteCode, NOW)
    .run();
}

function seedGroupMember(db: D1Database, id: string, groupId: string, userId: string) {
  return db
    .prepare("INSERT INTO group_members (id, group_id, user_id, joined_at) VALUES (?, ?, ?, ?)")
    .bind(id, groupId, userId, NOW)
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

describe("createGroup", () => {
  it("creates a group with an 8-char invite code from the safe alphabet, adds the creator as a member, and returns the group", async () => {
    const db = createFakeD1(loadMigration());
    await seedUser(db, "u1", "Sam", "https://example.com/sam.png");

    const group = await createGroup(db, "u1", "Movie Nighters");

    expect(group.name).toBe("Movie Nighters");
    expect(group.inviteCode).toMatch(INVITE_CODE_RE);
    expect(group.members).toHaveLength(1);
    expect(group.members[0]).toEqual({
      userId: "u1",
      name: "Sam",
      avatarUrl: "https://example.com/sam.png",
    });

    const { results: memberRows } = await db
      .prepare("SELECT * FROM group_members WHERE group_id = ?")
      .bind(group.id)
      .all();
    expect(memberRows).toHaveLength(1);
  });

  it("rejects the reserved name \"__solo__\"", async () => {
    const db = createFakeD1(loadMigration());
    await seedUser(db, "u1", "Sam");

    await expect(createGroup(db, "u1", SOLO_GROUP_NAME)).rejects.toThrow(ReservedGroupNameError);

    const { results } = await db.prepare("SELECT * FROM groups").all();
    expect(results).toHaveLength(0);
  });
});

describe("joinGroup", () => {
  it("adds the joining user as a group member", async () => {
    const db = createFakeD1(loadMigration());
    await seedUser(db, "u1", "Sam");
    await seedUser(db, "u2", "Alex");
    await seedGroup(db, "grp1", "Movie Nighters", "ABCD2345");
    await seedGroupMember(db, "gm1", "grp1", "u1");

    const group = await joinGroup(db, "u2", "ABCD2345");

    expect(group).not.toBeNull();
    expect(group!.id).toBe("grp1");
    expect(group!.name).toBe("Movie Nighters");

    const member = await db
      .prepare("SELECT * FROM group_members WHERE group_id = ? AND user_id = ?")
      .bind("grp1", "u2")
      .first();
    expect(member).not.toBeNull();
  });

  it("is idempotent — joining twice returns the group without a duplicate row", async () => {
    const db = createFakeD1(loadMigration());
    await seedUser(db, "u1", "Sam");
    await seedGroup(db, "grp1", "Movie Nighters", "ABCD2345");

    await joinGroup(db, "u1", "ABCD2345");
    const second = await joinGroup(db, "u1", "ABCD2345");

    expect(second).not.toBeNull();
    expect(second!.id).toBe("grp1");

    const { results: memberRows } = await db
      .prepare("SELECT * FROM group_members WHERE group_id = ? AND user_id = ?")
      .bind("grp1", "u1")
      .all();
    expect(memberRows).toHaveLength(1);
  });

  it("leaves an existing member's row as it was, so their place in the group holds", async () => {
    // Members are listed by joined_at: a rewritten row would move the creator to
    // the end of their own group for following their own invite.
    const db = createFakeD1(loadMigration());
    await seedUser(db, "u1", "Sam");
    await seedGroup(db, "grp1", "Movie Nighters", "ABCD2345");
    await seedGroupMember(db, "gm1", "grp1", "u1");

    await joinGroup(db, "u1", "ABCD2345");

    const { results } = await db.prepare("SELECT * FROM group_members").all();
    expect(results).toEqual([{ id: "gm1", group_id: "grp1", user_id: "u1", joined_at: NOW }]);
  });

  it("returns null for an unknown code", async () => {
    const db = createFakeD1(loadMigration());
    await seedUser(db, "u1", "Sam");

    const group = await joinGroup(db, "u1", "ZZZZ9999");

    expect(group).toBeNull();
  });

  it("treats a code belonging to a \"__solo__\" group as unknown", async () => {
    const db = createFakeD1(loadMigration());
    await seedUser(db, "u1", "Sam");
    await seedGroup(db, "solo-grp", SOLO_GROUP_NAME, "SOLO2345");
    await seedGroupMember(db, "gm1", "solo-grp", "u1");

    const group = await joinGroup(db, "u2", "SOLO2345");

    expect(group).toBeNull();
  });
});

describe("getGroupsForUser", () => {
  it("returns the user's groups with member arrays (id, name, avatarUrl)", async () => {
    const db = createFakeD1(loadMigration());
    await seedUser(db, "u1", "Sam", "https://example.com/sam.png");
    await seedUser(db, "u2", "Alex", null);
    await seedGroup(db, "grp1", "Movie Nighters", "ABCD2345");
    await seedGroupMember(db, "gm1", "grp1", "u1");
    await seedGroupMember(db, "gm2", "grp1", "u2");

    const groups = await getGroupsForUser(db, "u1");

    expect(groups).toHaveLength(1);
    expect(groups[0].id).toBe("grp1");
    expect(groups[0].name).toBe("Movie Nighters");
    expect(groups[0].members).toHaveLength(2);
    expect(groups[0].members).toEqual(
      expect.arrayContaining([
        { userId: "u1", name: "Sam", avatarUrl: "https://example.com/sam.png" },
        { userId: "u2", name: "Alex", avatarUrl: null },
      ])
    );
  });

  it("excludes groups named \"__solo__\"", async () => {
    const db = createFakeD1(loadMigration());
    await seedUser(db, "u1", "Sam");
    await seedGroup(db, "grp1", "Movie Nighters", "ABCD2345");
    await seedGroupMember(db, "gm1", "grp1", "u1");
    await seedGroup(db, "solo-grp", SOLO_GROUP_NAME, "SOLO2345");
    await seedGroupMember(db, "gm2", "solo-grp", "u1");

    const groups = await getGroupsForUser(db, "u1");

    expect(groups).toHaveLength(1);
    expect(groups[0].id).toBe("grp1");
  });

  it("returns an empty array for a user with no groups", async () => {
    const db = createFakeD1(loadMigration());
    await seedUser(db, "u1", "Sam");

    const groups = await getGroupsForUser(db, "u1");

    expect(groups).toEqual([]);
  });
});

describe("leaveGroup", () => {
  it("removes only the group_members row, preserving session history", async () => {
    const db = createFakeD1(loadMigration());
    await seedUser(db, "u1", "Sam");
    await seedUser(db, "u2", "Alex");
    await seedGroup(db, "grp1", "Movie Nighters", "ABCD2345");
    await seedGroupMember(db, "gm1", "grp1", "u1");
    await seedGroupMember(db, "gm2", "grp1", "u2");
    await seedMovieSession(db, "sess1", "grp1", "u1");
    await seedSessionMember(db, "sm1", "sess1", "u1");

    await leaveGroup(db, "u1", "grp1");

    const membership = await db
      .prepare("SELECT * FROM group_members WHERE group_id = ? AND user_id = ?")
      .bind("grp1", "u1")
      .first();
    expect(membership).toBeNull();

    // The other member's membership and the shared session history are untouched.
    const otherMembership = await db
      .prepare("SELECT * FROM group_members WHERE group_id = ? AND user_id = ?")
      .bind("grp1", "u2")
      .first();
    expect(otherMembership).not.toBeNull();

    const session = await db.prepare("SELECT * FROM movie_sessions WHERE id = ?").bind("sess1").first();
    expect(session).not.toBeNull();

    const sessionMember = await db
      .prepare("SELECT * FROM session_members WHERE id = ?")
      .bind("sm1")
      .first();
    expect(sessionMember).not.toBeNull();
  });

  it("does not throw when the user is not a member of the group", async () => {
    const db = createFakeD1(loadMigration());
    await seedUser(db, "u1", "Sam");
    await seedGroup(db, "grp1", "Movie Nighters", "ABCD2345");

    await expect(leaveGroup(db, "u1", "grp1")).resolves.toBeUndefined();
  });

  it("refuses to remove a member from their own solo group", async () => {
    // A personal group is not leavable: leaving it strands that group's session
    // history behind a group the user is no longer in, while the next solo
    // session silently creates a fresh one. Not reachable through the UI, which
    // never lists __solo__ groups — but the API accepts any group id.
    const db = createFakeD1(loadMigration());
    await seedUser(db, "u1", "Sam");
    await seedGroup(db, "grp-solo", SOLO_GROUP_NAME, "solo-u1");
    await seedGroupMember(db, "gm1", "grp-solo", "u1");

    await expect(leaveGroup(db, "u1", "grp-solo")).resolves.toBeUndefined();

    const membership = await db
      .prepare("SELECT * FROM group_members WHERE group_id = ? AND user_id = ?")
      .bind("grp-solo", "u1")
      .first();
    expect(membership).not.toBeNull();
  });
});

describe("isGroupMember", () => {
  it("is true for a current member and false for a stranger", async () => {
    const db = createFakeD1(loadMigration());
    await seedUser(db, "u1", "Sam");
    await seedUser(db, "u2", "Mallory");
    await seedGroup(db, "grp1", "Movie Nighters", "ABCD2345");
    await seedGroupMember(db, "gm1", "grp1", "u1");

    await expect(isGroupMember(db, "grp1", "u1")).resolves.toBe(true);
    await expect(isGroupMember(db, "grp1", "u2")).resolves.toBe(false);
  });

  it("is false once the member has left, even though their session history survives", async () => {
    const db = createFakeD1(loadMigration());
    await seedUser(db, "u1", "Sam");
    await seedGroup(db, "grp1", "Movie Nighters", "ABCD2345");
    await seedGroupMember(db, "gm1", "grp1", "u1");
    await seedMovieSession(db, "sess1", "grp1", "u1");
    await seedSessionMember(db, "sm1", "sess1", "u1");

    await leaveGroup(db, "u1", "grp1");

    await expect(isGroupMember(db, "grp1", "u1")).resolves.toBe(false);
  });

  it("is false for an unknown group id", async () => {
    const db = createFakeD1(loadMigration());
    await seedUser(db, "u1", "Sam");

    await expect(isGroupMember(db, "no-such-group", "u1")).resolves.toBe(false);
  });
});
