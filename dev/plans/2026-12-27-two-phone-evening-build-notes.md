# Two phones, no sign-up: notes for builders

Read `dev/plans/2026-12-27-two-phone-evening.md` (the design) first. This file says who owns which files and
the rules they share, so several builders can work in one checkout.

## Shared rules

- Read `CLAUDE.md`, `DESIGN.md`, `docs/accessibility.md`, `docs/pitfalls/implementation-pitfalls.md` and
  `docs/pitfalls/testing-pitfalls.md` before writing code. WCAG 2.2 AA is a release condition.
- Test first. Test output stays clean. Every code file opens with two `// ABOUTME: ` lines. Comments say what
  the code does or why, never what it used to be.
- Edit only the files you own. Do not commit, switch branch, stash, or run a formatter over other files.
- Windows host: a guard in the Bash tool refuses the Python interpreter, and Bash commands over about 8 KB
  fail. Use the Write and Edit tools for files. Do not look for a way around the guard.
- Tests: `NODE_OPTIONS=--disable-warning=ExperimentalWarning npx vitest run <files>`. Also `npx tsc --noEmit`
  and `npx eslint <files>`.
- No new dependency except `qr`, which is already checked and installed.
- No TMDB data on a guest screen: no posters, no `image.tmdb.org`. No third-party script. No
  `dangerouslySetInnerHTML`.
- Never write a claim about how good the pick is. The picker is a placeholder.
- The veto and the other person's answers are never shown, hinted at, logged or put in a URL.

## API

Every refusal is `{ "refusal": EveningRefusal }`. Shapes are in `src/types/evening.ts`.

| Call | Body | Success | Refusals |
|---|---|---|---|
| `POST /api/evening` | `{ key }` | `EveningView` | `busy` 503, `slow_down` 429 |
| `GET /api/evening` | | `EveningView` | `slow_down` 429 |
| `DELETE /api/evening` | | `{ stage: "none" }` | |
| `POST /api/evening/join` | `{ code, key }` | `EveningView` | `code_not_open` 404, `slow_down` 429 |
| `POST /api/evening/answers` | `{ answers }` | `EveningView` | `bad_request` 400 |
| `POST /api/evening/keep` | | `EveningView` | `sign_in` 401, `no_evening` 404 |
| `GET /api/evenings` | | `{ evenings: KeptEvening[] }` | 401 |

`key` is a lower-case version 4 UUID the phone makes **before** the call and reuses for every retry of that
call, so a lost reply does not lose the seat. Make it with `crypto.getRandomValues`: `crypto.randomUUID` does
not exist on a plain-HTTP page, and two real phones on a home network will use one.

## Seams between builders

| Export | File | Owner |
|---|---|---|
| `EVENING_QUESTIONS` | `src/config/evening-questions.ts` | written |
| `pickEvening(first, second)` | `src/lib/film-picker.ts` | picker |
| `tasteGap(first, second): TasteGap`, `gapSentence(gap): string` | `src/lib/taste-gap.ts` | picker |
| `guestFilmView(id): FilmView \| null` (server only) | `src/lib/guest-films.ts` | picker |
| `<StartEvening label? />` | `src/components/evening/start-evening.tsx` | screens |
| `<ShareCard result />` | `src/components/share-card.tsx` | card |
| `cardPath(result): string` | `src/lib/card-link.ts` | card |
