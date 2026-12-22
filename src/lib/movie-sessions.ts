// ABOUTME: Movie-session lifecycle — solo-group-on-demand, session creation with member-flag
// ABOUTME: authorization, round counting, removed-id accumulation, and member-scoped serialization.

import { SOLO_GROUP_NAME } from "@/lib/groups";
import { parseJsonColumn, chunk, D1_IN_CHUNK_SIZE } from "@/lib/db";
import { MATCHING_MODEL, PROMPT_VERSION } from "@/lib/matching";
import type { StreamingInfo } from "@/lib/tmdb";
import type { MatchingResponse } from "@/types/matching";

/** Thrown when the caller (or a memberFlags key) isn't a member of the target group. Routes map it to 403. */
export class NotGroupMemberError extends Error {
  constructor() {
    super("Not a member of this group");
    this.name = "NotGroupMemberError";
  }
}

/**
 * Returns the user's personal "__solo__" group id, creating it on first use.
 * Inserts directly (createGroup rejects the reserved name by design). The
 * identity is derived from the user, so two callers that both get past the
 * fast-path SELECT claim the same row rather than each creating one. The
 * invite code can never match the 8-char join format, so a solo group is
 * unjoinable at the format check already — and joinGroup excludes the reserved
 * name regardless of code.
 */
export async function createSoloGroup(db: D1Database, userId: string): Promise<string> {
  // Fast path: an existing solo group — including one created while ids were
  // still random — wins outright, and keeps the steady state at one query.
  const existing = await db
    .prepare(
      `SELECT g.id FROM groups g
       JOIN group_members gm ON gm.group_id = g.id
       WHERE gm.user_id = ? AND g.name = ?`
    )
    .bind(userId, SOLO_GROUP_NAME)
    .first<{ id: string }>();
  if (existing) return existing.id;

  const groupId = `solo-${userId}`;
  const inviteCode = `solo-${userId}`;
  const now = new Date().toISOString();

  // Three separate statements, deliberately not a batch. D1 enforces foreign
  // keys and group_members.group_id references groups(id), so batching would
  // put the second caller inside a transaction that rolls back on the exact
  // double-tap this exists to absorb. Sequenced, the group row is guaranteed
  // present before the membership insert.

  // Idempotent on the groups PK and on UNIQUE(invite_code).
  await db
    .prepare("INSERT OR IGNORE INTO groups (id, name, invite_code, created_at) VALUES (?, ?, ?, ?)")
    .bind(groupId, SOLO_GROUP_NAME, inviteCode, now)
    .run();

  // The authoritative id, whether this call inserted it or another did. A null
  // here must be loud rather than an FK violation one statement later.
  const row = await db
    .prepare("SELECT id FROM groups WHERE invite_code = ?")
    .bind(inviteCode)
    .first<{ id: string }>();
  if (!row) throw new Error("solo group insert did not land");

  // Idempotent on UNIQUE(group_id, user_id).
  await db
    .prepare("INSERT OR IGNORE INTO group_members (id, group_id, user_id, joined_at) VALUES (?, ?, ?, ?)")
    .bind(crypto.randomUUID(), row.id, userId, now)
    .run();

  return row.id;
}

export interface CreateMovieSessionArgs {
  userId: string;
  groupId: string | null;
  moodVibes: string[];
  moodText: string;
  discoverNew: boolean;
  isQuickMatch: boolean;
  roughDay: boolean;
  memberFlags?: Record<string, { roughDay: boolean }>;
}

/**
 * Creates a movie session plus a session_members row for every group member.
 * The caller's membership is verified unconditionally; every memberFlags key
 * must also be a member. The caller's rough-day flag comes from memberFlags
 * when present (it wins) or the top-level roughDay otherwise; other members'
 * flags come from memberFlags or default to off.
 */
