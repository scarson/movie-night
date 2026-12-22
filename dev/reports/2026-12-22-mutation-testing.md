# Mutation testing: can the suite fail?

Date: 2026-12-22. Code: 268de16. No source or test file was changed; nothing was committed.

## Result

Mostly yes. Of 153 hand-designed faults in code that has related tests, the suite caught 119 (78%). Another 7 faults went into four route files that no test imports, so nothing could catch them.

A second group of 7 probes was designed after reading the first survivors, so it is biased toward gaps and is kept out of the percentage: 1 caught, 6 survived.

That leaves 40 survivors in tested code. One is an equivalent mutant. The other 39 are real gaps, and they come down to about 25 missing tests.

Every gap below is **reproduced**: I wrote a test for each, checked that it passes on the current code, and checked that it fails on the mutant. The same was done for the 7 faults in untested routes. So these are missing tests, not bugs in today's code. Two small real defects turned up along the way and are listed separately.

| Area (first run) | Faults | Caught | Survived |
|---|---|---|---|
| auth.ts | 17 | 13 | 4 |
| rate-limit.ts | 7 | 7 | 0 |
| db.ts | 1 | 1 | 0 |
| log.ts | 1 | 1 | 0 |
| match-errors.ts | 6 | 5 | 1 |
| matching.ts | 28 | 23 | 5 |
| movie-sessions.ts | 11 | 9 | 2 |
| account.ts | 9 | 6 | 3 |
| groups.ts | 7 | 6 | 1 |
| cron-handler.ts | 7 | 7 | 0 |
| tmdb.ts | 4 | 4 | 0 |
| session-flow.ts | 5 | 2 | 3 |
| API routes with tests | 32 | 20 | 12 |
| pages | 18 | 15 | 3 |

The most important gap: **no route test checks that rotated login cookies reach the browser.** Deleting that line from any of the ten route handlers I tried left the suite green.

## Method and limits

- One search/replace fault at a time, then `vitest related --run --maxWorkers=2 <file>`, which runs every test file that imports the mutated file, directly or not. Then `git checkout -- <file>`, with a check that the file matches the original.
- Unmodified code was run first for every target file and was green. No caught fault was a load failure or a runner timeout.
- The full suite was never run, per the brief. Tests that read source files from disk (contrast, class and skip-link scans) are not found by `vitest related`; they check styling and markup, not the logic mutated here.
- The percentage describes these faults, not the code base. I chose them for risk, one or a few per behaviour.
- The live model evals are skipped without a key, so the effect of prompt wording on the model is not measured.

## Real gaps, by consequence

"Test" gives the file to extend, the input and the assertion. Working versions of all of them are in the proof files listed at the end.

### High

**G1. Rotated cookies can be dropped by any route.** Mutants: `x-headers`, `y-headers`, `z-headers`, `p-headers`, `q-headers`, `h-list-headers`, `h-create-headers`, `h-detail-headers`, `h-leave-headers`, `j-headers`.
After the 15-minute access cookie lapses, the next request spends the refresh token, and the replacement exists only in that response's `Set-Cookie`. If a route loses it, the browser is left with a spent token, which stops working after 30 seconds, and the person is signed out. All route tests send a valid `mn-session` cookie, so rotation never happens in them.
Test: one table-driven file over every authenticated handler. Request carries only `mn-refresh=<token>` with a live session row; assert status 200 and that `response.headers.getSetCookie()` names both `mn-session` and `mn-refresh`. Include `/api/auth/me`. This runs in Node, so it does not prove how OpenNext forwards the headers.

**G2. Failed title lookup can erase a profile.** Mutant: `f-profile-half-load`.
`fetchProfileDraft` returns null when the title lookup fails, so the editor is never shown with empty lists that a save would then store. Only the other half, a failed profile GET, is tested.
Test: `src/lib/session-flow.test.ts`. `/api/user/profile` returns ids 1 and 2, `/api/titles/search?ids=` returns 500; assert `fetchProfileDraft()` resolves to null.

