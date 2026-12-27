// ABOUTME: POST /api/evening/keep — moves this phone's finished evening into the signed-in account.
// ABOUTME: The only guest evening route that needs an account, and it is offered after the film.

import type { NextRequest } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { authenticateRequest } from "@/lib/auth";
import { keepEvening, viewEvening } from "@/lib/guest-evenings";
import { cookieKey, guarded, refuse, reply } from "@/lib/guest-request";

export async function POST(request: NextRequest) {
  return guarded("POST /api/evening/keep", async () => {
    const { env } = await getCloudflareContext();
    const { user, headers } = await authenticateRequest(request, env.DB, env.JWT_SECRET);

    const answer = async () => {
      if (!user) return refuse("sign_in");
      const key = cookieKey(request);
      if (key === null || !(await keepEvening(env.DB, key, user.userId))) return refuse("no_evening");
      return reply(await viewEvening(env.DB, key));
    };
    const response = await answer();
    headers.forEach((value, name) => response.headers.append(name, value));
    return response;
  });
}