export async function createMovieSession(
  db: D1Database,
  args: CreateMovieSessionArgs
): Promise<{ sessionId: string }> {
  const groupId = args.groupId ?? (await createSoloGroup(db, args.userId));

  const { results: memberRows } = await db
    .prepare("SELECT user_id FROM group_members WHERE group_id = ?")
    .bind(groupId)
    .all<{ user_id: string }>();
  const memberIds = memberRows.map((row) => row.user_id);

  if (!memberIds.includes(args.userId)) throw new NotGroupMemberError();
  const flags = args.memberFlags ?? {};
  for (const flaggedId of Object.keys(flags)) {
    if (!memberIds.includes(flaggedId)) throw new NotGroupMemberError();
  }

  const sessionId = crypto.randomUUID();
  const now = new Date().toISOString();
  const statements = [
    db
      .prepare(
        `INSERT INTO movie_sessions (id, group_id, initiated_by_user_id, mood_vibes, mood_text, discover_new, is_quick_match, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        sessionId,
        groupId,
        args.userId,
        JSON.stringify(args.moodVibes),
        args.moodText,
        args.discoverNew ? 1 : 0,
        args.isQuickMatch ? 1 : 0,
        now
      ),
    ...memberIds.map((memberId) => {
      const roughDay =
        flags[memberId]?.roughDay ?? (memberId === args.userId ? args.roughDay : false);
      return db
        .prepare("INSERT INTO session_members (id, session_id, user_id, rough_day) VALUES (?, ?, ?, ?)")
        .bind(crypto.randomUUID(), sessionId, memberId, roughDay ? 1 : 0);
    }),
  ];
  await db.batch(statements);

  return { sessionId };
}

/** Next round number for the session: prior recommendation count + 1. */
const roundNumberStatement = (db: D1Database, sessionId: string) =>
  db.prepare("SELECT COUNT(*) as count FROM recommendations WHERE session_id = ?").bind(sessionId);

const toRoundNumber = (rows: unknown[]): number => {
  const [row] = rows as { count: number }[];
  return (row?.count ?? 0) + 1;
};

/** Count of matching calls made this calendar month (UTC), across all sessions. */
const matchesThisMonthStatement = (db: D1Database) =>
  db.prepare(
    "SELECT COUNT(*) as count FROM recommendations WHERE created_at >= strftime('%Y-%m-01T00:00:00Z', 'now')"
  );

const toMatchesThisMonth = (rows: unknown[]): number => {
  const [row] = rows as { count: number }[];
  return row?.count ?? 0;
};

/**
 * Every tmdb id this session has actually recommended, across all prior rounds.
 * A client may only keep or reject a film the session showed it, so this is the
 * provenance set the match route intersects its kept/removed lists against.
 */
const recommendedTmdbIdsStatement = (db: D1Database, sessionId: string) =>
  db.prepare("SELECT ai_response FROM recommendations WHERE session_id = ?").bind(sessionId);

const toRecommendedTmdbIds = (rows: unknown[]): Set<number> => {
  const ids = new Set<number>();
  for (const row of rows as { ai_response: string }[]) {
    const parsed = parseJsonColumn<MatchingResponse | null>(row.ai_response, null);
    // The column's shape is enforced on the write path and by the session GET,
    // and this is neither. A row that reached D1 outside those guards can hold
    // anything, and `for...of` over a non-iterable throws out of the whole
    // match request — the round the session GET already degrades past.
    if (!Array.isArray(parsed?.recommendations)) continue;
    for (const rec of parsed.recommendations) {
      if (Number.isInteger(rec?.tmdbId)) ids.add(rec.tmdbId);
    }
  }
  return ids;
};

/**
 * Union of removed tmdb ids across every prior round of the session, deduped,
 * newest round first. The prompt's exclusion list is capped from the front, so
 * the order here decides which rejections survive truncation.
 */
const accumulatedRemovedIdsStatement = (db: D1Database, sessionId: string) =>
  db
    .prepare("SELECT removed_tmdb_ids FROM recommendations WHERE session_id = ? ORDER BY round_number DESC")
    .bind(sessionId);

const toAccumulatedRemovedIds = (rows: unknown[]): number[] => {
  const ids = new Set<number>();
  for (const row of rows as { removed_tmdb_ids: string }[]) {
    for (const id of parseJsonColumn<number[]>(row.removed_tmdb_ids, [])) ids.add(id);
  }
  return [...ids];
};

export interface SessionView {
  id: string;
  groupId: string;
  moodVibes: string[];
  moodText: string;
  discoverNew: boolean;
  isQuickMatch: boolean;
  solo: boolean;
  createdAt: string;
  /** The REQUESTING member's own flag only — other members' flags are never serialized. */
  roughDay: boolean;
}

/**
 * Member-scoped session view. Returns null both for unknown sessions and for
 * non-members (indistinguishable, so routes can 404 without leaking existence).
 */
export async function getSessionForMember(
  db: D1Database,
  sessionId: string,
  userId: string
): Promise<SessionView | null> {
  const row = await db
    .prepare(
      `SELECT ms.id, ms.group_id, ms.mood_vibes, ms.mood_text, ms.discover_new, ms.is_quick_match,
              ms.created_at, sm.rough_day,
              (SELECT COUNT(*) FROM session_members sm2
               JOIN users u2 ON u2.id = sm2.user_id
               WHERE sm2.session_id = ms.id) as member_count
       FROM movie_sessions ms
       JOIN session_members sm ON sm.session_id = ms.id AND sm.user_id = ?
       WHERE ms.id = ?`
    )
    .bind(userId, sessionId)
    .first<{
      id: string;
      group_id: string;
      mood_vibes: string;
      mood_text: string;
      discover_new: number;
      is_quick_match: number;
      created_at: string;
      rough_day: number;
      member_count: number;
    }>();
  if (!row) return null;

  return {
    id: row.id,
    groupId: row.group_id,
    moodVibes: parseJsonColumn<string[]>(row.mood_vibes, []),
    moodText: row.mood_text,
    discoverNew: row.discover_new === 1,
    isQuickMatch: row.is_quick_match === 1,
    // Solo is a property of the session's membership, not the group's name —
    // matching the client (members.length < 2) and CLAUDE.md. A single-member
    // regular group is solo too, so the prompt never seeks overlap for one.
    // member_count joins users for the same reason getSessionMembersWithProfiles
    // does: a member who deleted their account leaves an anonymized
    // session_members row behind but never reaches the model.
    solo: row.member_count < 2,
    createdAt: row.created_at,
    roughDay: row.rough_day === 1,
  };
}

export interface SessionMemberProfile {
  userId: string;
  name: string;
  roughDay: boolean;
  comfortTitles: number[];
  watchlist: number[];
  vibes: string[];
  dealbreakers: string[];
  streamingServices: string[];
}

/**
 * The people a new round is about, with their saved profiles, for prompt
 * building only (never serialized to API responses — it carries every member's
 * rough-day flag). That is the session's members who are still in its group:
 * someone who left agreed to share the evenings they were there for, not a
 * fresh reading of whatever their profile says now. Members whose user row is
 * gone (deleted accounts) are skipped: they can no longer contribute
 * preferences.
 */
const sessionMembersStatement = (db: D1Database, sessionId: string) =>
  db
    .prepare(
      `SELECT sm.user_id, sm.rough_day, u.name,
              p.comfort_titles, p.watchlist, p.vibes, p.dealbreakers, p.streaming_services
       FROM session_members sm
       JOIN movie_sessions ms ON ms.id = sm.session_id
       JOIN group_members gm ON gm.group_id = ms.group_id AND gm.user_id = sm.user_id
       JOIN users u ON u.id = sm.user_id
       LEFT JOIN profiles p ON p.user_id = sm.user_id
       WHERE sm.session_id = ?`
    )
    .bind(sessionId);

const toSessionMembers = (rows: unknown[]): SessionMemberProfile[] =>
  (
    rows as {
      user_id: string;
      rough_day: number;
      name: string;
      comfort_titles: string | null;
      watchlist: string | null;
      vibes: string | null;
      dealbreakers: string | null;
      streaming_services: string | null;
    }[]
  ).map((row) => ({
    userId: row.user_id,
    name: row.name,
    roughDay: row.rough_day === 1,
    comfortTitles: parseJsonColumn<number[]>(row.comfort_titles, []),
    watchlist: parseJsonColumn<number[]>(row.watchlist, []),
    vibes: parseJsonColumn<string[]>(row.vibes, []),
    dealbreakers: parseJsonColumn<string[]>(row.dealbreakers, []),
    streamingServices: parseJsonColumn<string[]>(row.streaming_services, []),
  }));

export interface MatchRoundContext {
  round: number;
  matchesThisMonth: number;
  recommendedTmdbIds: Set<number>;
  members: SessionMemberProfile[];
  accumulatedRemovedIds: number[];
}

/**
 * Everything a matching round must read before it can build a prompt, in one
 * D1 round trip. None of these five reads consumes another's result — they are
 * keyed on the session id or on nothing at all — so awaiting them one at a time
 * bought five sequential network round trips for no ordering guarantee. SQL
 * time here is microseconds; the round trips are the cost.
 *
 * `batch` rather than concurrent statements, for two reasons. D1 sends a batch
 * as a single request, so the saving is a count rather than an overlap. And a
 * batch is a transaction, which pins one snapshot across the three reads of
 * `recommendations` — the round number, the provenance set and the accumulated
 * removals can no longer disagree about how many rounds the session has.
 */
export async function getMatchRoundContext(
  db: D1Database,
  sessionId: string
): Promise<MatchRoundContext> {
  const [round, month, recommended, members, removed] = await db.batch([
    roundNumberStatement(db, sessionId),
    matchesThisMonthStatement(db),
    recommendedTmdbIdsStatement(db, sessionId),
    sessionMembersStatement(db, sessionId),
    accumulatedRemovedIdsStatement(db, sessionId),
  ]);

  return {
    round: toRoundNumber(round.results),
    matchesThisMonth: toMatchesThisMonth(month.results),
    recommendedTmdbIds: toRecommendedTmdbIds(recommended.results),
    members: toSessionMembers(members.results),
    accumulatedRemovedIds: toAccumulatedRemovedIds(removed.results),
  };
}

export interface TitleSummary {
  title: string;
  year: number | null;
  posterPath: string | null;
  genres: string[];
  streaming: StreamingInfo;
  lastRefreshedAt: string | null;
}

/** Hydrates a tmdbId → title-summary map from D1 so the UI never fuzzy-matches. */
export async function getTitlesMap(
  db: D1Database,
  tmdbIds: number[]
): Promise<Record<number, TitleSummary>> {
  if (tmdbIds.length === 0) return {};
  const map: Record<number, TitleSummary> = {};
  for (const ids of chunk(tmdbIds, D1_IN_CHUNK_SIZE)) {
    const placeholders = ids.map(() => "?").join(", ");
    const { results } = await db
      .prepare(
        `SELECT tmdb_id, title, year, poster_path, genres, streaming, last_refreshed_at
         FROM titles WHERE content_type = 'movie' AND tmdb_id IN (${placeholders})`
      )
      .bind(...ids)
      .all<{
        tmdb_id: number;
        title: string;
        year: number | null;
        poster_path: string | null;
        genres: string;
        streaming: string;
        last_refreshed_at: string | null;
      }>();

    for (const row of results) {
      map[row.tmdb_id] = {
        title: row.title,
        year: row.year,
        posterPath: row.poster_path,
        genres: parseJsonColumn<string[]>(row.genres, []),
        streaming: parseJsonColumn<StreamingInfo>(row.streaming, {}),
        lastRefreshedAt: row.last_refreshed_at,
      };
    }
  }
  return map;
}

/**
 * Formats title references for the prompt's keep/exclude lists:
 * "Title (tmdbId N)". Unknown ids are skipped. Reads from an already-hydrated
 * map so a prompt that names titles from several lists pays for one lookup.
 */
export function formatTitleRefs(titles: Record<number, TitleSummary>, tmdbIds: number[]): string[] {
  return tmdbIds
    .filter((id) => titles[id] !== undefined)
    .map((id) => `${titles[id].title} (tmdbId ${id})`);
}

export interface InsertRecommendationArgs {
  sessionId: string;
  roundNumber: number;
  aiResponse: MatchingResponse;
  keptTmdbIds: number[];
  removedTmdbIds: number[];
  steeringFeedback: string;
  candidateSnapshot: number[];
}

/**
 * Persists one matching round's full record for history and the Sonnet/Opus A/B.
 * Returns false, storing nothing, when someone in the taste map no longer has an
 * account: a round takes long enough for that to happen, and by the time it
 * lands the deletion has already scrubbed every round it could see.
 */
export async function insertRecommendation(
  db: D1Database,
  args: InsertRecommendationArgs
): Promise<boolean> {
  const memberIds = args.aiResponse.tasteMap.members.map((member) => member.userId);
  const { meta } = await db
    .prepare(
      `INSERT INTO recommendations (id, session_id, round_number, ai_response, kept_tmdb_ids, removed_tmdb_ids,
         steering_feedback, model, prompt_version, candidate_snapshot, created_at)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
       WHERE NOT EXISTS (
         SELECT 1 FROM json_each(?) member WHERE member.value NOT IN (SELECT id FROM users)
       )`
    )
    .bind(
      crypto.randomUUID(),
      args.sessionId,
      args.roundNumber,
      JSON.stringify(args.aiResponse),
      JSON.stringify(args.keptTmdbIds),
      JSON.stringify(args.removedTmdbIds),
      args.steeringFeedback,
      MATCHING_MODEL,
      PROMPT_VERSION,
      JSON.stringify(args.candidateSnapshot),
      new Date().toISOString(),
      JSON.stringify(memberIds)
    )
    .run();
  return meta.changes === 1;
}
