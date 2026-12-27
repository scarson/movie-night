// ABOUTME: Per-address brake on the guest evening API, called by worker.ts before Next or D1 run.
// ABOUTME: Counts live in Cloudflare's rate limiting binding, so no address becomes a database row.

import type { EveningRefusal } from "@/types/evening";

/** The slice of the binding this needs. */
interface AddressLimit {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

/**
 * The numbers are in wrangler.jsonc, because the binding is configured there.
 * Each is per address per minute, counted separately in each Cloudflare location
 * and only approximately, so none of them bounds the total: GUEST_EVENINGS_PER_HOUR
 * does that.
 */
export interface GuestLimits {
  GUEST_START_LIMIT: AddressLimit;
  GUEST_JOIN_LIMIT: AddressLimit;
  GUEST_READ_LIMIT: AddressLimit;
}

function limitFor(method: string, path: string, env: GuestLimits): AddressLimit | null {
  if (path !== "/api/evening" && !path.startsWith("/api/evening/")) return null;
  if (method === "POST" && path === "/api/evening") return env.GUEST_START_LIMIT;
  if (method === "POST" && path === "/api/evening/join") return env.GUEST_JOIN_LIMIT;
  return env.GUEST_READ_LIMIT;
}

/**
 * An IPv6 household is handed a whole /64 and can use any address in it, so only
 * the first four groups count. IPv4 addresses are used as they are.
 */
function addressKey(address: string | null): string {
  if (address === null) return "unknown";
  if (!address.includes(":")) return address;
  const [head] = address.toLowerCase().split("::");
  const groups = head === "" ? [] : head.split(":");
  return Array.from({ length: 4 }, (_, i) => groups[i] ?? "0").join(":");
}

/** A 429 when this address has asked too often, or null to let the request through. */
export async function refuseGuestTraffic(request: Request, env: GuestLimits): Promise<Response | null> {
  const path = new URL(request.url).pathname.replace(/\/+$/, "");
  const limit = limitFor(request.method, path, env);
  if (limit === null) return null;

  const { success } = await limit.limit({ key: addressKey(request.headers.get("cf-connecting-ip")) });
  if (success) return null;
  return Response.json({ refusal: "slow_down" satisfies EveningRefusal }, {
    status: 429,
    headers: { "Cache-Control": "no-store" },
  });
}
