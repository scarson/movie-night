// ABOUTME: Tests for the OAuth start route — what it asks Google for, and what it leaves in
// ABOUTME: the browser to check the answer against.
import { createHash } from "node:crypto";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { NextRequest } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { GET } from "./route";

vi.mock("@opennextjs/cloudflare", () => ({
  getCloudflareContext: vi.fn(),
}));

async function start(url: string) {
  const response = await GET(new NextRequest(url));
  const lines = response.headers.getSetCookie();
  const cookie = (name: string) => {
    const line = lines.find((l) => l.startsWith(`${name}=`))!;
    return { value: decodeURIComponent(line.slice(name.length + 1).split(";")[0]), line };
  };
  return {
    status: response.status,
    location: new URL(response.headers.get("location")!),
    state: cookie("mn-oauth-state"),
    verifier: cookie("mn-oauth-verifier"),
  };
}

describe("GET /api/auth/google", () => {
  beforeEach(() => {
    vi.mocked(getCloudflareContext).mockResolvedValue({
      env: { GOOGLE_CLIENT_ID: "test-client-id", GOOGLE_CLIENT_SECRET: "test-client-secret" },
      ctx: {},
    } as never);
  });

  it("asks Google for identity only, and to come back to the origin the visitor is on", async () => {
    const { status, location } = await start("https://app.example/api/auth/google?returnTo=/quick");

    expect(status).toBe(307);
    expect(location.origin).toBe("https://accounts.google.com");
    expect(location.searchParams.get("client_id")).toBe("test-client-id");
    expect(location.searchParams.get("redirect_uri")).toBe(
      "https://app.example/api/auth/google/callback"
    );
    expect(location.searchParams.get("scope")!.split(" ").sort()).toEqual(["email", "openid", "profile"]);
    expect(location.href).not.toContain("test-client-secret");
  });

  it("keeps in the browser what it will check the answer against", async () => {
    const { location, state, verifier } = await start("https://app.example/api/auth/google?returnTo=/quick");

    expect(JSON.parse(state.value)).toEqual({
      state: location.searchParams.get("state"),
      returnTo: "/quick",
    });
    expect(location.searchParams.get("code_challenge_method")).toBe("S256");
    expect(location.searchParams.get("code_challenge")).toBe(
      createHash("sha256").update(verifier.value).digest("base64url")
    );
    expect(location.href).not.toContain(verifier.value);
  });

  it("uses a different state and verifier for every attempt", async () => {
    const first = await start("https://app.example/api/auth/google");
    const second = await start("https://app.example/api/auth/google");
    expect(second.location.searchParams.get("state")).not.toBe(first.location.searchParams.get("state"));
    expect(second.verifier.value).not.toBe(first.verifier.value);
  });

  it("hides both cookies from scripts, and marks them Secure only over HTTPS", async () => {
    const live = await start("https://app.example/api/auth/google");
    const local = await start("http://localhost:3000/api/auth/google");
    for (const name of ["state", "verifier"] as const) {
      // Lax, not Strict: Google's redirect back is a cross-site navigation.
      expect(live[name].line).toMatch(/; Max-Age=600; Secure; HttpOnly; SameSite=lax$/);
      expect(local[name].line).toMatch(/; Max-Age=600; HttpOnly; SameSite=lax$/);
    }
  });
});