**G3. The rotated session's lifetime is never checked.** Mutant: `auth-replacement-expiry` (90 days became 3.75).
Test: `src/lib/auth.test.ts`. Fix the clock at 2026-06-01T00:00:00Z, rotate, assert the unrotated row's `expires_at` is `2026-08-30T00:00:00.000Z`. No test asserts the refresh cookie's 90-day `Max-Age` either; assert `Max-Age=7776000` in the same test.

**G4. Name scrubbing on account deletion has three holes.** All in `src/lib/account.test.ts`, asserting on the stored `conversational` text.

| Mutant | Why it survived | Input | Assertion |
|---|---|---|---|
| `ac-regexp-unescaped` | the only special-character name is `Anne-Marie`, and a hyphen needs no escaping | name `Sam (he`, prose `Sam (he wanted noir.`; name `J.R`, prose `J.R and JAR agreed.` | deletion resolves; `JAR` is untouched. Without escaping, the first name throws and the account cannot be deleted |
| `ac-no-left-boundary` | the substring test uses only `Alfredo`, where the name starts the word | name `Al`, prose `Al liked The Royal and Musical.` | only the standalone `Al` is replaced |
| `ac-case-sensitive` | names always match the prose's case | name `alice`, prose `Alice wanted noir. ALICE insisted.` | both are replaced |

### Medium

**G5. The refusal and truncation tests cannot fail for their stated reason.** Mutants: `m-refusal-parsed`, `e-max-tokens-parsed`.
`src/lib/matching.test.ts:1125` and the match route's `route.test.ts:499` send a refusal with an empty body; `matching.test.ts:1110` sends `truncated {`. Those bodies are unparseable, so they end as `malformed` whether or not `stop_reason` is read.
Test: send a complete, valid JSON answer with `stop_reason: "refusal"`, then `"max_tokens"`; assert `runMatching` rejects with kind `malformed`.

**G6. The monthly cap could count the whole year.** Mutant: `ms-month-is-year`.
Both month tests (`src/lib/movie-sessions.test.ts:442` and `:774`) use a row from January 2020, which any window excludes.
Test: one row 1 ms before the start of the current UTC month and one a second after it; assert `matchesThisMonth` is 1. SQLite's `now` ignores fake timers, so compute the boundary from the real clock.

**G7. The profile-save limit may never fill.** Mutant: `p-rate-unrecorded`.
The tests insert rate-limit rows by hand, which proves the check but not the recording. The match, join and search routes do test recording.
Test: `src/app/api/user/profile/route.test.ts`. 20 real PUTs return 200, the 21st returns 429.

**G8. The ritual can move on after a failed save, or run solo after a failed group load.** Mutants: `w-save-error-advances`, `e-ritual-group-failure`.
Test: `src/app/ritual/page.test.tsx`. (a) PUT returns 500, click Continue; assert the alert shows the server's text and the heading is still "What do you love?". (b) With `?group=g1`, the group GET returns 500; assert the alert says the group could not be loaded and there is no Continue button.

**G9. A rough-day flag switched on, then off, can still be sent as on.** Mutant: `f-flags-all-sent`.
Test: `src/lib/session-flow.test.ts`. `startSession` with `memberFlags: { u2: false, u3: true }`; assert the request body's `memberFlags` equals `{ u3: { roughDay: true } }`.

**G10. Rotation on one device can cut off another device's grace period.** Mutant: `auth-prune-inside-grace`.
Test: `src/lib/auth.test.ts`. Same user, `phone` token rotated 5 seconds ago and `laptop` token live; refresh with `laptop`, then with `phone`; assert `phone` still authenticates.

**G11. The privacy sentence for groups of three or more is not asserted.** Mutant: `m-weight-privacy-generic`.
The test checks "apply silently" but not the instruction never to mention the weighting.
Test: `src/lib/matching.test.ts`, the "generic (no-names)" case; assert the line contains "Never surface this weighting in any output".

### Low

