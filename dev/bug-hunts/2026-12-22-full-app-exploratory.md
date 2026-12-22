# Bug Hunt Report: full app, exploratory

**Date:** 2026-12-22. **Code:** `268de16` (`.claude/worktrees/audit-base`). **Method:** `code-bug-hunter-exploratory`.
All paths are relative to the repo root; line numbers are from `268de16`.

"Reproduced" means a throwaway script ran the real code and showed the defect. "Reasoned" means read, not run.
Scripts: `/tmp/claude-0/s/413670249651/scratchpad/exploratory/` (`t/lib.test.ts`, `t/ui.test.tsx`, `seedrun/`, `wr/`).
That directory is session scratch, so the evidence that matters is quoted here.

## Scope

**Explored deeply:** `src/lib/{auth,account,matching,movie-sessions,groups,rate-limit,cron-handler,tmdb,session-flow,db}.ts`, every
route under `src/app/api/`, `migrations/`, `worker.ts`, `scripts/{seed,seed-lib,preflight,preflight-lib}.ts`. These hold the
auth, money, deletion and multi-step write paths.
**Read, followed only where a thread led:** all pages under `src/app/`, `title-search`, `tag-picker`, `taste-map`, `refine-panel`,
`ranked-list`, `mood-screen`, `phased-loading`, `progress-steps`, `auth-provider`, `nav`, `poster`, `reduced-motion`.
**Not examined:** fonts, `globals.css`, the control-class and chip styling components, `smoke*.ts`, the provider-spike scripts.
No live Anthropic, Google, TMDB or remote-D1 call was made, and the full test suite was not run.

## Bugs

| ID | Severity | Location | Defect | Evidence |
|---|---|---|---|---|
| X1 | significant | `src/lib/matching.ts:397,439`; `src/lib/account.ts:73,82` | The model is never given `userId`, so the deletion scrub never matches and leaves the name everywhere | reproduced |
| X2 | significant | `src/lib/account.ts:104` | The scrub skips `tensionPoints`, which name members in every usable Sonnet sample | reproduced |
| X3 | significant | `scripts/seed.ts:135` | `--remote` seeds the local database | reproduced |
| X4 | significant | `src/lib/auth.ts:68-76` | `validateReturnTo` is an open redirect via tab, CR or LF | reproduced |
| X5 | significant | `src/lib/movie-sessions.ts:285-294` | A member who left still has their live profile fed into new rounds | reproduced |
| X6 | significant | `src/app/profile/page.tsx:141` | After deleting an account, the user lands on `/tonight`, greeted by name | reproduced |
| X7 | minor | `src/app/api/titles/search/route.ts:128` | A title query over 48 bytes exceeds D1's `LIKE` limit and returns 500 | reproduced |
| X8 | minor | `src/lib/account.ts:40` | A name changed since the round was stored is not scrubbed from prose | reproduced |
| X9 | minor | `scripts/seed.ts:113-122` | A failed enrichment wipes streaming data and stamps it as fresh | reproduced |

### X1. The deletion scrub does nothing, because the model never sees the ids it is keyed on
**Location:** `src/lib/matching.ts:396-397` and `:439`; `src/lib/account.ts:73` and `:82-98`
**Severity:** significant. It is the most important finding here: it affects every deletion, and deletion is irreversible.

**Evidence.** The system prompt requires one tasteMap entry per member "(identified by their userId)". The member block is only
`Member: ${name}`. No user id appears anywhere in the prompt (checked on a built prompt), so the model invents one.

The scrub added for B5 trusts that field twice:
- `account.ts:73` replaces the structured name only when `member.userId === userId`. That is never true.
- `account.ts:82` treats any entry with a different `userId` and the same name as a surviving namesake, and then skips the
  whole free-text pass. The departing user's own entry satisfies this, so they are mistaken for their own namesake.

The repo already recorded the premise as false. `dev/research/2026-08-01-subscription-arm-bakeoff.md` says "No model echoed the real
`userId`" and warns against code that trusts it. The scrub had been committed about five hours earlier (`94e4f95`, then `92b726e`),
and the two were never connected. All 8 stored Sonnet samples return `iris`/`theo` where the fixture ids are `u-iris`/`u-theo`.

