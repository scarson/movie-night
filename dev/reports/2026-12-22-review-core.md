# Review of the December changes: core, routes, migrations, scripts

Range: `268de16..1709075`, limited to `src/lib/{matching,movie-sessions,account,rate-limit,match-errors,log,cron-handler,tmdb,groups}.ts`, `src/types/`, `src/app/api/movie-sessions/**`, `src/app/api/titles/**`, `migrations/`, `scripts/`, `src/test/` and their tests. The branch moved on during the review; the only later commits touching these paths add or change tests, and I did not review those.

"Reproduced" means a scratch test or script showed it. "Reasoned" means read from the code only. The scratch tests drive the real route handlers and library functions over the repo's fake D1 with the Anthropic client stubbed.

## Findings

### 1. Medium: a round saved while an account is being deleted keeps the deleted person's name and id (reproduced)

`src/lib/account.ts:77` (`scrubNameFromRounds`) and `:167` (the deletion batch); the guard is `insertRecommendation` in `src/lib/movie-sessions.ts`.

- The scrub reads the session's rounds, updates them one at a time, and only then does the batch delete the user row.
- `insertRecommendation` refuses a round only once the user row is gone. A round that lands after the scrub's read and before the batch is stored, and nothing scrubs it afterwards.
- The session GET serves the latest round, so the partner sees the name. The batch also anonymises `session_members`, so no later pass can find the round.

Evidence: with an insert placed just before the batch, round 1 was scrubbed; round 2 kept `"userId":"u2","name":"Alex Kim"` and the prose, with the user row gone.

The window is one round trip per stored round plus a few, so it is short, but it grows with history and the leak is permanent. The existing test covers only a deletion that finishes before the insert.

Fix: collect the session ids and names first, scrub, run the batch, then scrub those same sessions again. After the batch no new round naming the person can be stored, so the second pass is complete. The second pass cannot look sessions up through `session_members`.

### 2. Medium: a first name survives deletion when its stored case differs from the prose (reproduced)

`src/lib/account.ts:38`, `namePatterns`.

The full name is matched in any case, the first name only in its stored case. Google names are often all lower or all upper case, and a model will usually write "Alex".

| Stored name | Prose after deletion |
|---|---|
| `alex kim` | `Alex, this one is yours.` |
| `ALEX KIM` | `Alex, this one is yours.` |
| `Alex Kim` | `[deleted user], this one is yours.` |

Fix: match the first name as stored and also in title case. "will" as an ordinary word still survives for "Will Byers".

### 3. Medium: a custom mood tag is typed text, and deletion keeps it (reproduced)

`src/lib/account.ts:189`, the `UPDATE movie_sessions` in the batch.

- The batch blanks `mood_text` but not `mood_vibes`. The mood screen has a free-text tag field ("Add your own, e.g. rainy Sunday"), stored in `mood_vibes`.
- After the starter deleted their account the row still held `["Cozy","alex's birthday week"]`. The session GET returns it and the results page prints it.
- The privacy page says "whatever was typed about the mood is erased from the ones you started", which is false for these tags.

Fix: drop entries that are not presets in `src/config/tags.ts`, or set `mood_vibes = '[]'`.

### 4. Low to medium: a partner leaving mid-ritual tells the person still there that they left (reproduced)

`src/app/api/movie-sessions/route.ts:88-96`; thrown from `src/lib/movie-sessions.ts` :110.

`createMovieSession` throws the same error when the caller is not a member and when a `memberFlags` key is not. The range gave that error `kind: "left_group"`. If the partner's rough-day toggle is on and they leave, or delete their account, before submit, the caller gets 403 "You're not a member of this group" with `retry: false`. "Back to the mood" keeps the same flags, so submitting again fails the same way. Only going back to `/tonight` helps.

The misleading message is older than the range; the range added the `left_group` kind and removed the retry.

Fix: ignore flags for people no longer in the group, or give that case its own error and kind.

### 5. Low: refusals by the monthly cap use up the caller's daily allowance (reproduced)

