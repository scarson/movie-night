# Pre-launch security review

**Date:** 2026-12-22. **Code reviewed:** `268de16`. **Scope:** auth, sessions, authorization, invites, rough-day privacy, SQL, input limits, logs, headers, deletion, spend, prompt injection, and the claims in `docs/security/*.md` and the privacy page.

**Result:** no critical finding: no account takeover, SQL injection, XSS or cross-tenant read was found. Six significant findings and five minor ones. **Fix S1 to S6 before sharing the URL.** The live prompt-injection pass (`docs/security/prompt-injection.md` §4) is also still open, and only it can settle whether the model leaks rough-day weighting.

"Reproduced" means I ran the real modules or route handlers against the repo's in-memory D1 (`node:sqlite`), with Google and Anthropic stubbed. Nothing was run against a deployed Worker or real D1. The script is throwaway: `/tmp/claude-0/s/413670249651/scratchpad/security-review/repro.test.ts`.

| ID | Severity | Location | Defect | Evidence |
|---|---|---|---|---|
| S1 | significant | `src/lib/auth.ts:68-78` | Tab, LF or CR in `returnTo` gives an open redirect after Google sign-in | reproduced |
| S2 | significant | `src/lib/account.ts:73,82`, `src/lib/matching.ts:396-397,439` | The deletion name scrub does nothing on realistic rounds | reproduced with synthetic rounds; id cause confirmed in saved Sonnet output |
| S3 | significant | `src/lib/movie-sessions.ts:285` | After someone leaves, remaining members can still run rounds on their live profile | reproduced |
| S4 | significant | `src/lib/rate-limit.ts:71-90` | Parallel requests bypass the daily match limit by far more than "one" | reproduced on the fake; real D1 reasoned |
| S5 | significant | `src/lib/movie-sessions.ts:150-152` | The monthly spend cap ignores paid rounds that fail | reproduced |
| S6 | significant | `src/app/privacy/page.tsx` | Several privacy statements are false | code read |
| S7 | minor | `src/app/api/auth/google/callback/route.ts:27,60` | Double decoding lets a link choose the OAuth `state` | reproduced; login CSRF appears blocked by Google's PKCE check |
| S8 | minor | `src/lib/account.ts:135-157` | Deletion keeps free text, solo history and rate-limit rows | reproduced, except solo history (code read) |
| S9 | minor | `src/lib/groups.ts:104-119` | Someone who left can rejoin with the old code, and nobody can stop them | code read |
| S10 | minor | `next.config.ts`, `public/_headers` | No security headers on any page | code read |
| S11 | minor | all JSON routes | No body-size check before parsing | code read |

---

## Significant

### S1. Open redirect through sign-in

`validateReturnTo` rejects `//` and backslashes, but not control characters. The WHATWG URL parser deletes tab, LF and CR, so `new URL("/\t/evil.example", base)` resolves to `https://evil.example/`.

**Reproduced** through both route handlers, for `%09`, `%0A` and `%0D`:

```
/api/auth/google?returnTo=/%09/evil.example
cancel at Google  -> Location: https://evil.example/
successful login  -> Location: https://evil.example/?justSignedIn=true
```

**Impact.** A link on the real domain goes through the real Google screen and lands on an attacker's page, which can show a fake "sign in again". No token or code leaks. `VC8` in the 2026-08-01 bug hunt marked this path closed; that is wrong.

**Fix.** Resolve, then compare origins, and return the normalised path:

```ts
const base = "https://internal.invalid";
let url: URL;
try { url = new URL(returnTo, base); } catch { return "/"; }
if (url.origin !== base) return "/";
const path = url.pathname + url.search + url.hash;
return path.startsWith("//") ? "/" : path;
```

Keep the existing prefix and backslash checks. The last line matters: `/.//evil.example` normalises to the path `//evil.example`.

**Failing test.** `validateReturnTo` returns `/` for `"/\t/evil.example"`, `"/\n/evil.example"`, `"/\r/evil.example"` and `"/.//evil.example"`; plus a callback test that `Location` stays on the request origin.

### S2. The "[deleted user]" scrub fails on realistic data

This is a defect in the B5 fix. It has three independent causes.

