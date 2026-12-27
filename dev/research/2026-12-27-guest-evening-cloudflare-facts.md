# Cloudflare and OpenNext facts for guest evenings (two phones, no sign-in)

**What this is.** Platform facts that decide how two phones stay in step, and how to keep strangers from
running up a bill or filling the database. Every documentation fact was read from the live page on
2026-12-27 ("checked 2026-12-27" applies to every URL below). Facts are paraphrased closely; numbers and
field names are exact. "Not confirmed" means no fetched page said it.

**Two other kinds of evidence are labelled where used.** "Observed locally" means a throwaway Worker was
run under this repo's `wrangler dev` (wrangler 4.176.2, miniflare 5.20261217.1). "Inference" means our
reasoning from the documented facts.

**Plan.** `docs/deploy.md` ("Plan tier") records that this account is on Workers Paid, confirmed by Sam on
2026-08-01. The WAF has its own plan, set per zone. The plan of the `scarson.io` zone is not recorded in
the repo, so this report assumes Free for the WAF.

## Findings that change the design

1. **The Worker is probably also reachable on `workers.dev`, which would bypass any WAF rule on
   `scarson.io`.** `wrangler.jsonc` has no `routes` and no `workers_dev` setting, and the documented default
   is then `workers_dev: true`. See section 2.
2. **Join codes in a URL path are stored in logs and traces for seven days.** Automatic redaction does not
   match short codes. A code placed after `#` never reaches the server. See section 8.
3. **Polling is cheap enough that cost should not decide the design.** 1,000 evenings of one-second polling
   is 120,000 requests, against 10 million included per month. See section 6.
4. **Neither edge limiter can enforce a daily total.** The Worker binding's longest window is 60 seconds
   and the Free WAF rule's is 10 seconds. A fixed-key global cap is needed as well. See the last section.

## 1. Workers Rate Limiting binding

Main source: https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/

| Question | Fact | Consequence for us |
|---|---|---|
| Status | Generally available since 2025-09-19. The older unsafe binding keeps working. Source: https://developers.cloudflare.com/changelog/post/2025-09-19-ratelimit-workers-ga/ | Safe to use in production. Use `ratelimits`, not `unsafe`. |
| Wrangler version | 4.36.0 or later. The optional `delta` weight needs 4.157.0 locally. | We have 4.176.2. |
| Period | `simple.period` must be 10 or 60 seconds. | No hourly or daily limit is possible with it. |
| Scope | Counts are separate in each Cloudflare location and are not combined worldwide. | Two phones on one sofa normally share a location. An attacker spread over many locations gets a separate allowance in each. |
| Accuracy | Approximate and eventually consistent. Requests can exceed the limit before counts synchronise. Cloudflare points to Durable Objects for a strict limit. | Treat it as a brake, not a guarantee. |
| Latency | The check uses a locally cached count and does not wait for synchronisation. | It adds little time to a request. |
| Rejected calls | A call that returns `success: false` does not add to the count. | A blocked client recovers when the window passes. |
| Key guidance | Cloudflare recommends against IP addresses or locations as keys, because many users can share one. It prefers user, tenant or API-key identifiers. | A guest has no identity before the evening exists, so IP is the only per-client key for creation. Set the limit high enough for shared networks. After creation, key on the evening or guest ID. |
| Local mode | Supported in local simulation; no remote connection. Source: https://developers.cloudflare.com/workers/local-development/bindings-per-env/ | It can be tested with `npm run preview`. |
| Plan and price | Not confirmed. Neither the binding page nor the Workers pricing page gives a plan restriction or a charge. | We are on Paid, so Free availability does not matter to us. |

```jsonc
"ratelimits": [
  { "name": "EVENING_CREATE_LIMIT", "namespace_id": "1001", "simple": { "limit": 5, "period": 60 } }
]
```

`namespace_id` is a string holding a positive integer. Bindings that share one share counters across the
account.

**Observed locally:** with a limit of 3 per 60 seconds, five sequential requests gave three passes and two
refusals. Local behaviour is stricter than production, so a local flood test overstates how exact the
production limit is.

## 2. WAF rate limiting rules on the Free plan

Main source: https://developers.cloudflare.com/waf/rate-limiting-rules/

