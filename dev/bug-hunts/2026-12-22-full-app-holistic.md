# Bug Hunt Report — Full App, Holistic

**Date:** 2026-12-22 · **Base:** `268de16` (worktree `audit-base`) · **Method:** `code-bug-hunter-holistic`

## Scope

Read in full: every non-test source file under `src/` (pages, components, hooks, routes, lib, types,
config), `worker.ts`, all of `migrations/`, `scripts/seed.ts` and `scripts/seed-lib.ts`, plus the parts
of `scripts/preflight-lib.ts` that point an operator at the seed. The other scripts (spikes, bake-off
scoring, smoke) were only grepped. Prior hunt, open decisions and remediation decisions were checked so
their items, false positives and accepted races are not re-reported.

The analysis followed values across boundaries: client state against the API contract, prompt against
parser against stored blob against renderer, and each B1–B15 fix against the thing it was meant to close.

**"Reproduced"** means a throwaway vitest run against the real modules (fake D1, real route handlers,
real React components; only Anthropic/TMDB/`next/navigation` stubbed), in
`/tmp/claude-0/s/413670249651/scratchpad/holistic/{server.test.ts,client.test.tsx}`. The scripts print
the observed values rather than asserting them. No live model, deployed Worker or real browser was used.
**"Reasoned"** means traced in code only.

| ID | Severity | Defect | Evidence |
|---|---|---|---|
| H1 | critical | Account deletion scrubs nothing: the model is never told the userIds the scrub matches on | reproduced |
| H2 | significant | "Show me different options" sends a byte-identical prompt | reproduced |
| H3 | significant | A member who left still has their live profile sent to the model | reproduced |
| H4 | significant | After deleting an account the user lands on the signed-in hub | reproduced |
| H5 | significant | `seed.ts --remote` seeds the local database and exits 0 | reasoned (wrangler source read) |
| H6 | significant | Short-title films ("Her", "It", "Up") cannot be found or added | reproduced |
| H7 | minor | Permanently failing titles still re-take a refresh slot every week | reproduced |
| H8 | minor | "Saved" is shown over edits that were not saved | reproduced |
| H9 | minor | Sign out does nothing, silently, when the request or D1 fails | reproduced |
| H10 | minor | One transient `/api/auth/me` failure ejects a signed-in user | reproduced |
| H11 | minor | Dealbreakers "handled by the prompt" have no rule in the prompt | reproduced (absence); effect reasoned |
| H12 | minor | Quick match by a non-member claims a group match, then offers a retry that cannot work | reasoned |
| H13 | minor | A malformed invite link gets no way out | reasoned |
| H14 | minor | Every OAuth failure is invisible to the user | reasoned |

## Bugs

### H1. Account deletion scrubs nothing, because the model is never told the ids the scrub matches on

**Location:** `src/lib/matching.ts:439` (member block), `:396-397` (instruction);
`src/lib/account.ts:73` and `:82-91` (consumers)
**Severity:** critical (an irreversible privacy action does not do what it says, for ordinary rounds)
**Status:** reproduced. The B5 fix is defeated.

**Evidence.** The system prompt says members are *"identified by their userId"*, and the schema requires
`tasteMap.members[].userId`. The member block carries only the name:

```ts
return `Member: ${name}${emptyNote}      // matching.ts:439 — PromptMember.userId is never read
```

So the model invents an id. `parseMatchingResponse` checks only that it is a string, and it is stored.
`scrubNameFromRounds` then trusts it twice:

1. `member?.userId === userId` (`account.ts:73`) never matches, so the structured name stays.
2. `sharedWithSurvivor` (`account.ts:82-87`) looks for an entry whose `userId` differs and whose name is
   the same. The departing user's **own** entry satisfies that, so they are mistaken for a surviving
   namesake and the whole prose pass is skipped (`:89-90`).

Reproduction: real match route, model reply using ids `iris`/`theo`, then `deleteAccount` for Theo. The
prompt contained neither UUID. After deletion "Theo Park" still appeared **9 times** in the stored round
and `[deleted user]` **0 times**; the only trace was a `scrub_name_shared_with_member` log line, which
misdescribes what happened.

This is what models really return. The repo's own samples used this prompt with ids `u-iris`/`u-theo`;
all 36 effort-sweep outputs and all 16 bake-off outputs, 8 of them Sonnet, came back as
`iris`/`Iris`/`theo`/`Theo`. `dev/research/2026-08-01-subscription-arm-bakeoff.md:65` recorded it as
*"worth knowing before anyone writes code that trusts that field to match a database id"*.
`account.ts` already did.

**Impact.** The user types "delete", is told their name is replaced (`profile/page.tsx:250-254`,
`privacy/page.tsx:89-91`), and it is not. The other members of those sessions can still read it. The `users` row is then
deleted, so the scrub cannot simply be re-run.

**Why tests missed it.** `account.test.ts` and `match/route.test.ts` hand-write responses containing the
real database ids, a state the real caller cannot produce.

**Fix.** Two independent changes, both worth making:
1. *Make the id true.* Give each block a short handle (`Member 1 [m1]: …`), ask for that handle, and map
   it back to the real `userId` server-side after parsing. Treat a missing or unknown handle as
   `malformed`. Bump `PROMPT_VERSION`.
2. *Stop using model output as identity in the scrub.* Decide `sharedWithSurvivor` from
   `session_members JOIN users`, not from the blob.

This also affects open decision #7: the render-time name resolution recommended there needs a correct
stored `userId`, so change 1 is a prerequisite. Its supporting document's claim that the structured
rewrite is *"keyed on `userId`, always exact"* (`name-scrub-collateral.md:21`) is false. There were no
production rounds as of the last handoff, so no backfill should be needed if this lands first.

**Failing tests.** (a) Build a prompt and assert every member's handle appears in its own block.
(b) Run the match route with a reply using only information present in the prompt, delete the account, and
assert the name appears nowhere in `ai_response`.

---

### H2. "Show me different options" sends a byte-identical prompt

**Location:** `src/lib/matching.ts:360-378`; `src/app/api/movie-sessions/[id]/match/route.ts:162-163,
205-211`; label at `src/components/refine-panel.tsx:15`
**Severity:** significant
**Status:** reproduced (identical request); effect on picks partly reasoned

**Evidence.** With no ratings and no note, the button is enabled and reads *"Show me different options →"*;
the panel says *"or just ask for a different set"*. The client sends empty lists. `refinementNote` and
`steeringNote` are then both empty, so round 2's request equals round 1's exactly
(`JSON.stringify` equal in the reproduction).

The same gap affects the other three labels. The prompt never lists the previous round:

- Steering only: *"Their feedback on the previous recommendations … less like the second one"* reaches a
  model that has not been shown any previous recommendations.
- Ratings only: *"fresh suggestions that weren't in the previous round"* is unfollowable; unrated picks
  from that round are not named.

The route already holds the data: `recommendedTmdbIds` is loaded and used only to validate client ids.

**Impact.** Any difference comes from sampling alone. In the repo's effort sweep, repeats of one identical
prompt shared **80%** of their picks on average (36 pairs, minimum 67%). That is GPT-5.6, not the
production model, so treat it as indicative. The user spends one of 10 rounds, and the owner one paid
call, on largely the same list.

**Fix.** Pass the latest round's unrated titles into the prompt as "already shown, not rejected; prefer
others unless they are clearly the best fit", and name the previous picks whenever steering is present.
Keep that list separate from rejections: excluding everything shown would shrink the pool permanently.
Whether "different" should be a hard filter is a product call for Sam.

**Failing test.** In `match/route.test.ts`, run two rounds with empty input and assert the second prompt
names round 1's titles and differs from the first.

---

### H3. A member who left the group still has their live profile sent to the model

**Location:** `src/lib/movie-sessions.ts:285-295`; gate at
`src/app/api/movie-sessions/[id]/match/route.ts:96-99`
**Severity:** significant (privacy). The B2 fix covers one direction only.
**Status:** reproduced

**Evidence.** B2 stops the **leaver** from running a round. It does not remove the leaver from a round the
**remaining** member runs. `sessionMembersStatement` joins `session_members` to `users` and the current
`profiles` row, never `group_members`. The gate's comment says a round runs on *"the remaining members'
present-day profiles"*; the query does not enforce that.

Reproduction: B leaves, then changes their vibes to `POST-SPLIT-VIBE`; A regenerates the old session; the
request returned 200 and the prompt contained `POST-SPLIT-VIBE`.

**Impact.** After a split, the remaining partner can open an old results URL and get a fresh taste map and
write-up from the other person's post-split profile, up to 10 rounds per session. The decision record
(`2026-08-01-remediation-decisions.md` §10) names exactly this as not covered by what the joiner agreed to:
*"deriving a new analysis from post-split data"*.

**Fix.** Join `group_members` on the session's `group_id` in `sessionMembersStatement`, and derive `solo`
from the resulting member list rather than from `getSessionForMember.member_count`, or the solo prompt and
the member list will disagree. Leave the session GET alone.

**Failing test.** In `match/route.test.ts`: `leaveGroup(u2)`, update u2's profile, match as `u1`, assert the
prompt contains neither u2's name nor vibes, and uses the solo wording.

---

### H4. After deleting an account, the user lands on the signed-in hub

**Location:** `src/app/profile/page.tsx:141`; `src/app/page.tsx:27-31`;
`src/components/auth-provider.tsx:32-49`
**Severity:** significant
**Status:** reproduced with the real `AuthProvider`, `Nav`, landing, hub and profile components and a
stand-in router

**Evidence.** On success the page calls `router.replace("/")`, a client-side navigation. `AuthProvider`
lives in the root layout and fetches `/api/auth/me` once, so `user` is still set. The landing page
redirects any signed-in user to `/tonight`. Observed navigation: `['/', '/tonight']`, heading
*"Alice, who's watching tonight?"*, the user's name still in the nav, and the alert *"Couldn't load your
groups — you can still watch solo."* `signOut` avoids this by assigning `window.location.href`.

**Impact.** Straight after an irreversible deletion, the app greets the person by name and shows an error.
The reasonable conclusion is that deletion failed. Every action from there returns "Unauthorized" until a
reload.

**Fix.** Use `window.location.href = "/"`, or expose one "session ended" action on the auth context shared
with `signOut`.

**Failing test.** The existing test asserts `replace` was called with `"/"`, which pins the bug. Render
profile, landing and hub under one `AuthProvider` with a stateful router and assert the final screen is
the signed-out landing page.

---

### H5. `seed.ts --remote` seeds the local database and exits 0

**Location:** `scripts/seed.ts:135`
**Severity:** significant (blocks launch; no user data at risk)
**Status:** reasoned, from reading the installed wrangler's source. Not run against Cloudflare.

**Evidence.**

```ts
["wrangler", "d1", "execute", "movie-night-db", ...(local ? ["--local"] : []), "--file=scripts/seed.sql"]
```

`remote` only decides whether wrangler runs; `--remote` is never passed. In the installed wrangler 4.105.0,
`executeSql` ends `return remote || preview ? await executeRemotely(…) : await executeLocally(…)`, so
omitting both flags means local.

**Impact.** `docs/deploy.md` §5 gives this as the production seed command. It fetches the catalog, writes it
to the developer's local D1 and reports success, while production stays empty and every match returns
`thin_results`. `npm run preflight -- --remote` does catch the empty table, but its remedy
(`preflight-lib.ts:329`) is this same command, so the operator loops.

**Fix.** Pass `--remote` when `remote` is set, and reject `--local --remote` together. Move argument
building into `seed-lib.ts` so it can be tested.

**Failing test.** `wranglerSeedArgs({ remote: true })` contains `--remote` and not `--local`.

---

### H6. Short-title films cannot be found or added

**Location:** `src/app/api/titles/search/route.ts:124-146`
**Severity:** significant
**Status:** reproduced with a constructed catalog; how many real titles are affected depends on the seed

**Evidence.** Local search is a substring match ordered by popularity, limited to 10. TMDB is consulted only
when fewer than 3 local rows match. A film disappears in two ways:

- **In the catalog but outranked.** With `Her` seeded beside ten more popular titles containing "her"
  ("The Others", "Brother Bear", "The Godfather"…), searching `Her` returned those ten, not `Her`, and made
  no TMDB call.
- **Not in the catalog.** Three unrelated substring hits are enough to suppress TMDB. "It", "Up", "Us",
  "Big" and "Saw" are all likely cases.

The exact title is already the most specific query the user can type, so there is no refinement that helps,
and nothing says results were cut off.

**Impact.** Someone cannot add a favourite film to their profile, which is the main input to matching.

**Fix.** Order by exact match, then prefix, then popularity
(`ORDER BY title = ? COLLATE NOCASE DESC, title LIKE ? || '%' DESC, popularity DESC`), and call TMDB when
there are fewer than 3 hits **or** no exact title match. The second condition raises TMDB traffic while
typing; the existing `titleSearch` limit bounds it, but its sizing comment would need revisiting.

**Failing tests.** The ten-plus-`Her` catalog returns `Her` first; three substring hits with no exact match
still consult TMDB.

---

### H7. Permanently failing titles still re-take a refresh slot every week

**Location:** `src/lib/cron-handler.ts:36-39`; claims at `:111-112` and
`migrations/0003_title_refresh_attempt.sql:1-4`
**Severity:** minor
**Status:** reproduced with an extreme case. The B6 fix is incomplete.

**Evidence.** The attempt stamp drives the 7-day filter, but the sort key is `last_refreshed_at ASC`, which a
failing title never advances. The job is weekly, so by the next run the stamp has normally aged out and
the title sorts first again. With 400 titles, 200 of them always returning 404, three simulated weekly runs
(8 days apart) each fetched the same 200 dead ids and refreshed nothing. The comments say the stamp stops a
failing title holding a slot on every run; that is true only for runs less than 7 days apart, which is what
the existing test exercises.

**Impact.** Each dead title costs one slot of 200 per week, so a handful is harmless. The sweep stops only if
about 200 accumulate.

**Fix.** `ORDER BY last_refresh_attempt_at ASC, popularity DESC`. Correct both comments.

**Failing test.** 250 titles with 50 permanently failing; rewind 8 days between runs; assert every healthy
title is refreshed before any failing one is retried.

---

### H8. "Saved" is shown over edits that were not saved

**Location:** `src/app/profile/page.tsx:116-128, 176-181`; same root in `src/app/ritual/page.tsx:133-149`
**Severity:** minor
**Status:** reproduced (profile page); ritual variant reasoned

**Evidence.** The editor stays live during a save. `onChange` resets the state only when it is already
`"saved"`, so an edit made while it is `"saving"` changes nothing, and completion then sets `"saved"`.
Observed: MUBI ticked mid-save, the PUT carried `streamingServices: []`, and the page showed MUBI ticked
beside "Saved". The code's own comment calls a standing "Saved" over unsaved edits *"worse than no
confirmation"*. Saves that enrich new titles take seconds (the rate-limit comment measures about 4.2s at
the ceiling), so the window is real.

In the ritual, the mid-save edit stays in `draft`, the step advances, and the mood screen's summary shows
vibes the match will not use.

**Fix.** Compare the draft at completion with the one that was sent; if they differ, return to `"idle"`. In
the ritual, stay on step 0 or save again. Disabling the editor during the save is a simpler alternative.

**Failing test.** Hold the PUT open, toggle a chip, release, assert "Saved" is absent.

---

### H9. Sign out does nothing, silently, when the request or D1 fails

**Location:** `src/components/auth-provider.tsx:56-59`; `src/app/api/auth/logout/route.ts:14-45`
**Severity:** minor
**Status:** reproduced (route throw and client rejection separately)

**Evidence.** The route's header says it *"Always returns 200 regardless of auth state"*. Its D1 calls have no
`try`, so a D1 error throws before `clearAuthCookies`. On the client, a network failure rejects inside
`signOut`; both callers use `void signOut()`, so there is no redirect and no message. On a 500 the client
does redirect to `/`, but the cookies survive and the landing page sends the user back to `/tonight`,
signed in.

**Impact.** On a shared device, someone may believe they signed out when they did not.

**Fix.** Wrap the D1 work so cookies are always cleared, and log the failure (the server-side refresh row then
survives until expiry, but this browser no longer holds the token). On the client, catch the rejection and
show that sign-out failed; do not redirect as if it worked.

**Failing tests.** Route with a failing D1 still returns the clearing cookies; `signOut` with a rejecting
fetch surfaces an error.

---

### H10. One transient `/api/auth/me` failure ejects a signed-in user

**Location:** `src/components/auth-provider.tsx:36-41`
**Severity:** minor
**Status:** reproduced

**Evidence.** `setUser(res.ok ? … : null)` treats a 500 like a 401, and the `catch` does the same for a
network error. Every gated page then calls `router.replace("/")`. A stubbed 500 on `/tonight` navigated to
`/` with "Sign in" in the nav. The results page carefully separates "missing" from "error", but this runs
first, so its retry screen is never reached.

**Impact.** Opening a results URL during a brief D1 or network blip drops the user on the landing page and
loses the URL. No screen in the app lists past sessions, so they may not get back to it.

**Fix.** Only a 401 means signed out. Retry other failures once, then expose an `error` state that gated pages
render as "try again" instead of redirecting.

**Failing test.** `/api/auth/me` returns 500: assert no navigation occurs.

---

### H11. Dealbreakers "handled by the prompt" have no rule in the prompt

**Location:** claims at `src/lib/matching.ts:135-136` and `src/config/tags.ts:17-19`; prompt at
`src/lib/matching.ts:415-426`
**Severity:** minor (effect unmeasured)
**Status:** absence reproduced; behavioural effect reasoned

**Evidence.** Genre dealbreakers with a TMDB equivalent are filtered in code. "True Crime", "Superhero", all
mood tags and every custom entry are left to the prompt, according to both comments. For members with taste
saved, the system prompt contains no mention of dealbreakers at all. The model sees only a
`- Dealbreakers: …` line in the member block. The profile page describes them as *"Anything that's off the
table, whatever else is going for it"*, and its own example is a custom one, "animal death".

A capable model will probably infer the meaning, so this is a missing guarantee rather than an observed
failure. The rough-day note raises the stakes: it tells the model to weight one member more heavily "when
the profiles conflict", with nothing exempting the other's dealbreakers.

**Related.** Streaming services are collected under *"Where you can actually watch tonight"*, but there is no
rule about them and candidate lines carry no availability, so the answer cannot affect a pick.

**Fix.** Add a critical rule: never recommend a film that matches any member's dealbreakers, regardless of
weighting. Bump `PROMPT_VERSION` and add an eval case. Decide separately whether streaming should influence
matching or the hint should change.

**Failing test.** The system prompt contains a dealbreaker rule whenever any member has one.

---

### H12. Quick match by a non-member claims a group match, then offers a retry that cannot work

**Location:** `src/app/quick/page.tsx:70-77, 94, 224-229`; `src/app/api/movie-sessions/route.ts:91-95`
**Severity:** minor · **Status:** reasoned

**Evidence.** `fetchGroup` returns `null` for both a 404 and a transient failure. With a bookmarked or
restored `/quick?group=…` for a group the user has left, the page says *"the match is still for the whole
group"*, which is false. Submitting returns 403 with no `kind`, so `framingFor(null)` offers "Try again",
which always fails, and there is no link elsewhere. `/ritual` has the matching problem: *"Reload to try
again"* for a permanent 404.

**Fix.** Have `fetchGroup` return ok/missing/error, as `fetchSessionResults` does. On "missing", say the user
is not in the group and link to `/tonight`. Add `kind: "left_group"` to the creation 403.

**Failing test.** Group GET 404 on `/quick`: assert no whole-group claim and a way out.

---

### H13. A malformed invite link gets no way out

**Location:** `src/app/groups/join/[code]/page.tsx:51-56`; `src/app/api/groups/join/route.ts:35-38`;
`src/app/groups/page.tsx:37-40`
**Severity:** minor · **Status:** reasoned

**Evidence.** The page's comment says *"404 is the only answer about the code"*. The route answers **400**
for a code that is not 8 valid characters, such as a link truncated by a chat app. The page treats that as
transient, so the user sees "Invalid invite code format" and a Join button that can never succeed, without
the "check the link" advice written for this case. (The 403 it also checks is never returned.)

Separately, after signing in through an invite the address bar reads `…/join/CODE?justSignedIn=true`.
Pasting that URL into "Join with a code" yields `CODE?justSignedIn=true`, which fails the format check.

**Fix.** Treat 400 as terminal; have `inviteCodeFrom` drop any query or fragment.

**Failing tests.** A 400 renders the advice and the link; the pasted URL above posts the bare code.

---

### H14. Every OAuth failure is invisible to the user

**Location:** `src/app/api/auth/google/callback/route.ts:53, 64, 70, 78, 94, 107, 117, 141, 193`
**Severity:** minor · **Status:** reasoned; no page or component reads the parameter (grep)

**Evidence.** Nine branches redirect with `?error=…`. Nothing displays it. For a gated `returnTo` such as
`/tonight`, the page then redirects to `/` and drops the parameter as well.

**Impact.** Someone completes Google consent and arrives at the landing page with no explanation. If the
cause persists, such as blocked cookies, they loop.

**Fix.** Redirect sign-in failures to `/?error=…` and render one short message there, chosen from a fixed list
of codes and never echoing the parameter.

**Failing test.** The landing page with `?error=code_exchange` shows an alert.

## Design Concerns

- **A lost response buys a second round.** If the connection drops during a match (a phone locking during a
  15–45s call), the round may still complete and be stored. "Try again" on `/ritual` and `/quick` then runs
  another paid round, which by H2 has the same prompt. Checking the session GET for a stored round first
  would recover the one already paid for. Reasoned, not reproduced.
- **Keeps last one round.** Ratings clear after each round (`results/[sessionId]/page.tsx:101`), and stored
  `kept_tmdb_ids` are never read back, so a film kept in round 1 can vanish in round 3 unless re-hearted.
  The label says "Kept **for the next round**", so this matches the copy; removals, by contrast, accumulate.
  Nothing checks that a kept film was actually returned.
- **The write-up is not reconciled with the list.** `parseMatchingResponse` drops unknown ids and duplicates,
  but `conversational` can still discuss a dropped film.
- **A tiny candidate pool still makes a paid call.** With fewer than 3 candidates, `thin_results` is certain,
  yet the call is made and a daily slot spent. An early `thin_results` would give the same answer for free.
- **Failed enrichment is stamped as fresh.** `seed.ts` writes `last_refreshed_at = now` even when the detail
  fetch failed and streaming is empty. The comment in `seed-lib.ts:70-74` ("an attempt and a success both")
  is untrue for those rows. No date is shown for them, so the effect is only a delayed refresh.
- **Blank names.** Google's `name` is optional and most screens fall back to "You", but the nav menu button
  has no accessible name when the name is blank and an avatar is present (`nav.tsx:47-71`).

## Checked and clean

- **B1/B4 rotation** (`auth.ts:156-256`): reads precede writes, the insert/update pair is one batch with
  matching predicates, losers re-read `rotated_at`, expiry is honoured inside the grace window.
- **B3 exclusions:** newest first in SQL and in the union; `selectCandidates` filters removed ids, including
  ones on members' own lists; the client's 50-entry cap keeps the newest.
- **B7 kill switch:** `0`, negative and unparseable limits behave as commented.
- **B8/B9:** the weighting note uses only the viewer's flag; deleted members do not count toward `solo`.
- **B10 limits:** picker caps match the server for titles, tags, mood text and steering.
- **B11:** changing the mood clears the session id; a plain retry reuses it.
- **B12/B13:** a hydration failure returns the stored round; both read and write paths use one validator.
- **B15 solo group:** sequential idempotent inserts; the unique invite code settles the race.
- **Rough-day privacy:** no response serialises another member's flag; the prompt refers to the favoured
  member by position. Toggle direction is right on the ritual's member steps and on the mood step.
- **Error kinds:** every matching error kind has an HTTP mapping and a framing entry.
- **Loading narrative:** `PhasedLoading` completes once, cannot navigate on a failed match, and remounts
  cleanly on retry.
- **Rendering:** AI text reaches the DOM only as React text nodes; title and tag keys are safe with duplicates.
- **Reduced motion, title-search response ordering, leave-group focus handling:** no defects found.
- **SQL:** every variable-length `IN` list is chunked; no `datetime()` comparisons.
- **OAuth `returnTo`:** validated on the way in and again from the cookie.

## Proposed testing-pitfalls additions

Not applied: this review was told to write only this file.

- **§7:** *A model-response fixture may contain only what the prompt gave the model.* If a stubbed reply holds
  a database id, assert the prompt contained it. (H1 passed every test because fixtures supplied real ids.)
- **§8:** *After a revocation, test both sides.* Assert what the person who left can do, and what others can
  still do with that person's data. (H3)
- **§9 or a new client section:** *Test navigation outcomes through the destination page*, not by asserting a
  mocked `replace` call. (H4)
- **§4:** *Test a scheduled job at its real interval*, not only back to back. (H7)
