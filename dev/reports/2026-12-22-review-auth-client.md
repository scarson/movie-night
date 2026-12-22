# Review: auth, Worker entry, client pages (2026-12-22)

Range `268de16..HEAD`, limited to `worker.ts`, `next.config.ts`, auth/user/groups routes, pages,
components and `docs/deploy.md`. HEAD moved during the review: it began at `1709075` and the last
commit read in full was `6f8c3e0`. `8e477e6` (header and button spacing) was only skimmed.

"Reproduced" means the failure was observed. "Reasoned" means it follows from the code only.

How it was reproduced: two scratch Workers served the existing `.open-next` build with their own
empty D1, one through the generated worker and one through the server handler as `worker.ts` did
before. Playwright ran against the first. Tests and mutations ran in a scratch export of HEAD.

## Findings

### 1. Medium: a failed sign-in now loses the invite the person arrived with (reproduced)

`src/app/api/auth/google/callback/route.ts:51-57`, `src/app/page.tsx:99`

Before this range, `missing_code`, `code_exchange`, `token_decode`, `missing_claims`,
`user_not_found` and `db_error` redirected to `returnTo` with `?error=`. All now go to `/?error=…`,
without `returnTo`. The landing button always signs in to `/tonight`.

Scenario: open `/groups/join/AB23CDEF` signed out, sign in, and the code exchange fails once.
Observed (using a callback with no code): the browser lands on `/?error=missing_code`, and
"Sign in with Google" requests `/api/auth/google?returnTo=%2Ftonight`. The retry succeeds and the
person is on `/tonight`, in no group, with the invite gone.

The comment giving the reason ("every other page sends a signed-out visitor there") is false for
`/groups/join/[code]` and `/privacy`, which both render signed out.

Fix: carry the validated `returnTo` on the landing URL and pass it to `signIn`. Validate it again
when it is read. Add a callback test with an invite `returnTo` and a failing exchange.

### 2. Medium: the 64KB body limit does not keep a large body out of memory (reproduced)

`src/lib/json-body.ts:1-2` and the `readJsonObject` comment

The file says an oversized body "is refused before it is held in memory". In the built Worker,
OpenNext has read the whole body before any route runs:
`node_modules/@opennextjs/aws/dist/overrides/converters/edge.js` calls `event.arrayBuffer()` for
every method except GET and HEAD.

Observed: a POST to `/api/groups` that sent 200,000 bytes and then held the connection open for
5 s got its 413 after 5,019 ms. A streaming refusal would have answered at once. The 8791 Worker
answered an unauthenticated request the same way: 401 after 5,019 ms.

The buffering itself predates the range (the old entry took 5,020 ms). What is new is the claim,
and a second copy: the routing step buffers the body and the server handler buffers it again
(the second copy is reasoned, from the two converters). `json-body.test.ts` passes because it
hands the function a raw stream, which production never does.

The limit still stops oversized JSON being parsed and stored.

Fix: refuse on `Content-Length` in `worker.ts` before calling OpenNext, and count the stream there
if a missing length matters. Otherwise correct the comments to say what the limit does.

### 3. Medium: the privacy page understates what is sent to TMDB (reproduced)

`src/app/privacy/page.tsx:83-85`, `src/app/api/titles/search/route.ts:154`

The page says words are sent "when you search for something we don't have". The route asks TMDB
unless at least 3 local titles match and one is the exact title. Observed: with "Arrival" in the
catalog, searching "Arrival" still called TMDB. By the same condition every partial word typed is
sent too, since the picker searches as you type.

Fix: "When you search for a title, the words you type are usually sent to it…". The page test
matches only `/words you typed/`, so it cannot catch this.

### 4. Low to medium: "evenings you ran on your own" are not all deleted (reproduced)

`src/app/privacy/page.tsx:109-110`, `src/app/profile/page.tsx:266`, `src/lib/account.ts:205`

Deletion removes only the hidden `__solo__` group. Someone who creates "Just me", invites nobody
and runs evenings there keeps those rows. Observed after `deleteAccount`: the group, its session
and its round all remained, including the taste summary with the name replaced. Nobody can read
them, so the "shared history" reason does not apply.

