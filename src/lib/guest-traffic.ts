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

/**
 * Browsers say which site a call comes from, and pages cannot change it. Without this
 * another site could have its visitors use up the hour's evenings from their own
 * addresses. Over plain HTTP, and outside a browser, the header is missing.
 */
function fromAnotherSite(request: Request): boolean {
  const from = request.headers.get("sec-fetch-site");
  return from !== null && from !== "same-origin" && from !== "none";
}

function refusal(reason: EveningRefusal, status: number): Response {
  return Response.json({ refusal: reason }, { status, headers: { "Cache-Control": "no-store" } });
}

/** A refusal when another site made the call or this address asks too often; null lets it through. */
export async function refuseGuestTraffic(request: Request, env: GuestLimits): Promise<Response | null> {
  const path = new URL(request.url).pathname.replace(/\/+$/, "");
  const limit = limitFor(request.method, path, env);
  if (limit === null) return null;
  if (fromAnotherSite(request)) return refusal("bad_request", 403);

  const { success } = await limit.limit({ key: addressKey(request.headers.get("cf-connecting-ip")) });
  return success ? null : refusal("slow_down", 429);
}