Reproduction, using a stored Sonnet sample through `parseMatchingResponse`, `insertRecommendation` and `deleteAccount`:
```
occurrences of the name: before 21, after 21
log: {"event":"scrub_name_shared_with_member", ...}
```
The same code with hand-written real ids scrubs correctly. `account.test.ts` uses ids like that (`u1`, `u2`), which is why it passes.

**Impact.** The delete dialog and the privacy page both promise the name becomes "[deleted user]". The ex-partner keeps seeing it
in every tab. The log line reports a harmless namesake, so an operator would not notice either.

**Fix.** Make the server own identity. Emit a short key per member block (`m1`, `m2`), require exactly one entry per key in
`parseMatchingResponse`, and rewrite the key to the real `userId` before persisting. Bump `PROMPT_VERSION`. Do it before launch,
because rounds stored earlier cannot be repaired by id. Open decision #7's proposed `{{member:<userId>}}` tokens rest on the same
false premise and need the same keys.

**Failing test.** Run a round with a stubbed model that returns ids it could have derived from the prompt, delete the account, and
assert the name is absent from `ai_response`. A second test: every identifier the prompt tells the model to use appears in the prompt.

### X2. Tension points are never scrubbed, even when the ids are right
**Location:** `src/lib/account.ts:95-126`
**Severity:** significant

**Evidence.** The free-text pass covers `conversational`, `overlap.summary`, member `summary` and `explanation`. It omits
`overlap.tensionPoints`, `overlap.sharedVibes`, `primaryVibes` and `genreAffinities`. In the control run with correct ids, the one
surviving occurrence was in `tensionPoints`. In the 5 stored Sonnet samples that parse, 12 of 12 tension points name a member.

**Impact.** Fixing X1 alone still leaves the name under "Where it pulls" on the taste map.

**Fix.** Apply the scrub to every model-authored string, walking the document as `sanitizeStrings` does, but skipping `userId`.
**Failing test.** Put the name in every string field of a round and assert that none survive deletion.

### X3. `seed.ts --remote` writes to the local database
**Location:** `scripts/seed.ts:135`; instructions at `docs/deploy.md:160` and `scripts/preflight-lib.ts:329`
**Severity:** significant. It blocks the documented launch path.

**Evidence.** Only `--local` is ever forwarded: `...(local ? ["--local"] : [])`. Running the script with `--remote`, stubbed TMDB and a
fake `npx` printed `wrangler d1 execute movie-night-db --file=scripts/seed.sql`. Wrangler 4.105.0 (the pinned version) runs that
locally: I ran the same unflagged command and read the inserted row back with `--local`.

**Impact.** The operator sees success while production `titles` stays empty, so every match fails after paying for a model call.
Preflight does catch the empty catalog, but its remedy is this same command, so following it loops. `docs/deploy.md` records remote
`titles` as empty on 2026-08-01.

**Fix.** Forward `--remote`, and reject both flags together as `preflight.ts` does.
**Failing test.** Move the argument list into `seed-lib.ts` and assert that a remote target contains `--remote`.

### X4. `validateReturnTo` allows an open redirect
**Location:** `src/lib/auth.ts:68-76`; used by `new URL(returnTo, request.url)` throughout `src/app/api/auth/google/callback/route.ts`
**Severity:** significant

**Evidence.** The check rejects `//` and backslashes. The URL parser removes tab, CR and LF before parsing, so `/<TAB>/evil.example`
passes the check and then resolves as `//evil.example`. Driving both real route handlers with a mocked Cloudflare context:
```
GET /api/auth/google?returnTo=%2F%09%2Fevil.example%2Fx
GET /api/auth/google/callback?error=access_denied  ->  307  https://evil.example/x
```
CR and LF behave the same. This run used the cancel path; the success path builds its URL the same way from the same value (reasoned).

**Impact.** A link on the app's own domain, passing through Google's real consent screen, can deliver someone to a look-alike page. No
token or cookie leaks. The previous hunt listed this as verified clean (VC8); that conclusion was wrong.

**Fix.** Resolve against a fixed dummy origin and return `/` if the origin changes, otherwise return `pathname + search + hash`.
**Failing test.** Add `/\t/evil.com`, `/\n/evil.com` and `/\r/evil.com` to the `validateReturnTo` cases.

### X5. Leaving a group does not stop your live profile being used
**Location:** `src/lib/movie-sessions.ts:285-294`; `src/app/api/movie-sessions/[id]/match/route.ts:113`
**Severity:** significant (privacy). B2's fix is incomplete.

