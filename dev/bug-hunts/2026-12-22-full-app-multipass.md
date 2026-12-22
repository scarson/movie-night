# Bug Hunt Report: full app, multi-pass

**Date:** 2026-12-22
**Code:** `268de16` (worktree `.claude/worktrees/audit-base`); all line numbers are from that commit.

## Scope

All non-test source under `src/`, plus `worker.ts`, `wrangler.jsonc`, `migrations/*.sql`, `scripts/seed.ts`, `scripts/seed-lib.ts`, `scripts/preflight.ts` and `scripts/preflight-lib.ts`. `src/test/*` helpers were used as tooling, not reviewed. `scripts/smoke*` and the spike/bake-off scripts were out of scope.

All five passes were performed: (1) contract violations, (2) cross-sibling deviations, (3) failure modes, (4) concurrency, (5) error propagation.

**Evidence labels.** *Reproduced* means I ran the real code and saw the defect. Anthropic, Google and TMDB were stubbed at the network boundary and D1 was the repo's fake, unless stated otherwise. *Reasoned* means read and traced only. No live model call was made. Scripts are in `/tmp/claude-0/s/413670249651/scratchpad/multipass/t/{a,b}.test.ts` and `c.test.tsx`; that directory is temporary.

**Summary:** 1 critical, 7 significant, 8 minor. Three of them (M1, M5, M12) are incomplete fixes from the 2026-08-01 remediation. M2 contradicts that report's "verified clean" note VC8.

## Bugs

### M1. Account deletion does not remove the user's name, because the scrub trusts a `userId` the model is never given
**Location:** `src/lib/account.ts:73`, `:82-91`; cause at `src/lib/matching.ts:396-397`, `:439`
**Severity:** critical (a stated privacy promise fails on an irreversible action, and once the `users` row is gone the app no longer knows which name to look for)
**Status:** reproduced
**Evidence:** The prompt demands one `tasteMap.members` entry per member "identified by their userId", but the member block is `Member: ${name}` and no id appears anywhere in the prompt. The model can only invent one. `dev/research/2026-08-01-subscription-arm-bakeoff.md` already recorded this ("No model echoed the real `userId`") and warned against code that trusts the field. `account.ts` does trust it, twice:

1. `member?.userId === userId` never matches, so the structured name is not replaced.
2. `sharedWithSurvivor` looks for an entry with a *different* `userId` and the *same* name. The departing user's own entry satisfies that, so the guard skips the whole free-text pass as well.

I stored the repo's recorded Sonnet outputs as rounds and ran `deleteAccount` for Iris. The four that parse:

| Recorded output | "Iris" before | after | `[deleted user]` inserted |
|---|---|---|---|
| sonnet-raw-2 | 21 | 21 | 0 |
| sonnet-raw-4 | 20 | 20 | 0 |
| sonnet-raw-5 | 15 | 15 | 0 |
| sonnet-raw-6 | 17 | 17 | 0 |

Each logged `scrub_name_shared_with_member`. Those outputs came from a harness, not the production call, but the production prompt omits the ids too (checked on the captured request).

**Two further gaps remain once ids are correct (both reproduced):**
- `tasteMap.overlap.tensionPoints` is not scrubbed. The same outputs name Iris there 2-4 times each. `sharedVibes`, `primaryVibes` and `genreAffinities` are not scrubbed either.
- The pattern is the full `users.name`. For "Iris Calloway", the prose "Iris, this one is yours." is untouched. Google supplies full names; how often the model shortens them is unmeasured.

**Impact:** Ex-partners keep seeing the deleted person's name throughout old results, after the UI said it would be replaced.
**Fix:** Stop using model output as identity. Give each member a short server-made handle in the prompt, map it back after parsing, and have the server write `userId` and `name` into the stored response (treat an unmappable member list as malformed). Base `sharedWithSurvivor` on `session_members JOIN users`. Scrub every string in `tasteMap`. Decide how to handle first names; option D in `2026-08-01-name-scrub-collateral.md` (resolve names at render time) solves all of it.
**Test:** Store a round whose member `userId`s are `iris`/`theo` while the real ids are `u-iris`/`u-theo`, delete Iris, assert the serialized round has no "Iris". Existing fixtures use real ids, which is why this passed.
**Found in:** Pass 1, contract violations