| Question | Fact |
|---|---|
| Rules on Free | 1 (Pro 2, Business 5) |
| Counting period on Free | 10 seconds only |
| Block duration on Free | 10 seconds only |
| Counted by, on Free | IP only |
| Fields usable in the match on Free | Path and Verified Bot. Host and Method are not available. |
| Scope of counters | Per data centre, not global; data centres in one geographical location share counters. Source: https://developers.cloudflare.com/waf/rate-limiting-rules/request-rate/ |
| Accuracy | Updating counters can lag by up to a few seconds, so excess requests can pass. |

**Consequences.**

- Host cannot be matched on Free, so the rule applies to that path on every hostname in `scarson.io`. Use a
  path no other site there uses.
- Two phones on one home network can share an IPv4 address. At one poll per second each, that is 20 requests
  per 10 seconds. Do not point the rule at the polling path; point it at creation.

**Does it cover the Worker, and does a blocked request bill it?**

- A custom domain is a hostname inside a Cloudflare zone, with the Worker as its origin
  (https://developers.cloudflare.com/workers/configuration/routing/custom-domains/). Zone rules therefore
  apply to `movienight.scarson.io`.
- `workers.dev` is a separate zone managed by Cloudflare, and custom rules in your zone affect only your zone
  (https://developers.cloudflare.com/workers/configuration/routing/workers-dev/). That page says this about
  custom and configuration rules. Applying it to rate limiting rules is an inference; they are also per zone.
- Requests blocked by the WAF do not count as Worker invocations
  (https://developers.cloudflare.com/workers/observability/metrics-and-analytics/). Workers bills inbound
  requests to the Worker (https://developers.cloudflare.com/workers/platform/pricing/). That a blocked
  request is unbilled is an inference from those two pages; no page states it outright.

**Closing the `workers.dev` route.** `workers_dev` defaults to `true` when the configuration has no `route`
or `routes`. For routes managed in the dashboard, which is how `docs/deploy.md` section 6 sets up our domain,
Cloudflare says to omit `routes` and set `workers_dev = false`. `preview_urls` keeps its existing setting when
omitted, so set it to `false` explicitly as well. Source:
https://developers.cloudflare.com/workers/wrangler/configuration/. The live state of the `workers.dev` route
was not checked. The change takes effect on deploy, so it needs Sam's approval.

## 3. Turnstile

| Question | Fact | Source |
|---|---|---|
| Free plan | Up to 20 widgets, 10 hostnames per widget, unlimited challenges | https://developers.cloudflare.com/turnstile/plans/ |
| Interaction | Managed mode may ask for a checkbox tap. Non-interactive and invisible modes never do. | https://developers.cloudflare.com/turnstile/concepts/widget/ |
| Condition for invisible mode | Our privacy policy must reference Cloudflare's Turnstile Privacy Addendum | same page |
| Data processed | Client IP, TLS fingerprint, user agent, sitekey and origin. Cloudflare is a processor for protecting our site, and a controller when improving its bot detection. | https://www.cloudflare.com/turnstile-privacy-policy/ |
| Page inputs | Turnstile does not access or store form entries or other page input | https://developers.cloudflare.com/turnstile/ |
| Server check | Calling Siteverify is mandatory. A token lasts 300 seconds. | https://developers.cloudflare.com/turnstile/get-started/server-side-validation/ |
| Token reuse | Intended for single use, but detection is eventually consistent. Near-simultaneous reuse can succeed. | same page |
| CSP | `script-src` and `frame-src` need `https://challenges.cloudflare.com` | https://developers.cloudflare.com/turnstile/reference/content-security-policy/ |
| Accessibility | The overview page says WCAG 2.2 AA; the plans page says WCAG 2.2 AAA. The pages disagree. | overview and plans pages above |
| Automated browsers | Playwright and similar tools are detected as bots, so tests must use the dummy keys | https://developers.cloudflare.com/turnstile/troubleshooting/testing/ |

**Test keys** (documented, valid on any domain including localhost): invisible sitekey that always passes
`1x00000000000000000000BB`; always fails `2x00000000000000000000BB`. Secret that always passes
`1x0000000000000000000000000000000AA`; always fails `2x0000000000000000000000000000000AA`; reports a spent
token `3x0000000000000000000000000000000AA`.

**Consequences.** Both WCAG claims meet our AA target. A non-interactive or invisible widget on creation adds
no taps and is outside the timed 30 seconds, which start when the second phone opens the link. It does add a
third-party script, a secret, a CSP change and privacy wording that needs Sam. Only the first phone would run
it. Hold it in reserve rather than shipping it first.

## 4. D1

| Question | Fact | Source |
|---|---|---|
| Free allowance | 5 million rows read and 100,000 rows written per day; 5 GB in total | https://developers.cloudflare.com/d1/platform/pricing/ |
| Paid allowance | 25 billion rows read and 50 million written per month, then $0.001 and $1.00 per million rows. 5 GB included, then $0.75 per GB-month. | same page |
| Index cost | Writing an indexed column writes at least one extra row | same page |
| Database size | 10 GB on Paid (cannot be raised), 500 MB on Free | https://developers.cloudflare.com/d1/platform/limits/ |
| Queries per invocation | 10,000 by default on Paid, 1,000 on Free. A `batch()` counts as one. | same page |
| Query time | 30 seconds maximum; the limit also covers a whole batch | same page |
| Throughput | One database is single-threaded. Queries averaging 1 ms give at most 1,000 per second, and less in practice because of per-request overhead. Excess requests queue, then fail as overloaded. | same page |
| `batch()` | Runs statements in order in one transaction. If one fails, none take effect. | https://developers.cloudflare.com/d1/worker-api/d1-database/ |
| Default reads | Without the Sessions API (`withSession`), all queries go to the primary, even if replication is on | https://developers.cloudflare.com/d1/best-practices/read-replication/ |

**Consequences.**

- A plain `env.DB.prepare(...)` read always sees the latest committed film. Do not use `withSession()` on the
  polling path: its default can read a lagging replica.
- Two polls per second per evening gives a ceiling below 500 simultaneous evenings at 1 ms per query
  (inference). That is far beyond expected use.
- Use a conditional `UPDATE` or a `batch()` so the film is chosen exactly once when both people finish
  together.

## 5. Durable Objects, WebSockets and long-lived responses

| Question | Fact | Source |
|---|---|---|
| Plans | On Free and Paid. Free allows only SQLite-backed objects. | https://developers.cloudflare.com/durable-objects/platform/pricing/ |
| Price on Paid | 1 million requests per month, then $0.15 per million. 400,000 GB-seconds, then $12.50 per million. | same page |
| WebSocket messages | Incoming messages bill at 20 to 1. Outgoing messages are free. | same page |
| Hibernation | Clients stay connected while the object is out of memory. An object eligible to hibernate is not billed for duration. The runtime hibernates it after 10 seconds idle. | https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/ |
| Dropped connections | Clients must reconnect with backoff and restore state from storage. A connection's attachment is lost when it closes. | https://developers.cloudflare.com/durable-objects/best-practices/websockets/ |
| Deployments | A forced code update disconnects WebSockets | same page |
| Alarms | One alarm per object, at-least-once execution, up to 6 retries | https://developers.cloudflare.com/durable-objects/api/alarms/ |
| Declaring a class | `exports` is the preferred configuration; `migrations` is legacy | https://developers.cloudflare.com/durable-objects/reference/durable-objects-migrations/ |
| With OpenNext | The generated worker exports only `fetch`. A custom worker can also export a Durable Object. | https://opennext.js.org/cloudflare/howtos/custom-worker |
| Version URLs | Not generated for a Worker that implements a Durable Object | https://developers.cloudflare.com/workers/versions-and-deployments/version-urls/ |

Our `worker.ts` is already a custom worker, so exporting a class there is a small change.

**WebSocket upgrade through a Next route handler: not confirmed.** The OpenNext pages fetched (overview,
custom worker, known issues, troubleshooting) do not mention it. The safe design would handle the upgrade in
`worker.ts`, before OpenNext.

**Server-sent events through OpenNext: not confirmed.** OpenNext lists Route Handlers as supported but the
fetched pages do not describe SSE. Workers themselves can stream:

- An HTTP request has no duration limit while the client stays connected. Waiting on the network or D1 does
  not count as CPU time. The CPU limit is 10 ms on Free, and 30 seconds by default on Paid.
- During a routine runtime update, open connections get up to 20 minutes and are then ended.
- Source for both: https://developers.cloudflare.com/workers/platform/limits/
- `request.signal` reports a client disconnect by default only for compatibility dates from 2026-11-17. Ours
  is 2025-04-01, so it needs the `enable_request_signal` flag. Source:
  https://developers.cloudflare.com/workers/configuration/compatibility-flags/

## 6. Workers pricing and the cost of polling

Source: https://developers.cloudflare.com/workers/platform/pricing/

- Free: 100,000 requests per day, 10 ms CPU per invocation.
- Paid ($5 per month minimum): 10 million requests per month, then $0.30 per million. 30 million CPU-ms per
  month, then $0.02 per million.
- Subrequests, including D1 calls, are not billed as requests.

**1,000 evenings, two phones, one poll per second, 60 seconds** (page loads and answers not included):

| Item | Amount | Price if every unit were above the allowance | Actual extra cost on our plan |
|---|---|---|---|
| Requests | 120,000 | $0.036 | $0 (1.2% of the monthly allowance) |
| CPU at 7 ms per request (assumed; Cloudflare's pricing examples use 7 ms) | 840,000 CPU-ms | $0.017 | $0 (2.8% of the allowance) |
| D1 rows read, 1 per poll by primary key | 120,000 | $0.0001 | $0 |
| D1 rows read, 5 per poll (joins) | 600,000 | $0.0006 | $0 |

At those assumptions the CPU allowance runs out first, at about 35,700 evenings per month; requests run out at
about 83,300. Existing traffic shares both allowances. Our real CPU time per poll is not measured. On Free the
request limit would allow about 833 evenings per day.

An account-wide Workers spending limit exists. It rejects every Worker's invocations once reached, can
overshoot, and does not cover D1 or Durable Object charges. Source:
https://developers.cloudflare.com/workers/platform/spend-management/

## 7. Cron triggers

| Question | Fact | Source |
|---|---|---|
| How many | 5 per account on Free, 1,000 per account on Paid. A separate per-Worker limit is not confirmed. | https://developers.cloudflare.com/workers/platform/limits/ |
| CPU | Intervals of one hour or more: 15 minutes on Paid. Shorter intervals: 30 seconds by default, up to 5 minutes. Free: 10 ms. | same page |
| Wall time | 15 minutes | same page |
| Telling them apart | Every trigger calls the same `scheduled()`. `controller.cron` holds the exact configured string and must match character for character. | https://developers.cloudflare.com/workers/runtime-apis/handlers/scheduled/ |
| Propagation | Changes can take up to 15 minutes | https://developers.cloudflare.com/workers/configuration/cron-triggers/ |
| Local test | `curl "http://localhost:8787/cdn-cgi/local/scheduled?cron=30+*+*+*+*"` | same page |

```jsonc
"triggers": { "crons": ["0 9 * * 1", "30 * * * *"] }
```

**Consequences.** `runScheduled` must branch on `event.cron`; today it always runs the weekly TMDB refresh, so
adding a schedule without a branch would run that refresh every hour. Minute 30 avoids starting at the same
time as the Monday 09:00 job. Reads must also reject expired evenings, because a cron run can be late or
missed.

## 8. Workers Logs, traces and URLs

Main source: https://developers.cloudflare.com/workers/observability/logs/workers-logs/

| Question | Fact |
|---|---|
| Retention | Seven days on both Free and Paid. It is not three days on Free. Source: https://developers.cloudflare.com/observability/pricing/ |
| Price from 2026-12-01 | Paid includes 50 GB ingested and 10 GB-month stored, then $0.25 per GB and $0.10 per GB-month. Same source. |
| URL | Invocation logs store the full URL: path and query string |
| Bodies | Request bodies, response bodies and response headers are not stored |
| Headers | Request headers are stored. `cookie` values are replaced with a placeholder, as are headers whose name contains `auth`, `jwt`, `key`, `secret` or `token`. |
| IP address | Logs can retain `cf-connecting-ip` |
| URL redaction | Only strings that look like IDs: 32 or more hex digits, or 21 or more characters with at least two uppercase, two lowercase and two digits. Source: https://developers.cloudflare.com/workers/runtime-apis/handlers/tail/ |
| Query strings | `observability.redact_query_string: true` removes them from logs and traces. The default is `false`. |
| Turning invocation logs off | `observability.logs.invocation_logs: false` |
| Traces | Kept seven days (https://developers.cloudflare.com/workers/observability/traces/). Spans record `url.full`, `url.path` and, for D1, `db.query.text` (https://developers.cloudflare.com/workers/observability/traces/spans-and-attributes/). |
| Fragments | The part after `#` is not sent to web servers. Source: https://developers.cloudflare.com/ruleset-engine/rules-language/fields/reference/http.request.full_uri/ |

`wrangler.jsonc` currently turns on invocation logs and traces, both at 100%.

**Consequences.**

- Put the secret join code in the fragment (`/join#CODE`) and send it in a POST body. The path stays constant,
  so neither logs nor traces contain the code. **Observed locally:** a request for `/p?q=1#frag` reached the
  Worker as `/p?q=1`.
- Send answers and the rough-day choice only in POST bodies, never in a URL.
- Keep guest tokens in an `mn-` cookie; the `cookie` header is redacted.
- Always bind D1 values with `?`. Whether `db.query.text` includes bound values is not confirmed.
- Do not `console.log` codes or answers. The documented redaction covers invocation logs; it is not confirmed
  for custom logs.
- The privacy page draft should say that visitor IP addresses can stay in logs for seven days.

## 9. The `cf-connecting-ip` header

Main source: https://developers.cloudflare.com/fundamentals/reference/http-headers/

- It holds the IP address of the client connecting to Cloudflare. A request from a Worker in another zone
  shows the fixed address `2a06:98c0:3600::103`, so all such callers share one counter.
- Cloudflare warns against trusting it when an origin can be reached without passing through Cloudflare. Our
  Worker has no separate origin, so that case does not apply (inference).
- No fetched page states that Cloudflare overwrites a value the client sends. Not confirmed in writing.
- The zone's Pseudo IPv4 setting "Overwrite Headers" replaces it with a made-up IPv4 address and moves the real
  one to `CF-Connecting-IPv6`.
- `X-Forwarded-For` can contain entries supplied by the client. Do not use it as a key.

**IPv6.** Whether Cloudflare's own rules group IPv6 by /64 is not confirmed; no fetched page mentions it. The
header carries one full address. A single customer commonly controls a whole /64, so a key made from the full
address is easy to rotate. For the Worker binding, cut IPv6 addresses to their first 64 bits. That is our
design choice, not Cloudflare guidance.

**Local value (observed, not documented).** Under `wrangler dev` the header is `127.0.0.1` when the client
sends none, and is whatever the client sends otherwise. Tests can therefore simulate many visitors by setting
the header. The same fact means a local test cannot show that production resists spoofing.

## 10. Static assets

- Requests for static assets are free and unlimited. Requests that reach the Worker are billed. Source:
  https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/
- `run_worker_first` defaults to `false`, so a matching asset is served without running the Worker. It also
  accepts an array of path patterns. Source:
  https://developers.cloudflare.com/workers/static-assets/binding/
- `wrangler.jsonc` does not set it, so JavaScript, CSS and fonts cost nothing. Leave it unset. Pages rendered
  by Next still run the Worker.

## 11. Random values and clocks

- `crypto.randomUUID()` returns a version 4 UUID, and `crypto.getRandomValues()` fills an array with
  cryptographically sound values. Source:
  https://developers.cloudflare.com/workers/runtime-apis/web-crypto/
- In production `Date.now()` and `performance.now()` advance only after I/O. Locally they always advance.
  Source: https://developers.cloudflare.com/workers/runtime-apis/performance/

**Consequences.** Read `Date.now()` after the D1 call when telling a phone the server's time. Measuring pure
computation inside a production Worker gives zero, so time the app from the browser.

## Comparison: keeping two phones in step

| | Short polling of a D1 row | Server-sent events | Durable Object with hibernating WebSocket |
|---|---|---|---|
| Simplicity | One GET route and one timer. No new infrastructure. | A streaming route that itself polls D1, plus reconnect logic. Needs a compatibility flag to notice disconnects. | New class, binding, `exports` entry, upgrade handling in `worker.ts`, reconnect logic, and state in two stores. |
| Cost of 1,000 evenings | 120,000 requests; $0 extra | About 2,000 requests plus reconnects, and the same D1 reads; $0 extra | A few tens of thousands of object requests at most; $0 extra within the allowance |
| Refresh | The next poll restores everything | Reconnect and resend state | Reconnect and reload from storage |
| Locked screen or lost network | The next poll after wake restores everything | The stream dies; the phone must detect it and reconnect | The socket dies; the phone must detect it and reconnect |
| Main failure | A phone is up to one interval behind | Silent dead streams; runtime updates end streams | Dead sockets; deployments can disconnect; two sources of truth |
| Local testing | Ordinary HTTP, easy at 2,000 evenings | Works in workerd; through OpenNext not confirmed | Supported locally; more moving parts to test |

**Recommendation: short polling.** Server-sent events and WebSockets both need the same "fetch the current
state after waking" path, so they add a mechanism without removing one.

Polling alone leaves the phones up to one interval apart. To show the film at the same moment:

1. The request that completes the second set of answers chooses the film once, with a conditional write, and
   stores a reveal time slightly in the future. The delay must exceed one poll interval plus network time;
   about 2 seconds suits a one-second poll.
2. Each poll returns the film, the reveal time and the server's current time. The phone computes its clock
   offset and waits.
3. A phone that wakes after the reveal time shows the film immediately.
4. Poll at once on `visibilitychange` and `online`. Pause while hidden, slow down after a couple of minutes,
   and stop when the evening expires.

The delay adds to the seconds the app itself uses, and should be reported as such.

## Recommendation: layers against flooding

The aim is that no key chosen by an attacker is ever written to D1. In order of what a request meets:

1. **Set `workers_dev: false` and `preview_urls: false`.** Free. Without this, layer 2 can be bypassed. Needs
   a deploy, so Sam decides.
2. **One WAF rule on the creation path, counted by IP.** Free. Blocked requests do not invoke the Worker. It
   only stops bursts: 10-second window, 10-second block. Set in the dashboard by Sam.
3. **Rate limiting binding, checked before any D1 call.** Counters stay in Cloudflare's limiter, not our
   database. Use three keys:
   - creation, by IP (IPv6 cut to /64), for example 5 per 60 seconds;
   - creation, by one constant key, to cap the total rate per location;
   - joining and wrong codes, by IP, to slow code guessing.
4. **A global cap in D1, held in one fixed row per hour or day.** A conditional `UPDATE ... WHERE count < cap`
   either claims a slot or refuses. The number of rows depends on time, not on the attacker. This is the only
   layer that bounds the total.
5. **No paid Claude call on the guest path**, or a guest budget separate from the monthly match cap, so a flood
   cannot use up the signed-in members' allowance.
6. **Expiry on read, plus an hourly delete** of unclaimed evenings after 24 hours.
7. **Turnstile on creation only, held in reserve** until real abuse appears.

**Why layer 4 is needed (inference from the limits above).** At 5 per minute, one address in one location could
still create 7,200 evenings a day, and more addresses multiply that.

**Trade-off Sam should know about.** A global cap turns a flood into a temporary outage for new guest evenings.
It protects the bill, the database, signed-in members and evenings already started, but an attacker with many
addresses could use up the cap and stop new couples. Turnstile is the next step if that happens.

**Running the binding check in `worker.ts`, before OpenNext, avoids starting Next for refused requests.** A
refused request then costs one Worker request and a little CPU: about $0.30 per million beyond the allowance.
Keep the logic in `src/lib` so tests can import it; `worker.ts` itself cannot be imported by a test.

## Not confirmed

- Plan availability and price of the rate limiting binding.
- An explicit statement that WAF-blocked requests are not billed. The metrics page only says they are not
  counted as invocations.
- Whether WAF rules group IPv6 by /64.
- An explicit statement that a client-sent `cf-connecting-ip` is overwritten in production.
- WebSocket upgrade and server-sent events through a Next route handler on OpenNext.
- Whether trace spans contain bound D1 values, and whether custom logs are redacted.
- The `scarson.io` zone's plan, its Pseudo IPv4 setting, and whether the `workers.dev` route is live. These need
  the dashboard.
- Our own CPU time per poll.
