// ABOUTME: POST /api/evening/answers — stores this phone's four answers, once.
// ABOUTME: The second phone to answer also chooses the film; the reply is this phone's own view.

import type { NextRequest } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { submitAnswers } from "@/lib/guest-evenings";
import { cookieKey, guarded, parseAnswers, refuse, reply } from "@/lib/guest-request";
import { readJsonObject } from "@/lib/json-body";

export async function POST(request: NextRequest) {
  return guarded("POST /api/evening/answers", async () => {
    const { body } = await readJsonObject(request);
    const answers = parseAnswers(body?.answers);
    if (answers === null) return refuse("bad_request");
    const key = cookieKey(request);
    if (key === null) return reply({ stage: "none" });

    const { env } = await getCloudflareContext();
    return reply(await submitAnswers(env.DB, key, answers));
  });
}