### M2. Open redirect after sign-in: `returnTo` accepts a tab or newline
**Location:** `src/lib/auth.ts:68-78`; used at `src/app/api/auth/google/callback/route.ts:37`, `:167` and the error redirects
**Severity:** significant (security)
**Status:** reproduced end to end through both route handlers, with Google's token endpoint stubbed
**Evidence:** The validator rejects `//` and backslashes, but the URL parser strips tab, CR and LF. `/\t/evil.com` passes validation, then `new URL("/\t/evil.com", base)` becomes `https://evil.com/`.

- `/api/auth/google?returnTo=%2F%09%2Fevil.com`, then a successful callback: `307 https://evil.com/?justSignedIn=true`
- Same start, user cancels at Google: `307 https://evil.com/`

**Impact:** A link on the real domain, through a real Google sign-in, lands the user on an attacker's page. No tokens leak in the URL. The previous report's VC8 marked this path closed; it is not.
**Fix:** Resolve and compare origins: `new URL(returnTo, "https://internal.invalid")`, require that origin, and return `pathname + search + hash`.
**Test:** Add `"/\t/evil.com"`, `"/\n/evil.com"` and `"/\r/evil.com"` to the `validateReturnTo` cases, asserting the resolved origin.
**Found in:** Pass 1, contract violations

### M3. `seed.ts --remote` seeds the local database and reports success
**Location:** `scripts/seed.ts:135`
**Severity:** significant (breaks a documented deploy step)
**Status:** reproduced in two halves: the script's emitted command, and wrangler 4.105.0's behaviour for that command
**Evidence:** The argument list adds `--local` when local and nothing when remote. Running the script with `--remote` emitted `wrangler d1 execute movie-night-db --file=scripts/seed.sql`. Wrangler given that form prints "Executing on local database ... add a --remote flag" and exits 0. The sibling `scripts/preflight.ts:112` passes `--${target}` correctly.
**Impact:** `docs/deploy.md:160` and the preflight's own remedy (`preflight-lib.ts:329`) both tell the operator to run this. Production stays empty. Preflight then fails with "titles table is empty" and recommends the same command again.
**Fix:** Pass `--remote` explicitly, and reject `--local --remote` together as preflight does.
**Test:** Extract the argument builder into `seed-lib.ts` and assert `--remote` is present for the remote target.
**Found in:** Pass 2, cross-sibling

### M4. A slow match can sign the user out: the rotated cookie arrives after the 30-second grace window
**Location:** `src/lib/auth.ts:18`, `:198`, `:253`; `src/app/api/movie-sessions/[id]/match/route.ts:65`
**Severity:** significant
**Status:** 401 and late cookie reproduced with a controlled clock; browser consequences reasoned
**Evidence:** `authenticateRequest` spends the refresh token at the start of the request, but its replacement travels only in that response's `Set-Cookie`. The match route then waits on the model, up to 45 s per call and up to four calls. Until the response arrives, the browser holds a spent token that works for 30 s. With the match still pending: a session GET at +10 s returned 200 with no cookies, at +31 s returned **401**. The match later returned 200 with 2 cookies.
**Impact:** Trigger: more than 15 minutes since the last token (reading results, then Regenerate). If the match runs past 30 s, any other tab or reload is treated as signed out. If the user reloads or closes the page mid-match, the replacement cookie is never received and the 90-day session is lost.
**Fix:** Do not rotate on slow routes: let the match route accept a valid refresh token without spending it. Lengthening the grace window past the longest handler also works but widens token reuse. `PUT /api/user/profile` (up to 50 sequential TMDB fetches) has the same shape.
**Test:** Hold the Anthropic stub open, advance the clock 31 s, assert a second request with the same refresh cookie still authenticates.
**Found in:** Pass 4, concurrency

