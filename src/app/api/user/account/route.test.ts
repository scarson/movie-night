// ABOUTME: Tests for DELETE /api/user/account — whose account goes, and that the caller is
// ABOUTME: signed out only when it did. What deletion anonymizes is covered in account.test.ts.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { NextRequest } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import {
  createFakeD1,
  injectedFailureCount,
  loadMigration,
  withFailingStatement,
} from "@/test/fake-d1";
import { createJWT } from "@/lib/auth";
import { DELETE } from "./route";

vi.mock("@opennextjs/cloudflare", () => ({
  getCloudflareContext: vi.fn(),
}));

const JWT_SECRET = "test-jwt-secret-that-is-at-least-32-chars";

async function deleteAs(db: D1Database, userId: string | null): Promise<Response> {
  vi.mocked(getCloudflareContext).mockResolvedValue({
    env: { DB: db, JWT_SECRET },
    ctx: {},
  } as never);
  const headers: Record<string, string> = {};
  if (userId !== null) {
    headers.cookie = `mn-session=${await createJWT({ userId, email: `${userId}@example.com` }, JWT_SECRET)}`;
  }
  return DELETE(new NextRequest("https://app.example/api/user/account", { method: "DELETE", headers }));
}

async function userIds(db: D1Database): Promise<string[]> {
  const { results } = await db.prepare("SELECT id FROM users ORDER BY id").all<{ id: string }>();
  return results.map((row) => row.id);
}

describe("DELETE /api/user/account", () => {
  let db: D1Database;

  beforeEach(async () => {
    db = createFakeD1(loadMigration());
    for (const id of ["u1", "u2"]) {
      await db
        .prepare("INSERT INTO users (id, google_id, email, name, created_at) VALUES (?, ?, ?, ?, ?)")
        .bind(id, `g-${id}`, `${id}@example.com`, `Name ${id}`, "2026-01-01T00:00:00.000Z")
        .run();
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("deletes the caller's account and nobody else's, then signs them out", async () => {
    const response = await deleteAs(db, "u1");

    expect(response.status).toBe(200);
    expect(await userIds(db)).toEqual(["u2"]);
    const cookies = response.headers.getSetCookie();
    expect(cookies.map((line) => line.split(";")[0]).sort()).toEqual(["mn-refresh=", "mn-session="]);
    for (const line of cookies) expect(line).toContain("Max-Age=0");
  });

  it("deletes nothing for someone who is not signed in", async () => {
    expect((await deleteAs(db, null)).status).toBe(401);
    expect(await userIds(db)).toEqual(["u1", "u2"]);
  });

  it("leaves the caller signed in, to try again, when the deletion fails", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = withFailingStatement(db, { match: /DELETE FROM users/ });

    const response = await deleteAs(broken, "u1");

    expect(injectedFailureCount(broken)).toBe(1);
    expect(response.status).toBe(500);
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(await userIds(db)).toEqual(["u1", "u2"]);
    expect(logged.mock.calls).toEqual([["DELETE /api/user/account:", expect.any(Error)]]);
  });
});
