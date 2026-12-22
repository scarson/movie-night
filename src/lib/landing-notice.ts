// ABOUTME: The fixed messages the landing page can show for an `?error=` code — a sign-in
// ABOUTME: that failed, or a sign-out that did not fully finish. The code is never echoed.

const TIMED_OUT = "Sign-in didn't finish. It may have timed out, or cookies may be blocked — try again.";
const GOOGLE_FAILED = "Google sign-in didn't go through. Try again in a moment.";
const OUR_SIDE = "We couldn't sign you in just now. Try again in a moment.";

const NOTICES = {
  missing_cookies: TIMED_OUT,
  state_parse: TIMED_OUT,
  state_mismatch: TIMED_OUT,
  provider_error: GOOGLE_FAILED,
  missing_code: GOOGLE_FAILED,
  code_exchange: GOOGLE_FAILED,
  token_decode: GOOGLE_FAILED,
  missing_claims: GOOGLE_FAILED,
  user_not_found: OUR_SIDE,
  db_error: OUR_SIDE,
  session_not_ended:
    "You're signed out in this browser, but we couldn't close the session on our side. It will expire on its own.",
} as const;

export type LandingNoticeCode = keyof typeof NOTICES;

/** A Map for the reason on ERROR_FRAMING: the code comes from the address bar. */
const NOTICE_BY_CODE = new Map<string, string>(Object.entries(NOTICES));

/** The message for a code, or null for one the app never issues. */
export function landingNotice(code: string | null): string | null {
  return NOTICE_BY_CODE.get(code ?? "") ?? null;
}