### M5. Someone who left the group still has their current profile fed into new matches
**Location:** `src/lib/movie-sessions.ts:285-295`; gate at `src/app/api/movie-sessions/[id]/match/route.ts:96-110`
**Severity:** significant (privacy)
**Status:** reproduced
**Evidence:** The B2 fix stops the *ex-member* from running a round. It does not stop a *remaining* member from running one that includes the ex-member: `sessionMembersStatement` joins `session_members` to live `profiles` and never checks `group_members`. I had Theo leave, saved a new vibe `POSTSPLIT` to his profile, then ran a round as Iris: 200, with `POSTSPLIT` in the prompt. The route comment says it uses "the remaining members' present-day profiles", which is untrue here. The decision record (§10) names "deriving a **new** analysis from **post-split** data" as the thing that must not happen.
**Impact:** After leaving, a person's later profile edits can still be summarised to their old group through any old session with rounds left.
**Fix:** In the match path, drop members with no live `group_members` row, and derive `solo` from the same filtered set.
**Test:** The scenario above, asserting the ex-member's block is absent.
**Found in:** Pass 3, failure modes

### M6. "Show me different options" sends the model the same request again
**Location:** `src/lib/matching.ts:360-371`; label at `src/components/refine-panel.tsx:15` (`refineButtonLabel`)
**Severity:** significant
**Status:** identical request reproduced; effect on the picks reasoned, not measured
**Evidence:** With nothing rated and no note, the client sends empty lists, so `refinementNote` and `steeringNote` are both empty. The captured round 2 request was byte-identical to round 1. The server does load the session's earlier picks (`recommendedTmdbIds`) but uses them only to filter client input. The same gap affects other refinements: the prompt asks for suggestions "that weren't in the previous round" and cites "feedback on the previous recommendations" without ever listing that round.
**Impact:** The user spends one of 10 rounds, and the owner pays for it, on a request that gives the model no reason to answer differently.
**Fix:** From round 2 on, list earlier unrated picks in the prompt as already shown. Whether to also remove them from the candidates is a product choice.
**Test:** Run two rounds with empty input and assert the second prompt names the first round's picks.
**Found in:** Pass 1, contract violations

### M7. After deleting their account, the user is sent back into the signed-in app
**Location:** `src/app/profile/page.tsx:141`; compare `src/components/auth-provider.tsx:56-59`
**Severity:** significant
**Status:** reproduced in jsdom (real `AuthProvider`, profile page and landing page; router mocked)
**Evidence:** Sign-out does a full page load. Deletion uses `router.replace("/")`, which keeps the root layout's `AuthProvider` and its cached `user`. The landing page sees a user and redirects. Observed: `/`, then `/tonight`, with `/api/auth/me` fetched only once.
**Impact:** Straight after "delete my account for good", the person is greeted by name on the hub, where the groups request fails. It looks as though deletion did not work.
**Fix:** Use `window.location.href = "/"` as sign-out does, or clear the auth context.
**Test:** The scenario above: delete, render the landing page in the same provider, assert no redirect to `/tonight`.
**Found in:** Pass 2, cross-sibling

### M8. Deleting an account keeps solo sessions, including what the user typed
**Location:** `src/lib/account.ts:148-156`; promise at `src/app/privacy/page.tsx:87`
**Severity:** significant (false privacy statement)
**Status:** reproduced
**Evidence:** The policy says deletion "removes all of your personal data", with an exception for records "shared with your group". Solo sessions are shared with nobody, but are only anonymized. After deletion the row still held `mood_text: "I just got fired, Iris needs cheering up"` and `group_id: "solo-u-iris"`, which embeds the deleted user's id. Their rounds, including `steering_feedback` and the taste summary, stay too.
**Impact:** Private text nobody can ever read again is kept indefinitely, contrary to the policy.
**Fix:** In the deletion batch, delete the user's `__solo__` group and its sessions; foreign keys cascade to members and rounds. Migration `0004` says anyone adding `DELETE FROM groups` must restore `idx_movie_sessions_group`, so delete the sessions explicitly or restore it.
**Test:** Create a solo session, delete the account, assert no rows remain for it, and that shared group sessions do.
**Found in:** Pass 3, failure modes

