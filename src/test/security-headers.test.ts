// ABOUTME: Tests for the response headers next.config.ts sets on every route — who may frame
// ABOUTME: the app, content sniffing, what a referrer reveals, and HTTPS pinning.
import { describe, it, expect } from "vitest";
import nextConfig from "../../next.config";

async function headersForEveryRoute(): Promise<Map<string, string>> {
  const rules = (await nextConfig.headers?.()) ?? [];
  const everywhere = rules.filter((rule) => rule.source === "/(.*)" && !rule.has && !rule.missing);
  return new Map(everywhere.flatMap((rule) => rule.headers).map(({ key, value }) => [key, value]));
}

describe("security headers", () => {
  it("refuses to be framed, so no page can lay an invisible Join or Delete under a click", async () => {
    expect((await headersForEveryRoute()).get("Content-Security-Policy")).toBe("frame-ancestors 'none'");
  });

  it("turns content sniffing off", async () => {
    expect((await headersForEveryRoute()).get("X-Content-Type-Options")).toBe("nosniff");
  });

  it("sends other sites no referrer, since an invite code is part of the URL", async () => {
    expect((await headersForEveryRoute()).get("Referrer-Policy")).toBe("same-origin");
  });

  it("pins HTTPS for a year, for this host only", async () => {
    expect((await headersForEveryRoute()).get("Strict-Transport-Security")).toBe("max-age=31536000");
  });
});
