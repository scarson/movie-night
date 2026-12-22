# Design calls: the case for change

**Date:** 2026-12-22
**Code reviewed:** `268de16`
**Brief:** argue for change on six open design calls and specify each one. A separate review argues for the status quo, so this document is deliberately one-sided about what to do. It is not one-sided about facts.

**How things were checked.** "Measured" means read from a real Chrome page: `next dev` on a scratch copy of the source, with the app's own API calls stubbed at the network boundary (two-member group, empty profile, six quick picks). "Prototyped" means the change was built in that scratch copy and measured or tested there. "Reasoned" means read from code only. Nothing in the repo was changed, no real Anthropic call was made, and no screen reader or physical phone was used.

## Recommendations at a glance

| | Call | Recommendation | Size | Confidence |
|---|---|---|---|---|
| E | Ritual's Continue is 2.4 screens below the fold | Make the existing action row sticky | Small | High |
| B | Amber notice text (#6) | Cream at all three sites, and move the ritual's notice to the top | Small | High |
| C | Error headings (#13) | Adopt per-kind headings, reword two, and fix a retry that can never succeed | Small | High |
| A | Loading goes static (#15) | Two timed holding lines, then stop | Small | High on the need, medium on the wording and timing |
| F | Chip grid (#5) | Still open. Give resting chips a quieter boundary | Small | High that it is open, medium on the change |
| D | Bottom tab bar | Build a three-item mobile bar, drop the side nav from the spec | Medium | Low to medium |

E, B and C can ship independently. E must not wait for D (see D).

Three defects turned up along the way that hold whichever way the design calls go:

1. **"Try again" can loop forever** on `/quick` and `/ritual` for someone no longer in the group (section C).
2. **A solo user never sees the skipped-title notice.** It renders at y=1766 in an 812px viewport (section B).
3. **Loading drops keyboard focus to `<body>`** (section A).

---

## A. #15: the loading screen goes static

### Case for change

**The wait can be far longer than 5-15s.** That budget is an estimate; nothing has measured a real call. What the code allows is much longer. The client is built with `timeout: 45_000` and `maxRetries: 1` (`src/lib/matching.ts:613`), and the installed SDK (0.112.5) does retry timeouts. So a hang shows one unmoving line for about 90 seconds before the error screen. A malformed first answer starts a second call (`matching.ts:713`), which can add more.

**The narrative is over almost immediately.** Measured from the click, with the match held open:

| Time | On screen |
|---|---|
| 0.1s | Reading your tastes... |
| 1.0s | Finding the overlap... |
| 1.9s | Weighing tonight's mood... |
| 2.8s | Choosing tonight's picks... |
| 2.8s onward | no change |

The 4.6s in earlier reports includes the session-create round trip. On a 15s call the screen is still for about 12s.

**The spec argument does not need winning.** Under either reading of "adapts to actual API response time", DESIGN.md asks for "calm thinking". A line that never changes cannot be told apart from a crashed page. I would file this as an improvement, not a defect, and do it anyway.

### Spec

`src/components/phased-loading.tsx`:

- Keep the four phases, the 900ms hold and the 200ms fast-forward exactly as they are.
- Add two holding lines, timed from mount:

| After | Copy |
|---|---|
| 8s | `Still talking it over...` |
| 20s | `Taking its time tonight. Still working on it.` |

- Then nothing more. No rotation, spinner, percentage or elapsed time.
- Copy rule: a holding line may say only that work continues. Never "nearly there", because the app does not know that.
- If the response lands under a holding line, complete at once. If it lands before 8s, no holding line ever appears.
- Tokens: unchanged (`font-display text-xl italic text-cream`, `animate-rise-fade`). Reduced motion already removes the fade.
- No cancel button. The round is counted against the user's daily limit before the model is called, so a cancel would look free and would not be.

**Accessibility.** The live region changes at most six times however long the call runs, which answers the concern in #15. Separately, focus was measured on `BODY` for the whole wait, because the button that started it unmounts. Give the live-region `div` `tabIndex={-1}` and focus it on mount.

**DESIGN.md §Motion**, replacing the loading sentence: "Minimum 1.5s for the narrative to land. A faster response shortens it; a slower one earns at most two holding lines, at 8s and 20s. Never a progress bar, never a claim about time remaining."

### Tests

Prototyped. Three of these five fail on today's component and all pass with the change; the 77 tests in the phased-loading (new and existing), ritual, quick and results files pass with no edits to existing ones.

1. First holding line at 8s, second at 20s. *(fails today)*
2. Three simulated minutes produce exactly six distinct lines. *(fails today)*
3. The region has focus after mount. *(fails today)*
4. `done` under a holding line calls `onComplete` once, immediately. *(guard)*
5. `done` from the start never shows a holding line. *(guard)*

### What would prove this wrong

- Real `latency_ms` logs with a 95th percentile under about 6s. The holding lines would almost never appear.
- A screen-reader pass where focus plus the live region reads the first line twice. Drop the focus change or move it to `<main>`.

---

## B. #6: the static amber notice

### Case for change

**The notice is styled identically to a real link on the same page.** Computed styles on `/ritual`:

| Element | Colour | Size | Weight | Underline |
|---|---|---|---|---|
| Skipped-title notice (not a link) | `rgb(232, 168, 73)` | 14px | 400 | none |
| Footer "Privacy" (a link) | `rgb(232, 168, 73)` | 14px | 400 | none |

This settles the "type treatment, not colour" theory in #6. The invite code escapes confusion by being 28px and letter-spaced. The notice has no such difference, and it names film titles, which are plausible links.

**The larger problem is position.** In the ritual the notice renders below the next step's content. For a solo user the next step is the mood screen, so the notice was measured at **y=1766 with the page at scroll 0 in an 812px viewport**. A sighted user does not see it without scrolling more than a full screen. Recolouring alone would not fix that.

### Spec

| Site | Change |
|---|---|
| `src/app/profile/page.tsx:203` | `text-amber` to `text-cream` |
| `src/app/ritual/page.tsx:345` | `text-amber` to `text-cream`, and move the element directly below `<ProgressSteps>`, with `mt-lg` when it has text |
| `src/components/mood-screen.tsx:140` | `text-amber` to `text-cream` |

- Copy, size and weight are unchanged. Cream is 16.52:1 on midnight and 14.47:1 on charcoal.
- The ritual notice stays mounted when empty and keeps `aria-live="polite"`. Moving it must not make it conditional.
- Do not add an icon or coloured stripe. The text already opens with "Saved." and states the problem.

**DESIGN.md rule:** "Amber text at 16px or below is a link or a selected/current state. Static text at that size is cream or ash." `--warning` stays amber for non-text use.

### Tests

1. Ritual: after a save with a skipped title, the notice precedes the step's `h1` in document order and is not `text-amber`. *(fails today)*
2. Profile: the notice is not `text-amber`. *(fails today)*
3. Mood screen: the "Tonight" value is `text-cream`. *(fails today)*
4. A file-level allowlist for `text-amber`, in the style of the existing `-slate` sweep, so a new static use has to be justified.

jsdom cannot prove the notice is on screen. Check that in a browser at 375px, solo, by confirming its top is under 812.

### What would prove this wrong

- People shown the current notice who do not try to tap it, and who do notice it. That defeats the colour change but not the move.
- A decision that amber should mean "warning" in text. Then links need a resting underline instead, which is a bigger change.

---

## C. #13: error headings on `/quick` and `/ritual`

### Case for change

**"Not tonight, apparently" contradicts the button below it.** Five of the ten error kinds, plus the default, are retryable. For those the heading says the evening is off while the primary button says "Try again".

**It hides the one fact that matters.** Focus moves to this heading on failure, so it is the first thing a screen reader should announce. Today it announces the same words for a brief outage, a daily limit and a dealbreaker problem. The specific headings already exist in `src/lib/match-errors.ts` and `/results` already uses them.

**#13 says no screen offers a retry that cannot succeed. That is not true.** Creating a session for a group you are not in returns 403 with no `kind` (`src/app/api/movie-sessions/route.ts:93`). `startSession` would drop a `kind` anyway, and both screens hard-code `kind: null`, which maps to `retry: true`. Reproduced in the browser on `/quick` with the route's own 403 body: "Not tonight, apparently", "You're not a member of this group", **Try again**. Pressing it sent the same request and returned the same screen. A user reaches this by leaving a group on one device while `/tonight` or `/quick?group=...` is open on another.

### Spec

1. Both screens render `{framing.heading}` in the existing `h1`. Same classes, same focus behaviour.
2. Reword two headings before spreading them to more screens:

| Kind | Today | Proposed | Why |
|---|---|---|---|
| `thin_results` | That was a tough brief — loosen a dealbreaker? | `Slim pickings tonight` | The body already says "That was a tough brief — try loosening a dealbreaker" and the button says "Edit your dealbreakers" |
| `monthly_cap` | Everyone picked tonight | `We're out of matches for now` | The current line implies tomorrow will work. The cap is monthly |

3. Change the `monthly_cap` body in the match route from "We're getting a lot of requests right now, try again later" to `The app has used up its matches for now. That's on us, not you.` This also stays true when the limit is set to 0 as a kill switch.
4. Add a `not_member` kind: the session route returns it on that 403, `startSession` returns `kind`, and both screens pass it through. Framing: heading `You're not in this group`, `retry: false`.
5. For `not_member` and `left_group`, both screens show a primary "Back to tonight" link to `/tonight`. "Change the vibe" and "Back to the mood" only lead back into the same refusal, so hide them for these two.
6. Update the comment on `ErrorFraming.heading`, which says these screens keep their own heading.

"Not tonight, apparently" is then retired. It is a good line; if Sam wants to keep it, `daily_limit` is where it is true.

### Tests

1. Table test on both screens: each reachable kind shows its own `h1`, and that `h1` has focus. *(fails today)*
2. Session create returning 403 `not_member`: no "Try again", and a link to `/tonight`. *(fails today)*
3. Session route: a non-member gets 403 with `kind: "not_member"`. *(fails today)*
4. `startSession` passes `kind` through. *(fails today)*
5. No heading shares its opening clause with its server message. *(fails today for `thin_results`)*

Existing results-page assertions on the two reworded headings need checking when this is built.

### What would prove this wrong

- Evidence that people read the body text and act correctly regardless of the heading. That defeats items 1-3. Items 4 and 5 are a bug fix and stand regardless.

---

## D. The navigation DESIGN.md specifies and nobody built

### Case for change

- **`/profile` is reachable only through the avatar menu**, except from an error screen. Every match reads from it.
- **`/profile` offers no visible route back to `/tonight`.** Its only links are the wordmark, which goes to `/` and then redirects, and Privacy. `/groups` has a "Back to tonight" link and `/profile` does not.
- **The menu's markup promises keyboard behaviour it lacks.** It uses `role="menu"`, but pressing ArrowDown with it open left focus on the trigger. Replacing it with ordinary links removes the problem.
- **The spec is misleading as written.** §Layout and §Elevation describe a component that does not exist, with no note saying so.

**A correction to the framing in `mobile-qa.md`.** It calls this and the scroll-depth problem "the same decision wearing two hats". They are separate. A tab bar holds destinations; Continue is an action within a step. Building the tab bar would not move Continue by a pixel, so E should not wait for it.

### Spec

**Mobile, below 768px:** `src/components/primary-nav.tsx`, rendered from the root layout after `SiteFooter`.

- `<nav aria-label="Main">` containing a list of three links: `Tonight` to `/tonight`, `Groups` to `/groups`, `Profile` to `/profile`.
- Shown only when signed in and on `/tonight`, `/groups`, `/profile` or `/results/*`. Hidden on `/`, `/privacy`, `/quick`, `/ritual` and `/groups/join/*`. **It never appears with E's action bar**; one bottom bar at a time.
- `sticky bottom-0`, opaque `bg-midnight`, `border-t border-slate`, 56px plus `env(safe-area-inset-bottom)`. Each link fills a third of the width.
- 24px outlined icon with a 1.5px stroke, inline SVG as elsewhere in the app, `aria-hidden`. Visible label at 14px, the system's minimum.
- Resting: `text-ash`. Current: `text-amber font-medium` with `aria-current="page"`. No animation.
- Static below 480px of viewport height, with `scroll-padding-bottom`, for the reasons measured in E.

**Desktop, 768px and up:** the same three links inline in the existing header. **Drop the side nav from the spec.** Three links do not justify a rail beside a 680px column.

**Consequent changes:** the avatar menu keeps only Sign out and becomes a plain disclosure without `role="menu"`. The "Groups & invites" and "Back to tonight" footer links go. The "Invite someone" promotion stays.

**DESIGN.md:** rewrite the §Layout line to match. Delete the §Elevation shadow; a midnight shadow on a midnight page is invisible, and the slate border does the job.

### Tests

1. Three links with correct targets on each listed route; nothing on hidden routes or when signed out.
2. `aria-current="page"` on exactly one link.
3. Nav menu tests updated for the disclosure.
4. `primary-nav.tsx` added to the `-slate` allowlist as a divider.
5. In a browser: tab through `/profile` and confirm no focused control is hidden.

### If Sam says no

Three destinations is a fair reason to decline. Then do the small version: delete both DESIGN.md lines, log the decision, and add "Back to tonight" to `/profile`. **Leaving the spec dangling is the only option I would argue against outright.**

### What would prove this wrong

- Usage showing nearly every session is `/tonight` to a match and out, with few visits to `/profile` or `/groups`.
- No fourth destination planned. Phase 2's watch history is the strongest reason to build this, and without it the case is thin.

---

## E. The ritual's Continue button

### Case for change

Measured at 375px wide on step 1 with an empty profile:

- Page height 3118px, Continue at y=**2745**. `mobile-qa.md` measured 3065 and 2693; the 52px difference fits one extra chip row in my fixture.
- **82 tab stops come before Continue** for a keyboard user.
- Every field on the step is optional.

A new user is asked to scroll past 76 chips to find out that they could have moved on. DESIGN.md's log lists this scroll as one reason not to send new accounts to the ritual, so it is already shaping other decisions.

### Spec

Make the **existing** action row in `src/app/ritual/page.tsx` sticky, on all steps. No second button and no change to DOM order.

- Container: `data-action-bar`, `-mx-md px-md`, `bg-midnight`, `border-t border-slate`, `pt-md`, `z-10`, and `pb-[calc(var(--space-md)+env(safe-area-inset-bottom))]`. No shadow.
- `position: sticky; bottom: 0`, **only when the viewport is at least 480px tall**. Below that it stays in flow; at 400% zoom an 81px bar would take 32% of a 256px viewport.
- Buttons in one row at every width: `flex-row-reverse`, primary `flex-1 sm:flex-none`, Back at its natural width. Today's stacked layout would make the bar much taller.
- **The save error moves inside the bar**, above the buttons. If it stayed in the page flow, pressing a sticky Continue at the top would fail silently about 2,000px below. In the prototype the error was on screen, with the bar at 109px.
- In `globals.css`, inside `@media (min-height: 480px)`: `html:has([data-action-bar]) { scroll-padding-bottom: 7rem; }`
- Append to the step 1 intro: `Add what you like, skip what you don't.` Without it, an always-visible Continue does not explain that the fields are optional.
- `env(safe-area-inset-bottom)` needs `viewportFit: "cover"` in the layout's viewport export to be non-zero. Without that it is harmless. Adding it affects the whole app, so test on a notched phone first.

### Prototype results

| Viewport | Bar | Share of height | Continue visible on load | Focused controls fully hidden | Same, without scroll padding |
|---|---|---|---|---|---|
| 375x812 | sticky, 81px | 10% | yes | 0 of 82 | **20** |
| 375x667 | sticky, 81px | 12% | yes | 0 of 82 | **22** |
| 320x568 | sticky, 81px | 14% | yes | 0 of 82 | **19** |
| 320x256 | in flow | n/a | no, by design | 0 of 82 | 0 |
| 1280x800 | sticky, 81px | 10% | yes | 0 of 82 | **4** |

**The scroll padding is not optional.** Without it, a sticky bar would introduce a WCAG 2.2 AA failure (2.4.11, Focus Not Obscured). `docs/accessibility.md` passes that criterion "trivially" because nothing is sticky, so that entry must be rewritten with these measurements.

### Tests

1. A failed save renders its alert inside `[data-action-bar]`. *(fails today)*
2. The bar contains the primary action on every step, and Back from step 2 on. *(fails today)*
3. `globals.css` declares `scroll-padding-bottom` for `[data-action-bar]`, with a comment that jsdom cannot test the effect. *(fails today)*
4. In a browser: repeat the tab-through at the five sizes above.

The 27 existing ritual and control-contrast tests pass with the prototype unchanged.

Limit this to the ritual. `/profile` has the same shape (Save measured at y=2636) and is the obvious next use once the pattern is proven.

### What would prove this wrong

- More people finishing step 1 with an empty profile. A visible Continue makes skipping easier, and an empty profile gives worse matches. This is the strongest objection. My answer is that hiding the button is a poor way to collect taste, but the data could disagree.
- On a real phone, the bar crowding the search field while the keyboard is open. Not tested.

---

## F. #5: is the chip-grid decision still open?

### Yes, it is still open

The 2026-07-27 row in DESIGN.md settled **which token meets the contrast rule**. It did not settle **whether 30 of them in a block are too loud**, although it reads as if it did.

- **The project kept treating it as open.** `dev/handoff-2026-07-28.md:208-216`, the next day, calls it "the one judgment call worth a second opinion" and "a design judgment made by an agent". `dev/handoff-2026-08-01.md` puts it first in the queue as Sam's call. `design-qa.md` lists it under "Presented, not resolved".
- **The check behind the row described the wrong grid.** It was recorded as "~18 outlined pills". The tag list at that commit's base already had 30.
- **No record shows Sam answering it.**

I could not establish what was on screen for that check. The log says it ran under `next dev`, which cannot render signed-in pages without a stub harness. Earlier sessions used one, so this is doubt, not proof.

Two other statements need correcting:

- `design-qa.md` says the mood grid is the only place 30 identical outlined controls stack. Ritual step 1 and `/profile` each stack **two** such grids, "I want" and "Dealbreakers". Step 1 had 76 chips in total.
- #5 calls the fallback "a one-line edit". That is true only for changing every outlined control. `outlinedBoundaryClasses` is shared with buttons and the group picker, so a chip-only change needs its own token and constant.

### Case for change

**Resting and selected chips have borders of similar brightness.** Ash against amber is 1.45:1, so 27 unselected outlines compete with the 3 that matter. A quieter border raises that to 2.44:1. In side-by-side screenshots at 1280px the selected chips stand out more and the labels lose nothing.

**Accessibility does not require ash here.** W3C's guidance on 1.4.11 says a control identified by visible text does not need a visible boundary. The house rule of 3:1 is stricter, and this proposal still meets it.

### Spec

- New token `--dusk: #656f82`, for the resting boundary of chips only.

| Token | On charcoal | On midnight | Against amber |
|---|---|---|---|
| `ash` (today) | 5.44:1 | 6.21:1 | 1.45:1 |
| `dusk` (proposed) | 3.24:1 | 3.70:1 | 2.44:1 |
| `slate` | 1.34:1 | 1.53:1 | not a candidate |

- Declare it in both blocks of `globals.css`. Add `chipBoundaryClasses = "border-dusk hover:border-cream"` to `control-classes.ts` and use it in `chip.tsx`.
- Labels stay cream. Selected chips, inputs, buttons, toggles and group rows are unchanged.
- **DESIGN.md:** amend the `slate`/`ash` rule to say "`ash`, or `dusk` for chips", and reword the 2026-07-27 row so it claims only the contrast decision. `dusk` is never used for text.

### Tests

1. `dusk` clears 3:1 on charcoal and midnight. *(fails today)*
2. An unselected chip uses `border-dusk`. This replaces the existing assertion that it uses `border-ash`, so it needs Sam's approval of the decision first.
3. Only `chip.tsx` uses `chipBoundaryClasses`, and `text-dusk` appears nowhere.

### What would prove this wrong

- Sam looks at the existing captures in `dev/reports/screenshots/` and finds them calm. That closes #5 in a minute, and should be logged as his answer.
- Resting chips becoming hard to see on a phone in daylight, which DESIGN.md already lists as a risk. 3.24:1 leaves less margin than 5.44:1.

---

## Also found

**Horizontal overflow at 320px on ritual step 1, in the unmodified code.** The document measured 327px wide. The "Add" button in each tag picker runs past the edge because the text input beside it cannot shrink. Adding `min-w-0` to that input in `src/components/tag-picker.tsx` brought it back to 320. The August reflow report measured 320 here, so this may depend on platform font metrics. Worth fixing either way.

## What this review did not establish

- Real match latency. No deployed call has been measured.
- Anything a screen reader announces.
- Behaviour on a physical phone, including the on-screen keyboard and safe areas.
- Whether real users are confused by any of this. The app has no usage data, so every "case for change" rests on measurement and judgement.
