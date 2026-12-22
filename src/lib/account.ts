// ABOUTME: Account deletion — removes the user row while anonymizing records shared
// ABOUTME: with other group/session members instead of cascading their deletion.

import { SOLO_GROUP_NAME } from "@/lib/groups";
import { logEvent } from "@/lib/log";
import { RATE_LIMITS } from "@/lib/rate-limit";
import type { MatchingResponse } from "@/types/matching";

/** What a deleted user's name is replaced with everywhere it was persisted. */
export const DELETED_USER_LABEL = "[deleted user]";

/**
 * A name shorter than this is left out of the free-text pass: replacing every
 * standalone "A" would shred the prose it appears in.
 */
const MIN_FREE_TEXT_NAME_LENGTH = 2;

/**
 * Escapes a literal for use inside a RegExp. Deliberately narrower than the
 * common helper: escaping "-" or "/" is a SyntaxError under the "u" flag, so
 * the wider version would throw for a name like "Anne-Marie".
 */
function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Matches `name` as a whole word, so "Al" never touches "Alfredo". */
function wholeWord(name: string, flags: string): RegExp {
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(name)}(?![\\p{L}\\p{N}])`, flags);
}

/**
 * What to look for in one round's text: each full name, then each first name,
 * since the model is given "Alice Calloway" and may well write "Alice". A first
 * name is matched case-sensitively because so many are also ordinary words —
 * "Will" goes, "will" stays.
 */
function namePatterns(names: string[]): RegExp[] {
  const longEnough = (name: string) => name.length >= MIN_FREE_TEXT_NAME_LENGTH;
  // Longest first, so a name that contains another is replaced as one unit.
  const full = [...new Set(names)].filter(longEnough).sort((a, b) => b.length - a.length);
  const first = full
    .map((name) => name.split(/\s+/))
    .filter((words) => words.length > 1)
    .map(([word]) => word)
    .filter(longEnough);
  return [
    ...full.map((name) => wholeWord(name, "giu")),
    ...[...new Set(first)].map((name) => wholeWord(name, "gu")),
  ];
}

/** Applies `replace` to every string in a parsed document except the ids. */
function mapText(value: unknown, replace: (text: string) => string): unknown {
  if (typeof value === "string") return replace(value);
  if (Array.isArray(value)) return value.map((entry) => mapText(entry, replace));
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [
        key,
        key === "userId" ? entry : mapText(entry, replace),
      ])
    );
  }
  return value;
}

/**
 * Removes the user from every persisted round of every session they belong to:
 * their id and name in the tasteMap, and their name in any text the model wrote.
 * Operates on the parsed document, never on the serialized JSON, so it cannot
 * rewrite keys.
 *
 * The row set is bounded by (sessions the user belongs to) x (at most 10 rounds
 * each), so a sequential UPDATE per changed row is enough.
 */
async function scrubNameFromRounds(
  db: D1Database,
  userId: string,
  log: (line: string) => void
): Promise<void> {
  const user = await db
    .prepare("SELECT name FROM users WHERE id = ?")
    .bind(userId)
    .first<{ name: string | null }>();
  if (!user) return;

  const { results } = await db
    .prepare(
      `SELECT r.id, r.session_id, r.ai_response FROM recommendations r
       JOIN session_members sm ON sm.session_id = r.session_id
       WHERE sm.user_id = ?`
    )
    .bind(userId)
    .all<{ id: string; session_id: string; ai_response: string }>();

  const { results: survivors } = await db
    .prepare(
      `SELECT other.session_id, u.name FROM session_members mine
       JOIN session_members other ON other.session_id = mine.session_id AND other.user_id != mine.user_id
       JOIN users u ON u.id = other.user_id
       WHERE mine.user_id = ?`
    )
    .bind(userId)
    .all<{ session_id: string; name: string | null }>();

  for (const row of results) {
    let doc: MatchingResponse;
    try {
      doc = JSON.parse(row.ai_response) as MatchingResponse;
    } catch {
      logEvent("scrub_unparseable_round", { recommendation_id: row.id }, log);
      continue;
    }

    const members = Array.isArray(doc?.tasteMap?.members) ? doc.tasteMap.members : [];
    // users.name is refreshed from Google at every sign-in, so the name this
    // round was written with can differ from the current one.
    const names = [user.name];
    for (const member of members) {
      if (member?.userId !== userId) continue;
      names.push(member.name);
      member.userId = `deleted-${crypto.randomUUID().slice(0, 8)}`;
      member.name = DELETED_USER_LABEL;
    }

    // Replacing a word that is also part of a surviving member's name would
    // scrub THEM out of THEIR own record.
    const survivorNames = survivors
      .filter((survivor) => survivor.session_id === row.session_id)
      .map((survivor) => survivor.name ?? "");
    const patterns = namePatterns(
      names.filter((name) => typeof name === "string").map((name) => name.trim())
    );
    const safePatterns = patterns.filter(
      (pattern) => !survivorNames.some((name) => name.search(pattern) !== -1)
    );
    if (safePatterns.length < patterns.length) {
      logEvent("scrub_name_shared_with_member", { recommendation_id: row.id }, log);
    }

    const scrubbed = JSON.stringify(
      mapText(doc, (text) =>
        safePatterns.reduce((result, pattern) => result.replace(pattern, DELETED_USER_LABEL), text)
      )
    );
    if (scrubbed === row.ai_response) continue;
    await db
      .prepare("UPDATE recommendations SET ai_response = ? WHERE id = ?")
      .bind(scrubbed, row.id)
      .run();
  }
}

export async function deleteAccount(
  db: D1Database,
  userId: string,
  log: (line: string) => void = console.log
): Promise<void> {
  // Before the batch, which anonymizes the session_members join key the scrub
  // needs and deletes the users row the name is read from. It is also the safe
  // failure order: a partial scrub leaves the account undeleted and retryable.
  await scrubNameFromRounds(db, userId, log);

  const scopes = Object.values(RATE_LIMITS).map((rule) => rule.scope);

  await db.batch([
    // Nobody else can read a solo evening, so there is no shared history to
    // keep. Cascades to its sessions and rounds. First, while the membership
    // row that identifies the group still exists.
    db.prepare(
      `DELETE FROM groups WHERE name = ?
         AND id IN (SELECT group_id FROM group_members WHERE user_id = ?)`
    ).bind(SOLO_GROUP_NAME, userId),
    // Typed text has no author column, and it cannot be scrubbed by name.
    // Mood text belongs to whoever started the evening; steering feedback could
    // be anyone's in the session, so all of it goes.
    db.prepare(
      `UPDATE recommendations SET steering_feedback = ''
       WHERE session_id IN (SELECT session_id FROM session_members WHERE user_id = ?)`
    ).bind(userId),
    // Per-row random sentinel: a fixed 'deleted' string would violate
    // UNIQUE(session_id, user_id) once a second member of the same session
    // deletes their account.
    db.prepare(
      "UPDATE session_members SET user_id = 'deleted-' || lower(hex(randomblob(4))) WHERE user_id = ?"
    ).bind(userId),
    db.prepare(
      "UPDATE movie_sessions SET initiated_by_user_id = 'deleted', mood_text = '' WHERE initiated_by_user_id = ?"
    ).bind(userId),
    db.prepare(
      `DELETE FROM rate_limit_log WHERE key = ? AND scope IN (${scopes.map(() => "?").join(", ")})`
    ).bind(userId, ...scopes),
    db.prepare("DELETE FROM users WHERE id = ?").bind(userId),
  ]);
}
