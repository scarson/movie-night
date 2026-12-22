// ABOUTME: POST /api/auth/logout — destroys the user's session and clears auth cookies.
// ABOUTME: Clears the cookies in every case; answers 500 when the stored session may have survived.

import { NextRequest, NextResponse } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { sha256, clearAuthCookies } from "@/lib/auth";
import { logEvent } from "@/lib/log";

/** Deletes the stored session `refreshToken` belongs to, if there is one. */
async function endSession(db: D1Database, refreshToken: string): Promise<void> {
  const tokenHash = await sha256(refreshToken);
  const session = await db
    .prepare("SELECT user_id FROM sessions WHERE token_hash = ?")
    .bind(tokenHash)
    .first<{ user_id: string }>();
  if (!session) return;

  // Rotation leaves the token it spent authenticating for a grace window, so
  // deleting only the presented one would let the credential the user just
  // revoked keep working for the rest of that window. Both deletes share one
  // batch — a transaction — so a partial failure cannot report a clean logout
  // while leaving a graced token behind.
  //
  // Scoped to spent rows of this user: they are unusable outside their grace
  // window, so removing them cannot disturb a session another device is
  // actively holding, which deleting every row for the user would.
  //
  // Known edge, accepted: another device that just lost a rotation race and
  // is inside its own grace window gets a 401 on its next request and
  // re-authenticates. An explicit logout should invalidate aggressively.
  await db.batch([
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(tokenHash),
    db
      .prepare("DELETE FROM sessions WHERE user_id = ? AND rotated_at IS NOT NULL")
      .bind(session.user_id),
  ]);
}

export async function POST(request: NextRequest) {
  const { env } = await getCloudflareContext();
  const isSecure = request.url.startsWith("https://");
  const headers = new Headers();
  let response: NextResponse = NextResponse.json({ ok: true });

  const refreshToken = request.cookies.get("mn-refresh")?.value;
  if (refreshToken) {
    try {
      await endSession(env.DB, refreshToken);
    } catch (err) {
      logEvent(
        "logout_failed",
        { message: err instanceof Error ? err.message : String(err) },
        console.error
      );
      // Dropping the cookies signs this browser out, but the stored session may
      // still be live, so the caller must not be told the logout was clean.
      response = NextResponse.json(
        { error: "Failed to end the session", kind: "session_not_ended" },
        { status: 500 }
      );
    }
  }

  clearAuthCookies(headers, isSecure);

  headers.forEach((value, key) => response.headers.append(key, value));
  return response;
}