| Mutant | Missing test |
|---|---|
| `v-reload-wipes` | `groups/page.test.tsx`: create a group, make the following list GET return 500; assert the earlier group is still shown |
| `m-cap-ignores-referenced` | `matching.test.ts`: 260 titles, profile references ids 255-257 outside the top 250; assert exactly 200 candidates, including all three. The existing cap test uses an empty profile |
| `auth-expired-row-kept` | `auth.test.ts`: present an expired refresh token; assert the `sessions` table is empty. Kept rows would count toward the 10-session cap |
| `me-overloaded-missing` | new `match-errors.test.ts`: assert heading, `retry` and `loosen` for all ten kinds, plus the default and the key `"constructor"` |
| `g-rejoin-replaces` | `groups.test.ts`: creator re-uses their own invite; assert member order is unchanged. The idempotency test counts rows only |
| `q-merge-cap` | `titles/search/route.test.ts`: 1 local hit and 20 TMDB results; assert 10 returned |
| `f-empty-200` | `session-flow.test.ts`: 200 with `{}`; assert `error` is the generic message. Both pages have their own fallback text, so the visible effect is small |
| `r-kept-slice` | `results/[sessionId]/page.test.tsx`: 51 picks all kept; assert 50 ids sent. The prompt asks for 5-7 picks, so this is a remote case |

**Latent: no test has a TV row.** Mutants: `m-pool-includes-tv`, `m-referenced-includes-tv`, `ms-titles-map-tv`, `e-search-tv`, `e-ids-tv`, `e-popular-tv`, `e-profile-known-tv`.
Every `content_type = 'movie'` filter I removed could go unnoticed. The app has only movies today, so nothing is wrong yet, but the table's key is `(tmdb_id, content_type)`, so a movie and a show can share an id. Add TV fixtures before TV rows are ever seeded: one TV row with its own id, and one sharing a movie's id; assert neither appears in candidates, search, quick picks, id lookup or the titles map, and that a profile save still fetches the movie.

### Equivalent mutant

`auth-claim-check-off` removes the check that the rotation's insert and update changed the same number of rows. Both statements use the same condition inside one transaction, so the counts cannot differ through real SQL (reasoned, not reproduced). It is a sensible safeguard; a test would have to fake the counts, so I would not add one.

## Files with no tests

`vitest related` finds no test for these four routes. The `/api/auth/me` and `/api/user/account` URLs do appear in page tests, but those stub the response, so the route code never runs.

| File | What matters | Test to add |
|---|---|---|
| `api/auth/google/callback/route.ts` | state check (CSRF), safe redirect, right user, session cap | (1) wrong `state`: redirects to `/?error=state_mismatch`, token endpoint not called, no session cookie. (2) `returnTo` in the cookie of `https://evil.com`, `//evil.com`, `/\evil.com`, `/%5Cevil.com`: redirect stays on this origin. (3) eleventh sign-in: 10 rows remain and the oldest is gone. (4) returning user: JWT carries the existing id, the refresh cookie's hash matches the session row, email and name are updated. Also worth covering: cancel at Google, missing cookies, failed code exchange, missing claims, database error |
| `api/auth/google/route.ts` | state and verifier cookies, `returnTo` check | cookie state equals the `state` in the redirect URL, the verifier cookie is set, `returnTo=//evil.com` is stored as `/` |
| `api/auth/me/route.ts` | deleted user holding a live JWT | valid JWT with no `users` row returns 401, not 500; plus the G1 cookie check |
| `api/user/account/route.ts` | deletion and cookie clearing | DELETE returns 200, the user row is gone, both cookies have `Max-Age=0`. Also: 401 when signed out, and 500 with no cookie clearing when the database fails |

All seven mutants in these files are caught by the proof tests. Those tests stub only Google's token endpoint, through global `fetch`.

`src/lib/match-errors.ts` has no test of its own but is exercised through the results, ritual and quick pages: 6 of 7 faults were caught. `auth-provider.tsx` and `use-auth.ts` also have no test file of their own; page and nav tests render the provider.

## Tests that prove less than they say