`src/app/api/movie-sessions/[id]/match/route.ts:171` and `:186`.

The daily slot is claimed first, then the monthly one. When the monthly claim is refused, the daily slot stays spent although no model call was made. With `MONTHLY_MATCH_LIMIT=0`, 30 attempts gave `monthly_cap` and the 31st `daily_limit`; after raising the limit the person was still refused, with 0 model calls made. Before the range the monthly check came first and cost nothing.

Fix: claim both in one conditional statement, or delete the daily row when the monthly claim is refused.

### 6. Low: a hearted film can be both "KEEP" and forbidden, and can cost a paid round (reproduced with a stubbed model)

`src/app/api/movie-sessions/[id]/match/route.ts:146`, `acceptedKeptIds`.

Kept ids are filtered against shown and removed films, not against the candidate list. If someone adds a genre dealbreaker between rounds, the prompt says KEEP Film 1 while Film 1 is missing from CANDIDATES and the new rule calls dealbreakers absolute. A reply that obeyed KEEP for three films lost one to validation and returned `thin_results`, with the round paid for. The missing filter is older; the absolute rule makes the contradiction explicit. Whether the real model would obey KEEP is not tested.

Fix: also filter kept ids by the candidate ids.

### 7. Low: title search now waits on TMDB for most partial words (reproduced)

`src/app/api/titles/search/route.ts:147`, `needsTmdb`.

Three local hits used to answer at once. Now TMDB is asked unless one hit is the exact title. With TMDB hanging, a query with 5 local hits took 4,005 ms, the full `TMDB_TIMEOUT_MS`. The extra lookups are intended; the wait during an outage is the side effect.

Fix: pass a shorter deadline for search when there are already enough local hits.

### 8. Low: documentation that is now wrong

- `docs/deploy.md:105` says re-applying `0004` is a no-op. Since `0005`, it drops `idx_movie_sessions_group` again (reproduced). `0005` must be re-run after it. From reading `preflight-lib.ts`, the preflight should report the missing index.
- `docs/security/prompt-injection.md` §2 says 37 payloads x 15 surfaces, 603 cases. The file now has 38 and 17. §1.2 has no row for the two shown-title surfaces, which its own §6 requires, and row 5 names `recommendedTmdbIds`, which no longer exists.
- The new markers (`The previous round recommended`, `Rounds before that also showed`) are not in `expectStructureIntact`, which PROMPT-2 asks for. The line-count check still catches a forged line, so this is a gap in the rule, not a hole.

## Older than the range, for information

- The match route's comment says the round-limit race costs "one extra ~$0.04 call". 40 parallel requests at round 10 ran 30 model calls and stored 39 rounds (reproduced). The daily limit is what stopped it. A per-session `claimRateLimitSlot` would close it.
- Someone who left a group can still open the evening, and the GET serves the latest round, including rounds run after they left (reasoned).

## Checked, nothing found

- **SQL on real D1.** Run against local workerd D1, not only the fake: 40 parallel claims against a limit of 5 admitted 5; the conditional round insert reported 1 and 0 changes correctly; deleting a solo group cascaded to its sessions and rounds; the long-title search worked.
- Timestamp comparisons, null handling, the 100-parameter limit and statement sizes in the changed queries.
- **Rough-day flag:** not in any response or log line I read, and the prompt note still carries no name.
- **Member ids:** invented, missing, duplicated and extra ids are all rejected before storage.
- **Injection:** the two new prompt fields are sanitised, clamped and in the corpus.
- **`member_deleted`:** the retry it offers works.
- Refresh ordering, the seed upsert, seed target handling, the preflight comment fix, and the local fixture and provider scripts (read, not run).
- **Tests:** 1,235 passed in the 22 files covering this area. I read the changed tests in the core files and found none that only assert a mock. I did not repeat the mutation run.

## Not checked

- The live model evals (no key), so nothing here says how the model responds to the new wording.
- Production D1 and real network timing.

Scratch files: `/tmp/claude-0/s/413670249651/scratchpad/review-core/` (`repro.test.ts`, `d1.mjs`).
