// ABOUTME: Tests for GET /api/auth/me — who it says the caller is, and that a failure of ours
// ABOUTME: is never reported as the 401 the client reads as "signed out".
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { NextRequest } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import {
  createFakeD1,
  injectedFailureCount,
  loadMigration,
  withFailingStatement,
} from "@/test/fake-d1";
import { createJWT, sha256 } from "@/lib/auth";
import { GET } from "./route";

vi.mock("@opennextjs/cloudflare", () => ({
  getCloudflareContext: vi.fn(),
}));

const JWT_SECRET = "test-jwt-secret-that-is-at-least-32-chars";

async function me(db: D1Database, cookie?: string): Promise<Response> {
  vi.mocked(getCloudflareContext).mockResolvedValue({
    env: { DB: db, JWT_SECRET },
    ctx: {},
  } as never);
  return GET(
    new NextRequest("https://app.example/api/auth/me", cookie === undefined ? {} : { headers: { cookie } })
  );
}

async function sessionCookie(userId: string): Promise<string> {
  return `mn-session=${await createJWT({ userId, email: `${userId}@example.com` }, JWT_SECRET)}`;
}

describe("GET /api/auth/me", () => {
  let db: D1Database;

  beforeEach(async () => {
    db = createFakeD1(loadMigration());
    await db
      .prepare(
        "INSERT INTO users (id, google_id, email, name, avatar_url, created_at) VALUES ('u1', 'g1', 'u1@example.com', 'Iris Vale', 'https://img.example/a.png', '2026-01-01T00:00:00.000Z')"
      )
      .run();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("describes the signed-in user", async () => {
    const response = await me(db, await sessionCookie("u1"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      userId: "u1",
      email: "u1@example.com",
      name: "Iris Vale",
      avatarUrl: "https://img.example/a.png",
    });
  });

  it("answers 401 to someone with no session", async () => {
    const response = await me(db);
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Unauthorized" });
  });

  it("answers 401 for a deleted account whose session cookie has not run out yet", async () => {
    const cookie = await sessionCookie("u1");
    await db.prepare("DELETE FROM users WHERE id = 'u1'").run();
    expect((await me(db, cookie)).status).toBe(401);
  });

  it("passes on the cookies of a session it renewed", async () => {
    await db
      .prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, 'u1', ?, ?)")
      .bind(await sha256("refresh"), new Date(Date.now() + 86_400_000).toISOString(), "2026-01-01T00:00:00.000Z")
      .run();

    const response = await me(db, "mn-refresh=refresh");

    expect(response.status).toBe(200);
    expect(response.headers.getSetCookie().map((line) => line.split("=")[0]).sort()).toEqual([
      "mn-refresh",
      "mn-session",
    ]);
  });

  it("answers 500, not 401, when the lookup itself fails", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = withFailingStatement(db, { match: /SELECT name, avatar_url FROM users/ });

    const response = await me(broken, await sessionCookie("u1"));

    expect(response.status).toBe(500);
    expect(injectedFailureCount(broken)).toBe(1);
    expect(logged.mock.calls).toEqual([["GET /api/auth/me:", expect.any(Error)]]);
  });
});
