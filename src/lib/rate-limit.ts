// ABOUTME: Rate limiting over the rate_limit_log table. A rule is a (scope, max,
// ABOUTME: window) triple counted per key; RATE_LIMITS is the whole app's ledger.

import { sqliteIsoNow } from "@/lib/db";

export interface RateLimitRule {
  /** rate_limit_log.scope — one bucket per rule, so windows never interfere. */
  readonly scope: string;
  /** Hits allowed within the window before the rule refuses. */
  readonly max: number;
  /** SQLite datetime modifier giving the window's start, e.g. "-10 minutes". */
  readonly window: string;
}

/**
 * Every rate limit in the app, in one place, because "what bounds this route?"
 * is a question that has to be answerable without reading every handler.
 * See docs/security/abuse-surface.md for the per-route exposure these bound.
 */
export const RATE_LIMITS = {
  /**
   * Invite-code enumeration. Codes are 8 characters from a 54-symbol alphabet,
   * so guessing is hopeless at any rate; this exists so a script cannot turn
   * the join endpoint into a free oracle. A real person types a code they were
   * given, gets it wrong once or twice, and stops.
   */
  groupJoin: { scope: "group_join", max: 10, window: "-10 minutes" },

  /**
   * The app's only route that spends money: one round is up to four Sonnet
   * calls (2 attempts x maxRetries 1), roughly $0.04 typical and $0.16 worst
   * case. MAX_ROUNDS_PER_SESSION caps a session at 10 rounds, but sessions are
   * free to create, so that ceiling bounds nothing on its own.
   *
   * 30/day is two full 10-round evenings plus half again for error retries —
   * beyond any real evening's use. It caps one account at ~$1.20/day typical
   * and ~$4.80 worst case, and means draining the 2000-call global monthly
   * budget takes a single actor 67 days instead of one afternoon.
   */
  match: { scope: "match", max: 30, window: "-24 hours" },

  /**
   * A profile save enriches every referenced tmdb id we don't hold yet: up to
   * MAX_UNKNOWN_IDS_PER_PUT (50) sequential TMDB detail fetches and 50 D1
   * writes, measured at ~4.2s even when every fetch fails instantly.
   *
   * Saving is an explicit button press, so 20 per 10 minutes is one save every
   * 30 seconds sustained — far above any editing rhythm. It holds the novel-id
   * enrichment rate for one account under 100 TMDB fetches a minute; repeat
   * saves of the same titles cost nothing, because enrichment is a cache fill.
   */
  profileSave: { scope: "profile_save", max: 20, window: "-10 minutes" },

  /**
   * Only the TMDB half of title search is metered. A search reaches TMDB unless
   * the catalog has at least three hits including the exact title, so most
   * pauses while typing one count.
   *
   * The picker debounces at 250ms and a person spends ~5 debounced requests
   * per title they look up, so 120 per 10 minutes covers ~24 titles. Someone
   * filling in a long profile can reach that, and then sees catalog matches
   * only. A script sitting on the debounce floor
   * (4 req/s) crosses it in 30 seconds. At ten users all at the ceiling the
   * app draws 2 TMDB requests a second, well inside TMDB's ~50/s guidance.
   */
  titleSearch: { scope: "title_search", max: 120, window: "-10 minutes" },
} as const satisfies Record<string, RateLimitRule>;

/**
 * The whole app's allowance of matching rounds for the calendar month (UTC).
 * Counted here, when a round is asked for, rather than from stored
 * recommendations: a round that comes back unusable is billed and stores
 * nothing. `max` is a parameter because MONTHLY_MATCH_LIMIT sets it; 0 refuses
 * every round.
 */
export function monthlyMatchLimit(max: number): RateLimitRule {
  return { scope: "match_month", max, window: "start of month" };
}

/**
 * Takes one of the key's `rule.max` slots in the window, or returns false when
 * none is left. The count and the insert are one statement, so requests that
 * arrive together cannot all read the same count and all be let through.
 */
export async function claimRateLimitSlot(
  db: D1Database,
  rule: RateLimitRule,
  key: string
): Promise<boolean> {
  const { meta } = await db
    .prepare(
      // rule.window is a module constant, never request data.
      `INSERT INTO rate_limit_log (scope, key, at)
       SELECT ?, ?, ?
       WHERE (SELECT COUNT(*) FROM rate_limit_log
              WHERE scope = ? AND key = ? AND at >= ${sqliteIsoNow(rule.window)}) < ?`
    )
    .bind(rule.scope, key, new Date().toISOString(), rule.scope, key, rule.max)
    .run();
  if (meta.changes !== 1) return false;

  // Housekeeping only, and deliberately NOT batched with the insert above: D1's
  // batch() is a transaction, so a failed prune would take the claim with it.
  // Scoped to (scope, key) so it uses idx_rate_limit_scope_key and so rules with
  // different windows never delete each other's rows. Rows older than the
  // window are already invisible to the count; this discards the only
  // record of abuse outside the window, which nothing reads today.
  try {
    await db
      .prepare(
        `DELETE FROM rate_limit_log
         WHERE scope = ? AND key = ? AND at < ${sqliteIsoNow(rule.window)}`
      )
      .bind(rule.scope, key)
      .run();
  } catch {
    // A failed prune must never fail a claim that already landed.
  }
  return true;
}

/** Gives back the key's latest slot, for a claim whose work was then refused. */
export async function releaseRateLimitSlot(
  db: D1Database,
  rule: RateLimitRule,
  key: string
): Promise<void> {
  await db
    .prepare(
      `DELETE FROM rate_limit_log
       WHERE id = (SELECT MAX(id) FROM rate_limit_log WHERE scope = ? AND key = ?)`
    )
    .bind(rule.scope, key)
    .run();
}
