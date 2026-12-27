// ABOUTME: POST /api/evening/join — takes the second seat with a code from the other phone.
// ABOUTME: Wrong, timed-out and full codes get one identical refusal.

import type { NextRequest } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { joinEvening, viewEvening } from "@/lib/guest-evenings";
import { cookieKey, guarded, parseKey, refuse, reply, setGuestCookie } from "@/lib/guest-request";
import { readJsonObject } from "@/lib/json-body";

export async function POST(request: NextRequest) {
  return guarded("POST /api/evening/join", async () => {
    const { env } = await getCloudflareContext();
    const { body } = await readJsonObject(request);
    const key = parseKey(body?.key);
    if (key === null || typeof body?.code !== "string") return refuse("bad_request");

    const held = await joinEvening(env.DB, { code: body.code, key, currentKey: cookieKey(request) });
    if (held === null) return refuse("code_not_open");
    const response = reply(await viewEvening(env.DB, held));
    setGuestCookie(request, response, held);
    return response;
  });
}
