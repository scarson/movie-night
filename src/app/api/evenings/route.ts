// ABOUTME: GET /api/evenings — the guest evenings the signed-in account has kept, newest first.
// ABOUTME: Holds the films and the shared line about taste, which is all that was ever stored.

import { NextResponse, type NextRequest } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { authenticateRequest } from "@/lib/auth";
import { listKeptEvenings } from "@/lib/guest-evenings";

export async function GET(request: NextRequest) {
  const { env } = await getCloudflareContext();
  const { user, headers } = await authenticateRequest(request, env.DB, env.JWT_SECRET);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers });
  }

  try {
    return NextResponse.json({ evenings: await listKeptEvenings(env.DB, user.userId) }, { headers });
  } catch (err) {
    console.error("GET /api/evenings:", err);
    return NextResponse.json({ error: "Failed to load evenings" }, { status: 500, headers });
  }
}
