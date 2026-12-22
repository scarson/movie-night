// ABOUTME: OAuth callback route that exchanges Google's auth code for tokens and creates a session.
// ABOUTME: Upserts user (including avatar) in D1, creates session with refresh token, and redirects to returnTo.

import { getCloudflareContext } from "@opennextjs/cloudflare";
import { NextRequest, NextResponse } from "next/server";
import { Google, UnexpectedErrorResponseBodyError, UnexpectedResponseError } from "arctic";
import {
  sha256,
  createJWT,
  decodeJwt,
  enforceSessionLimit,
  validateReturnTo,
  REFRESH_EXPIRY_DAYS,
} from "@/lib/auth";
import type { LandingNoticeCode } from "@/lib/landing-notice";
import { logEvent, type LogFields } from "@/lib/log";

/** An OAuth error code as RFC 6749 spells them; anything else in the parameter is free text. */
const OAUTH_ERROR_CODE = /^[a-z_]{1,40}$/;

/** What is safe to log about a thrown error: its message, and Google's HTTP status if it had one. */
function errorDetail(err: unknown): LogFields {
  const answered =
    err instanceof UnexpectedResponseError || err instanceof UnexpectedErrorResponseBodyError;
  return {
    message: err instanceof Error ? err.message : String(err),
    status: answered ? err.status : undefined,
  };
}

