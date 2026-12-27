// ABOUTME: Tests for the per-address brake on guest traffic — which limit each request meets,
// ABOUTME: how addresses become keys, and that a refusal costs no database or page work.
import { describe, expect, it, vi } from "vitest";
import { refuseGuestTraffic } from "@/lib/guest-traffic";

/** A limiter that allows `max` calls per key, like the real binding within one window. */
function limiter(max: number) {
  const seen = new Map<string, number>();
  return {
    keys: seen,
    limit: vi.fn(async ({ key }: { key: string }) => {
      const used = seen.get(key) ?? 0;
      if (used >= max) return { success: false };
      seen.set(key, used + 1);
      return { success: true };
    }),
  };
}

function limits() {
  return {
    GUEST_START_LIMIT: limiter(1),
    GUEST_JOIN_LIMIT: limiter(2),
    GUEST_READ_LIMIT: limiter(3),
  };
}

const request = (method: string, path: string, address: string | null = "203.0.113.7") =>
  new Request(`https://example.com${path}`, {
    method,
    headers: address === null ? {} : { "cf-connecting-ip": address },
  });

describe("refuseGuestTraffic", () => {
  it.each([
    ["POST", "/api/evening", "GUEST_START_LIMIT"],
    ["POST", "/api/evening/", "GUEST_START_LIMIT"],
    ["POST", "/api/evening/join", "GUEST_JOIN_LIMIT"],
    ["GET", "/api/evening", "GUEST_READ_LIMIT"],
    ["DELETE", "/api/evening", "GUEST_READ_LIMIT"],
    ["POST", "/api/evening/answers", "GUEST_READ_LIMIT"],
    ["POST", "/api/evening/keep", "GUEST_READ_LIMIT"],
  ] as const)("counts %s %s against %s", async (method, path, expected) => {
    const env = limits();
    expect(await refuseGuestTraffic(request(method, path), env)).toBeNull();
    for (const [name, limit] of Object.entries(env)) {
      expect(limit.limit).toHaveBeenCalledTimes(name === expected ? 1 : 0);
    }
  });

  it.each(["/", "/evening", "/join", "/api/evenings", "/api/auth/me", "/api/evening-x"])(
    "leaves %s alone",
    async (path) => {
      const env = limits();
      expect(await refuseGuestTraffic(request("POST", path), env)).toBeNull();
      for (const limit of Object.values(env)) expect(limit.limit).not.toHaveBeenCalled();
    }
  );

  it.each(["cross-site", "same-site"])("refuses a call a %s page made its visitor send, uncounted", async (from) => {
    const env = limits();
    const call = request("POST", "/api/evening");
    call.headers.set("sec-fetch-site", from);
    const response = await refuseGuestTraffic(call, env);
    expect(response?.status).toBe(403);
    expect(await response?.json()).toEqual({ refusal: "bad_request" });
    for (const limit of Object.values(env)) expect(limit.limit).not.toHaveBeenCalled();
  });

  it("lets the app's own pages through", async () => {
    const call = request("POST", "/api/evening");
    call.headers.set("sec-fetch-site", "same-origin");
    expect(await refuseGuestTraffic(call, limits())).toBeNull();
  });

  it("answers 429 in the shape the screens read, and never caches it", async () => {
    const env = limits();
    await refuseGuestTraffic(request("POST", "/api/evening"), env);
    const refused = await refuseGuestTraffic(request("POST", "/api/evening"), env);
    expect(refused?.status).toBe(429);
    expect(await refused?.json()).toEqual({ refusal: "slow_down" });
    expect(refused?.headers.get("cache-control")).toBe("no-store");
  });

  it("counts one IPv6 household as one address", async () => {
    const env = limits();
    await refuseGuestTraffic(request("POST", "/api/evening", "2001:db8:1:2:aaaa::1"), env);
    const second = await refuseGuestTraffic(request("POST", "/api/evening", "2001:DB8:1:2::9"), env);
    expect(second?.status).toBe(429);
    const elsewhere = await refuseGuestTraffic(request("POST", "/api/evening", "2001:db8:1:3::1"), env);
    expect(elsewhere).toBeNull();
  });

  it("puts requests with no address in one shared bucket", async () => {
    const env = limits();
    await refuseGuestTraffic(request("POST", "/api/evening", null), env);
    expect((await refuseGuestTraffic(request("POST", "/api/evening", null), env))?.status).toBe(429);
  });
});