**Evidence.** B2 blocked the person who left from running a round. It did not cover the other direction. `sessionMembersStatement`
reads `session_members` joined to current `profiles`, with no `group_members` check. After `leaveGroup` and a later profile edit,
`getMatchRoundContext` still returned the leaver with the edited value: `["Theo Park", ["edited after leaving"]]`.

**Impact.** After a split, the remaining partner can open an old session, press Regenerate, and get a new analysis of the leaver's
current tastes. The B2 decision record says new analysis from post-split data is not covered by the sharing promise. In reverse, the
leaver can still open the session and read rounds run after they left, because the GET serves the latest round.

I found no document accepting this. The test "still lets a current member of the same group run a round" expects the round to
succeed, but does not check whose profile it used.

**Fix.** Restrict prompt members to those with a live `group_members` row, and derive `solo` from that same set so the prompt and flag
agree. Whether a leaver may read rounds created after they left is a product decision for Sam.
**Failing test.** Two members, one leaves, the other runs a round: assert the captured prompt omits the leaver's name and tags.

### X6. Deleting your account sends you to a hub that greets you by name
**Location:** `src/app/profile/page.tsx:141`, with `src/app/page.tsx:27-31` and `src/components/auth-provider.tsx`
**Severity:** significant

**Evidence.** `remove()` calls `router.replace("/")`, a client-side navigation. `AuthProvider` sits in the root layout and fetches the
user once, so its `user` survives. The landing page sees a signed-in user and redirects to `/tonight`. Rendering the real provider and
pages with a mocked router and API gave navigations `["/", "/tonight"]`, the heading "Iris, who's watching tonight?", and the alert
"Couldn't load your groups". `signOut` avoids this by assigning `window.location.href`.

**Impact.** Right after an irreversible deletion, the app looks as if it failed. Every control on the page then returns 401.

**Fix.** Use a full page load, as `signOut` does.
**Failing test.** Render `ProfilePage` inside the real `AuthProvider`, delete, then render `Home` and assert no redirect to `/tonight`.
The existing test asserts only `replace("/")`, which is the defect itself.

### X7. Long title searches return 500
**Location:** `src/app/api/titles/search/route.ts:124-131`
**Severity:** minor

