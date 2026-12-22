# Six design calls: the case for leaving them alone

**Date:** 2026-12-22
**Code read:** `268de16`. Nothing in the app was changed.
**Brief:** steelman the status quo. A separate review argues for change, so this one is one-sided on
purpose. Every factual claim was checked, and each section says where the status quo cannot be defended.

**Method.** Source, git history and the three QA reports, plus the real pages in Chrome under
`next dev`, with every `/api/*` response stubbed at the network boundary. Two limits on the numbers:

- Fraunces was replaced by its Georgia fallback, so heading wraps may differ slightly. The mood step
  still measured 2498px, the same as `mobile-qa.md`.
- The "saved profile" fixture is mine: 7 titles, 4 wants, 2 dealbreakers, 2 services.

"Reproduced" means I saw it in the browser. "Reasoned" means I read it in the code.

## Verdicts

| | Question | Position | Smallest acceptable change |
|---|---|---|---|
| A | #15 loading goes static | **Leave the code.** Not a defect against DESIGN.md | Clarify one DESIGN.md sentence. Revisit once real `latency_ms` exists |
| B | #6 amber notice text | **Leave it** | None needed. Optional: `text-warning` at the two notices, which renders identically |
| C | #13 per-kind headings | **Leave it** | None needed. If changed, do not import the `/results` map as it stands |
| D | Tab bar and side nav | **Do not build.** The spec text is **indefensible** | Correct DESIGN.md lines 85 and 113 and add a log row |
| E | 3.77-screen ritual | **No sticky bar.** The returning-user case is **indefensible** | A second in-flow Continue at the top of step 0 when a profile is already saved |
| F | #5 ash chip grid | **Already decided 2026-07-27.** Close it | Mark #5 settled, noting that Sam can still veto |

---

## A. PhasedLoading (#15)

**The behaviour, reproduced.** With the match held for 20s, the phases changed at 0.07, 0.98, 1.88 and
2.78s after the click. The last line then stayed until the response at 20.1s. The static stretch
therefore starts at about **2.8s**, earlier than the 3.6–4.6s being quoted. The 4.6s figure includes a
session-create round trip. The 3.6s figure is when the last phase's hold ends, not when it appears.

**The case for leaving it**

1. **The spec is met on its literal terms.** The sentence is about the *loading sequence*: "Minimum
   1.5s for narrative to land, otherwise adapts to actual API response time." The sequence lasted 20.1s
   for a 20s response, and lasts 1.5s for an instant one. `mobile-qa.md`'s "it does not adapt upward"
   is true of the *number of lines*, which the sentence never mentions.
2. **The build record shows this reading was chosen.** The Phase 1 plan (line 949) says phases hold at
   least 900ms and then fast-forward at 200ms, "total minimum ≈1.5s per DESIGN.md". The constants
   produce exactly that: 900 + 3 × 200 = 1500ms. A test is named "advances every 900ms while waiting
   and holds on the last phase".
3. **The last line stays true for the whole wait.** "Choosing tonight's picks..." describes what is
   happening. The phases are timers, not server progress, so more of them would be more invention.
4. **"One centred line of text and nothing else" is wrong.** The header, account menu and footer stay
   on screen. The wordmark works during the wait and took me to `/tonight` (reproduced). There is no
   *labelled* cancel, but there is a way out.
5. **An extra phase is not free.** Appending one to the array raises the minimum from 1.5s to 1.7s on
   every fast response, and adds an `aria-live` announcement.

**Where this is weak.** The 5–15s budget has never been measured against Anthropic. The design doc
that set it assumed 3–4k tokens in; the cost model now uses 10,177, plus adaptive thinking. The client
allows 45s with one SDK retry, so a timing-out call can hold this screen for about 90s, and the
project's own notes put the pathological case at 180s (reasoned). One still line is defensible at 10s
and not at 60s.

**Smallest acceptable change.** Documentation only. Reword the DESIGN.md sentence to: "Lasts at least
1.5s, then holds on its final line until the response arrives." `matching_call` already logs
`latency_ms`. If real calls regularly pass 15s, add **one** holding line at a fixed time, outside the
phase array. No loop and no spinner.

---

## B. The 14px amber text (#6)

**The case for leaving it**

1. **The two notices use the documented colour.** They say a save landed but a title did not, which is
   a warning. DESIGN.md maps `--warning` to the amber hex. Contrast is 9.04:1 on midnight.