export async function GET(request: NextRequest) {
  const { env } = await getCloudflareContext();
  const db = env.DB as D1Database;

  // request.cookies has already percent-decoded these. Decoding the state again would
  // let an encoded quote in returnTo close its JSON string and add a second "state" key.
  const stateCookie = request.cookies.get("mn-oauth-state")?.value;
  const codeVerifier = request.cookies.get("mn-oauth-verifier")?.value;

  // Parse returnTo from state cookie (used for the cancel and failure redirects)
  let returnTo = "/";
  if (stateCookie) {
    try {
      const parsed = JSON.parse(stateCookie);
      returnTo = validateReturnTo(parsed.returnTo);
    } catch {
      // If cookie is malformed, fall back to /
    }
  }

  // The landing page is the only one that explains a failed sign-in: most others
  // send a signed-out visitor there and would drop the code on the way. returnTo
  // goes along so that signing in again still leads to, say, an invite.
  // `detail` must never carry an email, a name, a token or the OAuth code.
  const failTo = (code: LandingNoticeCode, detail: LogFields = {}): NextResponse => {
    logEvent("auth_failed", { stage: code, ...detail }, console.error);
    const landing = new URL(`/?error=${code}`, request.url);
    if (returnTo !== "/") landing.searchParams.set("returnTo", returnTo);
    return NextResponse.redirect(landing);
  };

  const error = request.nextUrl.searchParams.get("error");
  if (error && error !== "access_denied") {
    return failTo("provider_error", {
      google_error: OAUTH_ERROR_CODE.test(error) ? error : "unrecognised",
    });
  }

  // User cancelled at Google's consent screen
  if (error) {
    const redirectUrl = new URL(returnTo, request.url);
    const response = NextResponse.redirect(redirectUrl);
    const isSecure = request.url.startsWith("https://");
    const baseCookieOpts = {
      httpOnly: true,
      sameSite: "lax" as const,
      path: "/",
      secure: isSecure,
    };
    response.cookies.set("mn-oauth-state", "", { ...baseCookieOpts, maxAge: 0 });
    response.cookies.set("mn-oauth-verifier", "", { ...baseCookieOpts, maxAge: 0 });
    return response;
  }

  // Missing OAuth cookies
  if (!stateCookie || !codeVerifier) {
    return failTo("missing_cookies");
  }

  // Validate state matches
  let expectedState: string;
  try {
    const parsed = JSON.parse(stateCookie);
    expectedState = parsed.state;
    returnTo = validateReturnTo(parsed.returnTo);
  } catch {
    return failTo("state_parse");
  }

  const stateParam = request.nextUrl.searchParams.get("state");
  if (stateParam !== expectedState) {
    return failTo("state_mismatch");
  }

  // Exchange auth code for tokens
  const code = request.nextUrl.searchParams.get("code");
  if (!code) {
    return failTo("missing_code");
  }
  const redirectUri = `${request.nextUrl.origin}/api/auth/google/callback`;
  const google = new Google(
    env.GOOGLE_CLIENT_ID,
    env.GOOGLE_CLIENT_SECRET,
    redirectUri
  );

  let tokens;
  try {
    tokens = await google.validateAuthorizationCode(code, codeVerifier);
  } catch (exchangeErr) {
    return failTo("code_exchange", errorDetail(exchangeErr));
  }

  // Decode ID token to get user info
  let googleId: string;
  let email: string;
  let name: string;
  let avatarUrl: string | null;
  try {
    const claims = decodeJwt(tokens.idToken());
    if (typeof claims.sub !== "string" || typeof claims.email !== "string") {
      return failTo("missing_claims");
    }
    googleId = claims.sub;
    email = claims.email;
    name = (claims.name as string) || "";
    avatarUrl = typeof claims.picture === "string" ? claims.picture : null;
  } catch (tokenErr) {
    return failTo("token_decode", errorDetail(tokenErr));
  }

  try {
    // Upsert user
    const userId = crypto.randomUUID();
    const now = new Date().toISOString();
    await db
      .prepare(
        "INSERT INTO users (id, google_id, email, name, avatar_url, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) " +
          "ON CONFLICT(google_id) DO UPDATE SET email = excluded.email, name = excluded.name, avatar_url = excluded.avatar_url, updated_at = excluded.updated_at"
      )
      .bind(userId, googleId, email, name, avatarUrl, now, now)
      .run();

    // Get the actual user ID (may differ from generated UUID if user already existed)
    const userRow = await db
      .prepare("SELECT id FROM users WHERE google_id = ?")
      .bind(googleId)
      .first<{ id: string }>();

    if (!userRow) {
      return failTo("user_not_found");
    }

    const actualUserId = userRow.id;

    // Create session with hashed refresh token
    const refreshToken = crypto.randomUUID();
    const tokenHash = await sha256(refreshToken);
    const expiresAt = new Date(
      Date.now() + REFRESH_EXPIRY_DAYS * 24 * 60 * 60 * 1000
    ).toISOString();

    await db
      .prepare(
        "INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)"
      )
      .bind(tokenHash, actualUserId, expiresAt, now)
      .run();

    await enforceSessionLimit(db, actualUserId);

    // Sign JWT
    const jwt = await createJWT({ userId: actualUserId, email }, env.JWT_SECRET);

    // Build redirect URL
    const redirectUrl = new URL(returnTo, request.url);
    redirectUrl.searchParams.set("justSignedIn", "true");

    // Set auth cookies and clear OAuth cookies via response.cookies.set() —
    // raw headers.append("Set-Cookie") is silently stripped by OpenNext on
    // Cloudflare Workers redirect responses.
    const isSecure = request.url.startsWith("https://");
    const response = NextResponse.redirect(redirectUrl);
    const baseCookieOpts = {
      httpOnly: true,
      sameSite: "lax" as const,
      path: "/",
      secure: isSecure,
    };
    response.cookies.set("mn-session", jwt, { ...baseCookieOpts, maxAge: 900 });
    response.cookies.set("mn-refresh", refreshToken, {
      ...baseCookieOpts,
      maxAge: REFRESH_EXPIRY_DAYS * 24 * 60 * 60,
    });
    response.cookies.set("mn-oauth-state", "", { ...baseCookieOpts, maxAge: 0 });
    response.cookies.set("mn-oauth-verifier", "", { ...baseCookieOpts, maxAge: 0 });

    return response;
  } catch (err) {
    return failTo("db_error", errorDetail(err));
  }
}