1. **The model is never told the user ids.** The prompt asks for entries "identified by their userId" (`matching.ts:396-397`), but the member block prints only `Member: ${name}`. **Reproduced:** the ids are absent from the assembled prompt. The saved Sonnet outputs in `dev/research/bakeoff-arms/sonnet-raw-*.json` show the result: every one that parses has `"userId": "iris"` and `"theo"`, while the spike script that defines those personas uses `u-iris` and `u-theo`. So `member.userId === userId` never matches and the name field is not replaced.
2. **That mismatch then disables the prose scrub.** The user's own entry has the same name and a "different" id, so `sharedWithSurvivor` is true and the prose pass is skipped. **Reproduced:** `ai_response` keeps every occurrence of the name, and the log says `scrub_name_shared_with_member`.
3. **Even with correct ids, coverage is partial.** `tensionPoints` is never scrubbed, although it is where the model names people ("Iris rules out horror while Theo rules out war", `sonnet-raw-5.json`). Only the full current Google name is matched, so prose saying "Alice" survives for "Alice Smith". Both **reproduced**. How often Sonnet shortens names is unmeasured, because the saved personas have single-word names. A name changed since the round is missed too (reasoned).

**Impact.** The deletion screen and the privacy page both promise the name is replaced. An ex-partner's results page keeps showing it. The tests pass because their fixtures use matching ids, full names and a name-free `tensionPoints`.

**Fix.** Stop asking the model for identity. Give each member a server-made label (`M1`, `M2`), have the model use it in the id field and in prose, store the label-to-user mapping with the round, and resolve names at render. This is the render-time approach already recommended in `2026-08-01-name-scrub-collateral.md`, and it removes the collateral-damage problem too. It changes the prompt and stored shape, so it needs Sam's decision, and is cheapest before any production rounds exist.

*Smaller interim fix:* overwrite `userId` and `name` server-side after parsing, include `tensionPoints` and `sharedVibes` in the scrub, and also match the first name. It still misses other name variants.

**Failing test.** Delete a user whose round has a model-made `userId`, a two-word name, the first name in prose, and the name in `tensionPoints`. Assert that neither name form appears in the stored JSON.

### S3. Leaving a group does not stop use of your profile

The B2 fix checks that the *caller* is still a member. The profiles sent to the model still come from `session_members JOIN users LEFT JOIN profiles`, with no check on the *other* people.

**Reproduced:** `u1` leaves and then edits their profile; `getMatchRoundContext` for the old session returns `u1` with the new content.

**Impact.** After a breakup, the remaining partner can open an old session and press Regenerate, up to that session's 10 rounds, for a fresh summary of the ex's *current* taste. They can steer it with feedback text. The remediation decision (§10) says analysis from post-split data is not covered by the join promise; this is the other half of that case.

**Fix.** Add `JOIN group_members gm ON gm.group_id = <session group> AND gm.user_id = sm.user_id` to `sessionMembersStatement`. Derive `solo` for the round from the filtered list, or a remaining single member gets a group prompt. Leave history reads alone.

**Failing test.** Two members, one leaves, the other runs a match: the prompt has one member block, and none of the leaver's tags.

### S4. The rate limiter does not hold under parallel requests

`withinRateLimit` counts, then `recordRateLimitHit` inserts separately. The comment says a caller "can slip one extra operation past the ceiling". The real bound is however many requests count before the first insert lands.

**Reproduced on the fake:** 200 parallel calls against the 30/day rule admitted 200. Real D1 will interleave differently, so expect fewer, but not one.

**Impact.** One account can create many sessions and fire a burst. At the repo's modelled ~$0.076 a round, 200 rounds is about $15. The monthly cap does not stop the burst, since it counts rows written only after each call finishes. Anthropic's own rate limits would cut some of it. Sequential use after the burst is blocked for 24 hours. The accepted races were accepted on a "one extra call" basis, which does not hold for this limit.

**Fix.** One atomic statement, admitted when `meta.changes === 1`; it also saves a round trip:

```sql
INSERT INTO rate_limit_log (scope, key, at)
SELECT ?, ?, ? WHERE (SELECT COUNT(*) FROM rate_limit_log
  WHERE scope = ? AND key = ? AND at >= <window>) < ?
```

