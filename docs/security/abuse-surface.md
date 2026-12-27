# Abuse surface

What every API route costs us per request, what repeating it buys an attacker, and what
bounds it. Written before the app was shared with anyone, so nothing here is a migration of
live behaviour — the numbers are policy, chosen now, and cheap to change.

The governing observation: **a per-request ceiling multiplied by unlimited requests bounds
nothing.** `MAX_UNKNOWN_IDS_PER_PUT` (50 TMDB fetches per save), `MAX_ROUNDS_PER_SESSION`
(10 rounds per session) and `MAX_RESOLVED_IDS` (100 ids per lookup) are all per-request
ceilings. Before this pass, exactly one route in the app limited *requests*: group join.

Every per-user limit lives in `RATE_LIMITS` in `src/lib/rate-limit.ts`, backed by the `rate_limit_log`
table. `src/lib/rate-limit.test.ts` pins the numbers, so changing one fails a test first. Guest
evenings (two phones, no sign-in) have no user to count, and are limited differently: see
[Guest evenings](#guest-evenings).

---

## Per-route exposure

Ranked within each tier by real exposure for an app about to be shared with a handful of
people. "Theoretical" means the attack works but nobody plausibly runs it at this scale.

### Tier 1 — spends money or third-party quota

| Route | Auth | Cost of one request | What repeating it buys | Bound now |
|---|---|---|---|---|
| `POST /api/movie-sessions/[id]/match` | yes | **1–4 Claude Sonnet calls** (2 attempts × `maxRetries: 1`), ~$0.04 typical / ~$0.16 worst case, plus 11 D1 round trips | Drains the shared spend budget. `MONTHLY_MATCH_LIMIT` (2000) is **global**, so one account could burn everyone's allowance in an afternoon; the 10-round session cap was defeated by creating another free session | `RATE_LIMITS.match` — 30 / 24h per user, plus the global monthly cap, which counts rounds asked for |
| `PUT /api/user/profile` | yes | Up to **50 sequential TMDB detail fetches** + 50 D1 writes; measured ~4.2s even when every fetch fails instantly | Burns TMDB quota against our credentials and holds a Worker open for seconds at a time | `RATE_LIMITS.profileSave` — 20 / 10min per user |
| `GET /api/titles/search?q=` | yes | 1 unindexed `instr()` scan of `titles`, **+1 TMDB search** unless at least 3 local rows match and one is the exact title | Free anonymous TMDB proxy on our API token; a partial query almost always falls through to TMDB | `RATE_LIMITS.titleSearch` — 120 / 10min per user, metered **only on the TMDB half** |

### Tier 2 — writes unbounded rows to D1

| Route | Auth | Cost of one request | What repeating it buys | Bound now |
|---|---|---|---|---|
| `POST /api/movie-sessions` | yes | A batched insert of the session + one `session_members` row per group member | Unbounded `movie_sessions` / `session_members` growth. Was the loophole that made `MAX_ROUNDS_PER_SESSION` decorative; the per-user match cap now closes the *spend* half | nothing — see [Deliberately unbounded](#deliberately-unbounded) |
| `POST /api/groups` | yes | 2 writes in one batch + a member read | Unbounded `groups` rows, and each one enlarges that same user's `GET /api/groups` fan-out (one read per group, N+1) | nothing — see below |
| `POST /api/groups/join` | yes | 1 count, 1 insert, 1 prune, 1 group lookup, 1 conditional insert | Invite-code enumeration (8 chars from a 54-symbol alphabet ≈ 7.2 × 10¹³, so guessing is hopeless at any rate) | `RATE_LIMITS.groupJoin` — 10 / 10min per user (pre-existing) |
| `POST /api/groups/[id]/leave` | yes | 1 read + 1 delete | Nothing — self-scoped and idempotent | nothing (correctly) |
| `DELETE /api/user/account` | yes | One batch of anonymising writes | Nothing after the first call. Note the JWT is stateless: a deleted user's session cookie keeps authenticating for up to 15 minutes, so the handler can run again against an already-deleted user | nothing (correctly) |

### Tier 3 — reads only

| Route | Auth | Cost of one request | Notes |
|---|---|---|---|
| `GET /api/movie-sessions/[id]` | yes | Session read + latest recommendation + a titles hydration bounded by that round's pick count | Cheap and bounded. |
| `GET /api/groups` | yes | 1 read + **one read per group the caller belongs to** | The N+1 is bounded only by the caller's own group count, which `POST /api/groups` leaves unbounded. Self-inflicted, so it degrades the attacker first. |
| `GET /api/groups/[id]` | yes | 3 indexed reads | Non-members and unknown ids both 404, so existence never leaks. |
| `GET /api/user/profile` | yes | 1 indexed read | |
| `GET /api/auth/me` | yes | 1 indexed read | |
| `GET /api/titles/search?ids=` | yes | ≤2 chunked `IN (…)` reads (ids capped at 100, chunked at 90 per PLAT-1) | |
| `GET /api/titles/search?popular=` | yes | 1 indexed read, `LIMIT 12` | |
| `GET /api/evenings` | yes | 1 indexed read of the caller's kept evenings, at most 100 returned | An account can keep only evenings its own phone finished, so the hourly allowance bounds this too. |

### Tier 4 — unauthenticated

| Route | Cost of one request | What repeating it buys | Bound now |
|---|---|---|---|
| `GET /api/auth/google/callback` | With a matching state cookie: **one outbound HTTPS token exchange to Google**. Only on a genuine, unused Google auth code does it reach D1 (upsert + session insert + count + trim) | Forces one outbound subrequest per hit. The attacker must first call `/api/auth/google` to obtain a state/verifier pair, but that is free and the pair is reusable for its 600s cookie lifetime — the callback clears those cookies on success and on user-cancel, **not** on a state mismatch or a failed code exchange. No account can be created without a real Google code | nothing |
| `GET /api/auth/google` | Two cookie writes and an arctic URL build. No D1, no network | State/verifier pairs on demand, which is the precondition above | nothing |
| `POST /api/auth/logout` | 1 SHA-256 + 1 indexed D1 read on an attacker-chosen token hash; a 2-statement batch only on a real hit | One indexed read per request | nothing |
| *every authenticated route* | `authenticateRequest` costs **zero D1 reads** on the fast path (valid 15-minute session JWT). With no session cookie but an arbitrary `mn-refresh` cookie, it costs 1 SHA-256 + 1 indexed read before returning 401 | An unauthenticated caller can force one D1 read on any route by sending a junk refresh cookie | nothing |

**On OAuth state/PKCE replay:** state is compared against a cookie this server set, and the
PKCE verifier is bound to the code exchange by Google. Replaying a *used* auth code fails at
Google. The residual issue is login-CSRF — an attacker planting their own state+verifier in
a victim's browser so the victim silently signs in as the attacker — which `httpOnly` +
`SameSite=Lax` makes impractical. The prize would be a victim filling in a profile, or joining
a group, on the attacker's account. Theoretical at this scale; the concrete gap is only that a failed exchange leaves the
state cookie live for the rest of its 600 seconds.

---

## Guest evenings

Two phones choose a film with no account (`dev/plans/2026-12-27-two-phone-evening.md`, the design). Every
route here except keep is unauthenticated. Platform facts and prices below come from
`dev/research/2026-12-27-guest-evening-cloudflare-facts.md` (Cloudflare limits and prices, checked
2026-12-27).

| Route | Cost of one request | What repeating it buys | Bound now |
|---|---|---|---|
| `POST /api/evening` (start) | 1 batch of 3 conditional writes + 2 reads. About 8 rows written when it starts an evening, **none when refused** | New evenings, until the hour's allowance is gone | `GUEST_START_LIMIT` 10 / min per address, then `GUEST_EVENINGS_PER_HOUR` |
| `POST /api/evening/join` | 1 batch (a conditional insert and a read) + 1 read on success. About 3 rows written, once per evening | Code guessing, see below | `GUEST_JOIN_LIMIT` 20 / min per address |
| `GET /api/evening` (poll) | 1 indexed read of the caller's seat, its evening and the other seat. **No D1 at all without a guest cookie** | Worker requests and CPU time | `GUEST_READ_LIMIT` 900 / min per address |
| `POST /api/evening/answers` | 1 conditional write + 1 read. The second person's request also chooses the film: 1 read, 1 batch, 1 read | Nothing: answers are stored once and the film is chosen once | `GUEST_READ_LIMIT`, shared with polling |
| `DELETE /api/evening` (leave) | 1 batch of 2 conditional writes, only with a guest cookie | Nothing: an evening ends once, and answers are erased once | `GUEST_READ_LIMIT`, shared with polling |
| `POST /api/evening/keep` | Needs an account. 1 conditional write + 1 read | Nothing: a repeat writes no row | `GUEST_READ_LIMIT`, shared with polling |

### Three layers

1. **Per address, at Cloudflare.** `worker.ts` asks the rate limiting bindings before Next or D1 runs. The
   counts stay in Cloudflare's limiter, so no address becomes a row in our database. IPv6 addresses are cut
   to their first 64 bits. The counts are approximate and separate in each Cloudflare location, so this
   slows one script down and does not bound a total. A call that a browser says came from another site is
   refused first, so a hostile page cannot start evenings through its visitors.
2. **For the whole app, in D1.** `GUEST_EVENINGS_PER_HOUR` (default 300, `0` switches the feature off) is
   checked inside the insert that starts an evening. Every other guest write happens at most once per
   evening, which a test checks by repeating every guest call, so this bounds rows and write cost.
3. **No paid call.** The film comes from a list in the app. No guest route calls Anthropic or TMDB.

### Worst case

**Database: bounded.** Someone uses the whole allowance every hour for 30 days and takes every evening to a
film.

- Evenings: 300 × 24 × 30 = 216,000.
- Rows written per evening, counting one extra row for each index entry: start 8, join 3, two sets of answers
  2, film 3, deletion by the sweep 10. Total 26. This is counted from the schema, not measured.
- Rows written: 216,000 × 26 = 5.6 million, 11% of the 50 million included each month. With the allowance
  already spent, at $1.00 per million: **$5.62 a month.**
- Table size: unclaimed evenings live up to 24 hours plus the wait for the hourly sweep, so about
  300 × 25 = 7,500 at a time.

**Requests: not bounded in total.** One address in one Cloudflare location, polling at the full limit for 30
days:

| Item | Arithmetic | Beyond the included amount | If the included amount is already used |
|---|---|---|---|
| Requests | 900 × 60 × 24 × 30 = 38.9 million | 28.9 million × $0.30 = $8.66 | $11.66 |
| CPU, at an assumed 7 ms each | 38.9 million × 7 ms = 272 million ms | 242 million × $0.02 = $4.84 | $5.44 |
| D1 rows read, at an assumed 6 each | 233 million | $0 (25 billion included) | $0.23 |
| **Total a month** | | **$13.50** | **$17.33** |

Each further address or location adds up to $17.33. Requests refused with a 429 still cost $0.30 per million
and a little CPU, because the Worker runs in order to refuse them. The same is true of any public page, and
Cloudflare's account-wide Workers spending limit is the only total cap on it. Our real CPU time per request
has not been measured.

### Guessing a code

A code is 6 characters from 27, so there are 387 million. It works for 10 minutes and for one person. If two
hours' allowances were open at once (600 codes), one address making 20 tries a minute would hit one about
every 22 days. The prize is the second seat in a stranger's evening, whose partner is then refused. It shows
no answers and no names.

### The accepted trade

A flood from many addresses can use up the hour's allowance. Couples who try to start are then told the app is
busy until the next hour. Evenings already started, and signed-in members, are not affected. This was chosen
over an unbounded bill. Each refused start logs `guest_evenings_full`. If it happens, Cloudflare Turnstile on
starting an evening is the next step.

**Tried on 2026-12-27** against the local app with its real limits. 5,000 starts from 5,000 addresses stored 211 evenings,
which was what was left of the hour's 300, and the rest were refused in 41 seconds. A real couple could not start
until the next hour. One address, or one IPv6 household, got 10 of 600 through, and a real couple played normally
meanwhile. 3,600 guessed codes found none. Cloudflare's own limiter was simulated locally, not tested.

The Worker's `workers.dev` address, if it is live, passes through layers 1 to 3 but not through any firewall
rule on `scarson.io`: see `docs/deploy.md` §Guest evenings (settings, the open `workers.dev` question and an
optional firewall rule).

---

## Limits added

All four rules are per-user (the authenticated user id) and counted in `rate_limit_log`.
`claimRateLimitSlot` counts and records in one conditional insert, so requests that arrive
together cannot all read the same count and all be let through. The global monthly cap uses the
same function under one shared key.

| Rule | Scope | Limit | Why this number |
|---|---|---|---|
| `match` | `match` | 30 / 24h | Two full 10-round evenings plus half again for error retries — beyond any real evening's use. Caps one account at ~$1.20/day typical and ~$4.80 worst case, and makes draining the 2000-call monthly budget take a single actor 67 days instead of one afternoon. |
| `profileSave` | `profile_save` | 20 / 10min | Saving is an explicit button press; 20 per ten minutes is one save every 30 seconds sustained, far above any editing rhythm. Holds one account's novel-id enrichment under 100 TMDB fetches a minute. Repeat saves of the same titles cost nothing — enrichment is a cache fill. |
| `titleSearch` | `title_search` | 120 / 10min | The picker debounces at 250ms and a person spends ~5 debounced requests per title looked up, so 120 covers ~24 titles in ten minutes. Someone filling in a long profile can reach that, and then sees catalog matches only. A script sitting on the debounce floor (4 req/s) crosses it in 30 seconds. Ten users all at the ceiling draw 2 TMDB req/s, well inside TMDB's ~50/s guidance. |
| `groupJoin` | `group_join` | 10 / 10min | Pre-existing, unchanged. Moved verbatim out of `src/lib/groups.ts` onto the shared limiter. |

### Behaviour when a limit trips

- **Match** — `429` with `kind: "daily_limit"`, and the results page frames it as
  "That's today's last round" with `retry: false`. The other 429 kinds offer a retry button;
  this window is a day, so offering one would be a lie.
- **Profile save** — `429`. Nothing is written and no TMDB fetch is made.
- **Title search** — **no error.** The route drops the TMDB fallback and returns local
  results only, the same degraded shape it already serves during a TMDB outage. A typeahead
  that starts erroring mid-word is a worse answer than a shorter list.

### Two deliberate properties

**Spend is recorded before the model call, not after.** A match round is billed the moment we
ask Anthropic, whether or not the answer comes back usable, so a failed round still consumes
one of the caller's 30. Pinned by a test.

**Only the TMDB half of title search is metered.** A local-catalog hit spends nothing outside
D1, so it neither counts toward the limit nor pays the limiter's own two round trips. This
is the general rule the other limits follow too: meter the thing you are protecting.

### What the limiter costs

Each limit adds two D1 round trips: the claim and the prune. The match route claims two, which
is noise against a multi-second model call (its round-trip budget is pinned by a test). On the profile PUT it is noise against
up to 50 sequential TMDB fetches. On title search it is only paid by requests that were about
to make an outbound HTTPS call anyway.

### `rate_limit_log` growth

Every per-user rule is keyed on a user id, so the key space is bounded by the user table. Worst case
per user is 10 + 30 + 20 + 120 = **180 rows**, and `claimRateLimitSlot` prunes that
(scope, key)'s out-of-window rows on every claim. The monthly cap adds at most its own limit
(2000 rows), pruned when the month turns. Account deletion removes the user's rows. There is no sweeper and none is needed.

This is the specific reason no limit here is keyed on IP. An IP-keyed rule inverts the
property: keys become attacker-chosen and unbounded, and because pruning only happens when a
key is written *again*, rows from a one-shot IP are never collected. Adding IP keying means
adding a sweeper (a cron pass over `rate_limit_log`) first — otherwise the limiter becomes
the amplification vector it was meant to stop.

---

## Deliberately unbounded

**`POST /api/movie-sessions` and `POST /api/groups`.** Neither spends money or third-party
quota; each is a couple of D1 writes. The reason session creation *looked* urgent is that it
reset the 10-round session cap — and the per-user match limit now bounds spend regardless of
how many sessions exist, so the loophole is closed at the place the money is. What remains is
generic D1 row flooding by an authenticated user, which is one shared class covering both
routes plus `session_members`, and which nothing addresses today. Ranked medium-theoretical:
it needs a signed-in Google account and produces no leverage beyond storage cost.

**Everything in Tier 3.** Single indexed reads. Limiting them would cost more D1 round trips
than it saves.

**Request body size, in memory.** JSON routes refuse a body over 64 KB, but OpenNext has read
the whole of it by then, on every route and before authentication. What bounds the memory is
Cloudflare's own request size limit. A tighter one belongs in a Cloudflare rule.

**`POST /api/auth/logout`, `GET /api/auth/google`, the OAuth callback, and the junk-refresh-
cookie read.** All unauthenticated, so the only available key is the IP — see the growth note
above. Cloudflare sits in front of all of them; the platform's own DDoS and rate-limiting
rules are the right layer for unauthenticated traffic, not a D1 table.

**`GET /api/titles/search`'s local `instr()` scan.** A substring match cannot use an
index, so this is a full scan of `titles` on every query. At ~1,000 rows that is microseconds.
Worth revisiting if the catalog grows by an order of magnitude, or if the route ever stops
requiring auth.

---

## Needs Sam's decision

1. **A per-user *monthly* spend cap.** The daily cap lets one account reach ~900 matches a
   month, ~45% of the 2000 global allowance. With more than two active accounts the global
   cap is what bites, and it bites everyone at once, first-come-first-served. A per-user
   monthly share would make exhaustion fair instead of racy — but that is a product call
   about what a single household is entitled to, not an engineering one.

2. **Are the four numbers right?** They are set well above believable human behaviour on
   purpose, so they should never fire for a real user. If you would rather they bite sooner
   (cheaper worst case, occasional false positive) or later, they are single-line edits in
   `RATE_LIMITS` with a matching edit to `rate-limit.test.ts`.

3. **Turn `MONTHLY_MATCH_LIMIT` down before sharing.** 2000 Sonnet calls is ~$80/month at the
   typical per-round cost and ~$320 worst case. For a handful of friends, a couple of hundred
   is plenty, and the variable already works as a kill switch (`0` disables matching).

4. **Cloudflare-layer rate limiting for the unauthenticated routes.** The OAuth callback,
   `/api/auth/google` and logout are best limited by IP at the edge, where the key space is
   the platform's problem rather than a D1 table's. This is a dashboard/wrangler
   configuration decision, not a code change. Guest evenings already use Cloudflare's rate
   limiting binding, called from `worker.ts`; the same function could cover these routes.

5. **D1 row flooding by an authenticated user** (session and group creation). Options: cap
   rows per user, add rate limits to both routes for symmetry, or accept it and watch. At
   invite-only scale, "accept and watch" is defensible; it stops being defensible the moment
   sign-up is open.
