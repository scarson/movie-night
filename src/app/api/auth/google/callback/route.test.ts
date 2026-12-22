// ABOUTME: Tests for the OAuth callback — where each outcome redirects, what it stores, and
// ABOUTME: what it logs. Real fake D1 and real start route; only Google's endpoint is stubbed.

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { NextRequest } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { createFakeD1, loadMigration } from "@/test/fake-d1";
import { GET as startSignIn } from "../route";
import { GET as finishSignIn } from "./route";

vi.mock("@opennextjs/cloudflare", () => ({
  getCloudflareContext: vi.fn(),
}));

const ORIGIN = "https://app.example";
const JWT_SECRET = "test-jwt-secret-that-is-at-least-32-chars";

function useDb(db: D1Database): void {
  const env: CloudflareEnv = {
    DB: db,
    GOOGLE_CLIENT_ID: "test-client-id",
    GOOGLE_CLIENT_SECRET: "test-client-secret",
    JWT_SECRET,
    ANTHROPIC_API_KEY: "test-anthropic-key",
    TMDB_API_TOKEN: "test-tmdb-token",
  };
  vi.mocked(getCloudflareContext).mockResolvedValue({ env, ctx: {} } as never);
}

/** Runs the real start route and returns what a browser would carry to Google and back. */
async function begin(returnToQuery: string): Promise<{ cookie: string; state: string }> {
  const response = await startSignIn(
    new NextRequest(`${ORIGIN}/api/auth/google?returnTo=${returnToQuery}`)
  );
  const cookie = response.headers
    .getSetCookie()
    .map((line) => line.split(";")[0])
    .join("; ");
  const state = new URL(response.headers.get("location")!).searchParams.get("state")!;
  return { cookie, state };
}

function callback(query: Record<string, string>, cookie?: string) {
  const url = new URL("/api/auth/google/callback", ORIGIN);
  for (const [name, value] of Object.entries(query)) url.searchParams.set(name, value);
  return finishSignIn(new NextRequest(url, cookie === undefined ? {} : { headers: { cookie } }));
}

function locationOf(response: Response): URL {
  return new URL(response.headers.get("location")!);
}

const CLAIMS = { sub: "google-1", email: "iris@example.com", name: "Iris Vale", picture: "https://img.example/a.png" };

function idToken(claims: Record<string, unknown>): string {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${part({ alg: "RS256" })}.${part(claims)}.signature`;
}

/** Google's token endpoint, the one network boundary this route crosses. */
function stubGoogle(body: Record<string, unknown>, status = 200) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }))
  );
}

function stubGoogleSignIn(claims: Record<string, unknown> = CLAIMS) {
  stubGoogle({ access_token: "access", token_type: "Bearer", expires_in: 3600, id_token: idToken(claims) });
}

describe("GET /api/auth/google/callback", () => {
  let db: D1Database;

  beforeEach(() => {
    vi.clearAllMocks();
    db = createFakeD1(loadMigration());
    useDb(db);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe("where a finished sign-in lands", () => {
    it.each(["%2F%09%2Fevil.example%2Fx", "%2F%0A%2Fevil.example", "%2F%0D%2Fevil.example", "%2F.%2F%2Fevil.example"])(
      "stays on this origin for returnTo=%s, cancelled or completed",
      async (returnTo) => {
        stubGoogleSignIn();
        const { cookie, state } = await begin(returnTo);

        const cancelled = await callback({ error: "access_denied" }, cookie);
        expect(locationOf(cancelled).origin).toBe(ORIGIN);

        const completed = await callback({ state, code: "auth-code" }, cookie);
        expect(locationOf(completed).origin).toBe(ORIGIN);
        expect(locationOf(completed).searchParams.get("justSignedIn")).toBe("true");
      }
    );
  });

  describe("the state cookie", () => {
    it("ignores a state smuggled in through an encoded returnTo", async () => {
      // Decoded once this is a path holding %22 sequences. Decoded twice it closes
      // the JSON string and appends a second "state" key, which wins.
      const { cookie } = await begin("/%2522%252C%2522state%2522%253A%2522KNOWN");
      stubGoogleSignIn();

      const response = await callback({ state: "KNOWN", code: "auth-code" }, cookie);

      expect(locationOf(response).searchParams.get("error")).toBe("state_mismatch");
      expect(response.headers.getSetCookie().join()).not.toContain("mn-refresh=");
      expect((await db.prepare("SELECT token_hash FROM sessions").all()).results).toEqual([]);
    });

    it("brings a returnTo holding encoded characters back unchanged", async () => {
      stubGoogleSignIn();
      const returnTo = "/quick?group=a%20b%26c&note=%22100%25%22";
      const { cookie, state } = await begin(encodeURIComponent(returnTo));

      const location = locationOf(await callback({ state, code: "auth-code" }, cookie));

      expect(location.pathname).toBe("/quick");
      expect(location.searchParams.get("group")).toBe("a b&c");
      expect(location.searchParams.get("note")).toBe('"100%"');
    });
  });
});