**Failing test.** 200 parallel attempts admit exactly `rule.max`.

### S5. The monthly cap does not count failed paid rounds

`matchesThisMonthStatement` is commented "Count of matching calls made this calendar month", but counts `recommendations` rows, which exist only for successful rounds.

**Reproduced:** with `MONTHLY_MATCH_LIMIT=1`, 12 `thin_results` rounds made 12 model calls and the cap never fired. The 10-round session limit did not move either.

**Impact.** The cap is the app's global spend ceiling, and it does not bound spend when rounds fail. This can be forced: if every candidate is removed by dealbreaker genres, the route still calls Claude with an empty CANDIDATES list, which cannot succeed (**reproduced**). Each account remains limited to 30 a day (subject to S4), but sign-up is open and there is no working ceiling across accounts. `MONTHLY_MATCH_LIMIT=0` does still stop everything.

**Fix.** Count attempts, not results: write a row before the model call and count those. `rate_limit_log` is pruned at 24 hours for the `match` scope, so it cannot be reused as is. Return `thin_results` without calling the model when fewer than 3 candidates remain. Set a hard spend limit in the Anthropic console as the backstop.

**Failing tests.** Limit 1 with a failing first round: the second request gets `monthly_cap` and no model call. All candidates excluded: no model call.

### S6. False or incomplete statements on the privacy page

| Statement | What the code does |
|---|---|
| "No user data is ever sent to TMDB" | Title-search text is forwarded to TMDB when fewer than 3 local titles match (`titles/search/route.ts`). Posters load straight from `image.tmdb.org` (`poster.tsx`), so TMDB's image host gets the visitor's IP, browser details and which posters they view. `layout.tsx:49` preconnects on every page, including for signed-out visitors. |
| Name, email and avatar are "used only to sign you in" | Name and avatar are shown to group members. The name is sent to Anthropic in every round. |
| "Your group's taste profiles and tonight's mood" go to Anthropic | Names and written refinement feedback go too. |
| The profile is "visible to members of your group" | The UI shows a model-written summary, not the raw lists. This overstates exposure, so it is harmless but inaccurate. |
| "Here is everything the app collects" | Cloudflare is not mentioned. Invocation logs are on at 100% sampling with up to 7 days' retention. Per Cloudflare's docs they include the URL with query string and can include client IP headers, so search text and invite codes in `/groups/join/<code>` are logged. |
| "Deleting your account removes all of your personal data" | See S2 and S8. |

**Fix.** Correct the copy; Sam should approve the wording. Proxying posters would be needed only to keep the TMDB sentence as written.

**Failing test.** Copy tests would only pin wording. Add a checklist line instead: any new outbound host or log field requires a privacy-page check.

---

## Minor

### S7. The OAuth `state` can be chosen by a link

`request.cookies.get()` already decodes the cookie, and the callback decodes it again. A `returnTo` containing an encoded quote therefore breaks out of its JSON string and adds a second `state` key, which wins.

**Reproduced:** starting at `/api/auth/google?returnTo=/%2522%252C%2522state%2522%253A%2522KNOWN`, the callback accepts `state=KNOWN` and issues a session.

