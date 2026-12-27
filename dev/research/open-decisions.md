# Open decisions awaiting Sam

**Purpose:** one place for every question that needs Sam's judgement. Agents kept surfacing these
correctly and then leaving them scattered across seven research docs, where each new session had to
re-discover them. This is the canonical list. When Sam answers one, record the answer here with a
date, and update the doc that raised it.

**Last updated:** 2026-12-27. The design calls below were each argued both ways in
`dev/reports/2026-12-22-design-calls-for-change.md` and `-status-quo.md`; the recommendations are the
orchestrating agent's, after reading both.

---

## Blocking a public launch

### 1. Lower `MONTHLY_MATCH_LIMIT` before sharing
**Raised by:** `docs/security/abuse-surface.md`; arithmetic now in `dev/research/cost-model.md`
**Update 2026-12-22.** The cap now counts rounds *asked for*. It used to count rounds stored, so a paid
round that came back unusable was free. One round can still bill up to four calls (a malformed reply is
retried once, and the SDK retries once inside each attempt). 200 is still the recommendation.
**Update 2026-08-02.** The missing input is supplied. At the standard rate a round costs **~$0.076**
(input measured, output assuming the old 3,000-token figure), so the 2000 cap ceilings at
**$152/month** — $100 until the introductory rate lapses on 2026-08-31, and **$236** if thinking runs
hotter than assumed. The argument for lowering it is headroom, not dollars: 2,000 rounds is ~250
couples using the app weekly. A cap of **200** bounds exposure to ~$15/month and still supports ~25
couples. Sam picks the number; the arithmetic is now there to pick against.
The default is 2000 matches/month, which **models out** to roughly $80/month typical and $320 worst
case. That was never a considered number, and neither is the model precise: it rests on a per-round
output size of ~3,000 tokens that is **estimated, not measured** (see #11). Published input/output
rates are real; the token count they are multiplied by is not. Treat the figures as an order of
magnitude, and re-derive once a deployed match has produced a real `tokens_out`. Per-user limits now
exist (see below), so the global cap is the remaining exposure.

### 2. Are the four rate-limit numbers right?
**Raised by:** `docs/security/abuse-surface.md`
`match` 30/24h · `profileSave` 20/10min · `titleSearch` 120/10min · `groupJoin` 10/10min (pre-existing).
Each has a written justification in `src/lib/rate-limit.ts`. The daily match cap still lets one account
reach ~45% of the global monthly budget — a per-user *monthly* share was deliberately not invented.

### 3. Edge IP limiting for unauthenticated routes
**Raised by:** `docs/security/abuse-surface.md`
The OAuth callback forces one outbound Google token exchange per hit. No IP keying was added anywhere,
deliberately: user-keyed rows are bounded and self-pruning, IP-keyed rows are attacker-chosen and
unbounded, so an IP limiter in D1 becomes the amplifier. This belongs at Cloudflare's edge, not in the
app.
**Partly answered 2026-12-27:** guest evenings are limited by address with Cloudflare's rate limiting binding,
called from `worker.ts` before anything else runs, so no address becomes a row. The OAuth callback still has no
limit, and `src/lib/guest-traffic.ts` could be extended to cover it.

### 4. The live adversarial prompt-injection pass
**Raised by:** `docs/security/prompt-injection.md` §4 — **this is a stated launch gate and is NOT satisfied.**
The offline corpus (603 cases) is green and four real vulnerabilities were fixed. What remains needs a
real key: 12 specified rows, under $5, one afternoon. Rows 1–5 failing keeps the gate closed.

### 14. The engine invents a taste profile when it has nothing to go on — **PROMPT FIXED, OUTCOME UNMEASURED**
**Raised by:** the review of #12, 2026-08-02

**Status 2026-08-02.** The instruction is fixed (`PROMPT_VERSION` `p1.2` → `p1.3`); **whether the model
ever confabulated, and whether it now stops, is still unmeasured.** That distinction is the whole of
this entry's honesty: what shipped removes a directive that is wrong on its face, it does not repair a
behaviour anyone observed. `src/lib/matching.eval.test.ts` now carries a `solo with nothing saved` case
asserting empty `primaryVibes`/`genreAffinities` and a summary that admits the absence — it is skipped
until `ANTHROPIC_API_KEY` exists, and it is the measurement this entry is waiting on.

**What the problem was.** For an account with nothing saved the member block rendered three
`None selected` values and two `None` ones, and the mood line `No specific mood` — an absence that reads
as a description. There was no empty-profile branch anywhere in the engine, and `thin_results` does not
cover it: that fires on fewer than three surviving ids, which is about id resolution, not input richness.

**The pressure is the prompt directive, not the schema — an earlier draft of this entry had it
backwards and would have sent the next reader to fix the wrong file.** The solo directive at
`src/lib/matching.ts:355` instructs: *"summary restates the viewer's taste in your own words,
sharedVibes lists their strongest vibes"* — an imperative to describe a taste that has not been
stated. The schema's contribution is narrower than it first looks: `MATCHING_RESPONSE_SCHEMA`
(`src/types/matching.ts:52`, `:63`) marks `summary`, `primaryVibes`, `genreAffinities` and
`overlap.summary` **required**, and the call sends `output_config.format: json_schema`
(`src/lib/matching.ts:580-583`) — but there is **no `minItems` or `minLength` anywhere in the file**.
So the model can satisfy the schema exactly with `primaryVibes: []` and a `summary` that says there is
nothing to go on. Structured output compels the fields to be *present*; it does not compel their
contents. No schema change fixes this.

This is where F1's real defect lives, and fixing it here covers every path in — including the ritual
abandoner whose saved-but-empty profile a routing change would never have caught, since the predicate
reads `PromptMember`, downstream of every entry path.

**What shipped.** A `NOTHING SAVED:` marker line the builder alone writes; a taste-map directive built
for the members present rather than stated and then overridden; a predicate that reads what the prompt
will *render* rather than array length (`validateTagList` enforces a type and a maximum but no minimum,
so `vibes: [""]` is storable and would otherwise have suppressed the marker); and coverage of the
rough-day weighting, which could otherwise favour a member the prompt had just declared has no
preferences. The marker is unquoted because the injection corpus pins benign system prompts at zero
double quotes — that test caught the first wording.

**The cost, measured in characters:** the rule is 657 chars and the marker 68 per member, ~2% of a
representative prompt but **~30% of the system prompt**, making it the longest paragraph there. Dollar
cost is negligible (~$0.0006/round); instruction-weight dilution is the real cost and is unquantified.
`docs/security/prompt-injection.md` §4's rows 1–5 were specified against a system prompt without it.

---

## Design calls

### 5. The genre-chip grid's `ash` borders — **DECIDED 2026-07-27, Sam's veto open**
**Update 2026-12-22.** DESIGN.md's log row of 2026-07-27 already decides this, names this grid, and records
a check at 375px and 1280px. What stayed open is whether Sam objects. If the grid is too loud, the
for-change report offers `#656f82` as a quieter boundary that still clears 3:1 on charcoal.
**Recommendation:** leave it.

**Raised by:** `dev/handoff-2026-07-28.md`, screenshots in `dev/reports/screenshots/`
Raising every interactive border `slate` → `ash` is WCAG-conformant (verified) but a real visual change
to a deliberately quiet design. Corrected facts since it was first raised: the grid is **30 chips**
(16 mood + 14 genre), not the "~18" the older audit note claims, and they sit on **charcoal (5.44:1)**,
not midnight (6.21:1). Fallback if too loud: a mid-tone token, now a one-line edit.

### 6. The skipped-titles notice colour
**Update 2026-12-22.** Both reviews measured the notice as identical to the footer's Privacy link: same
amber, 14px, weight 400, no underline. That undoes the "type treatment" theory below. The larger defect
was position: on the solo ritual it rendered at y=1766 in an 812px viewport. The position is fixed; the
colour is still Sam's. **Recommendation:** cream at the two notices, and leave `mood-screen.tsx:140`,
which shows a selection rather than a warning.

**Raised by:** PR #29, sharpened by `dev/reports/design-qa.md` (queue item 7)
The notice uses `text-amber`. DESIGN.md maps `--warning` to amber, and the concern was that every
other `text-amber` is a link, so it may read as interactive. `text-cream` is the one-line alternative.

**The sweep changed the shape of this.** Classifying all 18 `text-amber` sites: 13 interactive, 5 not.
"Amber is otherwise links-only" is not true — the invite-code display is static amber at 28px semibold
and nobody reads it as a link, because size and letter-spacing say otherwise. So the distinguishing
variable looks like **type treatment, not colour**, which adds a third option: keep amber and change
the notice's type treatment.

And a correction that matters to the choice: there is a **third** 14px-regular static amber site, the
session-summary line at `mood-screen.tsx:140`. Whatever is decided has to cover it too. (The report
first named only two; an independent review caught the miscount.)

### 7. The `users.name` scrub collateral
**Update 2026-12-22.** The research assumed each stored summary could be matched to its owner by userId.
It could not: the model was never told any userId, so deletion often left the name in place. The server
now assigns ids and names, and deletion walks every string. The collateral below is unchanged for a
full name, and narrower for a first name, which is matched case-sensitively and skipped when a remaining
member shares it. Render-time names remain the better end state, and are still free of a backfill.

**Raised by:** `dev/research/2026-08-01-name-scrub-collateral.md`
Account deletion does word-boundary replacement of the departing user's display name across stored
prose. A user named Will, Grace or May rewrites that word throughout prose in every group that invited
them. **The framing that matters: this is an accident waiting to happen, not an attack** — it needs no
intent and has the same blast radius. Recommendation in the doc is render-time name resolution rather
than rewriting stored text, landed while there are zero production rounds to backfill. Explicitly *not*
recommended: a stop-word heuristic, which trades a visible garbling bug for a silent privacy-promise
failure for exactly the users with the commonest names.

### 12. What `/tonight` should offer an account with nothing saved — **SETTLED 2026-08-02**
**Raised by:** `dev/reports/first-run-experience.md` (queue item 6)

**Answered 2026-08-02** under Sam's delegated authority, after two independent design reviews with
opposed briefs (one to recommend a change, one to steelman leaving the screen alone). Both are
summarised in `dev/implementation-log.md`; the decisions are in DESIGN.md's log.

- **(a) Does a first visit route to the ritual? — No.** Declined, and the finding relocated. The
  motivating claim is that quick match "looks like the product working" for an empty account; the
  report that makes it also discloses it never saw that screen, because reaching it needs a live
  Anthropic call. Its supporting evidence does not close the gap either — the match route records the
  rate-limit hit *before* `runMatching` ("the round is billed the moment we ask"), so 30 `daily_limit`
  hits are equally consistent with 30 failed calls. Against it: the ritual is 3.77 screens with its
  Continue at y=2693 and nothing `sticky` anywhere (`dev/reports/mobile-qa.md`); `advance()` at step 0
  has no validation, so an abandoner saves five empty arrays and lands on the identical prompt having
  paid that scroll; and the predicate does not exist — `GET /api/user/profile` returns
  `emptyProfile()` for a missing row, so the "no profile row" this entry originally named is not
  observable through any API. **`dev/reports/first-run-experience.md` §F1 and
  `dev/reports/mobile-qa.md` §MQ-2 are findings from the same session pointing opposite ways, and
  neither cites the other.**
- **(b) Does "Invite someone" belong on `/tonight`? — Yes.** Both reviewers agreed it is separable and
  carries none of (a)'s problems. Shipped: it takes the existing footer slot when `groups.length === 0`
  and the fetch succeeded, as an outlined control, keyed off a fetch the hub already makes.
- **The two copy strings are fixed** — but *not* as a consequence of (a), which is how this entry
  originally framed them. Both are reachable without passing through the hub, and both had an honest
  reword available. `/quick` now reads "No vibe set — surprise us."; the no-round results branch reads
  "This session was set up but never matched. It just needs a run."
- **F5 is fixed** — a radiogroup of one is stated rather than offered.
- **Also fixed, and outside this entry's scope:** the entry CTAs were live before `/api/groups`
  resolved while `target` was still `""`, so a user with exactly one group who pressed Quick match in
  that window got a **solo** match, silently.

**What this decision moved rather than closed → see #14.**

**The finding as originally written, retained** — the answer above is the current state, and this is
what it was answering. Note that its closing claim, that settling (a) also settles the two copy
strings, is one of the things the reviews corrected:

Measured on a brand-new account: **Quick match** is the amber primary, the full ritual is the outlined
secondary, and "Groups & invites" is the smallest, lowest-contrast element on the page. Quick match
reads saved profiles and this account has none — nothing blocks it, and `matching.ts` renders the empty
lists as `"None selected"`, so the engine answers from popularity and mood alone and the result looks
like the product working. The ritual *is* the onboarding and it is good; it is simply not what a new
account is pointed at. Nothing on the screen invites the second person either, in an app whose premise
is two people.

Two decisions, both reversible and both cheap now: (a) does a first visit route to the ritual, with one
line saying why; (b) does "Invite someone" belong on `/tonight` rather than behind a footer link.
Settling (a) also settles two copy strings that currently assert a profile that isn't there — `/quick`'s
"from your saved profiles" and the no-round results branch's "Everything we need is saved".

### 12b. Does the design system get a named destructive control level? — **SETTLED 2026-08-02: yes**
**Raised by:** `dev/reports/design-qa.md` (queue item 7)

**Answered 2026-08-02.** `destructiveBoundaryClasses`, `destructiveControlClasses`,
`destructiveButtonClasses` and `compactDestructiveButtonClasses` now live in `control-classes.ts`,
pinned by `control-classes.test.ts` including a call-site guard against re-spelling the ember pair.
DESIGN.md's log carries the reasoning. Two corrections to how this was originally framed:

- **The omitted inert treatment was latent, not live.** The delete-account trigger at
  `profile/page.tsx` never sets `disabled` — it is unmounted by `{!confirming && …}` instead. So the
  divergence had no rendered consequence yet, which is precisely the state the 2026-08-01
  consolidation was in before it acquired one.
- **Nothing renders differently.** The composed strings carry the same utilities the three call sites
  spelled out, so this is consolidation with no visual change to review.

Contrast recomputed rather than inherited: ember boundary **4.70:1** on midnight and **4.12:1** on
charcoal against 1.4.11's 3:1; cream label 16.52:1; midnight-on-ember hover fill **4.70:1** against the
4.5:1 text floor. Ember never carries the label — that same 4.12:1 fails as text, which is why the
level is an outline that inverts on hover rather than a fill.
Three hand-rolled buttons — the leave confirm and both delete-account controls — share a
near-identical string that `control-classes.ts` does not name, and one of the three omits the inert
treatment the other two carry. That is the same shape as the 2026-08-01 consolidation (eight sites,
five strings, nothing able to say which was canonical). Not done in the sweep, because naming a
fourth control level extends DESIGN.md's decisions log rather than applying it. Recommendation:
`destructiveButtonClasses` + a compact sibling, pinned like the other four.

### 15. Is the `PhasedLoading` gap a defect against the spec, or a reading of it?
**Update 2026-12-22.** Not a defect; the opposed review agrees reading (b) is what was built and tested.
But the last line appears at 2.8s, and a hung call can hold it for about 90s (reasoned from a 45s timeout
and one SDK retry), where a still screen looks like a crash. **Recommendation:** two holding lines, at 8s
and 20s, then nothing more, and the matching DESIGN.md sentence. That bounds announcements at six. The
wording and timing are guesses until `latency_ms` from real calls exists. Keyboard focus falling to
`<body>` during the wait was a defect and is fixed.

**Raised by:** picking up priority-queue item 3, 2026-08-02 — **read this before implementing that item.**
The queue says to *"frame it as a defect against a written spec, not a feature request"*. That framing
should be checked before it is acted on, because the spec sentence is ambiguous and the defect reading
may not be the right one.

DESIGN.md §Motion: *"Phased text appears calmly. **Minimum 1.5s for narrative to land, otherwise adapts
to actual API response time.** Not a progress bar."*

`src/components/phased-loading.tsx` holds each phase 900ms and fast-forwards remaining phases to 200ms
once `done` arrives — so it adapts **downward** only. Four phases means the narrative lands at ~3.6s and
the screen is then motionless for the rest of a 5–15s call (measured: static from 4.6s on quick match,
`dev/reports/mobile-qa.md`).

**The two readings.** (a) "adapts to actual API response time" describes *both* directions, so failing to
extend is a defect. (b) It describes exactly the downward fast-forward that exists — the minimum protects
the narrative from being cut off, the adaptation stops it from padding a fast response — in which case
nothing is broken and a longer sequence is a feature request against *"calm thinking, not a progress
bar"*. Sentence structure mildly favours (b): the clause pairs a floor with "otherwise", which reads as
"don't stall past the response", not "keep going until it arrives".

**Constraints on any upward adaptation, if (a) wins.** The container is `aria-live="polite"`
(`phased-loading.tsx:62`), so every phase change is announced; a rotating set of filler lines would make a
15s call announce eight or ten times, trading a visual problem for a screen-reader one. Whatever is
chosen has to be bounded in announcements, not just calm to look at.

**Recommendation:** settle this with the same opposed-brief review used for #12 before writing code — the
cheapest outcome is discovering there is nothing to fix.

### 13. Should the pre-results screens adopt the per-kind error headings?
**Update 2026-12-22.** The claim below that no screen offers a doomed retry was false: a person who had
left the group got one. That is fixed, as is the `monthly_cap` heading, which implied tomorrow would work.
What remains is voice. **Recommendation:** adopt them; "Not tonight, apparently" sits above "Try again" on
five kinds, and focus lands on the heading first. Keep that line for `daily_limit`, where it is true. If
adopted, reword `thin_results`, whose heading repeats its body.

**Raised by:** PR for queue item 6
The error *behaviour* is now consistent across all three screens — no screen offers a retry that cannot
succeed. Only the heading differs: `/results` names the failure ("That's today's last round",
"You've left this group"), while `/ritual` and `/quick` keep their own "Not tonight, apparently" for
every kind. Deliberately left alone: that heading is voice, not correctness. One-line change either way.

### 16. DESIGN.md specifies a tab bar and side nav that do not exist
**Raised by:** `dev/reports/mobile-qa.md`; argued both ways 2026-12-22
§Layout requires a bottom tab bar and a side nav, and gives the tab bar the app's only shadow. The Phase 1
plan specified a top bar instead, which is what shipped, and nobody recorded the conflict. An agent that
follows DESIGN.md to the letter would build the wrong thing. **Recommendation:** do not build them for
three destinations. Change §Layout to "a minimal top bar (wordmark, account menu) at every width", delete
the shadow line, and log a trigger to reopen: a fourth top-level destination, most likely watch history.

### 17. How should the ritual's first step get to Continue?
**Raised by:** `dev/reports/mobile-qa.md`; argued both ways 2026-12-22
Continue sits at about y=2700 on a 375px phone with an empty profile and lower with a saved one, after 82
or more tab stops, on a step where every field is optional. **Recommendation:** make the action row
sticky, with the save error inside it, only above 480px of viewport height, and with
`scroll-padding-bottom`. Without that padding 22 focus stops are hidden behind the bar, which fails WCAG
2.4.11. The smaller alternative is a second Continue at the top for people with a saved profile. The two
overlap, so neither is built.

## Product rules the December hunt could not settle

### 18. Is "show me something different" a hard rule?
From round 2 the prompt now names what was already shown and asks for films that were not. That is a
preference: a film can come back if little else fits. A hard filter would guarantee novelty, and would
sometimes return weaker picks or none. **Recommendation:** keep the preference, and look at it again once
the live eval that counts repeats has run.

### 19. Who may read a group's rounds after leaving, and does the invite code change?
Someone who leaves keeps read access to rounds they took part in, including later rounds of the same
evening. The invite code never changes, so they can also rejoin at will. Matching no longer uses their
profile. **Recommendation:** rotate the code when someone leaves, and stop their access at the round they
left on. Both change what "leave" means, so they are Sam's.

### 20. Should streaming services influence the picks?
The profile asks for them under "Where you can actually watch tonight", and the prompt lists each member's
services. But no rule says to use them, and the candidate lines carry no availability, so the model cannot
act on them except by guessing. **Recommendation:** add availability to the candidate lines and ask for a
preference, not a filter: the data is up to five weeks old and a couple's services differ. It costs input
on every round (200 candidates), so measure that first with `scripts/measure-prompt.mts`.

### 21. A match whose response is lost is billed twice
If the connection drops after the model answers, the round is stored but the browser shows a failure, and
"Try again" pays for another. **Recommendation:** have the retry check for a round it has not seen before
asking for one. It is a small change to the results flow, held back because it touches how rounds are
counted.

### 22. What happens to a named group when its only member deletes their account?
"Just me tonight" evenings are deleted with the account. A group someone named and used alone is kept,
with its evenings and what the AI wrote about their taste, name removed. Nobody can read it unless they
joined earlier and left. The privacy page and the delete dialog now say so. **Recommendation:** delete the
group too when nobody else ever took part in its evenings, and keep it otherwise.

### 23. How many people can join a group?
Nothing caps it. Each member adds up to about 1 kB of prompt to every round, and the ritual's step
indicator runs off a phone screen from eight members. **Recommendation:** refuse the seventh. The app is
built for couples, and the taste map has four person colours.

---

## Evenings on two phones

**Raised by:** `dev/plans/2026-12-27-two-phone-evening.md`, the design for two people choosing a film without
signing in. The privacy points are argued in `dev/plans/2026-12-27-privacy-draft.md`.

### 24. Does the shared card carry a number?
Both versions are in `dev/reports/screenshots/2026-12-27-card-*.png`. A finer scale lets a person work out the
other's answers, so the number can only be 1 or 2, which the line about taste already says. **Recommendation:** no
number, as built.

### 25. Is the privacy page's wording right?
It is on the page as a draft: unclaimed evenings are deleted after 24 hours, and Cloudflare keeps 30 days of
database history, so nothing erased is gone at once. **Recommendation:** approve it as drafted.

### 26. Should database traces and the `workers.dev` address be switched off?
Cloudflare does not say whether a trace holds the values in a query, which here are codes and answers. Firewall
rules on `scarson.io` do not cover the `workers.dev` address. **Recommendation:** set `traces.enabled` to `false`
now, and `workers_dev` and `preview_urls` to `false` once the custom domain is live.

### 27. Should someone be able to remove one kept evening?
Today the only way is to delete the account. **Recommendation:** add a remove button before launch.

### 28. Is it acceptable that the film hints at the answers?
Neither phone is sent the other's answers, but someone who has the source code and works out the exact odds could be
over 95% sure of one answer in about half of evenings. Fewer alternatives, or no line about taste, would lower that.
**Recommendation:** accept it. The privacy draft says the film can hint at them.

The large test run measured the line about taste on its own. Someone who chose "Keep it short" and reads "Furthest apart
on how long a film should be" would be right 87% of the time in guessing "As long as it takes". Without the line it is 35%.

### 29. Is a lockout during a flood acceptable at launch?
A flood from many addresses can use up the hour's 300 evenings, and real couples are then refused until the next hour.
Database writes stay bounded, and request charges do not, as with any public page. Cloudflare Turnstile on starting an evening would tell most scripts from people, but it
adds a third-party check to the landing page and needs a key from the dashboard. **Recommendation:** launch without it,
watch for `guest_evenings_full` in the logs, and add it if that appears.

---

## Phase 2 — the post-watch rating loop

**Raised by:** `dev/plans/phase-2-design.md`, which lists all nine in full. The two that most shape the
product:

### 8. Is the three-point scale right, and are these the labels?
`not for me / good / loved it`. Cheap to change now, expensive after real data exists.

### 9. Should the Taste Autopsy question be rewritten?
It asks *"what surprised you about your partner's reaction"* — one member's evaluation of another,
persisted and fed to a model. The design agent's judgement is that it is the one genuinely bad idea in
the reserved schema, and notes plainly that Sam approved it, so it is his to keep or cut.

The remaining seven (rating undo, reveal expiry, tension-axis gates, per-user vs group exclusion,
"you keep not watching what we suggest", 3+ member reveal, watch-log undo) are in the design doc under
§Open questions.

---

## Provider and cost

### 10. Does the provider question stay closed?
**Raised by:** three spikes — `2026-08-01-cloudflare-ai-spike.md`, `-openrouter-spike.md`,
`-subscription-arm-bakeoff.md`, `-gpt56-effort-sweep.md`
All four conclude **stay on Anthropic direct**. The strongest single argument against migrating is not
cost: with the JSON Schema removed from the prompt, *both* frontier models scored 0/8, so
`output_config.format` is load-bearing and any swap that loses strict structured-output enforcement
loses more than it saves. Guardrail effectiveness is also model-specific, so a second provider must
clear the injection gate independently, forever.

### 11. The one measurement that would firm up every cost table
**Update 2026-08-02.** Sharpened by `dev/research/cost-model.md`: the 3,000-token output figure is
not an estimate of the *response*, it is an unlabelled **thinking** budget. The call sends
`thinking: adaptive` at `effort: "medium"`, so billed output is thinking + JSON, and the JSON alone
measures at ~836 tokens. What one served match reveals via `tokens_out` is therefore the thinking
volume — the only genuinely unknown term left in the cost model.
`ANTHROPIC_API_KEY` unblocks four things at once: the `effort` sweep against Anthropic, real
`tokens_out` to replace the **estimated** 3,000-output-token figure that every cost table pivots on,
the live eval suite (stale since `PROMPT_VERSION` moved to `p1.2`), and the injection launch gate.
The GPT-5.6 sweep predicts the Anthropic effort sweep will find effort is a latency dial, not a
quality dial — so the economical setting is likely the low end.
