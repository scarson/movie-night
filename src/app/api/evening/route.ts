// ABOUTME: /api/evening — POST starts a guest evening, GET says where this phone stands,
// ABOUTME: DELETE leaves. The phone is known by its mn-guest cookie; nobody signs in.

import type { NextRequest } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { leaveEvening, startEvening, viewEvening } from "@/lib/guest-evenings";
import {
  cookieKey,
  eveningsPerHour,
  guarded,
  parseKey,
  refuse,
  reply,
  setGuestCookie,
} from "@/lib/guest-request";
import { readJsonObject } from "@/lib/json-body";
import { logEvent } from "@/lib/log";

export async function POST(request: NextRequest) {
  return guarded("POST /api/evening", async () => {
    const { env } = await getCloudflareContext();
    const { body } = await readJsonObject(request);
    const key = parseKey(body?.key);
    if (key === null) return refuse("bad_request");

    const perHour = eveningsPerHour(env);
    const held = await startEvening(env.DB, { key, currentKey: cookieKey(request), perHour });
    if (held === null) {
      logEvent("guest_evenings_full", { per_hour: perHour }, console.error);
      return refuse("busy");
    }
    const response = reply(await viewEvening(env.DB, held));
    setGuestCookie(request, response, held);
    return response;
  });
}

export async function GET(request: NextRequest) {
  return guarded("GET /api/evening", async () => {
    const key = cookieKey(request);
    if (key === null) return reply({ stage: "none" });
    const { env } = await getCloudflareContext();
    return reply(await viewEvening(env.DB, key));
  });
}

export async function DELETE(request: NextRequest) {
  return guarded("DELETE /api/evening", async () => {
    const key = cookieKey(request);
    if (key !== null) {
      const { env } = await getCloudflareContext();
      await leaveEvening(env.DB, key);
    }
    const response = reply({ stage: "none" });
    setGuestCookie(request, response, null);
    return response;
  });
}