2. **The third site is a different thing.** `mood-screen.tsx:140` repeats the moods just picked, in the
   colour selected chips use. #6 says any decision "has to cover it too". It does not: one is a
   warning and the other is a selected state.
3. **They do not read as links in context.** At 375px each notice is a three-line sentence beginning
   "Saved." A mistaken tap does nothing.
4. **They are rare.** A notice appears only when TMDB has dropped a title or could not be reached.
5. **Cream would weaken it.** Cream is the body colour, so the one line that needs noticing would look
   like ordinary copy.

**Evidence against me.** The footer's Privacy link is also 14px, weight 400, amber and not underlined
at rest (reproduced). Type treatment alone does not separate link from notice; length and wording do.

**A better question than colour.** On the solo ritual the notice renders at y=1766 in an 812px
viewport after Continue, so it is off screen at first (reproduced). The user meets it just above "Find
our match", and it says "pick something else" about a step they have left. Recolouring does not help.

**Smallest acceptable change.** None required. `text-warning` at the two notices would record the
intent with no visible difference; the token exists and nothing uses it yet.

---

## C. Per-kind error headings (#13)

**The case for leaving it**

1. **The body already names every failure.** I rendered seven kinds on `/quick`. Each showed the
   server's specific sentence, and only the controls that can work. Focus moves to the heading, and
   the body is a `role="alert"`.
2. **The `/results` headings repeat those bodies.** Adopting the map would give:
   - `thin_results`: "That was a tough brief — loosen a dealbreaker?" above "That was a tough brief —
     try loosening a dealbreaker".
   - `left_group`: "You've left this group" above "You've left this group — you can still read…".
3. **The map contains a misleading heading.** `monthly_cap` says "Everyone picked tonight", but that
   refusal lasts until the month turns or the limit is raised. Setting the limit to 0 triggers it too.
4. **The contexts differ.** On `/results` the error sits among existing picks and needs a label. On
   `/quick` and `/ritual` it is the whole page.
5. **The voice is the brand's.** DESIGN.md's thesis uses the phrase "but not tonight". It is written
   about recommendations that miss, so this supports the tone and does not mandate the heading.

**Where this is weak.** For `timeout`, `rate_limited` and `malformed`, "Not tonight, apparently" sits
above a "Try again" button. The heading sounds final when the failure is momentary. That is a
mismatch of tone; the body and button are both right.

**Smallest acceptable change.** None required. If Sam dislikes the mismatch, vary the heading on
`framing.retry` alone: two headings, not ten. Separately, the `monthly_cap` heading is worth fixing on
`/results`, where it ships today.

---

## D. The bottom tab bar and side nav

**The case for not building it**

1. **There are three destinations:** `/tonight`, `/groups` and `/profile`. The other signed-in screens
   are steps in a task. Session history, the obvious fourth, was deferred to Phase 1.5.
2. **The replacement was specified.** `mobile-qa.md` says a repo-wide search finds DESIGN.md's two
   lines "and nothing else". The Phase 1 plan (Task 6.2, line 914) specifies a "minimal top bar" with a
   wordmark and account menu, which is what shipped. The plan does not acknowledge that this departs
   from DESIGN.md, so the choice was made but the conflict was never recorded.
3. **It would not fix the scroll finding.** `mobile-qa.md` calls the two "the same decision wearing two
   hats". A tab bar moves between destinations; Continue submits a form. Solving both means two
   stacked bars.
4. **It adds exits from unsaved work.** Ritual edits live in component state until Continue. Leaving
   mid-edit sent no save (reproduced via the wordmark). Tabs would add more ways to do that.
5. **A side nav has little to do** beside a 680px column with three destinations.

**Indefensible: the document.** DESIGN.md line 85 requires chrome that does not exist, and line 113
describes its shadow as "the only shadow" in the app. CLAUDE.md tells every agent to follow that file
without deviating, so a compliant agent could build the wrong thing.

**Smallest acceptable change.** Three documentation edits:

- Line 85: "UI chrome: a minimal top bar (wordmark, account menu) at every width."
- Line 113: remove the tab-bar shadow, leaving "No box-shadows for elevation" as the rule.
- A log row recording the decision, with a trigger to reopen it: a fourth top-level destination.

---

## E. The long first ritual step