- **Always true:** `src/lib/matching.eval.test.ts:100`, "guards live evals behind RUN_LIVE_EVALS=1". Line 10 defines `RUN_LIVE` as `Boolean(process.env.RUN_LIVE_EVALS)` and line 103 asserts it equals the same expression. It counts as a passing test and cannot fail. Delete it, or assert something about the skipped block.
- **Cannot fail for the stated reason:** the refusal tests and the `max_tokens` test in G5. They do still check the single retry.
- **Fixture too extreme to discriminate:** the two January 2020 month tests in G6.
- **Mock-only assertions:** I searched the mocks, spies and call-count assertions and read the ones around the survivors. I found no test that only asserts what its own mock returned. Mocks sit at real boundaries: the Cloudflare context, Next navigation and fonts, the Anthropic client and `fetch`. Route tests run real SQL in SQLite.
- **Page tests use hand-written API bodies.** That is reasonable, but nothing checks that the routes return the same shape or the same `kind` values.

## Small defects noticed on the way

- **First second of the month is not counted (minor, comparison reproduced).** `src/lib/movie-sessions.ts:152` compares against `...T00:00:00Z`, but stored times have milliseconds. As text, `00:00:00.500Z` sorts before `00:00:00Z`, so a match in the first second of a month is left out of the cap. Fix: use `'%Y-%m-01T00:00:00.000Z'`. Failing test: a row at exactly the month start should count.
- **A `%` in `returnTo` breaks sign-in (minor, reproduced).** The callback calls `decodeURIComponent` on a cookie value that Next has already decoded. `returnTo=/groups/join/50%` ends at `/?error=state_parse` instead of signing in. Generated invite codes never contain `%`, so this needs a mistyped link. Fix: remove the extra decode in both places, and keep `validateReturnTo` after parsing.

## Suggested order

1. G1 and the callback tests: they protect sign-in for everyone.
2. G2, G3 and G4: data loss, session length and deletion privacy.
3. G5 to G11, then the low group. Add the TV fixtures when TV work starts.

## Files

- Mutation script: `/tmp/claude-0/s/413670249651/scratchpad/mutate.mjs` (`--check`, `--baseline`, `--only id,id`, `--redo`)
- Raw results: `/tmp/claude-0/s/413670249651/scratchpad/mutation/results.json`; with the proof tests in place: `/tmp/claude-0/s/413670249651/scratchpad/mutation-proof/results.json`
- Proof tests, 49 in all: `/tmp/claude-0/s/413670249651/scratchpad/mutation/gap-tests/src/lib/gaps.test.ts`, `/tmp/claude-0/s/413670249651/scratchpad/mutation/gap-tests/src/app/gaps.test.tsx`, `/tmp/claude-0/s/413670249651/scratchpad/mutation/gap-tests/src/app/gaps-untested-routes.test.ts`. They are compact proofs; move each case into the file named above and match that file's helpers.

The scratchpad is temporary, so copy anything worth keeping.

## Every mutation

The number after "killed" is how many tests failed. Ids starting `e-` are the second group of probes.