Fix: also delete groups whose only member is this user. That needs a decision about groups others
have already left, whose past evenings those people can still read. Or narrow both sentences.

### 5. Low: retrying a failed identity check drops keyboard focus (reproduced)

`src/components/auth-gate.tsx:11-28`

`AuthRetry` is new. When the retry succeeds, the focused button unmounts and focus falls to
`<body>`. Observed on `/tonight`, `/profile` and `/groups/join/[code]`. The rest of the app hands
focus on deliberately (`docs/accessibility.md`, 2.4.3).

Fix: after a retry that succeeds, focus `#main`, which already has `tabIndex={-1}`.

### 6. Low: the delete confirmation contradicts what deletion now does (reasoned)

`src/app/profile/page.tsx:267-269`

It says anything shared "stays with them". Deletion now blanks `steering_feedback` for every
member of every shared evening, whoever typed it, and the mood text on evenings the user started.
The privacy page says so. This dialog, the last thing read before an irreversible action, does not.

Fix: add one sentence to the dialog.

### 7. Low: the header's sign-out error follows the user between pages (reproduced)

`src/components/nav.tsx:120`

`Nav` lives in the root layout, so the message survives client navigation. Observed: a failed
sign-out on `/tonight`, then a link to `/groups`, with the alert still showing. Only another
attempt or a reload clears it.

Fix: clear it when the pathname changes.

### 8. Low: one new test cannot detect what it is named for (reproduced)

`src/components/auth-provider.test.tsx:160`

"clears the complaint when a second attempt starts" lets the second attempt succeed, and success
clears the message anyway. Deleting `setSignOutError(null)` from `leave()` leaves all 27 tests in
`auth-provider.test.tsx` and `nav.test.tsx` passing.

Fix: hold the second logout request open and assert while it is pending.

### 9. Low: the join page and the privacy page disagree (reasoned)

`src/app/groups/join/[code]/page.tsx:104` says joining "shares your taste profile with its other
members". The privacy page now says members do not see the lists. The privacy page is right. The
join copy predates the range, and the privacy edit created the contradiction.

## Checked, nothing found

- **Redirect validation.** Tab, LF, CR, dot segments, backslash and encoded forms all stay on the
  origin. The state cookie is decoded once, and the smuggled-state test is real.
- **`rotate: false`.** Expiry, deletion and grace rules match the rotating path. I found no path
  that signs someone out or keeps them signed in wrongly.
- **Cookies through the new chain.** Both `Set-Cookie` headers survive on the sign-in redirect and
  on logout, with `Secure` present over https.
- **The rest of OpenNext's worker.** The skew-protection branch is compiled out (`if (false)`).
  `/_next/image` refuses remote URLs. `request.signal` did not fire on a client disconnect at this
  compatibility date, and a request abandoned after 1 s still finished its write in both versions.
  `X-Forwarded-Host` no longer changes the OAuth `redirect_uri`, which it did before: an improvement.
  `/tonight/` now redirects to `/tonight` instead of rendering.
- **Headers.** Present on pages, API answers, redirects and 404s. No code checks `Referer` or
  `Origin`, and avatars and posters need neither. Not present on `/_next/image` errors.
- **Late edits.** The ritual saves them before moving on. The profile page does not call them saved.
- **Focus after a refinement round** (`afef616`): the effect does not fire on load or on failure.
- **Design tokens and contrast** in the new markup, by reading. No horizontal overflow at 375px on
  `/tonight`, `/groups`, `/profile`, `/ritual`, `/quick` and `/privacy`.
- **What `matching.ts` sends to Anthropic** matches the privacy page.

189 tests across the auth, user, groups, landing, privacy and auth-provider files passed on the
exported HEAD.

## Not verified

- A real Google sign-in, a real deploy, and behaviour behind Cloudflare's edge.
- The "seven days" log retention claim, which depends on the Cloudflare plan.
- Whether Back after sign-out can restore a signed-in page from the browser's back/forward cache.
  It did not in headless Chromium, but the cache may not have been active there.
- Screen-reader output. Live regions were checked by reading the markup only.
