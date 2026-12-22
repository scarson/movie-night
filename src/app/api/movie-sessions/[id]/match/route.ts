// ABOUTME: POST /api/movie-sessions/[id]/match — runs a matching round: caps, profile
// ABOUTME: loading, candidate selection, the Claude call, persistence, and the titles map.

import { NextRequest, NextResponse } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { authenticateRequest } from "@/lib/auth";
import {
  runMatching,
  selectCandidates,
  MatchingError,
  MIN_SURVIVING_RECOMMENDATIONS,
  PROMPT_VERSION,
  type MatchingErrorKind,
} from "@/lib/matching";
import { isGroupMember } from "@/lib/groups";
import { readJsonObject } from "@/lib/json-body";
import { logEvent } from "@/lib/log";
import { RATE_LIMITS, claimRateLimitSlot, monthlyMatchLimit, releaseRateLimitSlot } from "@/lib/rate-limit";
import {
  getSessionForMember,
  getMatchRoundContext,
  formatTitleRefs,
  getTitlesMap,
  insertRecommendation,
  type TitleSummary,
} from "@/lib/movie-sessions";

const MAX_ROUNDS_PER_SESSION = 10;
const DEFAULT_MONTHLY_MATCH_LIMIT = 2000;
const MAX_ID_LIST_ENTRIES = 50;
const MAX_STEERING_CHARS = 300;

/** Locked error-taxonomy → HTTP contract (the UI branches on `kind`). */
const MATCHING_ERROR_HTTP: Record<MatchingErrorKind, { status: number; error: string }> = {
  malformed: { status: 502, error: "Our movie brain got confused — try again" },
  thin_results: { status: 502, error: "That was a tough brief — try loosening a dealbreaker" },
  timeout: { status: 503, error: "Our movie brain is taking a nap — try again in a moment" },
  overloaded: { status: 503, error: "Our movie brain is taking a nap — try again in a moment" },
  rate_limited: { status: 429, error: "We're getting a lot of requests right now, try again in a moment" },
  // Deliberately the same copy as timeout/overloaded: the user cannot act on
  // our credentials and must not be told about them.
  provider_auth: { status: 503, error: "Our movie brain is taking a nap — try again in a moment" },
};

function withAuthHeaders(response: NextResponse, headers: Headers): NextResponse {
  headers.forEach((value, key) => response.headers.append(key, value));
  return response;
}