This defeats the state check, but login CSRF also needs the attacker's code to pass PKCE. Google's engineers state that the token endpoint errors when a `code_verifier` arrives for a code issued without a challenge ([OAuth WG post](https://mailarchive.ietf.org/arch/msg/oauth/0VQxo2SG7iBEKezBEtybi9yu4uM/)). I did not test that live. So PKCE is currently the only working protection.

**Fix.** Remove both `decodeURIComponent` calls and confirm sign-in in the Workers preview, since cookie handling there has surprised this project before. **Failing test:** the request above must end in `state_mismatch`.

### S8. What deletion leaves behind

- **Reproduced:** `mood_text`, `steering_feedback` and `rate_limit_log` rows keyed by the real user id all remain. Those rate-limit rows are pruned only when the same user writes again, which never happens.
- **Code read:** the `solo-<userId>` group, its sessions and their recommendations remain, though nobody else shares them. This contradicts the copy's "records shared with your group" reasoning.
- **Reproduced:** another device's session token works for up to 15 minutes after deletion. A solo-session request in that window fails, but recreates an orphan `solo-<userId>` group row.
- **Reasoned:** a round in progress during deletion is saved after the scrub, with the name in it.

**Fix.** In the deletion batch, delete the user's `__solo__` group (it cascades) and their `rate_limit_log` rows, and blank `mood_text` on sessions they started. `steering_feedback` has no author column, so either blank it for their sessions or disclose it. **Failing test:** after deletion, no table contains the user id or the seeded name.

### S9. Old invite codes readmit people who left

Codes never expire, by design. But every member can see the code, so an ex can leave, keep it and rejoin later. They then see names and avatars, and are included in new sessions. There is no way to change a code or remove a member; the only remedy is for everyone else to start a new group. The uncapped group size is already recorded elsewhere.

**Fix.** Smallest useful step: a "new invite link" action for members, and automatic code rotation when someone leaves. **Failing test:** after a member leaves, their old code returns 404.

### S10. No security headers

`next.config.ts` is empty. `public/_headers` sets only caching, and Cloudflare [does not apply it to Worker responses](https://developers.cloudflare.com/workers/static-assets/headers/), so page headers must be set in Next config or the Worker.

Real exposure is low: there is no HTML sink, and `SameSite=Lax` means a cross-site frame loads signed out. **Fix:** set `frame-ancestors 'none'`, `nosniff`, a referrer policy and HSTS through `headers()` in `next.config.ts`. A strict script CSP needs nonces and can wait. **Failing test:** a smoke check for those headers on `/`.

### S11. No body-size check

Every JSON route calls `request.json()` before checking size; field limits apply only afterwards. All these routes require sign-in, so this is a signed-in user wasting Worker memory. **Fix:** a shared JSON reader that stops at about 64 KB while reading, not one that trusts `Content-Length`. **Failing test:** an oversized body returns 413.

---

## Documentation claims to correct

- `auth.ts:67`: "prevent open redirects" is untrue until S1 is fixed.
- `rate-limit.ts:71`: "one extra operation" (S4).
- `movie-sessions.ts`: "Count of matching calls made" (S5).
- `abuse-surface.md`: says replay is limited by the state cookie; S7 shows the state is attacker-selectable. It also says there is "no cross-account data flow to exploit", but a victim signed in to an attacker's account would save their taste profile there.
- `prompt-injection.md`: the header says prompt version `p1.2`; the code is `p1.3`.

## Checked and clean

- **ID token:** decoded without signature verification, which is acceptable because it comes directly from Google over TLS. Accounts link on Google's `sub`, never on email.
- **Sessions:** 122-bit refresh tokens, stored hashed; rotation is transactional; the grace path issues no cookies. A missing or empty `JWT_SECRET` fails closed (**reproduced**), though a very short one is accepted, so follow the `openssl` step in `docs/deploy.md`.
- **Cookies:** `HttpOnly`, `SameSite=Lax`, and `Secure` on HTTPS.
- **CSRF:** every signed-in state change is POST, PUT or DELETE, so `Lax` withholds the cookies cross-site. There is no second layer such as an `Origin` check. A cross-site form can probably clear a victim's cookies through logout; that is a nuisance only.
- **Authorization:** group detail, session read, match, session creation, leave, profile and account routes all scope to the caller. Unknown and forbidden ids look the same. An ex-member can read later rounds of a session they belonged to; S3's fix keeps their own data out of those.
- **Invite codes:** 54^8 combinations and a per-user limit make guessing impractical, even allowing for S4. Joining needs an explicit click.
- **Rough day:** the API returns only the caller's own flag. The weighting note is shown only to them. No log line, error or status code depends on the flag, and I found no timing difference in our own code. Model output remains the open risk.
- **SQL:** all request values are bound; interpolated parts are constants or placeholders.
- **Output:** no `dangerouslySetInnerHTML`, and no link built from model or TMDB text.
- **Logs in code:** no tokens, email addresses or response bodies are deliberately logged. Raw error objects are logged in several `catch` blocks; I found no secret in them by reading.
- **Prompt construction:** sanitising, length limits and guardrail placement match the security doc.

## Not covered

No deployed Worker, real D1, real Google or real Anthropic calls. Dependency advisories were not re-checked; `docs/security/dependencies.md` dates from August and should be refreshed before launch.