**Attacking the premises**

1. **3.77 screens is the page height, not the scroll.** Bringing Continue fully into view takes 2693 +
   48 − 812 = 1929px, or **2.4 screens**. The rest is the first viewport and the footer.
2. **The length is content.** The two 30-chip pickers, I want and Dealbreakers, take 1556px of the
   2745px above Continue in my run (57%). A sticky button leaves the form just as long.
3. **"A button they could have pressed immediately" is not a benefit for a new user.** Pressing it at
   once saves five empty lists. The 2026-08-02 log row treats that as the abandoner problem.
4. **A short path exists.** Quick match has its button at y=499 solo and y=727 with a group.

**A sticky bar has real costs (reproduced by injecting one)**

- Tabbing through step 0 with a simple sticky bar left **22 of 84 focus stops fully hidden** and 6
  partly hidden. Fully hidden focus fails WCAG 2.4.11, a Level AA criterion the app passes today
  *because* nothing is sticky (`docs/accessibility.md:143`). Adding `scroll-padding-bottom` brought
  both counts to 0, so this is solvable, but it is not a one-class change.
- Later steps stack Continue and Back. That bar is 129px: 16% of an 812px screen, 19% of a 667px one,
  and 50% of the 320×256 viewport that 400% zoom produces.

**Indefensible: the returning user.** With a saved profile the step gets *longer*. Continue moves to
**y=2993**, the page to **4.15 screens**, with 85 controls ahead of it in tab order. The page says the
profile is "saved, and every future match reads from it", then makes its owner cross all of it every
time. Quick match is not a substitute: it has no free-text note, no "something new" toggle, and 8
moods instead of 30 tags.

**Smallest acceptable change.** When the loaded profile is not empty, show a second, outlined control
under the step 0 intro, such as "Nothing to change — on to the next step". Wire it to the existing
`advance()` so any edits still save. It stays in the page flow, leaves 2.4.11 alone and changes
nothing for a new account.

---

## F. The ash chip grid (#5)

**It has been answered.** The 2026-07-27 log row makes `ash` the resting boundary for interactive
controls. It names this grid as the densest surface, and records a check at 375px and 1280px that
found it "still reads calm". #5 asks the question that row answers.

**Why it still looks open.** The 2026-07-28 handoff called it "a design judgment made by an agent" and
invited Sam to object. Later documents turned that into a pending decision. I found no record of Sam
either ratifying or objecting. The accurate status is *decided, veto available*.

**The case for keeping ash**

1. **The fallback is not "a one-line edit" for this grid.** `outlinedBoundaryClasses` also feeds
   secondary buttons and group rows, so editing it moves all of them. It would *not* move the nine
   places that write `border-ash` directly, including the custom-tag input. That input would then
   disagree with the Add button beside it.
2. **There is little room to go quieter.** Mixing slate toward ash, 3:1 on charcoal is first cleared at
   about `#616a7d` (3.02:1), with almost no margin.
3. **"A single unbroken block" overstates it.** The 1280px capture shows two labelled groups of three
   rows each, separated by a gap.

**Evidence against me.** The 2026-08-01 report calls the pills "the loudest thing on screen" at 1280px.
375px is the primary breakpoint, and the same report finds them calmer there.

**Smallest acceptable change.** Mark #5 settled, citing the log row. While there, correct two facts:
`docs/accessibility.md:42` still says "~18" pills (it is 30), and #5 says the chips "sit on charcoal".
They are *filled* with charcoal and sit on midnight; 5.44:1 is still the right worst-case figure.

---

## Found along the way

- **`/privacy` contact link (needs its own check).** The email address in the Questions section is
  amber inside cream text with no underline at rest. Amber against cream is 1.83:1, under the 3:1
  usually needed when colour alone marks a link (WCAG 1.4.1). I found no mention of 1.4.1 in
  `docs/accessibility.md`.
- **A wrong cross-reference.** `open-decisions.md` #12 cites `mobile-qa.md` §MQ-2 for the scroll
  finding. MQ-2 is the 42px delete field; the scroll finding has no number.

## Not verified

- Real Anthropic latency, which decides A.
- Whether real users mistake the amber notice for a link. B is argued from appearance and context.
- Real devices, touch and soft keyboards. All measurements are desktop Chrome at phone sizes.
- The `/results` page. Its headings in C are read from source.