**Evidence.** D1 limits a `LIKE` pattern to 50 bytes ([limits](https://developers.cloudflare.com/d1/platform/limits/)). The two `%` leave
48. On Wrangler's local D1, a 48-byte query matched and a 49-byte one failed with
`LIKE or GLOB pattern too complex: SQLITE_ERROR`. The route turns that into a 500 and never reaches the TMDB fallback.

**Impact.** Typing or pasting "The Lord of the Rings: The Fellowship of the Ring" (49 bytes) clears the results and shows "Couldn't
search right now." At 3 bytes a character, Japanese or Chinese titles fail from the 17th character.

**Fix.** Use `instr(lower(title), lower(?)) > 0`, which has no pattern limit and also makes stripping `%` and `_` unnecessary.
**Failing test.** `fake-d1` uses `node:sqlite`, whose limit is far higher, so teach it this limit first, as it already does for the
100-parameter cap. Then search with a 49-byte title.

### X8. A name changed since the round was stored is not scrubbed
**Location:** `src/lib/account.ts:40`
**Severity:** minor

**Evidence.** The pattern comes from the current `users.name`, which every sign-in refreshes from Google. Stored prose holds the name at
match time. With correct ids and a round stored as "Iris Maiden" for a user now called "Iris Vale", 7 occurrences survived.
Related, reasoned only: Google supplies full names, so prose that says just "Iris" would not match "Iris Vale" either.

**Impact.** Anyone who changed their Google name keeps the old one in their ex-group's history.
**Fix.** Once X1 makes ids reliable, scrub the name stored in that round's own member entry as well as the current one.
**Failing test.** Store a round, rename the user, delete the account, assert the old name is gone.

### X9. A failed enrichment is seeded as a successful refresh
**Location:** `scripts/seed.ts:113-122`; `scripts/seed-lib.ts` (`titleToInsertStatement`)
**Severity:** minor

**Evidence.** When the detail fetch fails, the script continues with empty cast, keywords and streaming, then writes `INSERT OR REPLACE`
with `last_refreshed_at` and `last_refresh_attempt_at` both set to now. With the detail call stubbed to 503, the generated row had
`streaming` = `{}` and both stamps current.

**Impact.** Re-seeding during a TMDB wobble replaces good streaming data with nothing. Because the weekly refresh takes the oldest
`last_refreshed_at` first, those rows go to the back of a queue that takes about five weeks for 1,000 titles.

**Fix.** On failure write `last_refreshed_at` as NULL, so the row sorts first, and do not overwrite an existing row's enrichment.
**Failing test.** Build a statement for an unenriched title and assert that `last_refreshed_at` is NULL.

## Comments and docs that make false claims

These are separate from the bugs above.

- `dev/research/2026-08-01-name-scrub-collateral.md` §1 calls the structured scrub "keyed on `userId`, always exact". See X1.
- `scripts/seed-lib.ts:71` says the seed's stamp is "an attempt and a success both". See X9.
- `src/lib/movie-sessions.ts:149` describes "matching calls made this calendar month". It counts stored rounds, so failed but billed
  calls never reach `MONTHLY_MATCH_LIMIT`. The per-user daily limit does count them.
- `src/app/api/auth/logout/route.ts:2` says "Always returns 200". A D1 error throws before the cookies are cleared. `signOut` ignores the
  status and loads `/`, so the user is still signed in with no message. Reasoned.
- `CLAUDE.md` §Cron says the refresh takes the 200 most popular titles, filtered on `last_refreshed_at`. The code takes the least
  recently refreshed, filtered on `last_refresh_attempt_at`.

## Design Concerns

All reasoned, not reproduced.

- **Deletion during a running match.** A round takes seconds to a minute or more and holds the member's name in memory. If that member
  deletes their account meanwhile, the scrub runs first and the round is then stored with the real name.
- **Paying for a match that cannot succeed.** The match route calls the model even with fewer than 3 candidates, where `thin_results` is
  certain. That is the state of any unseeded database (X3). A check before the call would cost nothing.
- **Kept titles are not guaranteed to be candidates.** In discovery mode, if a member adds a kept film to their watchlist between rounds,
  it leaves the pool while the prompt still says to keep it. The parser would then drop it.

## Checked and clean

- **Refresh rotation (B1, B4).** The insert and update share one predicate and one transaction; the loser re-reads `rotated_at`; pruning
  is outside the batch; the session cap counts and evicts the same rows. No defect found.
- **Session authorization.** GET and match both go through `getSessionForMember`; non-members and unknown ids both get 404; the match
  POST also requires live membership; `memberFlags` keys are checked against the group.
- **Rough-day privacy.** Only the requester's own flag is serialized, and the weighting note names no one.
- **Kept and removed ids.** Filtered against what the session actually showed; removals accumulate newest first (B3).
- **Response parsing.** Unknown and duplicate ids dropped, scores clamped then sorted, corrupt stored rounds degrade safely (B13).
- **Rate limits.** Window comparisons use matching ISO formats, pruning is scoped per rule and key, and a `MONTHLY_MATCH_LIMIT` of 0
  disables matching (B7).
- **Cron.** Attempt and success stamps are separate, failed batches are not resubmitted, and `runScheduled` rethrows (B6).
- **Bound parameters.** Every `IN (...)` query is chunked at 90.
- **Solo groups.** Creation is idempotent (B15), and they cannot be joined or left.
- **Stale sign-in after deletion.** The 15-minute JWT gives no access to sessions, because the membership row has been anonymized.
- **Seed SQL.** Column and value counts match and strings are escaped.
- **Client flows.** Stale search responses are discarded, a failed profile load cannot be saved over, and going back to the mood creates a
  fresh session.

## Suggested testing-pitfalls additions

The skill asks for these to go into `docs/pitfalls/testing-pitfalls.md`. The brief limits me to this one file, so they are listed here.

- **A fixture for model output must only contain what the model could have known.** Hand-written ids hid X1.
- **The D1 fake must enforce every D1 limit the code can hit,** not only the parameter cap (X7).
- **Test leaving a group in both directions:** what the leaver can do, and what others can still do with the leaver's data (X5).
- **Test redirect validation by resolving the URL and comparing origins,** not by checking string prefixes (X4).
- **Test navigation after a destructive action with the real auth provider mounted** (X6).
