// ABOUTME: Tests for the OAuth callback — where each outcome redirects, what it stores, and
// ABOUTME: what it logs. Real fake D1 and real start route; only Google's endpoint is stubbed.

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { NextRequest } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import {
  createFakeD1,
  injectedFailureCount,
  loadMigration,
  withFailingStatement,
} from "@/test/fake-d1";
import { landingNotice } from "@/lib/landing-notice";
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

  describe("a sign-in that fails", () => {
    let logged: string[];

    beforeEach(() => {
      logged = [];
      vi.spyOn(console, "error").mockImplementation((line: string) => void logged.push(line));
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    /**
     * Every failure lands signed out on the landing page, which is what explains
     * it, and leaves one line naming the stage. `detail` is that line's whole
     * remaining content, so a field carrying anything personal fails here.
     */
    function expectFailure(
      response: Response,
      code: string,
      detail: Record<string, unknown> = {}
    ): void {
      const location = locationOf(response);
      expect(location.origin + location.pathname).toBe(`${ORIGIN}/`);
      expect(location.searchParams.get("error")).toBe(code);
      expect([...location.searchParams.keys()].filter((key) => key !== "returnTo")).toEqual(["error"]);
      expect(landingNotice(code)).not.toBeNull();
      expect(response.headers.getSetCookie().join()).not.toContain("mn-refresh=");
      expect(logged.map((line) => JSON.parse(line))).toEqual([
        { event: "auth_failed", stage: code, ...detail },
      ]);
    }

    it("without the cookies the start route set", async () => {
      expectFailure(await callback({ state: "s", code: "c" }), "missing_cookies");
    });

    it("with a state cookie that is not JSON", async () => {
      const cookie = "mn-oauth-state=garbage; mn-oauth-verifier=v";
      expectFailure(await callback({ state: "s", code: "c" }, cookie), "state_parse");
    });

    it("with a state that does not match", async () => {
      const { cookie } = await begin("/tonight");
      expectFailure(await callback({ state: "other", code: "c" }, cookie), "state_mismatch");
    });

    it("without forgetting the invite they arrived with", async () => {
      const { cookie, state } = await begin("/groups/join/AB23CDEF");
      const location = locationOf(await callback({ state }, cookie));
      expect(location.pathname).toBe("/");
      expect(location.searchParams.get("returnTo")).toBe("/groups/join/AB23CDEF");
    });

    it("without a code", async () => {
      const { cookie, state } = await begin("/tonight");
      expectFailure(await callback({ state }, cookie), "missing_code");
    });

    it("when Google reports an error that is not a cancellation", async () => {
      const { cookie, state } = await begin("/tonight");
      expectFailure(await callback({ state, error: "temporarily_unavailable" }, cookie), "provider_error", {
        google_error: "temporarily_unavailable",
      });
    });

    it("without copying free text from the address bar into the log", async () => {
      const response = await callback({ error: "iris@example.com sent me" });
      expectFailure(response, "provider_error", { google_error: "unrecognised" });
    });

    it("when Google refuses the code", async () => {
      stubGoogle({ error: "invalid_grant" }, 400);
      const { cookie, state } = await begin("/tonight");
      expectFailure(await callback({ state, code: "c" }, cookie), "code_exchange", {
        message: "OAuth request error: invalid_grant",
      });
    });

    it("when Google's token endpoint is down", async () => {
      stubGoogle({}, 503);
      const { cookie, state } = await begin("/tonight");
      expectFailure(await callback({ state, code: "c" }, cookie), "code_exchange", {
        message: "Unexpected error response",
        status: 503,
      });
    });

    it("when the id token cannot be decoded", async () => {
      stubGoogle({ access_token: "access", token_type: "Bearer", id_token: "not-a-jwt" });
      const { cookie, state } = await begin("/tonight");
      expectFailure(await callback({ state, code: "c" }, cookie), "token_decode", { message: "Invalid JWT" });
    });

    it("when the id token carries no email", async () => {
      stubGoogleSignIn({ sub: "google-1" });
      const { cookie, state } = await begin("/tonight");
      expectFailure(await callback({ state, code: "c" }, cookie), "missing_claims");
    });

    it("when the user cannot be stored", async () => {
      const failing = withFailingStatement(db, { match: "INSERT INTO users" });
      useDb(failing);
      stubGoogleSignIn();
      const { cookie, state } = await begin("/tonight");
      expectFailure(await callback({ state, code: "c" }, cookie), "db_error", {
        message: "D1_ERROR: injected failure",
      });
      expect(injectedFailureCount(failing)).toBe(1);
    });

    it("when the stored user cannot be read back", async () => {
      // The upsert always leaves a row, so only a seam can produce its absence.
      const vanishing = new Proxy(db, {
        get(target, key) {
          if (key !== "prepare") return Reflect.get(target, key);
          return (sql: string) =>
            target.prepare(sql.startsWith("SELECT id FROM users") ? `${sql} AND 0` : sql);
        },
      });
      useDb(vanishing);
      stubGoogleSignIn();
      const { cookie, state } = await begin("/tonight");
      expectFailure(await callback({ state, code: "c" }, cookie), "user_not_found");
    });
  });

  it("treats a cancellation as a change of mind: back where they were, no error", async () => {
    const { cookie } = await begin("/groups/join/AB23CDEF");
    const response = await callback({ error: "access_denied" }, cookie);
    expect(locationOf(response).href).toBe(`${ORIGIN}/groups/join/AB23CDEF`);
    const cleared = response.headers.getSetCookie();
    expect(cleared.map((line) => line.split("=")[0]).sort()).toEqual(["mn-oauth-state", "mn-oauth-verifier"]);
    for (const line of cleared) expect(line).toContain("Max-Age=0");
  });
});
