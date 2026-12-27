// ABOUTME: Tests that every authenticated route passes on the cookies a session rotation sets.
// ABOUTME: A route that loses them leaves the browser with a spent refresh token: signed out.

import { readFileSync, readdirSync } from "node:fs";
import { join, sep } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { createFakeD1, loadMigration } from "@/test/fake-d1";
import { sha256 } from "@/lib/auth";
import { createMovieSession } from "@/lib/movie-sessions";
import * as authMe from "@/app/api/auth/me/route";
import * as eveningKeep from "@/app/api/evening/keep/route";
import * as evenings from "@/app/api/evenings/route";
import * as groups from "@/app/api/groups/route";
import * as group from "@/app/api/groups/[id]/route";
import * as groupLeave from "@/app/api/groups/[id]/leave/route";
import * as groupJoin from "@/app/api/groups/join/route";
import * as movieSessions from "@/app/api/movie-sessions/route";
import * as movieSession from "@/app/api/movie-sessions/[id]/route";
import * as titleSearch from "@/app/api/titles/search/route";
import * as profile from "@/app/api/user/profile/route";

vi.mock("@opennextjs/cloudflare", () => ({ getCloudflareContext: vi.fn() }));

const NOW = "2026-01-01T00:00:00.000Z";
const REFRESH_TOKEN = "live-refresh-token";

let db: D1Database;
let sessionId: string;

beforeEach(async () => {
  db = createFakeD1(loadMigration());
  vi.mocked(getCloudflareContext).mockResolvedValue({
    env: { DB: db, JWT_SECRET: "test-jwt-secret", TMDB_API_TOKEN: "test-tmdb-token" },
    ctx: {},
  } as never);
  await db
    .prepare("INSERT INTO users (id, google_id, email, name, created_at) VALUES ('u1', 'g1', 'u1@example.com', 'Uma', ?)")
    .bind(NOW)
    .run();
  for (const [id, code] of [["grp1", "AAAAAAAA"], ["grp2", "BBBBBBBB"]]) {
    await db
      .prepare("INSERT INTO groups (id, name, invite_code, created_at) VALUES (?, 'Couch', ?, ?)")
      .bind(id, code, NOW)
      .run();
  }
  await db
    .prepare("INSERT INTO group_members (id, group_id, user_id, joined_at) VALUES ('gm1', 'grp1', 'u1', ?)")
    .bind(NOW)
    .run();
  ({ sessionId } = await createMovieSession(db, {
    userId: "u1",
    groupId: "grp1",
    moodVibes: [],
    moodText: "",
    discoverNew: false,
    isQuickMatch: false,
    roughDay: false,
  }));
  await db
    .prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, 'u1', ?, ?)")
    .bind(await sha256(REFRESH_TOKEN), new Date(Date.now() + 86_400_000).toISOString(), NOW)
    .run();
});

/** A request as the browser sends it once the 15-minute access cookie has lapsed. */
function request(method: string, body?: unknown, query = ""): NextRequest {
  return new NextRequest(`https://example.com/api/x${query}`, {
    method,
    headers: { cookie: `mn-refresh=${REFRESH_TOKEN}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

const withId = (id: string) => ({ params: Promise.resolve({ id }) });

interface Case {
  /** The route file under src/app/api, and the handler in it. */
  handler: string;
  status: number;
  call: () => Promise<Response>;
}

const CASES: Case[] = [
  { handler: "auth/me GET", status: 200, call: () => authMe.GET(request("GET")) },
  { handler: "evening/keep POST", status: 404, call: () => eveningKeep.POST(request("POST")) },
  { handler: "evenings GET", status: 200, call: () => evenings.GET(request("GET")) },
  { handler: "groups GET", status: 200, call: () => groups.GET(request("GET")) },
  { handler: "groups POST", status: 200, call: () => groups.POST(request("POST", { name: "Sofa" })) },
  { handler: "groups POST", status: 400, call: () => groups.POST(request("POST", {})) },
  { handler: "groups/[id] GET", status: 200, call: () => group.GET(request("GET"), withId("grp1")) },
  { handler: "groups/[id] GET", status: 404, call: () => group.GET(request("GET"), withId("nope")) },
  { handler: "groups/[id]/leave POST", status: 200, call: () => groupLeave.POST(request("POST"), withId("grp1")) },
  { handler: "groups/join POST", status: 200, call: () => groupJoin.POST(request("POST", { code: "BBBBBBBB" })) },
  { handler: "groups/join POST", status: 404, call: () => groupJoin.POST(request("POST", { code: "WWWWWWWW" })) },
  {
    handler: "movie-sessions POST",
    status: 200,
    call: () => movieSessions.POST(request("POST", { groupId: "grp1", moodVibes: [], moodText: "" })),
  },
  { handler: "movie-sessions POST", status: 400, call: () => movieSessions.POST(request("POST", {})) },
  {
    handler: "movie-sessions POST",
    status: 403,
    call: () => movieSessions.POST(request("POST", { groupId: "grp2", moodVibes: [], moodText: "" })),
  },
  { handler: "movie-sessions/[id] GET", status: 200, call: () => movieSession.GET(request("GET"), withId(sessionId)) },
  { handler: "movie-sessions/[id] GET", status: 404, call: () => movieSession.GET(request("GET"), withId("nope")) },
  { handler: "titles/search GET", status: 200, call: () => titleSearch.GET(request("GET", undefined, "?popular=1")) },
  { handler: "titles/search GET", status: 200, call: () => titleSearch.GET(request("GET", undefined, "?ids=1,2")) },
  { handler: "titles/search GET", status: 200, call: () => titleSearch.GET(request("GET", undefined, "?q=")) },
  { handler: "user/profile GET", status: 200, call: () => profile.GET(request("GET")) },
];

/**
 * Authenticated handlers with no rotated cookies to pass on: two can outlast the
 * rotation grace and do not rotate, and deleting the account clears the cookies.
 */
const NOT_ROTATING = ["movie-sessions/[id]/match POST", "user/account DELETE", "user/profile PUT"];

describe("a session rotated while answering a request", () => {
  it.each(CASES)("reaches the browser from $handler, answering $status", async ({ status, call }) => {
    const response = await call();

    expect(response.status).toBe(status);
    const cookies = response.headers.getSetCookie();
    for (const name of ["mn-session", "mn-refresh"]) {
      const cookie = cookies.find((entry) => entry.startsWith(`${name}=`));
      expect(cookie, `${name} is set`).toBeDefined();
      expect(cookie).not.toMatch(/Max-Age=0|=;/);
    }
    expect(cookies.join()).not.toContain(REFRESH_TOKEN);
  });

  it("is covered here for every route that authenticates", () => {
    const root = join(process.cwd(), "src/app/api");
    const handlers = readdirSync(root, { recursive: true, encoding: "utf8" })
      .map((file) => file.replaceAll(sep, "/"))
      .filter((file) => file.endsWith("route.ts"))
      .flatMap((file) => {
        const source = readFileSync(join(root, file), "utf8");
        if (!source.includes("authenticateRequest(")) return [];
        return [...source.matchAll(/export async function ([A-Z]+)\(/g)].map(
          ([, method]) => `${file.replace("/route.ts", "")} ${method}`
        );
      });

    expect(handlers.sort()).toEqual([...new Set([...CASES.map((c) => c.handler), ...NOT_ROTATING])].sort());
  });
});