| Id | File | Fault | Outcome |
|---|---|---|---|
| auth-grace-zero | lib/auth.ts | no grace for the losers of a rotation race | killed (3) |
| auth-grace-hour | lib/auth.ts | spent refresh tokens authenticate for an hour | killed (2) |
| auth-jwt-15d | lib/auth.ts | access JWT lives 15 days | killed (7) |
| auth-returnto-slashslash | lib/auth.ts | open redirect via //evil | killed (1) |
| auth-returnto-backslash | lib/auth.ts | open redirect via /\evil | killed (1) |
| auth-cap-counts-spent | lib/auth.ts | cap count includes tombstones | killed (2) |
| auth-cap-evicts-newest | lib/auth.ts | cap evicts the newest sign-in | killed (1) |
| auth-claim-unguarded | lib/auth.ts | spent refresh token can be rotated again (replay) | killed (4) |
| auth-claim-check-off | lib/auth.ts | inconsistent rotation claim goes unnoticed | **SURVIVED** |
| auth-grace-ignores-expiry | lib/auth.ts | expired session authenticates inside grace | killed (1) |
| auth-prune-inside-grace | lib/auth.ts | prune destroys tokens still inside grace | **SURVIVED** |
| auth-prune-throws | lib/auth.ts | failed prune fails the rotation | killed (1) |
| auth-cookie-not-secure | lib/auth.ts | auth cookies lose Secure | killed (1) |
| auth-cookie-not-httponly | lib/auth.ts | auth cookies readable from JS | killed (2) |
| auth-unknown-refresh-clears | lib/auth.ts | race loser wipes the winner's cookies | killed (2) |
| auth-expired-row-kept | lib/auth.ts | expired session row never deleted | **SURVIVED** |
| auth-replacement-expiry | lib/auth.ts | rotated session lasts under 4 days | **SURVIVED** |
| rl-off-by-one | lib/rate-limit.ts | one extra hit allowed | killed (7) |
| rl-scope-shared | lib/rate-limit.ts | all scopes share one bucket | killed (1) |
| rl-key-shared | lib/rate-limit.ts | all users share one bucket | killed (4) |
| rl-prune-live-rows | lib/rate-limit.ts | prune erases the live window | killed (5) |
| rl-match-max | lib/rate-limit.ts | daily match cap effectively gone | killed (2) |
| rl-match-window | lib/rate-limit.ts | daily cap resets every 24 minutes | killed (2) |
| rl-search-max | lib/rate-limit.ts | TMDB search cap effectively gone | killed (2) |
| db-chunk-over-limit | lib/db.ts | IN list exceeds D1's 100 params | killed (4) |
| log-email-unredacted | lib/log.ts | email fields reach the log | killed (1) |
| me-monthly-retry | lib/match-errors.ts | retry offered when it cannot work | killed (1) |
| me-daily-retry | lib/match-errors.ts | retry offered when it cannot work | killed (1) |
| me-roundlimit-retry | lib/match-errors.ts | retry offered when it cannot work | killed (1) |
| me-thin-no-loosen | lib/match-errors.ts | thin results has no way out | killed (2) |
| me-overloaded-missing | lib/match-errors.ts | overloaded falls to the default heading | **SURVIVED** |
| me-default-no-retry | lib/match-errors.ts | unknown failure is a dead end | killed (3) |
| m-discover-off | lib/matching.ts | discovery mode offers known titles | killed (1) |
| m-removed-return | lib/matching.ts | rejected titles come back | killed (4) |
| m-dealbreaker-off | lib/matching.ts | dealbreaker genres offered | killed (2) |
| m-cap-ignores-referenced | lib/matching.ts | candidate cap exceeded | **SURVIVED** |
| m-pool-includes-tv | lib/matching.ts | TV rows in the pool | **SURVIVED** |
| m-referenced-includes-tv | lib/matching.ts | TV row with a colliding id enters via a profile | **SURVIVED** |
| m-weight-inverted | lib/matching.ts | rough-day favours the wrong person | killed (2) |
| m-weight-privacy-generic | lib/matching.ts | 3+ groups lose the privacy instruction | **SURVIVED** |
| m-cc-kept | lib/matching.ts | control characters reach the prompt | killed (46) |
| m-cf-kept | lib/matching.ts | bidi/zero-width reach the prompt | killed (106) |
| m-pipe-kept | lib/matching.ts | forged candidate fields | killed (9) |
| m-surrogate-split | lib/matching.ts | clamp splits an emoji | killed (15) |
| m-removed-cap-direction | lib/matching.ts | newest rejections dropped first | killed (2) |
| m-taste-ignores-dealbreakers | lib/matching.ts | dealbreakers-only profile marked empty | killed (1) |
| m-duplicate-recs | lib/matching.ts | same film twice | killed (1) |
| m-score-unclamped | lib/matching.ts | score outside 0-100 | killed (2) |
| m-thin-two | lib/matching.ts | two picks accepted | killed (3) |
| m-sort-ascending | lib/matching.ts | worst pick ranked first | killed (8) |
| m-validate-tension | lib/matching.ts | bad tensionPoints reach the renderer | killed (1) |
| m-validate-explanation | lib/matching.ts | bad explanation reaches the renderer | killed (1) |
| m-403-unmapped | lib/matching.ts | 403 becomes a generic 500 | killed (1) |
| m-5xx-only-529 | lib/matching.ts | plain 5xx becomes a generic 500 | killed (1) |
| m-refusal-parsed | lib/matching.ts | refused turn parsed as an answer | **SURVIVED** |
| m-three-attempts | lib/matching.ts | third billed call | killed (4) |
| m-thin-retried | lib/matching.ts | thin results billed twice | killed (1) |
| m-sdk-timeout | lib/matching.ts | ten-minute hang | killed (1) |
| m-sdk-retries | lib/matching.ts | up to 12 billed calls | killed (1) |
| m-max-tokens | lib/matching.ts | every answer truncated | killed (1) |
| ms-caller-not-member | lib/movie-sessions.ts | outsider opens a session on any group | killed (3) |
| ms-flag-nonmember | lib/movie-sessions.ts | unknown member flags accepted | killed (2) |
| ms-flag-spreads | lib/movie-sessions.ts | caller's rough day set on everyone | killed (4) |
| ms-solo-threshold | lib/movie-sessions.ts | couples matched as solo | killed (3) |
| ms-solo-counts-deleted | lib/movie-sessions.ts | deleted partner still counted | killed (1) |
| ms-month-is-year | lib/movie-sessions.ts | monthly cap counts the whole year | **SURVIVED** |
| ms-round-number | lib/movie-sessions.ts | round numbers off by one | killed (13) |
| ms-removed-oldest-first | lib/movie-sessions.ts | exclusion order reversed | killed (2) |
| ms-provenance-guard | lib/movie-sessions.ts | corrupt round breaks every later round | killed (7) |
| ms-titles-map-tv | lib/movie-sessions.ts | TV row hydrates a movie pick | **SURVIVED** |
| ms-solo-insert-strict | lib/movie-sessions.ts | double-tap solo throws | killed (1) |
| ac-regexp-unescaped | lib/account.ts | name with metacharacters | **SURVIVED** |
| ac-no-left-boundary | lib/account.ts | name scrubbed out of longer words | **SURVIVED** |
| ac-case-sensitive | lib/account.ts | differently-cased name survives | **SURVIVED** |
| ac-shared-name | lib/account.ts | survivor's own name scrubbed | killed (1) |
| ac-explanation-kept | lib/account.ts | deleted name survives in explanations | killed (3) |
| ac-overlap-kept | lib/account.ts | deleted name survives in the overlap | killed (2) |
| ac-fixed-sentinel | lib/account.ts | second deletion in a session fails | killed (3) |
| ac-initiator-kept | lib/account.ts | deleted user id kept on sessions | killed (1) |
| ac-unparseable-aborts | lib/account.ts | one corrupt round blocks deletion | killed (1) |
| g-solo-joinable | lib/groups.ts | personal group joinable | killed (3) |
| g-detail-nonmember | lib/groups.ts | any user reads any group | killed (1) |
| g-ismember-any-user | lib/groups.ts | membership true for anyone | killed (2) |
| g-solo-listed | lib/groups.ts | __solo__ appears in the list | killed (1) |
| g-leave-everyone | lib/groups.ts | leaving removes everyone | killed (3) |
| g-leave-solo | lib/groups.ts | personal group abandonable | killed (1) |
| g-rejoin-replaces | lib/groups.ts | rejoining resets joined_at and member order | **SURVIVED** |
| c-limit | lib/cron-handler.ts | subrequest budget blown | killed (2) |
| c-staleness | lib/cron-handler.ts | titles refreshed too eagerly | killed (1) |
| c-order | lib/cron-handler.ts | tail of the catalog starves | killed (2) |
| c-batch-size | lib/cron-handler.ts | one bad row loses the whole run | killed (1) |
| c-count-statements | lib/cron-handler.ts | refreshed counts statements, not rows | killed (1) |
| c-attempt-unstamped | lib/cron-handler.ts | failed titles hold their slots | killed (3) |
| c-failure-swallowed | lib/cron-handler.ts | failed cron reported successful | killed (1) |
| t-cast-order | lib/tmdb.ts | billing order ignored | killed (1) |
| t-region | lib/tmdb.ts | wrong country's streaming | killed (2) |
| t-error-status | lib/tmdb.ts | a 404 looks like an outage | killed (4) |
| t-append | lib/tmdb.ts | refresh wipes streaming data | killed (1) |
| f-flags-all-sent | lib/session-flow.ts | unset flags sent as set | **SURVIVED** |
| f-profile-half-load | lib/session-flow.ts | failed title load erases the lists on save | **SURVIVED** |
| f-404-as-error | lib/session-flow.ts | missing session offers a pointless retry | killed (1) |
| f-kind-dropped | lib/session-flow.ts | error taxonomy lost | killed (10) |
| f-empty-200 | lib/session-flow.ts | 200 without a session id has no message | **SURVIVED** |
| x-left-group | api/movie-sessions/[id]/match/route.ts | ex-member spends the budget | killed (2) |
| x-round-cap | api/movie-sessions/[id]/match/route.ts | an eleventh round | killed (1) |
| x-monthly-boundary | api/movie-sessions/[id]/match/route.ts | kill switch at 0 still allows a call | killed (2) |
| x-daily-unrecorded | api/movie-sessions/[id]/match/route.ts | daily cap never fills | killed (2) |
| x-kept-provenance | api/movie-sessions/[id]/match/route.ts | client can keep any title | killed (1) |
| x-removed-provenance | api/movie-sessions/[id]/match/route.ts | client can exclude any title | killed (3) |
| x-removed-order | api/movie-sessions/[id]/match/route.ts | this round's rejections truncated first | killed (2) |
| x-hydration-fails | api/movie-sessions/[id]/match/route.ts | paid round lost to a hydration failure | killed (1) |
| x-headers | api/movie-sessions/[id]/match/route.ts | rotated cookies dropped | **SURVIVED** |
| x-kept-unvalidated | api/movie-sessions/[id]/match/route.ts | unbounded id list | killed (1) |
| y-latest-round | api/movie-sessions/[id]/route.ts | reload shows round one | killed (1) |
| y-corrupt-served | api/movie-sessions/[id]/route.ts | corrupt blob reaches the renderer | killed (1) |
| y-headers | api/movie-sessions/[id]/route.ts | rotated cookies dropped | **SURVIVED** |
| z-headers | api/movie-sessions/route.ts | rotated cookies dropped | **SURVIVED** |
| z-moodtext-length | api/movie-sessions/route.ts | unbounded mood text | killed (1) |
| p-headers | api/user/profile/route.ts | rotated cookies dropped | **SURVIVED** |
| p-rate-unrecorded | api/user/profile/route.ts | save limit never fills | **SURVIVED** |
| p-404-unavailable | api/user/profile/route.ts | dropped title says try again | killed (3) |
| p-skipped-watchlist | api/user/profile/route.ts | watchlist keeps an unresolvable id | killed (1) |
| p-upsert-column | api/user/profile/route.ts | dealbreaker edits silently lost | killed (1) |
| p-upsert-services | api/user/profile/route.ts | streaming edits silently lost | killed (1) |
| q-headers | api/titles/search/route.ts | rotated cookies dropped | **SURVIVED** |
| q-wildcards | api/titles/search/route.ts | %% dumps the catalog | killed (2) |
| q-merge-cap | api/titles/search/route.ts | merged list exceeds ten | **SURVIVED** |
| q-local-metered | api/titles/search/route.ts | local hits spend TMDB quota | killed (2) |
| h-list-headers | api/groups/route.ts | rotated cookies dropped on GET | **SURVIVED** |
| h-create-headers | api/groups/route.ts | rotated cookies dropped on POST | **SURVIVED** |
| h-detail-headers | api/groups/[id]/route.ts | rotated cookies dropped | **SURVIVED** |
| h-leave-headers | api/groups/[id]/leave/route.ts | rotated cookies dropped | **SURVIVED** |
| j-headers | api/groups/join/route.ts | rotated cookies dropped | **SURVIVED** |
| j-unmetered-miss | api/groups/join/route.ts | code enumeration unmetered | killed (1) |
| o-graced-tokens | api/auth/logout/route.ts | graced token outlives logout | killed (3) |
| n-callback-state | api/auth/google/callback/route.ts | OAuth CSRF check gone | **no tests** |
| n-callback-returnto | api/auth/google/callback/route.ts | open redirect after sign-in | **no tests** |
| n-callback-session-cap | api/auth/google/callback/route.ts | session cap never enforced | **no tests** |
| n-callback-user-id | api/auth/google/callback/route.ts | returning user signed in as nobody | **no tests** |
| n-google-verifier | api/auth/google/route.ts | sign-in can never complete | **no tests** |
| n-me-deleted-user | api/auth/me/route.ts | deleted user gets a 500, not a 401 | **no tests** |
| n-account-cookies | api/user/account/route.ts | deleted account keeps its cookies | **no tests** |
| r-removed-slice | app/results/[sessionId]/page.tsx | newest rejections dropped | killed (1) |
| r-carry-dropped | app/results/[sessionId]/page.tsx | earlier rejections forgotten | killed (1) |
| r-ratings-kept | app/results/[sessionId]/page.tsx | old ratings leak into the next round | killed (1) |
| r-kept-slice | app/results/[sessionId]/page.tsx | over 50 kept ids 400s | **SURVIVED** |
| r-weight-note-others | app/results/[sessionId]/page.tsx | note shown in a solo session | killed (1) |
| r-leftgroup-enabled | app/results/[sessionId]/page.tsx | ex-member can keep submitting | killed (1) |
| w-save-error-advances | app/ritual/page.tsx | failed save still advances | **SURVIVED** |
| w-stale-session | app/ritual/page.tsx | new mood matched against the old session | killed (1) |
| w-member-flags | app/ritual/page.tsx | partner's rough day lost | killed (1) |
| w-retry-new-session | app/ritual/page.tsx | retry opens a second session | killed (1) |
| k-tag-limit | app/quick/page.tsx | fourth quick tag accepted | killed (2) |
| k-roughday-lost | app/quick/page.tsx | rough-day toggle ignored | killed (2) |
| k-toggle-hidden | app/quick/page.tsx | toggle hidden when the group fails to load | killed (1) |
| i-invite-on-failure | app/tonight/page.tsx | failed load says you have no groups | killed (1) |
| v-code-from-link | app/groups/page.tsx | pasted link rejected | killed (1) |
| v-reload-wipes | app/groups/page.tsx | failed reload empties the list | **SURVIVED** |
| d-confirm-word | app/profile/page.tsx | account deletable without confirming | killed (1) |
| d-stale-saved | app/profile/page.tsx | Saved shown over unsaved edits | killed (1) |
| e-max-tokens-parsed | lib/matching.ts | truncated turn parsed as an answer | **SURVIVED** |
| e-provider-auth-missing | lib/match-errors.ts | provider_auth falls to the default heading | killed (1) |
| e-search-tv | api/titles/search/route.ts | TV rows in the picker | **SURVIVED** |
| e-ids-tv | api/titles/search/route.ts | TV row resolves a saved movie id | **SURVIVED** |
| e-popular-tv | api/titles/search/route.ts | TV rows in the quick picks | **SURVIVED** |
| e-profile-known-tv | api/user/profile/route.ts | TV row suppresses enrichment of a movie id | **SURVIVED** |
| e-ritual-group-failure | app/ritual/page.tsx | failed group load runs as solo | **SURVIVED** |