### M9. Searching for a long title fails
**Location:** `src/app/api/titles/search/route.ts:128`
**Severity:** minor
**Status:** SQL failure reproduced on wrangler's local D1; route response reasoned
**Evidence:** D1 limits a `LIKE` pattern to 50 bytes ([limits](https://developers.cloudflare.com/d1/platform/limits/)). Two bytes go to the `%` signs and query length is never checked. "The Lord of the Rings: The Fellowship of the Ring" (49 characters) fails with `LIKE or GLOB pattern too complex`; one character fewer works. The error reaches the outer catch, so the route returns 500 and never tries TMDB. The fake D1 does not enforce the limit.
**Impact:** Pasting or fully typing a long title shows "Couldn't search right now". Non-Latin scripts hit it sooner (about 16 CJK or 24 Cyrillic characters).
**Fix:** Use `instr(lower(title), lower(?)) > 0`, which has no pattern limit, or truncate the pattern by bytes. Make the fake enforce the limit, as it does for bound parameters.
**Test:** With the fake enforcing 50 bytes, search the title above and expect 200.
**Found in:** Pass 3, failure modes

### M10. The profile page says "Saved" over edits that were not saved
**Location:** `src/app/profile/page.tsx:116-128`, `:176-181`
**Severity:** minor
**Status:** reproduced in jsdom
**Evidence:** The editor stays active during a save, and `onChange` clears only the `"saved"` state, not `"saving"`. I clicked Save, picked Netflix while the request was open, then let it finish: the request had no services, Netflix showed as selected, and the page said "Saved". The code's own comment calls this "worse than no confirmation".
**Impact:** An edit is silently lost. The window is real: `rate-limit.ts` records a ~4.2 s save. The ritual's first step has the same gap (`ritual/page.tsx:133-149`, reasoned): it advances with the late edit unsaved, and the match uses the stored profile.
**Fix:** Compare the draft at completion with the one sent, and show "Saved" only if they match; or disable the editor while saving.
**Test:** The scenario above, asserting "Saved" is absent.
**Found in:** Pass 4, concurrency

### M11. One person's Keep can contradict another's Remove in the same prompt
**Location:** `src/app/api/movie-sessions/[id]/match/route.ts:162-177`
**Severity:** minor
**Status:** reproduced
**Evidence:** Kept ids are checked only against films the session has shown, not against accumulated removals. With film 1 removed in round 2, a stale round 1 screen that keeps it produced both `KEEP these movies ...: Film1` and `Do NOT recommend any of these movies ...: Film1`, while film 1 was absent from the candidates.
**Impact:** Two people on the same results link: one sees "Kept for the next round" and the film disappears.
**Fix:** Filter `acceptedKeptIds` against `allRemovedIds`.
**Test:** The scenario above, asserting the KEEP line is absent.
**Found in:** Pass 4, concurrency

### M12. Titles that always fail to refresh still take a slot in the weekly run
**Location:** `src/lib/cron-handler.ts:36-39`; claim in `migrations/0003_title_refresh_attempt.sql`
**Severity:** minor (scales with the number of dead titles)
**Status:** reproduced with runs 7 days and 5 seconds apart
**Evidence:** `0003` says a permanently failing title "stops holding a slot every single run". The attempt stamp only excludes it for 7 days, and the job runs every 7 days. The sort is by `last_refreshed_at`, which never advances for a failing title, so once eligible it goes first. With 10 dead titles among 400, five simulated weekly runs fetched dead titles `[10, 10, 10, 10, 10]` times. When a trigger fires slightly early relative to the last stamp they are skipped that week, so expect most weeks or alternate weeks, not strictly all.
**Impact:** Dead titles permanently use part of the 200-title budget. This is the remainder of B6 mechanism A.
**Fix:** `ORDER BY last_refresh_attempt_at ASC, popularity DESC`, so a failed title goes to the back of the queue.
**Test:** 400 titles with 10 always returning 404; run twice 7 days apart; assert the second run fetches none of the 10.
**Found in:** Pass 1, contract violations

### M13. Provider failures leave little or nothing in the logs
**Location:** `src/app/api/movie-sessions/[id]/match/route.ts:257-260`; `src/lib/matching.ts:649-660`, `:732-748`; `src/app/api/user/profile/route.ts:204-207`
**Severity:** minor
**Status:** log absence and empty `dropped_ids` reproduced; `stop_reason` reasoned
**Evidence:**
- A model connection failure returned 503 with **zero** log lines. By reading, `overloaded` and `rate_limited` take the same silent path; only `provider_auth` logs.
- On `thin_results`, the `matching_call` line had `dropped_ids: []` although three ids had been dropped. They are discarded with the exception, exactly when they explain the failure.
- `stopReason` is returned by `callClaude` but never logged, so truncation and refusal look the same.
- With TMDB returning 401 for everything, a profile save returned 200, told the user the title was "unavailable", and logged nothing. The sibling search route logs its TMDB failures.

**Impact:** A model outage or a revoked TMDB token has no application log to diagnose it from.
**Fix:** Log `kind` in the route's `MatchingError` branch, attach `droppedIds` to the thin-results error, add `stop_reason` to `matching_call`, and log one summary line per save with skipped titles, including status codes.
**Test:** Assert one structured line for each case.
**Found in:** Pass 5, error propagation

### M14. A failed sign-in tells the user nothing
**Location:** `src/app/api/auth/google/callback/route.ts:53`, `:64`, `:70`, `:78`, `:94`, `:107`, `:117`, `:141`, `:193`
**Severity:** minor
**Status:** reasoned (searched `src/` for any reader of the parameter)
**Evidence:** The callback sets nine distinct `?error=` codes. No page reads `error`; the only `searchParams.get("error")` is the callback reading Google's own parameter. From `/tonight?error=...` a signed-out user is then redirected to `/`, which drops the code.
**Impact:** After choosing a Google account, the user is back on the landing page with no explanation.
**Fix:** Send failures to `/?error=<code>` and show one generic "sign-in didn't work, try again" line there.
**Test:** Render the landing page with `?error=db_error` and assert an alert.
**Found in:** Pass 5, error propagation

### M15. Sign-out can fail without clearing cookies or telling the user
**Location:** `src/app/api/auth/logout/route.ts:8-50`; `src/components/auth-provider.tsx:56-59`
**Severity:** minor
**Status:** route throw reproduced; client behaviour reasoned
**Evidence:** Logout is the only route that uses D1 with no `try` block. With an injected D1 failure the handler threw before `clearAuthCookies`. The client ignores the response status and navigates to `/`, where a still-valid session redirects to `/tonight`. If the request itself rejects, the navigation never runs.
**Impact:** "Sign out" appears to do nothing, which matters on a shared device.
**Fix:** Catch the failure, still clear this browser's cookies, and return 500 so a clean logout is not claimed. Have the client show the failure. Clearing cookies alone does not revoke the server-side session, so the response must say so.
**Test:** Inject the failure; assert a 500 JSON body that still carries both clearing cookies.
**Found in:** Pass 2, cross-sibling

### M16. The seed marks titles as freshly refreshed when their detail fetch failed
**Location:** `scripts/seed.ts:112-122`; `scripts/seed-lib.ts:76-96`
**Severity:** minor
**Status:** reproduced
**Evidence:** When the detail fetch fails, the script writes the title with empty cast, keywords and streaming, and still stamps `last_refreshed_at` and `last_refresh_attempt_at` with now. With the detail endpoint returning 500, the generated row had `streaming = '{}'` and both stamps set. The helper's comment calls this "an attempt and a success both". Because it is `INSERT OR REPLACE`, a re-seed also overwrites good streaming data.
**Impact:** The title shows no streaming options and goes to the back of the refresh queue, about five weeks at the default catalog size.
**Fix:** Write `last_refreshed_at` as NULL when enrichment failed; the cron sorts NULLs first.
**Test:** Assert NULL for a title whose enrichment failed.
**Found in:** Pass 3, failure modes

## Sibling comparison: API routes

"Headers" means rotated auth cookies are merged into every response after authentication.

| Route | Auth | Headers | Try block | Rate limit | Access failure |
|---|---|---|---|---|---|
| `GET /auth/google` | public | n/a | none (no D1) | none, documented | n/a |
| `GET /auth/google/callback` | state + PKCE | n/a | yes | none, documented | redirect with `?error=` (M14) |
| `POST /auth/logout` | refresh cookie, optional | yes | **none (M15)** | none, documented | always 200 |
| `GET /auth/me` | yes | yes | yes | none | 401 if the user row is gone |
| `GET /user/profile` | yes | yes | yes | none | own data only |
| `PUT /user/profile` | yes | yes | yes | 20 / 10 min | own data only |
| `DELETE /user/account` | yes | yes | yes | none | own data only |
| `GET`, `POST /groups` | yes | yes | yes | none, documented | own groups only |
| `POST /groups/join` | yes | yes | yes | 10 / 10 min | 404 for unknown code |
| `GET /groups/[id]` | yes | yes | yes | none | 404 for missing and non-member |
| `POST /groups/[id]/leave` | yes | yes | yes | none | idempotent 200 |
| `POST /movie-sessions` | yes | yes | yes | none, documented | 403 for missing and non-member |
| `GET /movie-sessions/[id]` | yes | yes | yes | none | 404 for missing and non-member |
| `POST /movie-sessions/[id]/match` | yes | yes | yes | 30 / 24 h, 10 rounds, monthly cap | 404, or 403 `left_group` |
| `GET /titles/search` | yes | yes | yes | 120 / 10 min, TMDB half only | shared catalog |

**Rough-day toggle: no leak found.** `SessionView.roughDay` is the requester's own row. Member profiles that carry every flag go only into the prompt. No log line includes a flag. Create-session returns only the session id. The prompt refers to the favoured member by position and only when exactly one is favoured. Whether the model obeys the instruction to stay silent needs a live test and was not checked.

## Design Concerns

- **The accepted round-limit race has a wider window than its comment suggests.** The round number is read before the model call and written after it, so the overlap is the whole call, not a moment between two queries. Two people regenerating together can store two rounds with the same number, and `ORDER BY round_number DESC LIMIT 1` then has no tie-break. Reasoned. The race itself is accepted; `UNIQUE(session_id, round_number)` or a `created_at` tie-break would make the outcome predictable.
- **An expired session is presented as other problems.** The auth context loads once, so later 401s surface as "Unauthorized", "Couldn't load your groups" or "a connection blip", with no way to sign in again. M4 makes this reachable. Reasoned.
- **TMDB requests have no timeout,** unlike the model call. One hung request holds a profile save open, or stalls the weekly run. Reasoned.
- **A deletion during a match can miss that round.** If a partner's match is in flight when the account is deleted, the round is stored after the scrub, with the name in it. Reasoned; option D under M1 removes it.
- **`columnsFromCreateTable` drops columns that follow an inline SQL comment,** as several in `0001` do. Harmless today, because preflight only checks columns added by `ALTER TABLE`. Reasoned.

## Checked and clean

- **Session rotation:** the claim is atomic, the insert and update predicates match, the loser re-reads before using the grace window, and a failed prune cannot undo a rotation. M4 concerns delivery of the cookie, not this logic.
- **Session cap:** the count and the delete use the same population.
- **B2, for the ex-member:** they get 403 on match and keep read access.
- **B3:** exclusions are newest first, capped at 100, and also removed from the candidates in code.
- **B7:** `MONTHLY_MATCH_LIMIT=0` closes matching; negative and non-numeric values fall back to the default.
- **B9 and B13:** `solo` ignores deleted members; both read and write paths validate the full response shape.
- **B15:** concurrent solo-group creation converges on one group.
- **B12:** a hydration failure after a stored round still returns the round.
- **Bound parameters:** every `IN (...)` list is chunked at 90.
- **Timestamps:** no `datetime()` comparisons.
- **SQL injection:** request values are always bound; the seed escapes strings and coerces numbers.
- **AI output:** rendered as text only; no `dangerouslySetInnerHTML`.
- **Response parsing:** unknown and duplicate ids are dropped, scores clamped, then sorted.
- **OAuth:** state is compared before the code exchange and PKCE is used. M2 is separate.
- **Invite codes:** format is checked before D1, attempts are recorded before lookup, and solo groups cannot be joined.
- **Cron entry point:** failures are logged and rethrown, so a failed run is reported as failed.
- **Preflight:** passes its target flag, never prints secret values, and handles the dropped indexes in `0004`.

## Suggested testing-pitfalls additions

The brief allows no edits outside this file, so these are proposals for `docs/pitfalls/testing-pitfalls.md`:

1. **Fixtures for model output must not contain values the model was never given.** Prefer recorded output over hand-written JSON (M1).
2. **When the fake is more permissive than D1, add the limit to the fake.** This is PLAT-1's lesson again, for `LIKE` patterns (M9).
3. **Test a revocation from both sides:** what the departed person can do, and what others can still do with their data (M5).
4. **Test recurring jobs at their real interval,** not with the clock held still (M12).
