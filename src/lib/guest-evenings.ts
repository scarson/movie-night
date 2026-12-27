// ABOUTME: The life of a guest evening in D1 — start, join, answer, the shared reveal, keep, expire.
// ABOUTME: A phone is known only by a random key it holds; the database stores that key's hash.

import { customAlphabet } from "nanoid";
import { sha256 } from "@/lib/auth";
import { pickEvening } from "@/lib/film-picker";
import type { EveningAnswers, EveningResult, EveningView, KeptEvening } from "@/types/evening";

/** No vowels, so no words, and nothing that is misread aloud or on a small screen. */
const CODE_ALPHABET = "23456789BCDFGHJKMNPQRSTVWXZ";
const CODE_LENGTH = 6;
const CODE_SHAPE = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`);
const generateCode = customAlphabet(CODE_ALPHABET, CODE_LENGTH);

export const CODE_LIFETIME_MS = 10 * 60 * 1000;
/**
 * How long after its code runs out a phone still waits. A join that arrived in time
 * may not be stored yet, and a phone told the code ran out stops asking.
 */
export const JOIN_LANDING_MS = 5000;
export const EVENING_LIFETIME_MS = 24 * 60 * 60 * 1000;

/**
 * How far ahead of the pick both phones show it. Longer than the gap between two
 * polls plus a slow round trip, so each phone holds the film before either shows it.
 */
export const REVEAL_LEAD_MS = 1500;

/** Kept evenings shown at once; far past what a couple reaches in a year. */
const KEPT_LIST_LIMIT = 100;

/** Tries at finding an unused code. One collision is already about one in a million. */
const CODE_ATTEMPTS = 3;

/** Turns two people's answers into one outcome. The seam a better matcher replaces. */
export type EveningPicker = (first: EveningAnswers, second: EveningAnswers) => EveningResult;

const iso = (ms: number) => new Date(ms).toISOString();

/**
 * Starts an evening and returns the key that holds the phone's seat, or null when
 * the hour's allowance is used up. A phone whose evening is still waiting for
 * someone gets that one back. Repeating a call with the same key changes nothing.
 */
export async function startEvening(
  db: D1Database,
  { key, currentKey, perHour }: { key: string; currentKey: string | null; perHour: number }
): Promise<string | null> {
  if (currentKey !== null) {
    const current = await viewEvening(db, currentKey);
    if (current.stage === "inviting" && current.codeExpiresInMs > 0) return currentKey;
  }

  const keyHash = await sha256(key);
  for (let attempt = 1; ; attempt++) {
    const now = Date.now();
    const id = crypto.randomUUID();
    const hour = iso(now).slice(0, 13);
    try {
      // The allowance is checked inside the insert, and the two writes after it
      // follow from the row it made. One transaction, so a burst cannot all read
      // the same count, and a refused start writes nothing at all.
      await db.batch([
        db
          .prepare(
            `INSERT INTO guest_evenings (id, code, code_expires_at, created_at, expires_at)
             SELECT ?, ?, ?, ?, ?
             WHERE NOT EXISTS (SELECT 1 FROM guest_seats WHERE key_hash = ?)
               AND COALESCE((SELECT started FROM guest_usage WHERE hour = ?), 0) < ?`
          )
          .bind(
            id,
            generateCode(),
            iso(now + CODE_LIFETIME_MS),
            iso(now),
            iso(now + EVENING_LIFETIME_MS),
            keyHash,
            hour,
            perHour
          ),
        db
          .prepare(
            "INSERT INTO guest_seats (evening_id, seat, key_hash) SELECT id, 1, ? FROM guest_evenings WHERE id = ?"
          )
          .bind(keyHash, id),
        db
          .prepare(
            `INSERT INTO guest_usage (hour, started) SELECT ?, 1 FROM guest_evenings WHERE id = ?
             ON CONFLICT(hour) DO UPDATE SET started = started + 1`
          )
          .bind(hour, id),
      ]);
      break;
    } catch (err) {
      if (attempt === CODE_ATTEMPTS || !String(err).includes("guest_evenings.code")) throw err;
    }
  }

  const seated = await db
    .prepare("SELECT 1 FROM guest_seats WHERE key_hash = ?")
    .bind(keyHash)
    .first();
  if (seated === null) return null;
  if (currentKey !== null && currentKey !== key) await leaveEvening(db, currentKey);
  return key;
}

/**
 * Takes the second seat and returns the key that holds it, or null when the code
 * is wrong, timed out, abandoned or full: callers cannot tell which. A phone
 * already in that evening gets its own seat back.
 */
export async function joinEvening(
  db: D1Database,
  { code: typed, key, currentKey }: { code: string; key: string; currentKey: string | null }
): Promise<string | null> {
  const code = typed.replace(/\s+/g, "").toUpperCase();
  if (!CODE_SHAPE.test(code)) return null;

  const keyHash = await sha256(key);
  const currentHash = currentKey === null ? null : await sha256(currentKey);
  const now = iso(Date.now());

  // The primary key refuses a second holder of seat 2, whoever arrives with it.
  const [, seats] = await db.batch<{ key_hash: string }>([
    db
      .prepare(
        `INSERT OR IGNORE INTO guest_seats (evening_id, seat, key_hash)
         SELECT e.id, 2, ? FROM guest_evenings e
         WHERE e.code = ? AND e.code_expires_at > ? AND e.ended_at IS NULL
           AND NOT EXISTS (SELECT 1 FROM guest_seats s WHERE s.evening_id = e.id AND s.key_hash = ?)`
      )
      .bind(keyHash, code, now, currentHash ?? keyHash),
    db
      .prepare(
        `SELECT s.key_hash FROM guest_seats s JOIN guest_evenings e ON e.id = s.evening_id
         WHERE e.code = ? AND e.expires_at > ? AND e.ended_at IS NULL AND s.key_hash IN (?, ?)`
      )
      .bind(code, now, keyHash, currentHash ?? keyHash),
  ]);

  const held = seats.results.map((row) => row.key_hash);
  if (currentHash !== null && held.includes(currentHash)) return currentKey;
  if (!held.includes(keyHash)) return null;
  if (currentKey !== null) await leaveEvening(db, currentKey);
  return key;
}

interface ViewRow {
  id: string;
  code: string;
  code_expires_at: string;
  ended_at: string | null;
  result: string | null;
  reveal_at: string | null;
  answered_at: string | null;
  user_id: string | null;
  their_seat: number | null;
  their_answered_at: string | null;
}

/** What this phone may know. Reads one row per seat and never the answers themselves. */
export async function viewEvening(
  db: D1Database,
  key: string,
  pick: EveningPicker = pickEvening
): Promise<EveningView> {
  const row = await readView(db, key);
  // Both have answered and there is no film: the request that should have stored
  // it failed partway. Whoever asks next finishes the job.
  if (row !== null && row.ended_at === null && row.result === null && row.answered_at && row.their_answered_at) {
    await choose(db, row.id, pick);
    return toView(await readView(db, key));
  }
  return toView(row);
}

async function readView(db: D1Database, key: string): Promise<ViewRow | null> {
  return db
    .prepare(
      `SELECT e.id, e.code, e.code_expires_at, e.ended_at, e.result, e.reveal_at,
              me.answered_at, me.user_id, them.seat AS their_seat, them.answered_at AS their_answered_at
       FROM guest_seats me
       JOIN guest_evenings e ON e.id = me.evening_id
       LEFT JOIN guest_seats them ON them.evening_id = e.id AND them.seat = 3 - me.seat
       WHERE me.key_hash = ? AND e.expires_at > ?`
    )
    .bind(await sha256(key), iso(Date.now()))
    .first<ViewRow>();
}

function toView(row: ViewRow | null): EveningView {
  if (row === null) return { stage: "none" };
  const { id } = row;
  // Read after the query: a Worker's clock only moves when it waits for something.
  const now = Date.now();
  if (row.result !== null && row.reveal_at !== null) {
    return {
      stage: "revealed",
      id,
      revealInMs: Math.max(0, Date.parse(row.reveal_at) - now),
      result: JSON.parse(row.result) as EveningResult,
      kept: row.user_id !== null,
    };
  }
  if (row.ended_at !== null) return { stage: "ended", id, because: "left" };
  if (row.their_seat === null) {
    const codeExpiresInMs = Date.parse(row.code_expires_at) - now;
    if (codeExpiresInMs <= -JOIN_LANDING_MS) return { stage: "ended", id, because: "code_expired" };
    return { stage: "inviting", id, code: row.code, codeExpiresInMs: Math.max(0, codeExpiresInMs) };
  }
  return {
    stage: "answering",
    id,
    youAnswered: row.answered_at !== null,
    theyAnswered: row.their_answered_at !== null,
  };
}

/**
 * Stores this phone's answers, once: a repeat keeps the first set. Whichever
 * phone finishes second chooses the film. Returns where the phone now stands.
 */
export async function submitAnswers(
  db: D1Database,
  key: string,
  answers: EveningAnswers,
  pick: EveningPicker = pickEvening
): Promise<EveningView> {
  await db
    .prepare(
      `UPDATE guest_seats SET answers = ?, answered_at = ?
       WHERE key_hash = ? AND answered_at IS NULL
         AND EXISTS (SELECT 1 FROM guest_evenings e
                     WHERE e.id = guest_seats.evening_id AND e.ended_at IS NULL AND e.expires_at > ?)
         AND EXISTS (SELECT 1 FROM guest_seats them
                     WHERE them.evening_id = guest_seats.evening_id AND them.seat = 3 - guest_seats.seat)`
    )
    .bind(JSON.stringify(answers), iso(Date.now()), await sha256(key), iso(Date.now()))
    .run();
  return viewEvening(db, key, pick);
}

/**
 * Chooses the film and erases the answers in one transaction. Two callers may
 * both choose; only the first is stored, and both phones read what was stored.
 */
async function choose(db: D1Database, eveningId: string, pick: EveningPicker): Promise<void> {
  const { results } = await db
    .prepare("SELECT answers FROM guest_seats WHERE evening_id = ? AND answers IS NOT NULL ORDER BY seat")
    .bind(eveningId)
    .all<{ answers: string }>();
  if (results.length < 2) return; // another request has just chosen
  const [first, second] = results.map((row) => JSON.parse(row.answers) as EveningAnswers);

  await db.batch([
    db
      .prepare(
        "UPDATE guest_evenings SET result = ?, reveal_at = ? WHERE id = ? AND result IS NULL AND ended_at IS NULL"
      )
      .bind(JSON.stringify(pick(first, second)), iso(Date.now() + REVEAL_LEAD_MS), eveningId),
    db.prepare("UPDATE guest_seats SET answers = NULL WHERE evening_id = ?").bind(eveningId),
  ]);
}

/** Ends an evening that has no film yet, so the other phone is not left waiting. */
export async function leaveEvening(db: D1Database, key: string): Promise<void> {
  const keyHash = await sha256(key);
  await db.batch([
    db
      .prepare(
        `UPDATE guest_evenings SET ended_at = ?
         WHERE id = (SELECT evening_id FROM guest_seats WHERE key_hash = ?)
           AND result IS NULL AND ended_at IS NULL`
      )
      .bind(iso(Date.now()), keyHash),
    db
      .prepare(
        `UPDATE guest_seats SET answers = NULL
         WHERE answers IS NOT NULL AND evening_id = (SELECT e.id FROM guest_evenings e JOIN guest_seats s ON s.evening_id = e.id
                             WHERE s.key_hash = ? AND e.ended_at IS NOT NULL)`
      )
      .bind(keyHash),
  ]);
}

/**
 * Records that a signed-in person kept the evening this phone was in. False when
 * there is no film to keep, the account is gone, or someone else kept this seat.
 */
export async function keepEvening(db: D1Database, key: string, userId: string): Promise<boolean> {
  const keyHash = await sha256(key);
  const [, mine] = await db.batch([
    db
      .prepare(
        `UPDATE guest_seats SET user_id = ?
         WHERE key_hash = ? AND user_id IS NULL
           AND EXISTS (SELECT 1 FROM users WHERE id = ?)
           AND EXISTS (SELECT 1 FROM guest_evenings e
                       WHERE e.id = guest_seats.evening_id AND e.result IS NOT NULL AND e.expires_at > ?)`
      )
      .bind(userId, keyHash, userId, iso(Date.now())),
    db.prepare("SELECT 1 FROM guest_seats WHERE key_hash = ? AND user_id = ?").bind(keyHash, userId),
  ]);
  return mine.results.length === 1;
}

/** The evenings an account has kept, newest first. */
export async function listKeptEvenings(db: D1Database, userId: string): Promise<KeptEvening[]> {
  const { results } = await db
    .prepare(
      `SELECT DISTINCT e.id, e.reveal_at, e.result
       FROM guest_seats s JOIN guest_evenings e ON e.id = s.evening_id
       WHERE s.user_id = ? AND e.result IS NOT NULL
       ORDER BY e.reveal_at DESC LIMIT ?`
    )
    .bind(userId, KEPT_LIST_LIMIT)
    .all<{ id: string; reveal_at: string; result: string }>();
  return results.map((row) => ({
    id: row.id,
    at: row.reveal_at,
    result: JSON.parse(row.result) as EveningResult,
  }));
}

/** Deletes expired evenings nobody kept, and hourly counts nothing reads. Returns how many evenings went. */
export async function sweepExpiredEvenings(db: D1Database): Promise<number> {
  const now = Date.now();
  // RETURNING, because the change count also includes the seats that go with them.
  const [evenings] = await db.batch([
    db
      .prepare(
        `DELETE FROM guest_evenings WHERE expires_at <= ?
         AND NOT EXISTS (SELECT 1 FROM guest_seats s
                         WHERE s.evening_id = guest_evenings.id AND s.user_id IS NOT NULL)
         RETURNING id`
      )
      .bind(iso(now)),
    db.prepare("DELETE FROM guest_usage WHERE hour < ?").bind(iso(now - EVENING_LIFETIME_MS).slice(0, 13)),
  ]);
  return evenings.results.length;
}
