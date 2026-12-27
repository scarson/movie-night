// ABOUTME: Tests for the origin the card's preview image is addressed from — which Host headers
// ABOUTME: are believed, and that a hostile one falls back to the published address.
import { describe, it, expect } from "vitest";
import { PUBLISHED_ORIGIN, requestOrigin } from "@/app/card/origin";

const originFor = (headers: Record<string, string>) => requestOrigin(new Headers(headers)).origin;

describe("requestOrigin", () => {
  it("uses the host the request came to, over HTTPS", () => {
    expect(originFor({ host: "preview.example.com" })).toBe("https://preview.example.com");
  });

  it("keeps plain HTTP and the port for a phone on a home network", () => {
    expect(originFor({ host: "192.168.1.20:3000", "x-forwarded-proto": "http" })).toBe(
      "http://192.168.1.20:3000"
    );
  });

  it("takes the first protocol when proxies have listed several", () => {
    expect(originFor({ host: "example.com", "x-forwarded-proto": "http,https" })).toBe("http://example.com");
  });

  it("reads any other protocol as HTTPS", () => {
    expect(originFor({ host: "example.com", "x-forwarded-proto": "javascript" })).toBe("https://example.com");
  });

  it.each([
    ["markup", 'example.com"><script>alert(1)</script>'],
    ["a path", "example.com/evil"],
    ["credentials", "good.example@evil.example"],
    ["a query", "example.com?x=1"],
    ["a space", "example.com evil.example"],
    ["a port that is not a number", "example.com:80a"],
    ["a port out of range", "example.com:99999"],
    ["nothing", ""],
  ])("falls back to the published address when the host holds %s", (_what, host) => {
    expect(originFor({ host })).toBe(PUBLISHED_ORIGIN);
  });

  it("falls back to the published address when there is no host", () => {
    expect(originFor({})).toBe(PUBLISHED_ORIGIN);
  });

  it("does not believe a forwarded host, which any client can send", () => {
    expect(originFor({ host: "example.com", "x-forwarded-host": "evil.example" })).toBe("https://example.com");
  });
});