function validateBody(body: Record<string, unknown>): string | null {
  for (const field of ["keptTmdbIds", "removedTmdbIds"]) {
    const value = body[field];
    if (value === undefined) continue;
    if (!Array.isArray(value)) return `${field} must be an array`;
    if (value.length > MAX_ID_LIST_ENTRIES) return `${field} can hold at most ${MAX_ID_LIST_ENTRIES} ids`;
    if (!value.every((id) => Number.isInteger(id))) return `${field} must contain integer tmdb ids`;
  }
  const steering = body.steeringFeedback;
  if (steering !== undefined && (typeof steering !== "string" || steering.length > MAX_STEERING_CHARS)) {
    return `steeringFeedback must be a string of at most ${MAX_STEERING_CHARS} characters`;
  }
  return null;
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { env } = await getCloudflareContext();
  const db = env.DB;
  const { user, headers } = await authenticateRequest(request, db, env.JWT_SECRET, { rotate: false });
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers });
  }

  const { id } = await params;

  const { body, refusal } = await readJsonObject(request);
  if (refusal !== null) {
    return withAuthHeaders(
      NextResponse.json({ error: refusal.error }, { status: refusal.status }),
      headers
    );
  }
  const validationError = validateBody(body);
  if (validationError) {
    return withAuthHeaders(NextResponse.json({ error: validationError }, { status: 400 }), headers);
  }
  const keptTmdbIds = (body.keptTmdbIds as number[] | undefined) ?? [];
  const removedTmdbIds = (body.removedTmdbIds as number[] | undefined) ?? [];
  const steeringFeedback = (body.steeringFeedback as string | undefined) ?? "";

  try {
    const session = await getSessionForMember(db, id, user.userId);
    if (!session) {
      return withAuthHeaders(NextResponse.json({ error: "Session not found" }, { status: 404 }), headers);
    }

    // session_members outlives group membership on purpose, so history stays
    // readable — but running a new round spends the account owner's budget on
    // the remaining members' present-day profiles. That needs live membership.
    if (!(await isGroupMember(db, session.groupId, user.userId))) {
      return withAuthHeaders(
        NextResponse.json(
          {
            error: "You've left this group — you can still read this evening, but not run it again",
            kind: "left_group",
          },
          { status: 403 }
        ),
        headers
      );
    }

    const { round, shownRounds, members, accumulatedRemovedIds } =
      await getMatchRoundContext(db, id);

    // Round limit. Plain SELECT-then-insert: the TOCTOU race is ACCEPTED per
    // eng review; no locking. Requests sent together all read the same round, so
    // what bounds the extra calls is the caller's daily limit, claimed below.
    if (round > MAX_ROUNDS_PER_SESSION) {
      return withAuthHeaders(
        NextResponse.json(
          { error: "You've hit tonight's refinement limit", kind: "round_limit" },
          { status: 429 }
        ),
        headers
      );
    }

    // A client may only keep or reject a film this session actually showed it.
    // Unrecognised ids are dropped rather than rejected: a stale second tab
    // holding an older round's ids must not hard-fail the app's costliest path.
    const shownIds = new Set(shownRounds.flat());
    const acceptedRemovedIds = removedTmdbIds.filter((tmdbId) => shownIds.has(tmdbId));
    if (acceptedRemovedIds.length !== removedTmdbIds.length) {
      logEvent("removed_ids_filtered", {
        session_id: id,
        submitted: removedTmdbIds.length,
        accepted: acceptedRemovedIds.length,
      });
    }

    // This round's removals lead: the prompt's exclusion list is capped from the
    // front, and the films the group just rejected are the ones it must name.
    const allRemovedIds = [...new Set([...acceptedRemovedIds, ...accumulatedRemovedIds])];
    const previousRoundIds = shownRounds[0] ?? [];
    const earlierRoundIds = [...shownIds].filter((tmdbId) => !previousRoundIds.includes(tmdbId));

    const candidates = await selectCandidates(db, members, session.discoverNew, new Set(allRemovedIds));
    // Kept means "recommend it again", which only a candidate can be. The heart
    // may come from a screen a round behind someone else's rejection, or predate
    // a dealbreaker, and the prompt would then demand a film it also forbids.
    const candidateIds = new Set(candidates.map((c) => c.tmdbId));
    const acceptedKeptIds = keptTmdbIds.filter(
      (tmdbId) => shownIds.has(tmdbId) && candidateIds.has(tmdbId)
    );
    // Every name the prompt spells out — the members' own lists, and everything the
    // session has shown — comes from one hydration of their union.
    const titlesForNames = await getTitlesMap(db, [
      ...new Set([
        ...members.flatMap((m) => [...m.comfortTitles, ...m.watchlist]),
        ...shownIds,
        ...allRemovedIds,
      ]),
    ]);
    const nameList = (ids: number[]) =>
      ids.filter((tmdbId) => titlesForNames[tmdbId] !== undefined).map((tmdbId) => titlesForNames[tmdbId].title);

    if (candidates.length < MIN_SURVIVING_RECOMMENDATIONS) throw new MatchingError("thin_results");

    // Both limits are claimed here, immediately before the call, because the
    // round is billed the moment we ask, whether or not it comes back usable.
    // The per-account one goes first: the monthly one is everybody's, and
    // someone past their own share must not draw it down by retrying.
    if (!(await claimRateLimitSlot(db, RATE_LIMITS.match, user.userId))) {
      return withAuthHeaders(
        NextResponse.json(
          { error: "You've run a lot of matches today — try again tomorrow", kind: "daily_limit" },
          { status: 429 }
        ),
        headers
      );
    }
    // 0 is the kill switch, and it is falsy, so `|| DEFAULT` would restore the
    // full allowance at exactly the moment an operator meant to close it. A
    // negative value is a mistake rather than an instruction, so it falls back.
    const parsedLimit = Number.parseInt(env.MONTHLY_MATCH_LIMIT ?? "", 10);
    const monthlyLimit =
      Number.isNaN(parsedLimit) || parsedLimit < 0 ? DEFAULT_MONTHLY_MATCH_LIMIT : parsedLimit;
    if (!(await claimRateLimitSlot(db, monthlyMatchLimit(monthlyLimit), "all"))) {
      // Nothing was asked of the model, so it costs the caller nothing either.
      await releaseRateLimitSlot(db, RATE_LIMITS.match, user.userId);
      return withAuthHeaders(
        NextResponse.json(
          { error: "The app has used up its matches for now. That's on us, not you.", kind: "monthly_cap" },
          { status: 429 }
        ),
        headers
      );
    }

    const response = await runMatching({
      env,
      input: {
        members: members.map((m) => ({
          userId: m.userId,
          name: m.name,
          comfortTitles: nameList(m.comfortTitles),
          watchlist: nameList(m.watchlist),
          vibes: m.vibes,
          dealbreakers: m.dealbreakers,
          streamingServices: m.streamingServices,
          roughDay: m.roughDay,
        })),
        moodVibes: session.moodVibes,
        moodText: session.moodText,
        discoverNew: session.discoverNew,
        keptTitles: formatTitleRefs(titlesForNames, acceptedKeptIds),
        removedTitles: formatTitleRefs(titlesForNames, allRemovedIds),
        previousRoundTitles: formatTitleRefs(titlesForNames, previousRoundIds),
        earlierRoundTitles: formatTitleRefs(titlesForNames, earlierRoundIds),
        steeringFeedback,
        candidates,
        // Of the people this round is about, not session.solo: that counts
        // everyone the evening was created with, including anyone who left since.
        solo: members.length < 2,
      },
      context: { groupId: session.groupId, sessionId: id, round },
    });

    const recommendedIdList = response.recommendations.map((rec) => rec.tmdbId);
    let stored: boolean;
    try {
      stored = await insertRecommendation(db, {
        sessionId: id,
        roundNumber: round,
        aiResponse: response,
        keptTmdbIds: acceptedKeptIds,
        removedTmdbIds: acceptedRemovedIds,
        steeringFeedback,
        candidateSnapshot: candidates.map((c) => c.tmdbId),
      });
    } catch (err) {
      // Ids and counts only. The response carries member names, per-member taste
      // summaries and the conversational write-up, and invocation logs are
      // retained — this is enough to identify and re-run the round, no more.
      logEvent(
        "round_persist_failed",
        {
          session_id: id,
          round,
          tmdb_ids: recommendedIdList,
          prompt_version: PROMPT_VERSION,
          message: String(err),
        },
        console.error
      );
      throw err;
    }
    if (!stored) {
      return withAuthHeaders(
        NextResponse.json(
          {
            error: "Someone in this group just deleted their account — try again without them",
            kind: "member_deleted",
          },
          { status: 409 }
        ),
        headers
      );
    }

    let titles: Record<number, TitleSummary> = {};
    try {
      titles = await getTitlesMap(db, recommendedIdList);
    } catch (err) {
      // The round is already persisted and paid for. RankedList renders an
      // unhydrated pick as "pick N", so a sparse map is a degraded response,
      // not a failed one — and failing here would desync the client's carried
      // exclusion state from the round the server just stored.
      console.error("POST /api/movie-sessions/[id]/match titles hydration:", err);
    }
    return withAuthHeaders(NextResponse.json({ round, response, titles }), headers);
  } catch (err) {
    if (err instanceof MatchingError) {
      const { status, error } = MATCHING_ERROR_HTTP[err.kind];
      return withAuthHeaders(NextResponse.json({ error, kind: err.kind }, { status }), headers);
    }
    console.error("POST /api/movie-sessions/[id]/match:", err);
    return withAuthHeaders(NextResponse.json({ error: "Match failed" }, { status: 500 }), headers);
  }
}
