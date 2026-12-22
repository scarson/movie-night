// ABOUTME: Tests for the local fixture rows: they must fit the real migrated schema, be re-runnable
// ABOUTME: over a used database, and leave everything the fixture does not own alone.
import { beforeEach, describe, expect, it } from "vitest";
import { createFakeD1, loadMigration } from "../src/test/fake-d1";
import { getGroupsForUser } from "../src/lib/groups";
import { fixtureStatements, FIXTURE_USERS } from "./local-fixture-lib";

const NOW = new Date("2026-12-22T20:00:00.000Z");

describe("fixtureStatements", () => {
  let db: D1Database;
  const apply = async () => {
    for (const statement of fixtureStatements(NOW)) await db.prepare(statement).run();
  };
  const count = async (table: string) =>
    (await db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>())!.n;

  beforeEach(() => {
    db = createFakeD1(loadMigration());
  });

  it("puts two people in the group, and leaves the newcomer with neither group nor profile", async () => {
    await apply();
    const [group] = await getGroupsForUser(db, "fixture-alex");
    expect(group.members.map((m) => m.userId)).toEqual(["fixture-alex", "fixture-jordan"]);
    expect(await getGroupsForUser(db, "fixture-new")).toEqual([]);
    expect(await db.prepare("SELECT 1 FROM profiles WHERE user_id = 'fixture-new'").first()).toBeNull();
  });

  it("can be re-applied over a database someone has been clicking around in", async () => {
    await apply();
    await db.batch([
      db.prepare(
        "INSERT INTO movie_sessions (id, group_id, initiated_by_user_id, created_at) VALUES ('s', 'fixture-group', 'fixture-alex', '2026-12-22T21:00:00.000Z')"
      ),
      db.prepare("INSERT INTO session_members (id, session_id, user_id) VALUES ('sm', 's', 'fixture-alex')"),
    ]);
    await apply();
    expect(await count("users")).toBe(FIXTURE_USERS.length);
    expect(await count("movie_sessions")).toBe(0);
    expect(await count("session_members")).toBe(0);
  });

  it("does not touch an account it did not create", async () => {
    await db
      .prepare(
        "INSERT INTO users (id, google_id, email, name, created_at) VALUES ('mine', 'g', 'me@example.test', 'Me', '2026-12-01T00:00:00.000Z')"
      )
      .run();
    await apply();
    expect(await db.prepare("SELECT name FROM users WHERE id = 'mine'").first()).toEqual({ name: "Me" });
  });
});
