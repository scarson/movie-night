# Implementation log

## Task 0.1: Initialize Next.js project skeleton

**Built:** `package.json`, `next.config.ts`, `tsconfig.json`, `eslint.config.mjs`, `postcss.config.mjs`, `src/app/layout.tsx`, `src/app/page.tsx`, `src/app/globals.css`. Extended `.gitignore` with `next-env.d.ts`, `.open-next/`, `.wrangler/`, `.DS_Store`.

**Decisions:**
- `package.json` scripts/deps written verbatim from the plan, except two version pins that had to change to make `npm install` resolve (see Gotchas/Deviations below).
- `next.config.ts`, `tsconfig.json`, `eslint.config.mjs`, `postcss.config.mjs` copied verbatim from `/Users/sam/Code/twin-cities-tee-times` per plan Steps 2-4.
- `layout.tsx`/`page.tsx` written minimal (no Nav/AuthProvider/LocationProvider — those are tee-times-specific and out of scope for Phase 0) with `// ABOUTME:` headers, per plan Step 5. `globals.css` is a single `@import "tailwindcss";` line.
- `eslint.config.mjs` ignores list extended with `"mockup.jsx"` (not in tee-times' config, since tee-times has no such file) — `mockup.jsx` is functional-spec reference material at repo root, not application code, and was failing `react/no-unescaped-entities` lint checks pre-existing in that file.

**Gotchas / Deviations (see plan's Deviations subsection for the canonical record):**
1. `wrangler@^4.105.0` resolves to `4.112.0` on a fresh install, and wrangler ≥4.108.0 declares a peer dependency on `@cloudflare/workers-types@^5.x`, conflicting with the plan-pinned `@cloudflare/workers-types@^4.20260701.1` (ERESOLVE). Pinned `wrangler` to the exact version tee-times' lockfile uses (`4.105.0`, no caret) to stay in the v4 workers-types family, matching the reference implementation exactly.
2. `@anthropic-ai/sdk@^0.116.0` (as specified in the plan) does not exist on the npm registry — latest published version at execution time was `0.112.3`. Pinned to `^0.112.3`.

**Check results:**
- `npm install`: 735 packages, no errors (after the two pins above). 2 moderate audit advisories reported, not investigated further (transitive, pre-existing upstream, no fix available without `--force`) — out of scope for Phase 0.
- `npx tsc --noEmit`: clean, no output.
- `npm run lint`: clean, no output (after adding `mockup.jsx` to eslint ignores).
- `npm run build`: succeeded — `next build` compiled, static pages generated for `/` and `/_not-found`.

## Task 0.2: Cloudflare config — wrangler.jsonc, open-next.config.ts, worker.ts, env.d.ts, vitest

**Built:** `wrangler.jsonc`, `open-next.config.ts`, `worker.ts`, `src/lib/cron-handler.ts` (stub), `env.d.ts`, `vitest.config.ts`, `vitest-setup.ts`, `.dev.vars.example`. Extended `.gitignore` with `.dev.vars`.

**Decisions:**
- `wrangler.jsonc` observability syntax (`observability.logs.invocation_logs` + `observability.traces.enabled`) verified live against Cloudflare docs via `search_cloudflare_documentation` before writing — confirmed current and correct, matching the plan's pre-verified claim.
- `worker.ts` and `src/lib/cron-handler.ts` written per the plan's exact blocks; `runWeeklyRefresh(env, fetchImpl = fetch)` is a no-op stub (`console.log` + return) so `worker.ts` compiles ahead of real Phase 3 logic. Signature matches the plan exactly so Phase 3 can drop in real logic without touching `worker.ts`.
- `vitest.config.ts` copied from tee-times' shape (globals, node env, `src/**/*.test.{ts,tsx}` include, forks pool, `@` alias, `./vitest-setup.ts` setup) minus tee-times' smoke-test `exclude` entry (we have no smoke config in this project).
- `vitest-setup.ts` is an empty `export {}` stub rather than a copy of tee-times' (which imports `vitest-axe`, a dependency this project deliberately excludes) — the plan's own documented fallback for this case.
- `.dev.vars.example` lists the five secrets named in the plan's "Environment / secrets ground truth" section with inline copy instructions (no README setup section exists to point to).

**Deviations (see plan's Deviations subsection for the canonical record):** `vitest-setup.ts` stub instead of tee-times copy; `.dev.vars.example` self-contained comment instead of a README pointer. Both documented inline in the plan.

**Check results:**
- `npx tsc --noEmit`: clean, no output (worker.ts's `.open-next` imports don't break type-check since it's excluded from tsconfig; `env.d.ts`'s `CloudflareEnv` picked up globally for `cron-handler.ts`).
- `npm run lint`: clean, no output.
- `npm test`: `vitest run --pass-with-no-tests` — "No test files found, exiting with code 0" (expected, no test files yet).

## Task 0.3: CI workflow

**Built:** `.github/workflows/ci.yml`.

**Decisions:**
- Copied tee-times' `ci.yml` verbatim except dropping the `proxy-tests` job (Python/Lambda-specific, no equivalent in this project). Kept the `.serena/**` paths-ignore entry even though this repo has no `.serena/` directory — harmless unused glob, keeps the diff against the reference minimal.
- Ran the build job's exact command locally before committing: `NEXT_TELEMETRY_DISABLED=1 npx @opennextjs/cloudflare build` — succeeded, produced `.open-next/worker.js`, and confirmed `worker.ts`'s two `.open-next` import paths (`./.open-next/cloudflare/init.js`, `./.open-next/server-functions/default/handler.mjs`) resolve to real files post-build. Cleaned up `.open-next/` and `.next/` afterward (both gitignored).

**Check results:**
- `npx @opennextjs/cloudflare build`: succeeded locally, matching the CI `build` job.
- typecheck/lint/test jobs use the same commands already verified clean in Tasks 0.1/0.2.

## Phase 0 group review (standing rule 8)

3 review rounds against the full Phase 0 diff (correctness/conformance, security, misc sanity):

- **Round 1 (correctness/conformance):** found `next.config.ts`, `eslint.config.mjs`, `postcss.config.mjs`, `worker.ts` missing `// ABOUTME:` headers — they were copied verbatim from tee-times per the plan's literal instruction, but tee-times itself doesn't header those files, and the explicit task instruction ("every code file starts with the 2-line // ABOUTME: header") is unconditional. Added headers to all four, re-ran `tsc`/`lint`/`test`/`build` — all still clean.
- **Round 2 (security):** grepped all Phase 0 files for secret-shaped strings (API keys, tokens) — none found. Confirmed `.dev.vars.example` has only placeholder values, `.dev.vars` is gitignored, no `.dev.vars` file was ever created, `wrangler.jsonc`'s `database_id` is the documented placeholder, and CI workflow uses least-privilege `permissions: contents: read`.
- **Round 3 (misc):** verified `opennextjs-cloudflare` binary exists in `node_modules/.bin` (used by `preview`/`deploy` scripts); confirmed `.dev.vars.example` is tracked (not accidentally gitignored by the `.env.*` pattern). No further issues.

Clean after Round 1's fix — stopped at 3 rounds per standing rule 8.

## Task 1.1: Tag vocabulary + matching response types

**Built:** `src/config/tags.ts`, `src/types/matching.ts`, `src/types/matching.test.ts`.

**Decisions:**
- `tags.ts` written verbatim from the plan (MOOD_TAGS, GENRE_TAGS, ALL_TAGS) — no test required per plan (Step 1 is data-only).
- `matching.test.ts` written first per TDD: recursively walks `MATCHING_RESPONSE_SCHEMA` asserting every `type: "object"` node has `additionalProperties: false` and a `required` array whose keys exactly match `properties` keys (sorted-set equality, order-independent). Ran red first — `Cannot find module './matching'` — confirming the expected failure mode (module missing), then implemented `matching.ts` verbatim from the plan to go green.
- `matching.ts` types + `MATCHING_RESPONSE_SCHEMA` written verbatim from the plan (member-generic `MemberTaste[]`, not personA/personB). `as const` on the schema literal.

**Gotcha:** the test's local `JsonSchema` type declared `required?: string[]` (mutable), which didn't structurally accept the `as const` schema's `readonly [...]` tuple arrays under `tsc --noEmit` (not caught by vitest itself, which doesn't type-check). Fixed by declaring `required?: readonly string[]` in the test's type and casting the schema via `as unknown as JsonSchema` (a plain `as JsonSchema` was rejected by TS as an insufficient-overlap cast even after the readonly fix, because `properties` values are still deeply readonly literal types).

**Check results:**
- `npx vitest run src/types/matching.test.ts`: red first (module not found), confirmed expected failure; green after implementation (3 tests passed).
- `npx tsc --noEmit`: clean.
- `npm run lint`: clean.
- `npm test`: clean, 1 file / 3 tests passed.

**Commit:** `c1ce289` — `feat: add tag vocabulary and matching response types/schema`

## Task 1.2: D1 schema migration

**Built:** `migrations/0001_initial_schema.sql`, `src/types/db.ts`.

**Decisions:**
- Migration SQL written verbatim from the plan: 13 tables (10 Phase-1-active + 3 Phase-2 stubs — `watch_history`, `watch_ratings`, `tension_axes` — created empty now to avoid a later migration).
- `src/types/db.ts` scoped to exactly the 10 row interfaces the plan names explicitly (`UserRow`, `AuthSessionRow`, `ProfileRow`, `GroupRow`, `GroupMemberRow`, `MovieSessionRow`, `SessionMemberRow`, `RecommendationRow`, `TitleRow`, `RateLimitRow`) — recorded as a Deviation (see plan) since the step's prose said "every table" but the explicit name list covers only 10; treated the list as authoritative per standing rule 6.

**Check results:**
- `npm run migrate:local`: all 13 CREATE TABLE / CREATE INDEX statements executed successfully against local D1 (Miniflare).
- `npx wrangler d1 execute movie-night-db --local --command="SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"`: 15 rows — `_cf_METADATA`, `group_members`, `groups`, `movie_sessions`, `profiles`, `rate_limit_log`, `recommendations`, `session_members`, `sessions`, `sqlite_sequence`, `tension_axes`, `titles`, `users`, `watch_history`, `watch_ratings`. All 13 schema tables present; `sqlite_sequence` (AUTOINCREMENT bookkeeping) and `_cf_METADATA` (Miniflare's own local-D1 bookkeeping table, not ours) are the two extras — recorded as a Deviation from the plan's predicted 14-row count.
- `npx tsc --noEmit`: clean.
- `npm run lint`: clean.
- `npm test`: clean, 1 file / 3 tests passed (no new test files this task — schema + types only).

**Commit:** `8505089` — `feat: add D1 initial schema and row types`

## Task 1.3: db utils

**Built:** `src/lib/db.ts`, `src/lib/db.test.ts`.

**Decisions:**
- Test written first per TDD: exact-string assertions on `sqliteIsoNow()`'s output (both no-modifier and `"-7 days"` modifier forms), plus `parseJsonColumn` coverage for valid JSON (array and object), `null`, `undefined`, and two garbage-JSON shapes (`"not json"`, `"{broken"`) per the testing-pitfalls "empty/null/zero inputs" and "error path coverage" checks. Ran red first — `Cannot find module './db'` — confirming expected failure, then implemented to go green.
- `sqliteIsoNow` copied verbatim from `/Users/sam/Code/twin-cities-tee-times/src/lib/db.ts:135-140` (including its doc comment explaining the space-vs-T-separator mismatch between SQLite `datetime()` and JS `toISOString()`). `parseJsonColumn` written verbatim from the plan's code block.

**Check results:**
- `npx vitest run src/lib/db.test.ts`: red first (module not found), confirmed expected failure; green after implementation (6 tests passed).
- `npx tsc --noEmit`: clean.
- `npm run lint`: clean.
- `npm test`: clean, 2 files / 9 tests passed.

**Commit:** `d3b9cc3` — `feat: add db utils (sqliteIsoNow, parseJsonColumn)`

## Task 1.4: Fake-D1 test helper

**Built:** `src/test/fake-d1.ts`, `src/test/fake-d1.test.ts`. Modified: `package.json` (`test` script wraps `vitest run` with `NODE_OPTIONS=--disable-warning=ExperimentalWarning`).

**Decisions:**
- Step 0 verified: local Node is v26.3.0 (well above the ≥22.5 floor); the `--disable-warning=ExperimentalWarning` flag exists (`node --help` confirms it) and was applied to the `test` script.
- Test written first per TDD: insert+select round-trip, `first()` returning `null` on no match, `all()` wrapping results, `run()`'s `meta.changes`, `DELETE ... RETURNING` (against `sessions`, mirroring the real auth-rotation use case), and FK cascade delete (`users` → `group_members` via `groups`/`group_members`, exercising `PRAGMA foreign_keys = ON`) — all run against the real migration SQL via `loadMigration()`, not a hand-rolled mini-schema. Ran red first — `Cannot find module './fake-d1'` — confirming expected failure, then implemented to go green (7 tests).
- `createFakeD1` wraps `node:sqlite`'s `DatabaseSync`: `.prepare()` returns a `FakeD1PreparedStatement` whose `.bind()`/`.first()`/`.all()`/`.run()`/`.raw()` map onto `DatabaseSync`'s sync `get`/`all`/`run`, wrapped in `Promise.resolve` semantics (all methods are `async`) to match D1's async API shape. `.batch()` wraps statements in `BEGIN`/`COMMIT` with `ROLLBACK` on error. `withSession()`/`dump()` throw "not implemented" — unused by any Phase 1-5 code path per the plan.
- `D1Database`/`D1PreparedStatement` are `declare abstract class` (not `interface`) in `@cloudflare/workers-types` — structurally compatible with a plain object, but `node:sqlite`'s bind-parameter type (`SQLInputValue`) doesn't match D1's `bind(...values: unknown[])`, so the prepared-statement's internal `params` field is typed `SQLInputValue[]` with a cast at the `bind()` boundary (`values as SQLInputValue[]`) rather than casting at every call site.

**Discovery:** on this Node (v26.3.0), `node:sqlite` emits no `ExperimentalWarning` — see the plan's new "Discoveries" subsection. The suppression flag is still correct to keep for CI (Node 24).

**Check results:**
- `npx vitest run src/test/fake-d1.test.ts`: red first (module not found), confirmed expected failure; green after implementation (7 tests passed: round-trip, null-on-miss, all()-wrapping, run()-changes, DELETE...RETURNING, FK cascade, loadMigration-reads-schema).
- `npx tsc --noEmit`: clean (after typing `params` as `SQLInputValue[]` — initial `unknown[]` typing failed against `node:sqlite`'s stricter bind-parameter type).
- `npm run lint`: clean.
- `npm test`: clean, 3 files / 16 tests passed, no warnings in output (verified both with and without the `NODE_OPTIONS` flag — no warning appears either way on this Node version).

**Commit:** `7c26642` — `test: add in-memory D1 fake backed by node:sqlite`

## Phase 1 group review (standing rule 8)

4 review rounds against the full Phase 1 diff (correctness/conformance, security, testing-pitfalls conformance, verify-the-fix):

- **Round 1 (correctness/conformance):** cross-checked every field of every `src/types/db.ts` row interface against its column in `migrations/0001_initial_schema.sql` (type, nullability) — all 10 match exactly, including the `titles` table's several nullable columns (`year`, `poster_path`, `seasons`, `last_refreshed_at`, `updated_at`). Reviewed `src/test/fake-d1.ts` for correctness against the `D1Database`/`D1PreparedStatement` abstract-class shapes in `@cloudflare/workers-types` — structurally compatible via the documented cast. Surfaced one platform claim needing verification rather than assumption (see below); no code defects found.
- **Round 2 (security):** grepped all Phase 1 files for secret-shaped strings — none. Confirmed all SQL in `src/lib/db.ts` and `src/test/fake-d1.ts` uses `?` placeholders with `.bind()`, no interpolation of caller-controlled data — the one exception, `sqliteIsoNow`'s `modifier` template-literal interpolation, is an unchanged copy of the tee-times reference pattern and every current call site (including all in Phase 1) passes a hardcoded literal (`"-7 days"`), never request-derived input. `src/test/fake-d1.ts` is test-only, not imported by any `src/app` route.
- **Round 3 (testing-pitfalls conformance):** walked `docs/pitfalls/testing-pitfalls.md`'s checklist against `db.test.ts`, `matching.test.ts`, `fake-d1.test.ts`. Found one real gap: §4 Negative Property Testing calls for explicit empty-string coverage on every value-accepting parameter, and `parseJsonColumn` had none (only `null`/`undefined`/two garbage-JSON shapes). Added `it("returns the fallback for an empty string", ...)` plus `it("returns valid JSON's falsy/empty values instead of the fallback", ...)` (guards against a `if (!parsed) return fallback` off-by-truthiness bug pattern — empty array and `0` must round-trip, not fall through to the fallback). Also verified, via `search_cloudflare_documentation` + WebFetch on `developers.cloudflare.com/d1/sql-api/foreign-keys/`, that **D1 enforces foreign key constraints by default** (quote: "identical to the behaviour you would observe when setting `PRAGMA foreign_keys = on` in SQLite for every transaction") — confirms the schema's `ON DELETE CASCADE` chains will actually fire in production D1, matching `fake-d1.ts`'s explicit pragma. Recorded in the plan's Discoveries section for Phase 2.
- **Round 4 (verify the fix):** reran full suite after the Round 3 test additions — 18/18 passing (up from 16), `tsc`/`lint` still clean, no new gaps found on a second pass over the same three test files against the same checklist.

No implementation defects were found across any round — all four rounds' findings were either verified-correct platform assumptions or test-coverage strengthening. Stopped at 4 rounds (round 3 found a real gap, so per standing rule 8 a round 4 was required to confirm clean).

**Final Phase 1 gate results:** `npx tsc --noEmit` clean; `npm run lint` clean; `npm test` — 3 files / 18 tests passing, pristine output (no warnings, with or without the `NODE_OPTIONS` suppression flag on this Node version).

**D1 local table list** (`npx wrangler d1 execute movie-night-db --local --command="SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"`): `_cf_METADATA`, `group_members`, `groups`, `movie_sessions`, `profiles`, `rate_limit_log`, `recommendations`, `session_members`, `sessions`, `sqlite_sequence`, `tension_axes`, `titles`, `users`, `watch_history`, `watch_ratings` — all 13 schema tables present; `sqlite_sequence` (AUTOINCREMENT) and `_cf_METADATA` (Miniflare's own bookkeeping) are expected extras.

**Phase 1 commits:** `c1ce289` (tag vocab + matching types), `4dd4f98` (docs sync), `8505089` (D1 schema + row types), `d3b9cc3` (db utils), `7c26642` (fake-D1 helper), `1388d1f` (review-driven test strengthening).

## Task 2.1: src/lib/auth.ts

**Built:** `src/lib/auth.ts`, `src/lib/auth.test.ts`.

**Decisions:**
- `src/lib/auth.ts` ported verbatim from `/Users/sam/Code/twin-cities-tee-times/src/lib/auth.ts`, changing ONLY `COOKIE_SESSION = "mn-session"`, `COOKIE_REFRESH = "mn-refresh"`, and the ABOUTME wording, per the plan's explicit instruction. Both encoded gotchas preserved unchanged: `DELETE FROM sessions ... RETURNING` for atomic refresh-token claim (prevents double-rotation races), and the 15m JWT / 90d refresh token lifetimes.
- `src/lib/auth.test.ts` ported from tee-times' `src/lib/auth.test.ts` wholesale (per plan Step 1: "If tee-times has `src/lib/auth.test.ts`, port those tests wholesale first"), with two adaptations beyond the cookie-name swap:
  1. Cookie names `tct-session`/`tct-refresh` → `mn-session`/`mn-refresh` throughout.
  2. Replaced tee-times' jest-style `createMockD1()` (mock `mockFirst`/`mockRun` call sequencing) with this project's `createFakeD1(loadMigration())` helper from Task 1.4 — real SQLite via `node:sqlite`, seeded through small `seedUser`/`seedSession` test helpers. This is stronger than the reference: the rotation test now asserts actual DB state (old session row gone, exactly one new row for the user) instead of asserting a mock was called, and the "race condition" test simplifies to "no session row exists for that refresh-token hash" (DELETE...RETURNING naturally returns null for both never-existed and already-claimed-by-a-concurrent-request cases — they're indistinguishable, which is the correct real-world semantics).
  3. Added a known-vector `sha256("abc")` test (plan Step 1's explicit requirement) alongside the existing determinism test.
- The reference's "user was deleted" branch (session row found, but the joined `users` row is missing) is unreachable in the fake-D1 test given the schema's `sessions.user_id REFERENCES users(id) ON DELETE CASCADE` — deleting a user always cascades its sessions in the same statement, so a session can never outlive its user. tee-times' own suite didn't test this branch either (it's defensive dead code under FK enforcement). Not added as a test; noted here rather than silently skipped.
- Ran red first: `Cannot find module '/src/lib/auth'` on all 24 tests, confirming expected failure before implementing.

**Check results:**
- `npx vitest run src/lib/auth.test.ts`: red first (module not found, 24/24 failing as expected); green after implementation (24/24 passed).
- `npx tsc --noEmit`: clean.
- `npm run lint`: clean.
- `npm test`: clean, 4 files / 42 tests passed.

**Commit:** `d911d9c` — `feat: port auth utilities with mn- cookie prefix`

## Task 2.2: OAuth routes

**Built:** `src/app/api/auth/google/route.ts`, `src/app/api/auth/google/callback/route.ts`, `src/app/api/auth/logout/route.ts`, `src/app/api/auth/me/route.ts`.

**Decisions:**
- All four routes ported verbatim from `/Users/sam/Code/twin-cities-tee-times/src/app/api/auth/...`, changing only the items the plan names:
  - Cookie names throughout: `tct-oauth-state`→`mn-oauth-state`, `tct-oauth-verifier`→`mn-oauth-verifier`, `tct-session`→`mn-session`, `tct-refresh`→`mn-refresh`.
  - Callback route: decodes `claims.picture` from Google's ID token (`avatarUrl = typeof claims.picture === "string" ? claims.picture : null`) and upserts it. The users `INSERT ... ON CONFLICT(google_id) DO UPDATE` now includes `avatar_url` and `updated_at` in both the insert column list and the `DO UPDATE SET` clause (`avatar_url = excluded.avatar_url, updated_at = excluded.updated_at`) — existing users' avatar/name/email/updated_at refresh on every re-login; `created_at` is untouched by the conflict branch.
  - `/api/auth/me`: query and response extended to include `avatar_url`/`avatarUrl` alongside `userId`/`email`/`name`.
- Both encoded gotchas preserved unchanged: `response.cookies.set()` (not raw `headers.append`) on every redirect response in `google/route.ts` and `google/callback/route.ts` — OpenNext on Cloudflare Workers silently strips `Set-Cookie` headers attached via `headers.append` to a redirect; and the `MAX_SESSIONS = 10` excess-session cleanup in the callback (deletes oldest sessions beyond 10 per user, not just one).
- No unit tests written for these routes per the plan's explicit instruction ("Route-handler logic is exercised end-to-end in Phase 8 manual verification... per testing rules we do NOT write mock-only tests for it") — OAuth cannot be meaningfully unit-tested without mocking Google's token exchange, and CLAUDE.md bans mocks in end-to-end tests while these aren't meaningfully unit-testable either. Verified instead with `npx tsc --noEmit`, `npm run lint`, and `npm run build` (confirms all four routes register as dynamic API routes in the Next.js route manifest).

**Check results:**
- `npx tsc --noEmit`: clean.
- `npm run lint`: clean.
- `npm test`: clean, 4 files / 42 tests passed (unchanged from Task 2.1 — no new test files this task).
- `npm run build`: succeeded; route manifest confirms `/api/auth/google`, `/api/auth/google/callback`, `/api/auth/logout`, `/api/auth/me` all registered as dynamic (ƒ) routes.

## Task 2.3: Account deletion (anonymize, never cascade shared history)

**Built:** `src/lib/account.ts`, `src/lib/account.test.ts`, `src/app/api/user/account/route.ts`.

**Decisions:**
- `deleteAccount(db, userId)` implemented exactly as the plan's code block specifies: a `db.batch` of three statements — anonymize `session_members.user_id` with a per-row random sentinel (`'deleted-' || lower(hex(randomblob(4)))`), set `movie_sessions.initiated_by_user_id` to the fixed string `'deleted'`, then `DELETE FROM users WHERE id = ?`. The users delete cascades `sessions`/`profiles`/`group_members` via existing FK `ON DELETE CASCADE` (verified against real D1 FK enforcement in the Phase 1 group review).
- The fixed-vs-random sentinel distinction matters and is directly tested: `session_members` has `UNIQUE(session_id, user_id)`, so a fixed `'deleted'` string for every deleter in the same session would violate that constraint on the second deletion. `movie_sessions.initiated_by_user_id` has no such uniqueness constraint (a session has exactly one initiator), so the fixed sentinel is correct there and cheaper to serialize.
- `src/lib/account.test.ts` written first per TDD (red confirmed: `Cannot find module './account'`), covering: (1) users row deletion cascades sessions/profile/group_members; (2) `session_members` row survives with a `deleted-[0-9a-f]{8}` sentinel, not deleted; (3) `movie_sessions.initiated_by_user_id` becomes the fixed `'deleted'` string; (4) another member's `group_members`/`session_members`/`users` rows are untouched; (5) **the mandatory two-members-of-the-same-session case** — both members of `sess1` delete their accounts sequentially, asserted to not throw, to leave exactly 2 `session_members` rows, each matching the sentinel pattern, and to produce two *distinct* sentinel values (the actual bug a fixed sentinel would cause).
- `DELETE /api/user/account` route ported from tee-times' shape (`authenticateRequest` → mutate → `clearAuthCookies` → JSON) but swapped tee-times' raw `DELETE FROM users` for `deleteAccount()`; response body is `{ ok: true }` (the plan's locked API — tee-times additionally returns `clearLocalStorage: true`, which movie-night's plan doesn't specify, so it's omitted rather than invented).

**Check results:**
- `npx vitest run src/lib/account.test.ts`: red first (module not found); green after implementation (5/5 passed), including the two-members-same-session test.
- `npx tsc --noEmit`: clean.
- `npm run lint`: clean.
- `npm test`: clean, 5 files / 47 tests passed.
- `npm run build`: succeeded; route manifest confirms `/api/user/account` registered as a dynamic (ƒ) route.

**Commit:** `3083516` — `feat: add account deletion with shared-record anonymization`

## Phase 2 group review (standing rule 8, mandatory security perspective)

3 review rounds against the full Phase 2 diff (`git diff a1b44db..HEAD`: `src/lib/auth.ts`, `src/lib/auth.test.ts`, `src/lib/account.ts`, `src/lib/account.test.ts`, and the 5 route files):

- **Round 1 (correctness/conformance):** Diffed every ported file line-by-line against its `/Users/sam/Code/twin-cities-tee-times` source, confirming the only deltas are the ones each task lists: cookie name prefix (`tct-` → `mn-`) throughout `auth.ts` and all four OAuth routes; the callback's `avatar_url` upsert extension (column added to both the INSERT list and the `DO UPDATE SET` clause, bound correctly in bind-parameter order); `/api/auth/me`'s response extended with `avatarUrl`; and `account/route.ts` swapping tee-times' raw `DELETE FROM users` for `deleteAccount()`, dropping tee-times' extra `clearLocalStorage: true` field (not in this project's locked response shape `{ ok: true }`). No unintended drift found.
- **Round 2 (security — mandatory):**
  - **State validation:** the OAuth CSRF state is a `crypto.randomUUID()` round-tripped through an `HttpOnly` cookie (`mn-oauth-state`) and compared against the `state` query param on callback (`stateParam !== expectedState`); a mismatch or missing cookie hard-fails to an error redirect before any token exchange happens. Unchanged from the reference.
  - **Open redirects:** `validateReturnTo` (tested with 7 cases including `//evil.com`, `http://evil.com`, backslash payloads, null, empty) is applied at every point `returnTo` is derived from client input — both the initial cookie parse and the state-match branch — so no code path can hand an unvalidated `returnTo` to `NextResponse.redirect`.
  - **Cookie flags:** every `Set-Cookie` across all 5 routes and `auth.ts`'s cookie helpers carries `HttpOnly`, `SameSite=Lax`, `Path=/`, and `Secure` conditionally on `request.url.startsWith("https://")` — verified by grep across the full diff, no cookie set without the shared `cookieOptions()`/`baseCookieOpts` helper.
  - **Session rotation:** `DELETE ... RETURNING` (auth.ts:113) atomically claims the refresh session before issuing a new one, preventing concurrent double-rotation; directly tested (`auth.test.ts`: rotation test asserts the old session row is actually gone and exactly one new row exists; race-condition test asserts no session row + no cookie-clear when the claim finds nothing). `MAX_SESSIONS = 10` bounds unbounded session-row growth per user on repeated logins.
  - **D1 batch atomicity (new verification, not in the plan's pre-verified list):** confirmed via `search_cloudflare_documentation` that D1's `batch()` executes as a real SQL transaction — "If a statement in the sequence fails, ... it aborts or rolls back the entire sequence." This confirms `deleteAccount`'s three-statement batch (anonymize session_members → anonymize movie_sessions → delete user) can't partially apply in production, matching `fake-d1.ts`'s BEGIN/COMMIT/ROLLBACK emulation. Recorded as a Discovery in the plan for future D1-batch-writing tasks (Phase 4+).
  - No findings requiring a code change. Considered and ruled out as non-issues (all inherited unmodified from the already-reviewed tee-times reference, not introduced by this port): non-constant-time state-string comparison (state is a high-entropy single-use UUID, not a comparison-timing-sensitive secret); unverified `decodeJwt` of Google's ID token (token comes from a direct server-to-server HTTPS exchange with Google via `arctic`, not a client-supplied value, so signature verification is redundant — the accepted pattern for authorization-code flow); CSRF on `DELETE /api/user/account` (mitigated by `SameSite=Lax` blocking cross-site non-navigation requests, same as every other authenticated route).
- **Round 3 (misc / testing-pitfalls conformance):** grepped the full diff for secret-shaped strings (none), confirmed every new file has an ABOUTME header, confirmed no `dangerouslySetInnerHTML` introduced. Walked `docs/pitfalls/testing-pitfalls.md` against `auth.test.ts`/`account.test.ts`: §3 error-path coverage — all `authenticateRequest` branches covered (valid JWT, rotation, expired-refresh-in-D1, no-refresh-cookie, no-session-cookie, malformed-JWT, race/already-claimed); §4 negative property testing — `validateReturnTo`'s null/empty/backslash/protocol-relative cases covered, `deleteAccount`'s two-same-session-members case is exactly the concurrency-flavored identity-collision scenario §5 calls for (tested as sequential calls rather than true concurrent racing, since `deleteAccount` has no check-then-act step for the sentinel — each call's `randomblob(4))` is independently generated, so sequential and concurrent calls are equivalent here); §7 no network calls in any Phase 2 unit test — confirmed, `callClaude`-style network code doesn't exist yet and OAuth routes are deliberately unit-test-free per the plan. One known reference-inherited gap, not a Phase 2 regression: the `authenticateRequest` "user was deleted mid-session" branch is unreachable under FK-cascade enforcement (see Task 2.1 log entry) and untested in both tee-times and here — defensive dead code, not worth a contrived test that would have to bypass the FK constraint to exercise it.

No implementation defects found across any round. Stopped at 3 rounds per standing rule 8 (no round found an issue requiring a 4th confirmation pass).

**Final Phase 2 gate results:** `npx tsc --noEmit` clean; `npm run lint` clean; `npm test` — 5 files / 47 tests passing; `npm run build` succeeded (7 API routes registered as dynamic).

**Phase 2 commits:** `d911d9c` (auth utilities), `ccee89b` (docs sync), `b22b51e` (OAuth routes), `e4a726f` (docs sync), `3083516` (account deletion).

## Task 3.1: TMDB client

**Built:** `src/lib/tmdb.ts`, `src/lib/tmdb.test.ts`, `src/test/fixtures/tmdb-discover-page.json`, `src/test/fixtures/tmdb-movie-detail.json`, `src/test/fixtures/tmdb-search.json`.

**Fixture provenance (per the plan's documented fallback):** no `.dev.vars` exists in this worktree (confirmed via `ls`), so no real TMDB token was available to capture live responses. WebFetch against `developer.themoviedb.org/reference/{discover-movie,movie-details,movie-search,movie-keywords,movie-credits,movie-watch-providers,genre-movie-list}` returned only the parameter/schema shell for each page — the interactive "Try It" response examples require a live session and aren't present in the static HTML. Fixtures were instead transcribed from TMDB API v3's stable, versioned response contract using real, well-known movie ids/titles (Inception `27205`, The Dark Knight `155`) so field names, nesting, and value shapes are honest rather than invented. This is recorded inline in `tmdb.test.ts`'s header comment as well as here.

**Decisions:**
- Test written first per TDD (`src/lib/tmdb.test.ts`): ran red — `Cannot find module './tmdb'` — before implementing. 15 tests covering: `discoverPageToTitles` (field mapping, empty `release_date`/null `poster_path` → null, genre_ids with no map entry silently dropped), `detailToTitle` (genres from the embedded `genres:[{id,name}]` array, not `genre_ids`; defensive genre-map fallback when a name is empty/missing), `detailToEnrichment` (top-8 cast by `order` — including an out-of-order input to prove the sort, not just a lucky pre-sorted fixture; keyword name strings; US streaming subset; empty-object fallback when the US entry or the whole `credits`/`keywords`/`watch/providers` block is absent), `searchResultsToSummaries`, and the four fetch wrappers' URL/header construction against an injected `fetch` stub (asserts *our* request construction, not TMDB's behavior) plus a 401→`TmdbError` case.
- API design decision (plan specifies function signatures but not how they compose): `discoverPageToTitles` + `detailToEnrichment` is the pairing the seed script (Task 3.2) will use — discover pages are cheap and give base fields (title/year/genres/synopsis/poster/votes/popularity) for many titles per request, then one detail fetch per title supplies only the cast/keywords/streaming enrichment. `detailToTitle` builds a *complete* `TitleFields` from a detail response alone with no discover call — reserved for Task 5.4's PUT-enrichment path (profile references a `tmdbId` not yet in `titles`, fetched directly by id, no discover step involved). This composition isn't spelled out in the plan; recording it here so Task 3.2/5.4 executors don't have to re-derive it.
- `detailToTitle(json, genreMap)` — the plan requires the `genreMap` parameter even though detail responses embed `{id, name}` genre objects. Made it a genuine defensive fallback (`genre.name || genreMap[genre.id]`) rather than an unused parameter, tested explicitly (a genres entry with an empty/undefined name still resolves via the map). Avoids an unused-parameter lint smell while keeping the plan's exact signature.
- `tmdbGet<T>(path, params, token, fetchImpl)` is the single thin wrapper all four network functions route through: builds `https://api.themoviedb.org/3${path}` via `URL`/`searchParams` (correct percent-encoding for the literal `watch/providers` value in `append_to_response`), sets `Authorization: Bearer ${token}` + `accept: application/json`, throws `TmdbError` (has a `.status` field) on non-ok responses. Seed script's "abort on 401" (Task 3.2) can check `err.status === 401`.
- No `posterUrl()` helper added — poster URL construction (`https://image.tmdb.org/t/p/w342...`) belongs to the UI layer (Task 7.1's Poster component) per the schema comment that `titles.poster_path` stores only the TMDB path fragment; adding it here would be scope creep per standing rule 6.

**Check results:**
- `npx vitest run src/lib/tmdb.test.ts`: red first (module not found, confirmed); green after implementation (15/15 passed).
- `npx tsc --noEmit`: one error on first pass (`credits.cast` slice typed as `{order:number}[]` didn't structurally satisfy `TmdbCastMember[]` in the "shuffled input" test) — fixed by importing and casting through `TmdbCastMember` directly instead of an inline structural type. Clean after.
- `npm run lint`: clean.
- `npm test`: clean, 6 files / 62 tests passed.

**Commit:** `fe524c1` — `feat: add TMDB client with fixture-tested transforms`

## Task 3.2: Seed script

**Built:** `scripts/seed-lib.ts`, `scripts/seed-lib.test.ts`, `scripts/seed.ts`. Modified: `.gitignore` (added `scripts/seed.sql`), `vitest.config.ts` (include glob extended to `scripts/**/*.test.ts`).

**Decisions:**
- `titleToInsertStatement(title: SeedTitle, now: string)` extracted into `scripts/seed-lib.ts` per the plan, test-first (red confirmed: `Cannot find module './seed-lib'`). `now` is an injected parameter (not `Date.now()` inside the function) so the function stays pure and its output is exact-string-assertable.
- **Data-integrity hardening (anticipating the Phase 3 group review's mandatory data-integrity perspective):** all numeric title fields (`tmdb_id`, `year`, `vote_count`, `vote_average`, `popularity`) are coerced through `Number()`/`Math.trunc()` with a `Number.isFinite` guard before being interpolated into SQL text, falling back to `0` on anything non-finite — not just quoted strings. TMDB is an external, only-nominally-trusted response source; without this, a malformed or hostile `popularity` field (e.g. a string) would have been interpolated raw into the statement, opening a second-order SQL injection path even though string/JSON columns go through `sqlQuote`. Directly tested: a hostile `popularity: "1); DROP TABLE titles;--"` value coerces to `0` and the statement contains no `DROP TABLE`; a `NaN` `voteCount` coerces to `0`; a non-integer `tmdbId` truncates.
- `sqlQuote` (single-quote doubling) is the only escaping primitive; all JSON columns (`genres`, `top_cast`, `keywords`, `streaming`) are `JSON.stringify`'d THEN passed through `sqlQuote` — tested that a quote embedded inside a JSON array element (e.g. a cast member name `"Ke Huy Quan's Cameo"`) is still correctly doubled after serialization, not double-encoded or left raw.
- `seasons` is hardcoded to a bare `NULL` for every row — this seed script only calls `/discover/movie` and `/movie/{id}`, never touches TV; a `content_type: 'tv'` path doesn't exist yet (out of scope per standing rule 6).
- `parseDevVars` (KEY=VALUE parser for `.dev.vars`, since `tsx` doesn't load it automatically unlike Wrangler) was also placed in `seed-lib.ts` and unit-tested even though the plan only explicitly mandates testing `titleToInsertStatement` — it's equally pure and cheap to verify (comments/blank lines, quoted values, missing `=`, values containing embedded `=`, empty content).
- `scripts/seed.ts` (the orchestrator — CLI arg parsing, token resolution via env then `.dev.vars` fallback, throttled discover+detail fetch loop, SQL file write, optional `wrangler d1 execute` shell-out) is intentionally NOT unit tested, matching the plan's scope (only the extracted pure function is test-mandated) and the OAuth-routes precedent from Task 2.2 (Node-context orchestration with real file/process/network side effects isn't meaningfully unit-testable without mock-heavy tests CLAUDE.md prohibits). Verified instead by smoke-running it under `tsx` (see Check results) to catch import/syntax errors, plus `tsc`/`lint`.
- Seed composition decision (this task, building on the Task 3.1 log's composition note): for each unique `tmdbId` seen across the requested discover pages (deduped via a `Map`, since pagination could theoretically resurface an id if popularity ordering shifts mid-run), the base `TitleFields` come from `discoverPageToTitles`; a subsequent throttled `fetchMovieDetail` supplies only the `detailToEnrichment` subset (cast/keywords/streaming), merged with `{ ...base, ...enrichment }`. A per-title detail-fetch failure logs a warning and seeds the row with base fields only (empty cast/keywords/streaming) rather than aborting the whole run — the one exception is a 401, which aborts immediately via `abortOn401` (checked at the genre-map, per-discover-page, and per-detail-fetch call sites) since a bad token will 401 on every subsequent call and there's no point burning further requests.
- Progress log every 25 titles processed, per the plan. Throttle is a flat 50ms `sleep` between every discover-page and every detail fetch (plan says "throttled" without specifying discover-page throttle timing beyond the overall "≤20 req/s" ground rule; 50ms between requests keeps steady-state well under that even without the detail-fetch concurrency this script deliberately avoids — sequential, not batched, so there's no burst risk).
- `scripts/seed.sql` added to `.gitignore` (generated output, regenerated by `npm run seed:local`).

**Step 4 (live seed run) — BLOCKED, as anticipated by the plan:** confirmed via `ls .dev.vars` that no `.dev.vars` file exists in this worktree and `TMDB_API_TOKEN` is not set in the environment. Per the plan's explicit fallback ("If no token, note it in the implementation log — Phase 8 blocks on a real seed"), the live `npm run seed:local -- --pages 2` run and its `SELECT COUNT(*) FROM titles >= 30` verification were skipped, not faked. **Phase 8 blocks on running a real seed** once Sam supplies a TMDB token.

**Check results:**
- `npx vitest run scripts/seed-lib.test.ts`: red first (module not found, confirmed); green after implementation (17/17 passed).
- `npx tsc --noEmit`: clean (both after `seed-lib.ts` and again after adding `seed.ts`).
- `npm run lint`: clean.
- `npm test`: clean, 7 files / 79 tests passed.
- Smoke test: `npx tsx scripts/seed.ts --pages 1` — ran to the token-resolution check, printed the clear "TMDB_API_TOKEN not found..." message, exited 1. Confirms all imports (including the relative `../src/lib/tmdb` import, chosen over the `@/` alias because `tsx` isn't guaranteed to honor `tsconfig.json` path aliases at runtime) resolve correctly under `tsx`, not just under `tsc`.

**Commit:** `bc867a9` — `feat: add TMDB seed script`

## Task 3.3: Weekly streaming-refresh cron

**Built:** `src/lib/cron-handler.test.ts`. Modified: `src/lib/cron-handler.ts` (replaced the Phase 0 no-op stub with the real implementation).

**Decisions:**
- Test written first per TDD against the real Phase 0 stub (not a missing module, since the file/signature already existed from Task 0.2): 7 tests, all red against the stub (each failed on assertions — the stub does nothing — confirming the expected failure mode) before implementing.
- **Signature deviation from the locked 2-arg stub, done deliberately per the dispatching instruction:** added a third optional parameter `log: (line: string) => void = console.log`, matching the injected-logger pattern the plan establishes for the matching engine (Task 5.2: "via an injected log parameter... keeps test output pristine AND asserts log shape"). This is additive-only — `worker.ts`'s existing single-argument call site (`runWeeklyRefresh(env)`) still compiles and behaves identically (defaults to `console.log`), so the Task 0.2 stub's contract ("Phase 3 keeps that exact signature") is honored for every existing caller; only the *optional* tail was extended. Without this, the structured summary log line test would have needed a `vi.spyOn(console, "log")`, which is exactly the pattern testing-pitfalls §1 (test output pristine) discourages when a cleaner injection point is available and already precedented in this codebase.
- Query for the refresh candidate set: `SELECT tmdb_id, content_type FROM titles WHERE last_refreshed_at IS NULL OR last_refreshed_at < ${sqliteIsoNow("-7 days")} ORDER BY popularity DESC LIMIT 200`. `sqliteIsoNow`'s modifier is interpolated directly into the SQL text (not bound) — this exact pattern was reviewed and confirmed safe in the Phase 1 group review because the modifier is always a hardcoded string literal, never request-derived; `"-7 days"` here is likewise a hardcoded literal.
- `STALE_TITLES_LIMIT = 200` is a module constant, not read from `env` — the plan's Free-vs-Paid-plan note ("~200 TMDB fetches per run requires the Workers Paid plan's 1000-subrequest limit... if the account is Free at deploy time, set LIMIT 40") describes a deploy-time fact not knowable during Phase 3 implementation. Left at 200 with a comment pointing here; **Phase 8 must confirm the Cloudflare account's plan tier before deploying the cron trigger and lower this constant to 40 if it's Free** — otherwise the cron invocation will hit the subrequest limit and fail mid-run on every execution.
- Both `tmdb_id` AND `content_type` are selected and used in the `UPDATE ... WHERE` clause, even though the seed script (Task 3.2) only ever inserts `content_type = 'movie'` rows today — `titles`' primary key is the composite `(tmdb_id, content_type)`, and matching on `tmdb_id` alone would silently update the wrong row (or both) once TV rows exist. Cheap correctness now avoids a real bug later when TV support lands.
- Update scope is exactly what the plan specifies — `streaming`, `popularity`, `vote_count`, `vote_average`, `last_refreshed_at` — deliberately NOT `title`/`genres`/`synopsis`/`poster_path`/`top_cast`/`keywords`. A weekly refresh's job is "is this still streaming where we said, and is it still as popular/well-rated as we thought," not a full re-seed; re-touching cast/keywords on every refresh would also be 10x the TMDB payload for no benefit this task needs.
- Continues past per-title failures: each `fetchMovieDetail` + `detailToEnrichment` call is wrapped in its own `try/catch`; a failure increments `errors` and the loop moves on — no statement is queued for that title, so its `last_refreshed_at` stays stale (and it'll be picked up again next week, or sooner if it's still in the top-200 by popularity). Tested with a 500 response for one of two titles: the failing title's `last_refreshed_at` remains `NULL`, the succeeding title's is updated, and the summary line reports `{refreshed: 1, errors: 1}`.
- `db.batch` chunking: pending `UPDATE` statements accumulate in an array and flush via `db.batch()` once they reach 25, with a final flush after the loop for any remainder. Tested by seeding 30 stale titles (all succeeding) and asserting `db.batch` (spied via `vi.spyOn`) is called exactly twice, with chunk sizes 25 and 5 — proves the chunking boundary, not just "batch was called."
- The 200-cap itself is tested by seeding 205 stale titles (via a single bulk `INSERT ... VALUES (...),(...),...` through the fake D1's `exec()` for speed, not 205 round-tripped `.run()` calls) and asserting the fetch stub was called exactly 200 times — a real boundary test per testing-pitfalls §4 (oversized inputs / bounded growth), not just "it doesn't crash with a lot of rows."

**Check results:**
- `npx vitest run src/lib/cron-handler.test.ts`: red first against the Phase 0 stub (7/7 failing on assertions, confirming the stub is a no-op); green after implementation (7/7 passed).
- `npx tsc --noEmit`: clean.
- `npm run lint`: clean.
- `npm test`: clean, 8 files / 86 tests passed.

**Commit:** `bfd3065` — `feat: implement weekly TMDB streaming refresh cron`

## Phase 3 group review (standing rule 8, mandatory data-integrity perspective)

4 review rounds against the full Phase 3 diff (`git diff 9080ac6..HEAD` — `src/lib/tmdb.ts`, `src/lib/tmdb.test.ts`, `src/lib/cron-handler.ts`, `src/lib/cron-handler.test.ts`, `scripts/seed.ts`, `scripts/seed-lib.ts`, `scripts/seed-lib.test.ts`, the three TMDB fixtures, `.gitignore`, `vitest.config.ts`):

- **Round 1 (correctness/conformance):** re-read every file end to end. One real gap found: `scripts/seed.ts` would silently write an empty `scripts/seed.sql` (zero `INSERT` statements) and, under `--local`/`--remote`, proceed to shell out to `wrangler d1 execute` on that empty file — a "successful" no-op run — if every discover-page fetch failed for a non-401 reason (e.g. a transient outage), since the per-page failure path only warns and continues. Fixed: after the discover loop, if `titlesById.size === 0`, abort with a clear message and exit 1 before any file write or wrangler shell-out. Everything else checked out: `tmdbGet`'s URL/header construction, the discover/detail/enrichment transform pure functions, `detailToTitle`'s genre-map fallback, `detailToEnrichment`'s top-8-by-`order` sort (non-mutating `[...cast].sort()`), the cron query's stale-title predicate and composite `(tmdb_id, content_type)` WHERE clause on the UPDATE (correctly matches the schema's actual primary key rather than assuming `tmdb_id` alone is unique), and the `db.batch` chunking/flush closure semantics.
- **Round 2 (security):** grepped the full Phase 3 diff for secret-shaped strings (API keys/tokens ≥20 chars) — none found; all token values in tests/fixtures are short placeholder strings (`test-token-123`, etc). Confirmed the TMDB bearer token never appears in a URL (only in the `Authorization` header inside `tmdbGet`), so it can't leak via logged error messages (`TmdbError.message` only ever includes `status` + `path`, never headers). Confirmed `scripts/seed.ts`'s `spawnSync("npx", wranglerArgs, ...)` uses an argv array (not shell string concatenation) with only hardcoded, non-user-derived arguments — no command-injection surface. `cron-handler.ts`'s `UPDATE` statement is fully parameterized via `.bind()` (no string interpolation of any TMDB-derived value), which is strictly safer than `seed-lib.ts`'s raw-SQL-text approach — the latter is dictated by `wrangler d1 execute --file=`'s raw-SQL-file interface (no bind-parameter channel across that CLI boundary), not a design choice we could avoid; noted, not a finding.
- **Round 3 (mandatory data-integrity perspective — SQL escaping in seed-lib, JSON serialization):** the existing `seed-lib.test.ts` coverage only asserted the *shape* of the generated SQL text (string-contains checks), never that it was actually valid, executable SQL. Added a new `describe` block that runs `titleToInsertStatement`'s output through the real `node:sqlite`-backed fake D1 (`db.exec(sql)` then `SELECT ... WHERE tmdb_id = ?`) and asserts an exact round-trip for: a title containing single quotes + a literal backslash + an embedded newline; unicode/emoji in title and synopsis (七人の侍 🎬✨ / 🗡️); an empty-string synopsis (proving it isn't coerced to `NULL`); and a genre value containing a `'); DROP TABLE titles; --`-shaped payload, asserting both that `titles` still exists afterward AND that the value round-trips as inert JSON text, not executed SQL. **Found a bug while writing this block:** the first draft of the injection test did `const stillExists = db.prepare(...).first();` without `await`-ing the promise, then asserted `expect(stillExists).not.toBeNull()` — a `Promise` object is never `null`, so that assertion was vacuously true regardless of whether the table actually existed (a "testing the mock" pattern CLAUDE.md explicitly bans, caught before it shipped). Fixed by awaiting the query. This is exactly the kind of self-defeating assertion the data-integrity review pass exists to catch — logged here as a caution for future round-trip tests in this codebase: an un-awaited D1 promise assertion always passes.
- **Round 4 (verify the fix):** reran the full gate after Round 1 and Round 3's fixes — `npx tsc --noEmit` clean, `npm run lint` clean, `npm test` 8 files / 90 tests passing (up from 86 before the review), and manually re-ran the `npx tsx scripts/seed.ts --pages 1` smoke test to confirm the new zero-titles guard didn't disturb the pre-existing no-token abort path (still aborts cleanly at token resolution, exit 1, before reaching the new guard).

**Final Phase 3 gate results:** `npx tsc --noEmit` clean; `npm run lint` clean; `npm test` — 8 files / 90 tests passing, pristine output.

**Phase 3 commits:** `fe524c1` (TMDB client), `b925c81` (docs sync), `bc867a9` (seed script), `d863fc6` (docs sync), `bfd3065` (cron), `e3344a3` (docs sync), `fe38cfe` (group review fixes).

**Notes for Phase 4:**
- `src/lib/tmdb.ts` exports `discoverPageToTitles`/`detailToTitle`/`detailToEnrichment`/`searchResultsToSummaries`/`fetchGenreMap`/`fetchDiscoverPage`/`fetchMovieDetail`/`searchMovies`/`TmdbError`, plus the `TitleFields`/`TitleEnrichment`/`SearchSummary`/`GenreMap`/`StreamingInfo` types — Task 5.4's title-search route and PUT-enrichment path will want `searchMovies` + `searchResultsToSummaries` + `detailToTitle`.
- **Phase 8 blocker (real seed):** no TMDB token is available in this worktree. Phase 8 must supply one, run `npm run seed:local -- --pages 25`, and verify `SELECT COUNT(*) FROM titles` before any live matching-engine work can be meaningfully tested end-to-end.
- **Phase 8 deploy-time decision:** `STALE_TITLES_LIMIT` in `src/lib/cron-handler.ts` is hardcoded to 200 (Workers Paid plan assumption, 1000 subrequests/invocation). Confirm the Cloudflare account's actual plan tier before enabling the cron trigger in production — drop the constant to 40 if it's on the Free plan (50 subrequests/invocation), or the cron will fail mid-run on every execution.
- The `titles` table's composite primary key `(tmdb_id, content_type)` is honored correctly by the cron's UPDATE (`WHERE tmdb_id = ? AND content_type = ?`) even though only `'movie'` rows exist today — any future TV-support work should keep matching both columns everywhere, not just `tmdb_id`.

## Task 4.1: Group lib + invite codes

**Built:** `src/lib/groups.ts`, `src/lib/groups.test.ts`.

**Decisions:**
- Test written first per TDD (red confirmed: `Cannot find module './groups'`, 0 tests collected); implemented to go green (16/16 passed).
- Invite codes: `nanoid`'s `customAlphabet("23456789ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz", 8)` per the plan's exact code block — excludes `0`, `1`, `O`, `I`, `l` (ambiguous glyphs). Every character this alphabet can produce is a subset of the route-layer format regex `/^[2-9A-Za-z]{8}$/` (verified by inspection: digits 2-9, no ambiguous letters), so Task 4.2's pre-DB format check never rejects a real invite code.
- `createGroup`/`joinGroup`/`getGroupsForUser`/`leaveGroup`/`checkJoinRateLimit`/`logJoinAttempt` implemented exactly per the plan's Task 4.1 Step 1 test list. `createGroup` uses `db.batch` (group insert + creator's group_members insert) for atomicity — matches the Phase 2 review's verified D1 `batch()` transaction guarantee, so a crash between the two inserts can't leave an orphaned group with no members.
- **Scope decision, not explicit in Task 4.1's text:** group-name length/trim/empty validation (`≤ 50 chars, trim, reject empty`) is listed under Task 4.2 ("Input limits") in the plan, not under Task 4.1's lib test list — so `createGroup` does NOT validate name length/emptiness; it only rejects the reserved `"__solo__"` name (the one check Task 4.1's text explicitly assigns to the lib: "lib throws"). Name trimming/length enforcement is implemented at the Task 4.2 route layer instead, keeping the task split literal rather than guessing a different division of labor. Documented here so Task 4.2's reviewer doesn't miss that this validation still needs to exist, just one layer up.
- `joinGroup` excludes `"__solo__"`-named groups from the invite-code lookup itself (`WHERE invite_code = ? AND name != ?`), not via a post-lookup filter — a solo group's code is therefore genuinely indistinguishable from an unknown code to every caller, including in the DB query plan (no separate "found a solo group, discard it" branch that could leak timing/existence information).
- `joinGroup` uses `INSERT OR IGNORE` against `UNIQUE(group_id, user_id)` for idempotency — rejoining an already-joined group is a no-op, not an error.
- `leaveGroup` is a single `DELETE FROM group_members WHERE group_id = ? AND user_id = ?` — no existence/membership check beforehand (idempotent, doesn't throw if the user was never a member). `session_members` rows reference `user_id` directly (not `group_members`), so leaving a group cannot cascade or otherwise disturb session history — verified with a test that leaves a group and asserts the group's `movie_sessions`/`session_members` rows are untouched.
- `checkJoinRateLimit`/`logJoinAttempt`: scope hardcoded to `'group_join'`, key is caller-supplied (Task 4.2 passes the authenticated user's id). The 10-minute window is interpolated via `sqliteIsoNow("-10 minutes")` directly into SQL text (not bound) — the modifier is a hardcoded string literal, never request-derived, matching the pattern the Phase 1/3 reviews already verified as safe for this exact helper. `checkJoinRateLimit` returns `true` when the request should be ALLOWED (count < 10) and `false` when it should be BLOCKED (count >= 10) — chosen so the 11th attempt within a 10-minute window (after 10 prior successful passes, each having called `logJoinAttempt`) is the first one blocked, matching the plan's "≥ 10 attempts... limited" wording exactly. Tested the window boundary explicitly (attempts older than 10 minutes don't count) and scope/key isolation (a different scope or a different key's attempts don't count toward this key's limit).

**Check results:**
- `npx vitest run src/lib/groups.test.ts`: red first (module not found, 0 tests collected, confirmed); green after implementation (16/16 passed).
- `npx tsc --noEmit`: clean.
- `npm run lint`: clean.
- `npm test`: clean, 9 files / 106 tests passed.

**Commit:** `dccf8e4` — `feat: add group creation/join/leave with rate-limited invite codes`

## Task 4.2: Group API routes

**Built:** `src/app/api/groups/route.ts` (GET list mine, POST create), `src/app/api/groups/route.test.ts`, `src/app/api/groups/join/route.ts`, `src/app/api/groups/join/route.test.ts`, `src/app/api/groups/[id]/route.ts` (GET detail), `src/app/api/groups/[id]/route.test.ts`, `src/app/api/groups/[id]/leave/route.ts`, `src/app/api/groups/[id]/leave/route.test.ts`. Modified: `src/lib/groups.ts` (added `getGroupDetailForMember`).

**Decisions:**
- **Deviation from the plan's literal "Files" list (route tests added, not omitted):** the plan's Task 4.2 "Files" line lists only the four `route.ts` files, and Step 3 reads "Route-level tests: extract any nontrivial validation into `src/lib/groups.ts` (already tested); routes stay thin. Type-check + lint." — read narrowly, this could mean "no new `route.test.ts` files," matching the Task 2.2 OAuth-routes precedent (explicitly untested because OAuth cannot be tested without mocking Google). Diverged from that narrow reading: unlike OAuth, these routes have zero un-testable external dependencies — auth is a real JWT cookie via `createJWT`, and D1 is the real fake-D1 backed by `node:sqlite`. Only `getCloudflareContext` (the Cloudflare platform accessor) needs mocking, which is legitimate per testing-pitfalls §7 ("mock only external boundaries"). Given CLAUDE.md's unconditional TDD mandate and that nothing here required mocking business logic (no `vi.mock("@/lib/auth")`, no D1 method mocking), wrote real route-level tests: 4 files, 22 tests, covering auth gating (401), the full validation/error taxonomy (400/404/429), and the anti-enumeration/PII-minimization properties the plan calls out as security-relevant. This is additive coverage beyond the plan's literal file list, not a scope change to the routes' behavior — read Step 3's "routes stay thin" as being about where VALIDATION LOGIC lives (in the lib), not as a prohibition on route tests.
- **Reserved-name / name-length validation split (documented in the Task 4.1 entry above):** `POST /api/groups` trims the name and rejects it (400) if empty after trimming or over 50 chars — this validation lives in the ROUTE, matching the plan's Task 4.2 Step 2 ("Input limits" is listed under 4.2, not 4.1). `createGroup`'s reserved-`"__solo__"`-name rejection (a `ReservedGroupNameError` throw) is caught by the route and mapped to 400. Tested both boundary values (50 chars accepted, 51 rejected) and the whitespace-only-name case (trims to empty, rejected).
- **`checkJoinRateLimit` runs before `logJoinAttempt`, and both run before the code-format-valid group lookup:** order in `join/route.ts` is (1) 401 gate, (2) code-format regex — 400, zero DB access, (3) `checkJoinRateLimit` — 429 if already at/over the 10-attempt/10-minute limit, (4) `logJoinAttempt` (counts THIS attempt for future requests), (5) `joinGroup` lookup — 404 if unknown. Step 4 runs even when the code turns out to be unknown at step 5 — deliberately, so that invite-code enumeration (repeatedly guessing well-formatted codes) is what actually gets rate-limited, not just successful joins. Tested explicitly: a single unknown-code attempt leaves exactly one row in `rate_limit_log`.
- **`getGroupDetailForMember` added to `src/lib/groups.ts`** (not explicitly named in Task 4.1's function list, but Task 4.2 Step 3 directs "extract any nontrivial validation into `src/lib/groups.ts`") — combines the membership check and the group+members fetch into a single lib function that returns `null` uniformly for "group doesn't exist" AND "requester isn't a member," so `GET /api/groups/[id]` can 404 both cases identically without a route-level branch that could leak existence via a different status/message. Also excludes `"__solo__"` groups from detail lookups for the same reason `getGroupsForUser` does (internal implementation detail, never surfaced by design) — a one-line addition (`AND name != ?`) beyond what the plan's text explicitly asked for for this endpoint, added for defense-in-depth consistency with every other group-listing path; noted here rather than silently added. Tested that a non-member's 404 body is byte-identical to a nonexistent-group-id's 404 body.
- **`[id]/leave/route.ts`** is a thin wrapper over `leaveGroup` (already idempotent per Task 4.1) — no membership pre-check, matching the tee-times `favorites/[courseId]` DELETE precedent ("idempotent, returns ok even when the row didn't exist"). Tested.
- Next 16 dynamic route handlers take `{ params }: { params: Promise<{ id: string }> }` (confirmed against `/Users/sam/Code/twin-cities-tee-times/src/app/api/courses/[id]/route.ts` and `.../user/favorites/[courseId]/route.ts` — both `await params` before destructuring).
- Every route repeats the `NextResponse.json(...)` + `headers.forEach((value, key) => response.headers.append(key, value))` pattern inline per response branch, matching the codebase's existing convention in `me/route.ts` and `account/route.ts` rather than introducing a new shared response-building helper (no such helper exists yet anywhere in the codebase; adding one would be a cross-cutting refactor out of this task's scope).
- **TypeScript gotcha (test files only):** `@cloudflare/workers-types`' `Response.json<T>()` is generic with no default (`json<T>(): Promise<T>`), so an un-annotated `await response.json()` in a test infers `T = unknown` and blocks property access — fixed with an explicit `response.json<Record<string, any>>()` at each call site that reads response properties (calls used only in `toEqual(...)` didn't need this, since `unknown` satisfies `toEqual`'s parameter type). Separately, declaring an intermediate `const init: RequestInit = {...}` before `new NextRequest(url, init)` fails to type-check under the CF-typed globals (`RequestInit<CfProperties<unknown>>` vs. Next's own `RequestInit` import don't structurally unify through a named variable) — fixed by inlining the object literal directly as the constructor argument instead of naming it, which lets contextual typing resolve it correctly.

**Check results:**
- `npx vitest run "src/app/api/groups"`: red first (4/4 files failed — `Cannot find module './route'` — confirmed, 22/22 tests failing as expected); green after implementation (22/22 passed).
- `npx tsc --noEmit`: two rounds of errors from the `.json()`/`RequestInit` typing gotchas above, both fixed; clean after.
- `npm run lint`: clean.
- `npm test`: clean, 13 files / 128 tests passed.

**Commit:** `6c2e09d` — `feat: add group API routes`

## Phase 4 group review (standing rule 8, mandatory abuse perspective: invite-code enumeration, PII leakage pre-join, rate-limit bypass)

4 review rounds against the full Phase 4 diff (`git diff 0b5cfbd..HEAD` — `src/lib/groups.ts`, `src/lib/groups.test.ts`, the 4 route files + their tests):

- **Round 1 (correctness/conformance):** re-read `groups.ts` and every route end to end against the plan's Task 4.1/4.2 spec line by line. Confirmed: invite-code alphabet (`23456789ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz`) is a strict subset of the route's format regex `/^[2-9A-Za-z]{8}$/`, so no real invite code can ever fail the pre-DB format check. Confirmed `createGroup`'s `db.batch` (group + creator's group_members insert) is atomic per the Phase 2 review's verified D1 transaction guarantee. Confirmed all 5 route handlers gate on `authenticateRequest` before any other logic (401 first, always). Confirmed Next 16's dynamic route param shape (`{ params }: { params: Promise<{ id: string }> }`, `await params`) matches the tee-times reference exactly in both `[id]` route files. No implementation defects found.
- **Round 2 (abuse perspective — mandatory, all three named categories):**
  - **PII leakage pre-join:** `POST /api/groups/join`'s success response is `{ id, name }` only — directly tested (`Object.keys(body).sort()` asserts exactly `["id", "name"]`, no member array). Every OTHER response shape that includes member PII (`GET /api/groups`, `GET /api/groups/[id]`, the `group` object returned by `POST /api/groups`) is only reachable for groups the requester is ALREADY a member of — `getGroupsForUser`/`getGroupDetailForMember` both filter by membership before returning anything. No code path returns another member's data to a non-member. Confirmed clean.
  - **Invite-code enumeration:** the regex-gated 8-char alphabet from `23456789ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz` gives ~58^8 ≈ 1.28 × 10^14 possible codes. The join endpoint is authentication-gated (no anonymous probing) and rate-limited per authenticated user id at 10 attempts/10 minutes, with EVERY well-formatted-code attempt logged (via `logJoinAttempt`) regardless of whether it matches a real group — confirmed by a dedicated test (`"logs a join attempt on a well-formatted code even when the code is unknown"`) — so enumeration attempts count toward the same limit as successful joins, not just the reverse. Confirmed clean.
  - **Rate-limit bypass:** identified a real TOCTOU race in `join/route.ts`'s composition of `checkJoinRateLimit` (SELECT) then `logJoinAttempt` (INSERT) as two separate D1 round-trips — classic count-then-insert race per testing-pitfalls.md §5. **Investigated whether to fix it** (three options considered: reordering to log-before-check — rejected, it silently shifts the effective limit down by one attempt, breaking the tested `checkJoinRateLimit` contract of "false when ≥10 attempts ALREADY logged"; a single atomic `INSERT ... SELECT ... WHERE (subquery count) < 10` statement — technically correct and race-free, but adds a third rate-limit function beyond the plan's two explicitly-named ones for a risk that turns out to be unexploitable in practice, see below; leave as-is and document — chosen). **Attempted to write a concurrency test to exercise the race** (testing-pitfalls §5's explicit guidance: "test it concurrently... Promise.all alone doesn't guarantee simultaneity") and discovered empirically that this project's fake-D1 (`node:sqlite`'s `DatabaseSync`, fully synchronous under the hood) cannot reproduce the race at all — 5 concurrent `Promise.all`-fired requests against a 9-already-logged boundary consistently resolved to exactly 1×200 + 4×429 with a final logged count of 10, because there's no real network round-trip for two "concurrent" requests' SELECT and INSERT to interleave across. The race is real only in production (genuine per-request D1 network latency), not reproducible in this test harness without artificially injecting delays — which would be disproportionate machinery for this specific risk. **Decision: accept, do not fix, matching the plan's own precedent for the identical race class in Task 5.4** (`POST /api/movie-sessions/[id]/match`'s round-limit: "the race is ACCEPTED per eng review — blast radius is one extra $0.04 call — do not add locking"). Unlike the round-limit case, this race's blast radius isn't naturally bounded to "one extra" — an attacker firing many concurrent requests in one burst could in theory get more than 10 attempts through per 10-minute window — but even a generously-abused race (say, 1,000 "free" guesses per burst, repeated every 10 minutes, forever) is still on the order of 10^8 guesses/year against a 1.28×10^14-code keyspace: roughly a million years to exhaust. The rate limiter here is defense-in-depth against casual brute-forcing; the keyspace size is the actual primary defense, and it's unaffected by this race. Given the fix is unverifiable in this project's test infrastructure and the residual risk is not meaningfully different in practice from the already-accepted precedent, fixing it would be exactly the kind of disproportionate engineering CLAUDE.md's linter-suppression bar warns against applying elsewhere ("the fix would be disproportionate to the actual risk in context"). Documented here per the mandatory abuse-perspective review rather than silently passed over.
- **Round 3 (testing-pitfalls conformance):** walked `docs/pitfalls/testing-pitfalls.md`'s checklist against all 5 test files. §3 error-path coverage: found a real gap — `POST /api/groups` and `POST /api/groups/join` both catch `request.json()` parse failures and return 400, but neither had a test triggering that branch. Added `"returns 400 for a malformed JSON body"` to both (`src/app/api/groups/route.test.ts`, `src/app/api/groups/join/route.test.ts`), closing the gap. §5 concurrency: covered by Round 2's investigation above (tested, found untestable-in-harness, documented as accepted). §4 negative property testing: boundary values covered (49/50/51-char group names — wait, tested 50 exactly and 51; the 49 case isn't a boundary and wasn't added, not needed), empty/whitespace-only name, missing name field, malformed code format, unknown code, solo-group code. §7 test infrastructure hygiene: no shared mutable state between tests (each test creates its own `createFakeD1(loadMigration())`), no network calls (only `getCloudflareContext` mocked, an external platform boundary — auth and D1 are real), test doubles are minimal (no `vi.mock("@/lib/auth")` or D1-method mocking, unlike the tee-times reference's `createMockD1` pattern that CLAUDE.md would flag as "testing the mock"). No further gaps found.
- **Round 4 (verify the fix):** reran the full gate after Round 3's additions — `npx tsc --noEmit` clean, `npm run lint` clean, `npm test` 13 files / 130 tests passing (up from 128), `npx @opennextjs/cloudflare build` succeeded with all 5 group routes registered as dynamic (ƒ) in the route manifest (`/api/groups`, `/api/groups/[id]`, `/api/groups/[id]/leave`, `/api/groups/join`, alongside the existing Phase 2/3 routes). No new gaps found on the re-pass.

No implementation defects were found requiring a code fix — Round 2's rate-limit race was investigated thoroughly (including an empirical attempt to reproduce it) and explicitly accepted with documented rationale, consistent with the plan's own precedent for the same race class. Round 3's error-path gap was closed with new tests, not a production code change. Stopped at 4 rounds (Round 3 found a real gap, so per standing rule 8 a Round 4 was required to confirm clean).

**Final Phase 4 gate results:** `npx tsc --noEmit` clean; `npm run lint` clean; `npm test` — 13 files / 130 tests passing, pristine output; `npx @opennextjs/cloudflare build` succeeded (5 group routes + existing Phase 2/3 routes all registered).

**Phase 4 commits:** `dccf8e4` (group lib), `8419769` (docs sync), `6c2e09d` (group API routes), `1fc6e9a` (docs sync), `100d98d` (group review: malformed-JSON-body test coverage).

**Notes for Phase 5:**
- `src/lib/groups.ts` exports `createGroup`, `joinGroup`, `getGroupsForUser`, `getGroupDetailForMember`, `leaveGroup`, `checkJoinRateLimit`, `logJoinAttempt`, `SOLO_GROUP_NAME`, `ReservedGroupNameError`, plus the `Group`/`GroupMember`/`GroupWithMembers` types. Task 5.4's `createSoloGroup(db, userId)` must insert directly into `groups`/`group_members` (NOT call `createGroup`, which rejects `SOLO_GROUP_NAME`) — this was already anticipated and called out in the plan itself.
- The check-then-log rate-limit race pattern documented in Round 2 above will recur for Task 5.4's monthly-match-cap and round-limit checks (both are the same SELECT-count-then-act shape). The plan's Task 5.4 text already independently pre-accepts the round-limit race with the same reasoning ("blast radius is one extra $0.04 call — do not add locking"); Phase 5's executor doesn't need to re-litigate this, just be aware the same class of decision was already made twice with consistent reasoning.
- `getGroupsForUser` fetches each group's members with a separate query per group (N+1 pattern), not a single joined query — acceptable at Phase 1 scale (a handful of groups per user at most) and not flagged as a defect; worth a second look only if a future phase needs this endpoint to scale to many groups per user.


## Task 5.2: Matching engine core

**Built:** `src/lib/matching.ts`, `src/lib/matching.test.ts`, `src/config/tags.test.ts`. Modified: `src/config/tags.ts` (added `GENRE_TAG_TO_TMDB`).

**Decisions:**
- Tests written first per TDD: ran red (`Cannot find module './matching'` for the engine suite; `GENRE_TAG_TO_TMDB` undefined for the tags suite — 4 collected failures), then implemented to green (49/49 across both files).
- **SDK check (per the dispatching instruction):** the installed `@anthropic-ai/sdk@0.112.3` already types everything the plan's call block needs — `OutputConfig` (`effort: 'low'|'medium'|...`, `format?: JSONOutputFormat` with `{ type: 'json_schema', schema }`), `ThinkingConfigAdaptive` (`{ type: 'adaptive' }`), and `StopReason` including `'refusal'`. No SDK upgrade was needed; no Deviation.
- `callClaude` returns `{ text: string | null, stopReason, inputTokens, outputTokens }` rather than throwing on bad stop_reasons — `text: null` signals max_tokens/refusal/missing-text-block, and `runMatching` converts that to `MatchingError("malformed")`. This split exists so the structured `matching_call` log line can still report real token usage for refused/truncated turns (the plan requires a log line "after every call"); transport-level failures (`APIConnectionError` → `timeout`, 429 → `rate_limited`, 529/5xx → `overloaded`) throw from `callClaude` directly and produce no log line since there is no usage to report. Error-instance check order matters and is commented: `APIConnectionError extends APIError` with `status: undefined`, so it must be tested first.
- `runMatching` retries exactly once, only on `kind === "malformed"` (covers bad stop_reason, missing text block, JSON parse failure, shape-guard failure). `thin_results` and all transport kinds do not retry — verified by call-count assertions on the injected fake client.
- The injected fake client returns a **leading thinking block** before the text block in every fixture (plan requirement), so the `content.find(b => b.type === "text")` extraction path is genuinely exercised — a `content[0].text` implementation fails these tests.
- **Plan-gap resolution in `selectCandidates` (Deviation recorded in the plan):** the plan's step 5 ("Cap at 200, ordered by popularity") taken literally would evict low-popularity member-referenced titles whenever the pool exceeds 200, defeating step 2's entire purpose (and the plan's own required "comfort-title inclusion" test, which seeds 250 popular titles + an obscure comfort title). Resolved minimally: member-referenced titles always survive the cap; the cap evicts only popularity-pool titles; the final list is still popularity-ordered and ≤ 200.
- `selectCandidates` filters `content_type = 'movie'` in both queries — only movie rows exist in Phase 1, but the composite PK `(tmdb_id, content_type)` means a future TV row sharing a tmdb_id would otherwise corrupt the pool (same reasoning as the Task 3.3 cron UPDATE).
- Rough-day weight note contract (tested): exactly-one-favored names ONLY the favored member with the 65/35 split and an explicit "never mention or speculate about the reason" instruction; all-toggled/none-toggled → the equal-weight note; multi-favored (3+ members) → a generic note naming nobody. The strings "rough day" never appear anywhere in either prompt.
- Prompt-layer clamps (name 50, tag 30 chars + 30 entries, moodText 200, steering 300, title lists 50 entries) all tested with 10k-char strings and 200-entry arrays; the clamped prefix must appear and the unclamped string must not.
- `parseMatchingResponse` returns `{ response, droppedIds }` so `runMatching` can put the dropped-id list in the log line ("silent filter, count logged" per the plan) without a second validation pass.

**Check results:**
- `npx vitest run src/lib/matching.test.ts src/config/tags.test.ts`: red first (module/export missing), green after implementation (49/49) — one intermediate failure drove the cap/comfort-inclusion design fix above.
- `npx tsc --noEmit`: clean.
- `npm run lint`: clean.
- `npm test`: clean, 15 files / 179 tests passed.

**Commit:** `dabe57e` — `feat: add matching engine (candidates, prompt builder, parser, error taxonomy)`

## Task 5.3: Live eval suite

**Built:** `src/lib/matching.eval.test.ts` (no vitest config change — the `describe.skipIf` guard is sufficient; the file matches the existing `src/**/*.test.ts` include glob).

**Decisions:**
- Two live cases behind `describe.skipIf(!process.env.RUN_LIVE_EVALS)`: (1) round 1 with a fixed 30-candidate list (well-known films with their real TMDB ids, including 3 Horror and 2 War entries that must never surface) and two synthetic profiles (Iris: cerebral-thriller fan, Horror dealbreaker; Theo: cozy-romcom fan, War dealbreaker) — asserts 5–7 recs, all tmdbIds ∈ candidates, no Horror/War genre in any rec, 2 non-empty member summaries, conversational mentions both names; (2) a refinement round asserting a kept title (Inception) stays in the results and a removed title (The Dark Knight) never returns. Quality-seam assertions only, no exact-output assertions. 120s per-test timeout for real API latency.
- A permanently-running guard test (`guards live evals behind RUN_LIVE_EVALS=1`) documents the skip per testing-pitfalls §2 (no unexplained skips) — default runs report 1 passed + 2 skipped for this file.
- API key resolution: `process.env.ANTHROPIC_API_KEY`, falling back to parsing `.dev.vars` via the existing `parseDevVars` from `scripts/seed-lib` (same pattern as the seed script); a clear error if neither exists when the flag is set.
- **Step 2 (live run) — BLOCKED, as anticipated by the plan:** no `.dev.vars` exists in this worktree and `ANTHROPIC_API_KEY` is not in the environment, so the live evals were NOT run (verified they skip cleanly instead: 1 passed + 2 skipped, zero network). **Phase 8 runs them** via `RUN_LIVE_EVALS=1 npm test -- src/lib/matching.eval.test.ts` once a real key is available.
- The dealbreaker assertions here exercise the PROMPT-level enforcement path deliberately: candidates are passed directly (bypassing `selectCandidates`' SQL filter), so Horror/War titles are present in the model's candidate list and only the prompt's dealbreaker instructions keep them out.

**Check results:**
- `npx vitest run src/lib/matching.eval.test.ts` (no flag): 1 passed, 2 skipped — guard verified, no network.
- `npx tsc --noEmit`: clean. `npm run lint`: clean.
- `npm test`: clean, 16 files / 180 passed + 2 skipped.

**Commit:** `bd18e30` — `test: add live matching eval suite behind RUN_LIVE_EVALS`

## Task 5.4: Profile + session + matching API routes

**Built:** `src/lib/movie-sessions.ts`, `src/lib/movie-sessions.test.ts`, `src/app/api/user/profile/route.ts` (+test), `src/app/api/titles/search/route.ts` (+test), `src/app/api/movie-sessions/route.ts` (+test), `src/app/api/movie-sessions/[id]/route.ts` (+test), `src/app/api/movie-sessions/[id]/match/route.ts` (+test).

**Decisions:**
- Strict TDD in two waves: lib tests red first (`Cannot find module './movie-sessions'`, 0 collected) → lib green (22/22); then all 5 route test files red (44/44 failing on missing `./route`) → routes green (44/44). Route tests follow the Phase 4 precedent (real JWT auth + real fake-D1; only platform/network boundaries mocked).
- `createSoloGroup` inserts directly into `groups`/`group_members` (never calls `createGroup`, which rejects the reserved name — per plan). Solo invite codes are `solo-<uuid>` strings that can never match the 8-char join format regex, so a solo group is unjoinable at the join route's format gate in addition to `joinGroup`'s name exclusion. Tested.
- `createMovieSession` verifies caller membership **unconditionally** (tested with no memberFlags present → NotGroupMemberError → route 403) and requires every `memberFlags` key to be a group member. Flag precedence: `memberFlags[caller]` wins over top-level `roughDay`; other members default to off. Session + all member rows inserted in one `db.batch` (atomicity verified in the Phase 2 review).
- **Anthropic mocking strategy for the match route tests:** `vi.mock("@anthropic-ai/sdk")` with `importOriginal`, overriding ONLY the default export (the client class) — `APIError`/`APIConnectionError` stay real so `callClaude`'s `instanceof` mapping is exercised for real. The entire engine path (prompt build, thinking-block extraction, parse, retry, log line, persistence) runs unmocked. Gotcha discovered: the mock implementation MUST be a `function` expression, not an arrow — `new Anthropic(...)` on an arrow-implemented `vi.fn()` throws "not a constructor" (surfaced as a 500 in the first red-green cycle; commented in the test helper).
- Rough-day privacy: `getSessionForMember` returns only the REQUESTING member's flag (`SessionView.roughDay`); `getSessionMembersWithProfiles` (which carries all flags) is prompt-building-only and never serialized. Mandatory tests: the GET body contains exactly ONE `roughDay` occurrence (the requester's own) and never `rough_day`; the match response contains neither.
- Deleted-account members (`user_id` = `deleted-…` sentinel with no users row) drop out of `getSessionMembersWithProfiles` via the inner JOIN on users — they can't contribute preferences; tested.
- Title search strips `%`/`_` BEFORE the 2-char length floor, so `"%%"`/`"%a%"` collapse below the floor instead of LIKE-matching the whole catalog; tested both. TMDB merge fires only under 3 local hits, dedupes by tmdbId (local wins), caps at 10, and a TMDB outage degrades to local-only (error captured + asserted per pitfalls §1).
- Profile PUT enrichment: unknown-id existence checks run BEFORE any TMDB fetch; >10 unknown → 400 `{ error, unknownIds }` with zero fetches (asserted); any fetch failure → 400 `{ error, failedIds }` and the profile row is NOT saved (asserted). Successful enrichment inserts via `INSERT OR REPLACE` with `last_refreshed_at = now` (fresh watch-provider data ⇒ cron skips it for 7 days).
- Match route caps in order: round > 10 → 429 `{ kind: "round_limit" }` with the locked message; monthly count ≥ `MONTHLY_MATCH_LIMIT` (env, default 2000) → 429 `{ kind: "monthly_cap" }`. Both are plain SELECT-then-act — the TOCTOU race is pre-ACCEPTED by the plan/eng review (third occurrence of this documented decision; see the Phase 4 review entry). Both short-circuit before any model call (asserted via the create stub).
- Error taxonomy → HTTP contract locked in `MATCHING_ERROR_HTTP` (match route): malformed/thin_results → 502, timeout/overloaded → 503, rate_limited → 429, all bodies `{ error, kind }`. Exact messages tested. Failed rounds persist NO recommendations row (tested), so a failed call doesn't consume a round.
- `GET /api/movie-sessions/[id]` response is `{ session: SessionView, round, response, titles }` with `round: 0` + `response: null` + `titles: {}` for a fresh session — the reload contract for Phase 7's results page. `titles` map values are `{ title, year, posterPath, genres, streaming, lastRefreshedAt }` (lastRefreshedAt feeds Task 7.5's staleness badge; tested).

**Check results:**
- Lib: red first, then 22/22. Routes: red first (44/44 failing), then 44/44.
- `npx tsc --noEmit`: two tuple-typing errors in test fetch stubs (un-parameterized `vi.fn()` gives `calls: []`), fixed by typing the stub's parameter; clean after.
- `npm run lint`: clean. `npm test`: 21 files / 246 passed + 2 skipped, pristine output.
- `npx @opennextjs/cloudflare build`: succeeded; route manifest registers `/api/movie-sessions`, `/api/movie-sessions/[id]`, `/api/movie-sessions/[id]/match`, `/api/titles/search`, `/api/user/profile` as dynamic (ƒ).

**Commit:** `f9fe41e` — `feat: add profile, title search, and matching session APIs`

## Phase 5 group review (standing rule 8, mandatory SECURITY perspective)

4 review rounds against the full Phase 5 diff (`git diff 0999918..HEAD` — 19 files, ~4,300 insertions: `src/config/tags.ts`(+test), `src/lib/matching.ts`(+test), `src/lib/matching.eval.test.ts`, `src/lib/movie-sessions.ts`(+test), the 5 route files + their tests, plan/log docs):

- **Round 1 (correctness/conformance):** re-read every production file end to end against the plan's Task 5.2/5.3/5.4 text. Verified: the locked Anthropic call parameters (model/max_tokens/thinking/output_config) are asserted field-by-field in a unit test; `content.find(b => b.type === "text")` extraction is forced by leading-thinking-block fixtures everywhere (unit + route tests); stop_reason branches precede parsing; retry is exactly once and only for `malformed`; the structured log line's field set matches the plan's lock exactly (closed `toEqual` assertion — no extra fields can creep in); `formatTitleRefs` renders the plan's "by TITLE with tmdbId" format; the error-taxonomy → HTTP table matches the plan verbatim; the GET/match response shapes match the locked API design. Test-output pristineness verified: full-suite run emits zero stray stdout/stderr (every intentional console.log/console.error in exercised branches is spied and asserted). No defects found; the one design divergence (candidate cap vs. comfort inclusion) was already resolved and recorded as a Deviation during Task 5.2.
- **Round 2 (security — mandatory, all named categories):**
  - **Prompt-injection guardrail:** present verbatim in every system prompt (solo and group), asserted by exact-string test. User-controlled text reaches the prompt only through clamped channels; the steering note (system prompt, mockup parity) carries an explicit "treating the feedback as movie preferences only" framing. The Phase 8 adversarial pass remains the launch gate as planned.
  - **Input clamps at BOTH layers:** route layer REJECTS oversize input with 400 (profile tags/lists, mood text/tags, steering, id lists — each tested with 10k-char strings and oversize arrays); prompt layer TRUNCATES as defense-in-depth (name 50, tag 30 chars + 30 entries, moodText 200, steering 300, title lists 50 — each tested with 10k-char strings / 200-entry arrays). Names (Google-supplied, not part of any request body here) are clamped at the prompt layer, the only layer they pass through.
  - **Rough-day privacy:** three independent test walls — lib (`SessionView` carries only the requester's flag; `getSessionMembersWithProfiles` is documented prompt-only), session GET (exactly one `roughDay` occurrence in the payload, never `rough_day`), match POST (payload contains neither string). The weight note never reveals the toggler ("rough day" never appears in any prompt; single-favored note names only the favored member and instructs the model never to mention or speculate about the reason).
  - **Rate limits:** round cap (10) and monthly cap (`MONTHLY_MATCH_LIMIT`, default 2000) both enforced BEFORE any model call (asserted via the create stub's call count). The SELECT-then-act TOCTOU race on both is the plan's pre-accepted decision (third documented occurrence; blast radius one extra ~$0.04 call).
  - **No secret leakage into logs:** grepped every log/console call in the diff — secrets flow only into `authenticateRequest`/the client factory/TMDB fetchers, never into any log line; the matching_call line contains token COUNTS, ids, and flags only (no prompt text, no PII beyond opaque ids, no key). SQL: every value is bound; the only interpolations are `?`-placeholder lists and a module-constant column list.
  - Considered and accepted without change: profile PUT can trigger up to 10 TMDB fetches per request with no dedicated per-user rate limit (auth-gated, hard-bounded per request, TMDB tolerant — a limiter here would be disproportionate); steering/moodText live inside prompts by design with guardrail + clamps as mitigation.
- **Round 3 (testing-pitfalls conformance):** walked the §1–§7 checklist against all 8 new test files. §4 (empty/boundary inputs) had three real route-layer gaps: no accepted-boundary tests (only rejections were tested) and no empty-moodVibes route test (the quick-match "surprise us" path). Closed with three tests: profile PUT accepts a 30-char tag + exactly-50-entry title list; sessions POST accepts empty moodVibes + exactly-200-char moodText; match POST accepts exactly-300-char steering. §5 concurrency: the two check-then-act shapes are the documented accepted races (unreproducible in the synchronous fake-D1 harness per the Phase 4 investigation). §2: the eval suite's 2 skips are guarded, explained in-file, and accompanied by an always-running guard test.
- **Round 4 (verify the fix):** re-ran the full gate after Round 3's additions — `npx tsc --noEmit` clean, `npm run lint` clean, `npm test` 21 files / 249 passed + 2 skipped (up from 246), pristine output; `npx @opennextjs/cloudflare build` succeeded with all 5 new routes registered as dynamic (ƒ). No new findings on the re-pass.

No production-code defects were found in any round; Round 3's coverage gaps were closed with new tests only. Stopped at 4 rounds (Round 3 found gaps, so a Round 4 confirmation pass was required).

**Final Phase 5 gate results:** `npx tsc --noEmit` clean; `npm run lint` clean; `npm test` — 21 files / 249 passed + 2 skipped (live evals, guarded), pristine output; `npx @opennextjs/cloudflare build` succeeded.

**Phase 5 commits:** `766d12d` (claim), `dabe57e` (matching engine), `4186d30` (docs), `bd18e30` (live eval suite), `3b25612` (docs), `f9fe41e` (session/profile/search APIs), `a06158d` (docs), `206b76b` (review: boundary tests).

**Notes for Phases 6/7 (UI) — the exact API contracts the UI consumes:**
- `GET /api/user/profile` → `{ profile: { comfortTitles: number[], watchlist: number[], vibes: string[], dealbreakers: string[], streamingServices: string[] } }` (empty arrays when unsaved). `PUT` takes the same five-field object; errors: 400 `{ error }` (validation), 400 `{ error, unknownIds }` (>10 unknown ids), 400 `{ error, failedIds }` (TMDB fetch failure — profile NOT saved).
- `GET /api/titles/search?q=…` → `{ results: [{ tmdbId, title, year, posterPath }] }` (≤10; empty for q < 2 chars after wildcard stripping).
- `POST /api/movie-sessions` body `{ groupId: string|null, moodVibes, moodText, discoverNew?, isQuickMatch?, roughDay?, memberFlags? }` → `{ sessionId }`; 403 `{ error }` non-member/bad memberFlags; 400 validation.
- `POST /api/movie-sessions/[id]/match` body `{ keptTmdbIds?, removedTmdbIds?, steeringFeedback? }` → `{ round: number, response: MatchingResponse, titles: { [tmdbId]: { title, year, posterPath, genres, streaming, lastRefreshedAt } } }`. Errors are `{ error, kind }`: 429 round_limit / monthly_cap / rate_limited, 502 malformed / thin_results, 503 timeout / overloaded — Task 7.5 branches on `kind`; `error` strings are the locked user-facing copy.
- `GET /api/movie-sessions/[id]` → `{ session: { id, groupId, moodVibes, moodText, discoverNew, isQuickMatch, solo, createdAt, roughDay }, round, response, titles }` — `round: 0` + `response: null` + `titles: {}` before the first match; `session.roughDay` is ALWAYS the requesting user's own flag; `titles` covers the latest round's recommendations. This is the results-page reload endpoint.
- Removed-id accumulation is server-side (union of all prior rounds ∪ the current request) — the client should still accumulate locally for optimistic UI, but the server is authoritative.
- All five routes are auth-gated (401 with merged auth headers); session endpoints 404 identically for unknown ids and non-members.


---

## Phase 6 — UI foundation

### Task 6.1 — fonts, design tokens, base layout (`43a7392`)

**Built:** `src/app/fonts.ts` (Fraunces via next/font/google — variable, `opsz` axis, normal+italic, swap; Satoshi via next/font/local — `Satoshi-Variable.woff2` + `Satoshi-VariableItalic.woff2` downloaded from Fontshare's zip API into `public/fonts/`, weight range 300–900). `globals.css` rewritten: every DESIGN.md token as a `:root` custom property under its DESIGN.md name (`--midnight`, `--amber`, `--person-a`, `--space-*`, `--radius-tag/control/panel/pill`, `--ease-enter`, `--duration-*`), then a Tailwind v4 `@theme inline` block mapping them into utility namespaces (`bg-midnight`, `text-cream`, `font-display`, `p-md`, `rounded-panel`, …). `color-scheme: dark`, body = midnight/cream/16px/Satoshi. Reduced-motion kill switch duplicated for `@media (prefers-reduced-motion: reduce)` AND `[data-reduced-motion="true"]` (in-app toggle arrives Task 7.6). `layout.tsx`: font variables on `<html>`, flex column shell (`min-h-dvh`, content `flex-1`, footer at bottom), `SiteFooter` with the two attribution lines + amber Privacy link (44px touch target via `min-h-11`).

**Decisions:**
- Font CSS vars are `--font-fraunces`/`--font-satoshi` from next/font; `--font-display`/`--font-body` are composed in `@theme inline` with fallback stacks (Georgia serif / system-ui). Avoids a self-referential `@theme` var while still exposing `--font-display`/`--font-body` as real custom properties (plan Step 1 requirement).
- Layout test uses `renderToStaticMarkup` (node env), not RTL render — RootLayout renders `<html>`, which React refuses to nest inside a jsdom container div (console.error → violates pristine-output). next/font loaders are vi.mocked (build-time infrastructure, not behavior under test); footer/lang/font-var assertions run against real markup. SiteFooter has its own jsdom RTL test.
- Verified ash-on-midnight contrast ≈ 6.2:1 (≥4.5 AA, DESIGN.md accessibility note).

**Gotchas:** Fontshare zip nests web fonts at `Satoshi_Complete/Fonts/WEB/fonts/`. next/font/local registers the family lowercase ("satoshi") — cosmetic. `.claude/launch.json` created for Browser-pane dev preview (not gitignored; committed).

**Checks:** tsc clean; lint clean; 256 passed + 2 skipped (7 new), pristine; `next build` OK. Browser at 375px: midnight bg, Satoshi/Fraunces confirmed loaded via `document.fonts`, tokens live, no h-scroll, zero console errors.

### Task 6.2 — auth provider + nav (`878e8a4`)

**Built:** `auth-provider.tsx` (context: `{ user, loading, signIn(returnTo?), signOut() }`; single mount-time `/api/auth/me` fetch with a cancelled-flag cleanup; signIn → `/api/auth/google?returnTo=…`, signOut → POST logout then `location.href = "/"`), `use-auth.ts` (context reader, throws outside provider), `nav.tsx` (wordmark + auth area), all wired into `layout.tsx` (AuthProvider wraps Nav/content/footer).

**Decisions:** Sign-in is a `<button>` (navigation with a side effect computing returnTo), not an `<a>`. Menu uses `role="menu"`/`menuitem` — the nav test queries menuitem, not link, because `role="menuitem"` on a `<Link>` replaces its ARIA link role. Avatar `<img>` carries an inline eslint suppression for `@next/next/no-img-element` (image optimization unavailable on Workers — same rationale as the plan's Task 7.1 Poster note). Loading state renders nothing on the right to avoid a sign-in flash. signOut navigation is not unit-tested (jsdom can't do navigation without non-pristine "Not implemented" errors); rendering states + single-fetch behavior are covered per plan.

**Checks:** tsc clean; lint clean; 261 passed + 2 skipped (5 new), pristine. Browser 375px: wordmark in Fraunces italic, amber Sign in, no h-scroll.

### Task 6.3 — landing page + privacy policy (`b5927f6`)

**Built:** `page.tsx` replaced: client component; signed-in → `router.replace("/tonight")` (effect), signed-out → editorial landing — Fraunces italic extrabold hook ("What should we watch tonight?", 40px mobile / 56px desktop), miniature taste-map vignette (Alice/person-a, Bob/person-b, overlap phrase in --overlap, sample "Arrival — 92% match" line), amber-fill "Sign in with Google" CTA (midnight text, rounded-control, 48px, focus-visible amber outline), quiet ash ritual line. Texture: inline-style multi-radial-gradient starfield (cream dots ≤0.28 alpha) + amber-glow ellipse at top — intentional per DESIGN.md, not decorative blobs. Entrance: new `--animate-rise-fade` keyframes in `@theme` (fade + 8px drift, 400ms, --ease-enter) with 80ms stagger via animation-delay; reduced-motion rules kill it. `privacy/page.tsx`: static server component, Fraunces headings, 680px measure, sections covering exactly the design-doc §Privacy Principles bullets; mailto link to samuel.carson@gmail.com.

**Bug found & fixed (browser verification caught it; vitest could not):** Turbopack/SWC drops the leading space of some JSXText continuations that start mid-line after a closing tag (`</strong> — mood\n…` served as `</strong>— mood`), while esbuild (vitest) and tsc preserve it — so the suite was green while the served HTML read "Session data— mood". Confirmed via `curl` against the dev server: 3 of 5 structurally-identical lines kept the space, 2 lost it. Fix: meaningful whitespace made explicit with `{" — "}` expressions (compiler-independent). Lesson for Phase 7: any load-bearing space adjacent to an inline element boundary should be an explicit `{" "}`-style expression; visual/served-HTML verification is the only net that catches this class.

**Test note:** privacy test's Anthropic assertion anchors on the unique text node (`/not used to train their models/i`) and checks the containing element mentions Anthropic — `getByText(/Anthropic/)` matched two elements (strong + li direct text).

**Checks:** tsc clean; lint clean; 266 passed + 2 skipped (5 new: 2 landing, 3 privacy), pristine; `next build` OK. Browser: 375px and 1280px, both pages, no h-scroll, no console errors, em-dash spacing verified in served HTML.

### Phase 6 group review (`46cf400`) + phase ship

**Round 1 — correctness:** re-read every new file. One finding: Escape-close of the nav menu left `document.activeElement` on `<body>` (the focused menuitem unmounts). Fixed TDD: failing test (focus assertion) → `menuButtonRef.focus()` on Escape. Outside-click close deliberately does NOT restore focus (user chose a new target).

**Round 2 — DESIGN.md conformance, anti-patterns walked one by one:** purple/violet gradients ✗ none (overlap `#9b7ec8` is a solid sanctioned token); 3-col icon-circle feature grids ✗; centered-everything ✗ (left-aligned type in a centered 680px column); uniform border-radius ✗ (control 8 / panel 16 / pill on avatar); emoji decor ✗; generic hero copy ✗; card grids ✗ (no cards anywhere in Phase 6); Inter/Roboto/system-as-primary ✗ (system-ui only as fallback stack); blobs/wavy dividers ✗ (starfield is the sanctioned texture); cookie-cutter section rhythm ✗ (hook → vignette → CTA). Findings fixed: `text-lg` (18px, off the 12/14/16/20/28/40/56 scale) → `text-xl` on landing subtitle + privacy intro; focus treatment standardized as global `:focus-visible` amber outline in globals.css (CTA's per-element focus classes removed); `viewport.themeColor = #0f1219` added (mobile browser chrome matched midnight). Amber hierarchy audit: fill only on the one CTA, text-only on links, no border-treatment uses yet — correct.

**Round 3 — accessibility:** contrast recomputed (WCAG relative luminance): cream 13.2:1, amber 7.1:1, ash 6.2:1, person-a 5.6:1, person-b 6.1:1, overlap 5.5:1 on midnight — all ≥ AA for body text. Touch targets measured in-browser: nav sign-in 44px, wordmark 44px, CTA 48px, footer Privacy 44px. Privacy mailto is an inline prose link — exempt under WCAG 2.5.8's inline exception (documented decision, not an oversight). Keyboard: real Tab in the Browser pane shows the amber 2px/2px-offset ring; Escape restores focus (tested); menu uses menu/menuitem + aria-expanded/haspopup. `aria-hidden` on starfield + avatar-initial. No h-scroll at 375px on either page.

**Round 4:** clean — no new findings.

**Phase 6 final gates:** tsc clean; lint clean; **267 passed + 2 skipped (269)**, pristine; `next build` clean. Banner ✅ + top table + Overall line flipped.

**Notes for Phase 7:** (1) SWC JSXText gotcha above — use explicit `{" "}`/`{" — "}` for load-bearing whitespace at inline element boundaries, and verify served HTML, not just vitest (esbuild differs). (2) Component-test conventions established: `// @vitest-environment jsdom` pragma + explicit `import { … } from "vitest"` (repo style); RTL renders with fetch stubbed via `vi.stubGlobal` at the network boundary (never mock `useAuth`); anything rendering `<html>` uses `renderToStaticMarkup` with next/font vi.mocked. (3) Utilities now available: `font-display`/`font-body`, `bg-midnight`-style color utilities for every token, `p-md`-style spacing, `rounded-tag/control/panel/pill`, `ease-enter`, `animate-rise-fade` (+ `[animation-delay:…]` stagger), global amber `:focus-visible` ring (don't add per-element focus classes). (4) `data-reduced-motion="true"` on `<html>` already kills animations globally — Task 7.6's toggle just sets the attribute. (5) Auth context: `useAuth()` → `{ user, loading, signIn(returnTo?), signOut() }`; signed-in redirect target `/tonight` already wired from `/`.

---

## Phase 7 — UI flows

### Task 7.1 — shared primitives (`b2d29b2`, `171b654`, `2d59cad`, `9f211bd`, `3e161d5`, `d818ff6`, `c9487a7`)

**Built:** the eight components Tasks 7.3–7.5 compose from, plus the repo-wide safe-rendering guard.

- `eslint.config.mjs` (`b2d29b2`): `{ rules: { "react/no-danger": "error" } }` — `dangerouslySetInnerHTML` is now a lint error everywhere. Verified the rule fires on a scratch violation before committing.
- `bold-text.tsx` (`171b654`): `parseBold(text) → BoldSegment[]` pure function + `<BoldText text>` component. Splits on `**`; odd-indexed parts are bold runs; a trailing unbalanced marker is restored as literal `**…` text so nothing the model wrote is dropped; empty segments from adjacent markers are skipped. Bold → `<strong>`, plain → `<span>`; no HTML path exists.
- `chip.tsx` (`2d59cad`): pill-radius `<button role="checkbox" aria-checked>`, `min-h-11` (44px), amber **border** treatment when selected (`border-amber bg-amber-glow text-amber`) — fill stays reserved for CTAs. `tone="rose"` variant (`--person-b` at 12.5% ground) for dealbreakers. `removable` appends an `aria-hidden` ✕ so the label stays the accessible name.
- `tag-picker.tsx` (`2d59cad`): "Moods & Tones" then "Genres" `role="group"` sections (labels 12px uppercase ash, `aria-labelledby` via `useId`), preset chips from `MOOD_TAGS`/`GENRE_TAGS`, plus a custom-tag input — Enter or the Add button commits, trims, caps at 30 chars, dedupes case-insensitively. Custom tags (anything not in the preset list) render below as removable chips.
- `poster.tsx` (`9f211bd`): plain lazy `<img>` at `https://image.tmdb.org/t/p/{w92|w185|w342}{path}`, alt `"«title» poster"`, in an `aspect-[2/3] rounded-tag bg-charcoal` box. Null `posterPath` → a `role="img"` charcoal fallback showing the title's first letter in Fraunces italic slate. Inline `@next/next/no-img-element` suppression (no image optimization on Workers).
- `title-search.tsx` (`9f211bd`, `3e161d5`): 250ms-debounced `/api/titles/search?q=` fetch, skipped under 2 chars; a `requestSeq` ref discards stale responses; failure shows a quiet ash "Couldn't search right now." Results are a bordered list of 44px rows (small poster + title + ash year); selected titles render as removable chips above the input alongside unselected `quickPicks`. Input is `text-base` (16px) to block iOS auto-zoom.
- `toggle-row.tsx` (`d818ff6`): `<button role="switch" aria-checked>` with label + optional description on the left and a track/knob on the right. Utility action, so no transition — DESIGN.md §Motion says saves and toggles are instant.
- `rough-day-toggle.tsx` (`d818ff6`): switch named `"«name» had a rough day"` with sub-line "Prioritize their preferences over mine tonight", inline 24-viewBox heart SVG (1.5px stroke, rounded joins) that goes `fill="none"` → `fill="var(--amber)"`, and a standing "Only you can see this." line under it.
- `phased-loading.tsx` (`c9487a7`): four-phase narrative in Fraunces italic inside `aria-live="polite"`; `key={index}` re-triggers `animate-rise-fade` per phase (already reduced-motion-gated globally). 900ms hold per phase while waiting; once `done`, later phases advance at 200ms. Calls `onComplete` once, only after the narrative has landed AND `done` is true.

**Decisions:**
- Chip is `role="checkbox"` (plan-specified) rather than `aria-pressed` — selection from a set, not a pressed control. A native `<button>` carries Enter/Space for free, which is asserted rather than assumed.
- Poster inside a TitleSearch result row is wrapped in `aria-hidden` — the row's text is already the accessible name, so a second "«title» poster" label would double-announce.
- `PhasedLoading` reads `done`/`onComplete` through refs updated in a bare effect, so the advance timer depends only on `[index, lastIndex]`. Putting `done` in the dependency array would restart the in-flight timer the moment the response landed, truncating that phase's hold.
- Tag dedupe compares lowercased but stores the user's original casing.

**Gotchas:**
- **`title-search.tsx` originally cleared `results`/`failed` synchronously inside the debounce effect body**, which tripped `react-hooks/set-state-in-effect`. Fixed in `3e161d5` by moving the reset into the query-change and add handlers (`clearResults()`, which also bumps `requestSeq` so any in-flight response is discarded). The generalizable lesson: **a synchronous state reset driven by a user action belongs in the event handler, not an effect body** — the effect only ever schedules the async work.
- **`PhasedLoading`'s hold length is fixed at the moment a phase is entered.** The phase in flight when the response arrives finishes its full 900ms hold; only phases entered *after* `done` fast-forward at 200ms. This is deliberate (no truncated phase mid-fade) and is what the "finishes the current 900ms hold, then fast-forwards" test pins down. Callers must not assume `done` produces an immediate transition.

**Prop contracts (what Tasks 7.3–7.5 consume):**

| Component | Exported props | Other exports |
|---|---|---|
| `BoldText` | `{ text: string }` | `parseBold(text): BoldSegment[]`, `BoldSegment { bold, text }` |
| `Chip` | `ChipProps { label: string; selected: boolean; onToggle: () => void; tone?: "amber" \| "rose"; removable?: boolean }` | — |
| `TagPicker` | `TagPickerProps { selected: string[]; onChange: (tags: string[]) => void; tone?: "amber" \| "rose"; customPlaceholder?: string }` | — |
| `Poster` | `PosterProps { title: string; posterPath: string \| null; size?: "w92" \| "w185" \| "w342"; className?: string }` | — |
| `TitleSearch` | `TitleSearchProps { selected: TitleRef[]; onChange: (titles: TitleRef[]) => void; quickPicks?: TitleRef[]; placeholder?: string }` | `TitleRef { tmdbId: number; title: string; year: number \| null; posterPath: string \| null }` |
| `ToggleRow` | `ToggleRowProps { label: string; description?: string; checked: boolean; onChange: (checked: boolean) => void }` | — |
| `RoughDayToggle` | `RoughDayToggleProps { name: string; checked: boolean; onChange: (checked: boolean) => void }` | — |
| `PhasedLoading` | `PhasedLoadingProps { done: boolean; onComplete?: () => void; phases?: string[] }` | — |

All eight are named exports (no default exports). Everything except `Poster` and `BoldText` is a `"use client"` component; `Poster` and `BoldText` are server-renderable.

**Checks:** tsc clean; lint clean; **316 passed + 2 skipped**, pristine (49 new: bold-text 9, poster 3, chip 5, tag-picker 10, title-search 9, toggle-row 3, rough-day-toggle 4, phased-loading 6). Debounce and phase-timing tests use `vi.useFakeTimers()` with awaited advances — no arbitrary sleeps, no weakened assertions.

### Task 7.2 — tonight hub + group management (`0653910`)

**Built:** `group-picker.tsx`, `app/tonight/page.tsx`, `app/groups/page.tsx`, `app/groups/join/[code]/page.tsx`.

- **GroupPicker** — `<fieldset role="radiogroup">` with an sr-only legend, one `<label>`-wrapped native radio per group plus "Just me tonight" (always offered, always last, reported as `null`). Native radios buy Tab-to-checked + arrow-key movement for free, which is exactly DESIGN.md's keyboard requirement. Selected row = amber border + amber-glow; focus ring via `has-[:focus-visible]` on the label. Exports `defaultGroupSelection(groups)` and `MemberAvatars`.
- **`/tonight`** — first-name greeting that frames the picker ("Alice, who's watching tonight?"), the picker, then the two entries: amber-FILL `Quick match` and a **slate**-outline `The full ritual`. The secondary CTA deliberately does not use an amber border — amber border is the *selection* treatment in DESIGN.md's three-level hierarchy, and the picker rows already own it. Chosen group rides along as `?group=<id>`; solo omits it. Skeleton rows while groups load, ash strapline, quiet "Groups & invites" link.
- **`/groups`** — cards (DESIGN.md sanctions cards for group management), each with name, comma-joined member list, overlapping avatars, the invite link as selectable text plus a Copy button, and an inline two-step leave confirm. Below: "Start a group" (amber-fill primary) and "Join with a code" (outline), side by side from 640px. Empty state teaches what a group is.
- **`/groups/join/[code]`** — confirm by CODE alone in a framed amber panel. No pre-join lookup exists and none is made (asserted: zero non-auth fetches before confirm), so the group name is only ever known *after* joining. Signed out → a sign-in link carrying `returnTo` back to this invite.

**Decisions:**
- **`?group=<id>` query param** is the hub → `/quick` `/ritual` handoff (plan didn't specify). Matches `POST /api/movie-sessions`'s `groupId: string | null` — absent means solo.
- **With 2+ groups the hub starts on solo.** The plan locks auto-selection only for "exactly one group". Preselecting one of several risks matching for the wrong group; solo is always safe and always actionable. The rule lives in exactly one place, `defaultGroupSelection()`.
- **Invite codes are case-sensitive** (`/^[2-9A-Za-z]{8}$/`). The join input trims and takes the last path segment (so pasting the whole invite link works) but **never** normalizes case. `autoCapitalize="none"` + `autoCorrect="off"` on the field.
- **Inline leave confirm, not a modal** — `impeccable`'s product register treats modals as a last resort, and inline needs no focus trap. Focus handoff is tested instead: trigger → confirm, cancel → trigger, success → the visible `h1`.
- **`googleSignInUrl()` extracted from `auth-provider.tsx`** so `signIn()` and the join page's sign-in `<a>` build the URL in one place. The join page uses a real anchor (not `next/link`) because it leaves the App Router for an OAuth endpoint; that also makes `returnTo` assertable without mocking `useAuth`.
- After any mutation the page **re-reads `GET /api/groups`** rather than patching local state — `POST /api/groups/join` returns only `{ id, name }` (no members), so one reload path beats two divergent ones.

**Gotchas:**
- **`<fieldset>` has a UA-default `min-inline-size: min-content`** and therefore refuses to shrink below its content — the picker forced the document to 435px at a 375px viewport. `min-w-0` on the fieldset fixes it. Invisible to vitest; found by measuring `document.scrollWidth` in the browser.
- **A near-zero `animation-duration` does NOT fast-forward an animation.** Chrome pins it at `currentTime: 0` / `playState: "running"`, so with `animation-fill-mode: both` the element sits on its `from` keyframe forever. `globals.css`'s reduced-motion rules used `0.01ms`, which meant **every `--animate-rise-fade` element — including the whole Phase 6 landing page — rendered at opacity 0 for reduced-motion users.** Fixed to `animation: none !important`; `src/app/globals.css.test.ts` guards both entry points (media query + `data-reduced-motion`).
- **`react-hooks/set-state-in-effect` fires on a `useCallback` invoked synchronously in an effect body**, even when that callback's own setState calls sit behind an `await`. The lint-clean shape is the repo's existing one (`auth-provider.tsx`, `tonight/page.tsx`): an async IIFE inside the effect with a `cancelled` flag. The reusable fetch was made a module-level pure function returning `null` on failure, so no state-setting function is called from an effect at all.
- **`ring-*` compiles to a `box-shadow`**, which DESIGN.md bans outright. Avatar separators use `border-2 border-midnight` instead. There are now zero shadow utilities in `src/`.
- `use(params)` in a client page suspends on first render, so RTL renders must be `await act(async () => render(...))` — otherwise React logs an un-awaited-act warning (non-pristine) and the tree never leaves the Suspense fallback.

**Contracts for Tasks 7.3–7.6:**

| Route | Reads | Notes |
|---|---|---|
| `/tonight` | `GET /api/groups` | Signed-out → `router.replace("/")` |
| `/quick?group=<id>` | — | Task 7.4. Param absent = solo |
| `/ritual?group=<id>` | — | Task 7.3. Param absent = solo |
| `/groups` | `GET /api/groups`, `POST /api/groups`, `POST /api/groups/join`, `POST /api/groups/[id]/leave` | |
| `/groups/join/[code]` | `POST /api/groups/join` | `params` is a Promise; unwrapped with `use()` |

`GroupPickerProps { groups: GroupOption[]; value: string | null; onChange: (groupId: string | null) => void }`; `GroupOption { id, name, members: { userId, name, avatarUrl }[] }`; `defaultGroupSelection(groups): string | null`; `MemberAvatars({ members })`. `googleSignInUrl(returnTo): string` from `@/components/auth-provider`.

**Checks:** tsc clean; lint clean; **358 passed + 2 skipped**, pristine (31 new: picker 8, tonight 8, groups 16 incl. review additions, join 7, globals.css 3 — see the review entry); `npx @opennextjs/cloudflare build` clean.

### Slice 7a review (`4f1d80a`) — 4 rounds

**Round 1 — correctness.** Re-read all four new files plus the two touched Phase 6 files. Four findings, all fixed TDD: (1) `leaveGroup` discarded `post()`'s error string — a failed leave closed the confirm and reloaded the list as if it had worked; now surfaced on the owning group's card, and the test uses *two* groups because the first fix rendered a page-wide error string on every card. (2) The hub greeting read ", who's watching tonight?" when the stored name is empty — reachable, since `api/auth/google/callback` stores `(claims.name as string) || ""`. (3) The join page's OAuth sign-in was a `next/link` pointed at an API route. (4) `<code>` around an invite URL, rendered in the body face — a URL is not source.

**Round 2 — DESIGN.md conformance, anti-patterns walked one by one.** Purple/violet gradients ✗ (no gradients in this slice at all); 3-col icon-circle grids ✗ (the only grid is a 2-col form pair, no icons); centered-everything ✗ (left-aligned in a 680px column; the join code is the one centered element and it is a single framed value); uniform radius ✗ (panel 16 / control 8 / pill, three distinct); emoji ✗; generic hero copy ✗; card grids as default ✗ (cards only on `/groups`, explicitly sanctioned, and as a vertical list not a grid); Inter/Roboto/system ✗ (fallback stack only); blobs/wavy dividers ✗; cookie-cutter rhythm ✗. `impeccable`'s absolute bans also clean: no side-stripe borders, no gradient text, no glassmorphism, no hero-metric block, no numbered scaffolding, and no tracked-uppercase eyebrow *above sections* — the two uppercase 12px ash labels are value labels ("Invite link", "Invite code"), the system vocabulary the plan specifies, while every real section uses a heading. Type scale audited: 12/14/16/20/28/40 only. Two nits fixed: `ring-*` → `border-*` (ring compiles to a box-shadow, which DESIGN.md bans), and skeleton heights off the 4px scale.

**Round 3 — accessibility.** Contrast recomputed for every pair used, including composites: cream/charcoal 14.5, cream/midnight 13.2, amber/charcoal 7.9, amber/midnight 9.0, amber/amber-glow-over-midnight 7.3, ash/charcoal 5.4, ash/midnight 6.2, ash/amber-glow 5.0, sage/charcoal 5.5, midnight-on-amber 9.0 — all ≥ AA. **One failure: ember text on charcoal = 4.12:1** (the "Yes, leave" label); the destructive signal moved to the border with a cream label (14.5) and a midnight-on-ember hover fill (4.7). Findings fixed: focus was dropped on `<body>` whenever the leave confirm opened, cancelled, or completed (the same class the Phase 6 nav review found) — handoff now goes confirm → trigger → visible `h1`, all three tested; same on the join success screen. List-load failures got `role="alert"` (they appear after load). The copy confirmation was a live region *inside* the button whose accessible name also changes — replaced with one page-level sr-only region. Pasting the full invite link into the code field truncated to `http://` — the last path segment is taken now. Keyboard verified live in the browser: Tab reaches the checked radio, ArrowUp/Down moves selection *and* updates the CTA hrefs, and the amber 2px/2px-offset ring lands on the row via `has-[:focus-visible]`. All targets measured ≥44px.

**Round 4 — final pass.** Two more, both real: (1) the reduced-motion `animation-duration` defect above — reduced-motion users saw blank content on the landing page and the hub; (2) a long invite code in the URL (arbitrary user input) pushed the page to 1290px at 375px — `break-all` fixes it, and `[text-indent:0.2em]` compensates the trailing letter-space so the tracked code sits truly centred.

**Visual verification — what was and was not checked.** The dev server is `next dev`, which has **no Cloudflare bindings** (`next.config.ts` does not call `initOpenNextCloudflareForDev`), so `/api/auth/me` cannot succeed and a real signed-in session is impossible without `npm run preview` + `.dev.vars` + a Google OAuth client — all Phase 8 (task 8.2). Verified directly in the Browser pane at 375px and 1280px: the **join page** unauthenticated end to end (real route, real `use(params)` — confirming no missing Suspense boundary), and the **hub and groups pages** rendered through a temporary scratch harness at `/visual-scratch` that wrapped the real page components in a fake `AuthContext` with `fetch` stubbed at the network boundary (deleted before commit; never staged). Under that harness: no horizontal scroll at either width, zero console errors, DESIGN.md tokens live (measured `rgb(232,168,73)` amber, Satoshi/Fraunces loaded), every interactive element ≥44px, real Tab/Arrow keyboard traversal, the amber focus ring, the empty state, the leave-confirm state, and the reduced-motion fix. Load-bearing whitespace was checked against the **compiled bundles** rather than served HTML (these pages render nothing server-side while signed out): `"Leave ", name, "? You'll need…"` and the two em-dash strings all survived SWC intact. **Not verified:** any real end-to-end flow against D1 — no group was actually created, joined, or left against the database; those paths are exercised only by the API route tests (Phase 4) and the stubbed page tests. Phase 8.2 must run them for real.

### Task 7.3 + 7.4 — full ritual and quick match (`ab710bf`, `74e715d`, `f889ad6`, `621ec45`, `e61ccee`)

**Built:** the two entry flows the hub's CTAs point at, plus the catalog reads they needed.

- **`src/app/api/titles/search/route.ts`** (`ab710bf`): two read modes added. `?ids=1,2,3` resolves saved tmdb ids from D1 **in the caller's order** (a profile's title lists are user-ordered, not popularity-ordered), deduped, capped at 100. `?popular=1` returns the top 12 by popularity for quick picks. Both take precedence over `q`, and neither falls back to TMDB. See the plan's Deviations entry for why this was unavoidable: the profile GET returns bare `number[]` and nothing resolved them, so "ProfileEditor pre-filled from `GET /api/user/profile`" was literally unbuildable. The 100 cap is exactly one full profile (50 comfort + 50 watchlist), so it can never truncate a real one.
- **`progress-steps.tsx`** (`74e715d`): `<nav aria-label="Ritual progress">` → `<ol>`. Completed steps are buttons named `Step N: «name»`; the current step is a span with `aria-current="step"`; upcoming steps are inert. Below 640px only the current label paints (`sr-only sm:not-sr-only`) so a long member name can't force h-scroll — the labels stay in the a11y tree at every width, and `<ol>` semantics carry position without redundant numbering.
- **`profile-editor.tsx`** (`74e715d`): fully controlled five-section form (comfort, watchlist, wants, dealbreakers rose-toned, streaming services) over the 7.1 primitives. Exports `ProfileDraft` and `STREAMING_SERVICES`. Controlled rather than self-loading precisely so Task 7.6 can mount it standalone.
- **`mood-screen.tsx`** (`74e715d`): vibe TagPicker, discover-new ToggleRow, 200-char note with a live counter, the rough-day toggle (hidden when solo — with one member `computeWeightNote()` returns "no weighting", so the control would be a lie), and the session summary.
- **`app/ritual/page.tsx`** (`f889ad6`): stepper orchestrator. Steps are `[me, ...others, "Mood"]`. Step 0 is the only editable one; each other member's step names them, says their saved profile will be used, and carries the rough-day toggle they set themselves. Mood → `POST /api/movie-sessions` → `POST …/match` → `router.push('/results/[id]')`.
- **`app/quick/page.tsx`** (`621ec45`): one screen — who's watching, ≤3 tap-to-set chips, rough-day toggle, one CTA. Zero tags is a first-class path.
- **`src/lib/session-flow.ts`**: the fetch layer both pages share.

**Decisions:**
- **The rough-day toggle is labelled for the person it benefits, not the person who sets it.** `computeWeightNote()` treats `roughDay: true` as "deprioritise this member's OWN preferences", so on member M's step the label names *everyone else* and the flag written is `memberFlags[M]`. Getting this backwards would invert the entire feature. `src/app/ritual/page.test.tsx` pins it: toggling on Bob's step (labelled "Alice Chen had a rough day") sends `memberFlags: { u2: { roughDay: true } }`.
- **The session summary carries no rough-day signal**, dropping the mockup's "💛 Prioritizing «name»" line. Tested as a mechanism assertion, not a copy assertion: the summary's text must not match `/rough day|prioriti/i`, and the page must mention it exactly once — on the toggle its owner set.
- **A failed profile load blocks the ritual** instead of rendering an empty editor, because "Continue" would then PUT the saved profile away. The same guard is why `fetchProfileDraft()` returns `null` (not a partial draft) when the id-resolution half fails.
- **A failed match is retried against the session already created**, never a second one — asserted by counting `POST /api/movie-sessions` calls across a retry.
- Match errors are rendered from the server's `error` string (the locked user-facing copy from Task 5.4), not re-worded client-side. Task 7.5 will branch on `kind`; these flows only need the string.

**Gotchas:**
- **`vi.advanceTimersByTimeAsync(5000)` in a single `act()` only ever fires PhasedLoading's first phase.** Each phase's timer is scheduled by the effect that runs *after* the previous phase renders, so one large advance finds only one pending timer; React never flushes in between. The fix is `settleNarrative()` — eight 1000ms advances, each in its own `await act()`, so effects flush and the next timer is scheduled. This cost a real debugging cycle (reproduced in isolation before touching the page). **Any future test that drives an effect-chained timer sequence must advance in steps.** The assertion was never weakened.
- **A near-zero-height check on interactive elements is a better a11y probe than eyeballing.** Measuring `getBoundingClientRect().height < 44` across all 86 interactive elements in the browser caught nothing in app code — but it is what made "≥44px" a verified claim rather than an assumed one.
- `role="group"` must be set explicitly on a `<section aria-labelledby>`; a named `<section>` is a `region` landmark, and five of those in one form clutters the landmark list.
- Two group members can share a display name. `key={name}` in the summary and `key={label}` in the stepper both collide; both are keyed by position now.

**Review (5 rounds, `e61ccee`):**
- **Round 1 — correctness.** Five findings: a fourth quick-match tag was a silent no-op (now explains itself in the live region); a failed group load left quick match *looking* solo while still matching for the group (now says so, and the CTA still works because the URL's group id is what the server matches on); dead `EMPTY_DRAFT` export; an unreachable `undefined` check in `fetchGroup`; and `startSession` returning a non-null error string on success (a trap for Task 7.5, fixed to `string | null`).
- **Round 2 — DESIGN.md, anti-patterns walked one by one.** Purple/violet gradients ✗ (no gradients at all); 3-col icon-circle grids ✗; centered-everything ✗ (left-aligned in a 680px column; only PhasedLoading centres, which is its 7.1 spec); uniform radius ✗ (control 8 / panel 16 / pill); emoji ✗; generic hero copy ✗; card grids ✗ (one summary panel, not a grid); Inter/Roboto/system ✗; blobs/dividers ✗; cookie-cutter rhythm ✗. `impeccable`'s bans also clean: no side-stripe borders, no gradient text, no glassmorphism, no hero-metric block. Numbered markers are exempt — a stepper genuinely *is* a sequence. Three fixes: the current step marker used amber **fill**, which DESIGN.md reserves for CTAs (now border + amber-glow, the "active state" treatment); the `✓` glyph became a 1.5px-stroke inline SVG matching the icon system; the summary label was inventing a `text-sm tracking-wide` variant instead of the established 12px `tracking-wider` vocabulary. Type scale audited: 14/16/20/28/40 only.
- **Round 3 — accessibility.** Every pair recomputed including composites: cream/midnight 16.5, warm-white/midnight 17.5, ash/midnight 6.2, amber/midnight 9.0, ember/midnight 4.7, cream/charcoal 14.5, ash/charcoal 5.4, amber/glow-on-midnight 7.3, ash/glow-on-midnight 5.0, midnight-on-amber 9.0 — all ≥ AA. **ember/charcoal is 4.12 and would fail, but ember is only ever used on midnight here** (checked, not assumed). Two findings: the stepper swapped content without moving focus (now focuses the new step's heading, `tabIndex={-1}`), and MoodScreen had a hard-coded `id="mood-note"`.
- **Round 4.** Two more: the match-error screen dropped focus onto `<body>` — the same class slice 7a's review found twice — and two members sharing a name collided on a React key.
- **Round 5.** Converged. One latent hard-coded page id aligned to `useId()`; nothing else found. Also removed `outline-none` from the programmatic focus targets: `:focus-visible` already gives keyboard users the amber ring on those headings and stays silent for mouse users, so suppressing it only cost the keyboard case.

**Visual verification — what was and was not checked.** `next dev` has no Cloudflare bindings, so a real signed-in session is impossible (Phase 8.2). Both flows were exercised in the Browser pane through a temporary `/visual-scratch` harness (fake `AuthContext` + `window.fetch` stubbed at the network boundary), deleted before committing and never staged. **Verified at 375px and 1280px:** `document.documentElement.scrollWidth` equals the viewport at every step of both flows (375/375 and 1265/1280) — no horizontal scroll, including with a deliberately long member name ("Bartholomew Reyes-Whitfield"); **zero console errors** across the whole traversal; all 86 interactive elements measured ≥44px (the only sub-44 hits were the harness's own toggles); real `Tab` reaches the chips and lands the amber 2px/2px-offset `:focus-visible` ring; the 3-tag ceiling and its new notice; the rough-day toggle reading "Alice Chen had a rough day" on Bob's step (the beneficiary framing, confirmed visually); the summary panel showing no rough-day signal after the flag was set; PhasedLoading in Fraunces italic; focus landing on the step heading and on the error heading after a 403; and reduced motion via `data-reduced-motion="true"` (computed `animation-name: none`, `opacity: 1` — the 7a fix holds on these surfaces). The `router.push` hand-off was confirmed end to end: the browser landed on `/results/s1` and returned Task 7.5's expected 404. **Not verified:** anything against real D1 or a real Anthropic call — no session was created, no match was run, no profile was saved to the database. Phase 8.2 must run those for real.

**Contracts Task 7.5 inherits:**

| What | Value |
|---|---|
| Route | `/results/[sessionId]`; `params` is a Promise — unwrap with `use()` and mount under `<Suspense>` (see `groups/join/[code]`) |
| How state arrives | **Only the sessionId, in the URL.** No client state is handed over — both flows POST session *then* match before navigating, so round 1 is already persisted |
| Load on mount | `GET /api/movie-sessions/[id]` → `{ session, round, response, titles }`; `round ≥ 1` and `response`/`titles` populated on arrival from either flow |
| Must NOT do | Re-POST match on mount — that would burn a second round of the 10-round budget |
| Error taxonomy | `{ error, kind }`; 7.3/7.4 render `error` verbatim and leave `kind` branching to 7.5 |
| Reusable | `requestMatch(sessionId)` and the `send`/`getJson` helpers in `src/lib/session-flow.ts`; `PhasedLoading` for the refinement wait |
| Rough-day | `session.roughDay` is ALWAYS the requesting user's own flag — never render it as anyone else's, and never attribute the weighting line |
| Task 7.6 | Mount `<ProfileEditor value onChange quickPicks />` and drive it with `fetchProfileDraft()` / `saveProfile()`; both already handle the load-failure guard |

**Checks:** tsc clean; lint clean; **407 passed + 2 skipped (409)**, pristine (49 new: search route 6, progress-steps 5, profile-editor 7, mood-screen 9, ritual 11, quick 11); `npx @opennextjs/cloudflare build` clean. Working tree clean at each commit; every `git add` used explicit paths.

### Task 7.5 + 7.6 — results experience and profile settings (`3cb4b59`, `0b37b56`, `d1ddabf`, `747c91e`)

**Built:** the design centrepiece and the settings surface.

- **`taste-map.tsx`** — editorial, no cards. A legend (dots + names, so colour is never the sole cue), one section per member headed in their person colour with a full-width top rule in that colour, prose at 62ch, and vibe/genre tags outlined in the same hue. The overlap zone opens with a 2px `linear-gradient` running each member's colour into `--overlap` — the two tastes meeting, drawn literally — then the shared vibes and a "Where it pulls" list marked with ember dashes. `personColor(i)` wraps a four-colour curated set.
- **`ranked-list.tsx`** — an `<ol>` of magazine spreads: the poster takes most of the measure on a phone with the Fraunces rank numeral and a tabular-nums score badge in the air beside it, the title running the full measure below; at `sm+` the poster row-spans and the type sets in the second column. ♥/✕ are 44px `aria-pressed` buttons (kept fills sage, removed fills ember), streaming reads "On Netflix" / "Rent on Prime Video", dated "as of 4 Jul 2026" once the catalog row is over 14 days stale.
- **`conversational-view.tsx`** — the narrative as a programme note: the opening paragraph in Fraunces when there is a body to lead into, the rest in Satoshi at 62ch, `**titles**` through `BoldText`.
- **`refine-panel.tsx`** — kept/removed counts plus earlier rounds, a 300-char steering note with a live counter, "Round N of 10", and the four exact CTA labels from the mockup.
- **`app/results/[sessionId]/page.tsx`** — three keyboard-navigable tabs (roving tabindex, arrows, Home/End, wrap) over those views, plus the refinement loop.
- **`app/profile/page.tsx`** — ProfileEditor standalone, the reduce-animations preference, sign out, and a typed delete confirmation that states the anonymisation promise.

**Decisions:**
- **The results page never POSTs match on mount.** Round 1 is already persisted by the flow that navigated here; re-posting would burn one of ten. A session that genuinely has no round gets an explicit CTA instead of an automatic call.
- **A failed refinement keeps the current picks on screen.** The error is an alert beside them, framed by `kind`, with the server's own string as the body so the two can never drift. `thin_results` offers the dealbreakers page rather than a retry (retrying an impossible brief just fails again); `round_limit` closes refinement outright via `RefinePanel`'s new `exhausted` prop.
- **The weighting line is the viewer's own request, restated.** The client only ever knows its own flag, and with both members flagged the engine applies no weighting at all — so any claim about the actual weighting could be false. "At your request, tonight's picks lean toward everyone else." is true by construction, names nobody, and never says "rough day".
- **The kept heart fills sage, not amber.** DESIGN.md gives the amber-filled heart to the rough-day toggle; one glyph, two meanings would be worse than a second colour.
- **The `<html>` attribute is the runtime source of truth for reduced motion**, seeded from storage by `ReducedMotionBoot` in the layout and read through `useSyncExternalStore`. Copying it into React state in an effect trips `react-hooks/set-state-in-effect`, and that rule is right here.

**Gotchas:**
- **This project's vitest/jsdom has no working `localStorage`.** `window.localStorage` is an accessor that returns `undefined`; `sessionStorage` works, and real browsers are fine. `reduced-motion.ts` takes an injectable store as a result — which turned out better anyway: the no-storage and throwing-storage paths are now tested for real rather than mock-patched. The page test defines a working `window.localStorage` with `Object.defineProperty`.
- **The Browser pane's screenshot can lag the DOM.** Twice a screenshot showed a "bug" (posters missing, then the write-up rendering only its first paragraph) that `getComputedStyle`/`getBoundingClientRect` immediately disproved. Measure with JS; treat one screenshot as a hint.
- **Two `.click()` calls in one synchronous browser-console block both read the pre-click props.** React batches within a task, so the first rating was silently dropped — indistinguishable from a state-machine bug until the clicks were separated by an await. A human cannot produce this.
- **Element rects do not catch block-level text overflow.** A long word inside a `<p>` overflows visually while the element's box stays at container width; only `scrollWidth > clientWidth` finds it. This is what surfaced the break-words defect below.

**Checks:** tsc clean; lint clean; **501 passed + 2 skipped (503)**; `npx @opennextjs/cloudflare build` clean. Working tree clean at each commit; every `git add` used explicit paths.

### Phase 7 close-out review (`747c91e`, `5520acc`, `835ecc7`, `00986f2`, `8940ebc`, `d4da59b`, `32ca649`) — 7 rounds

**Round 0 — visual verification** (before the review proper, in the Browser pane through a temporary `/visual-scratch` harness with a realistic six-recommendation response and real TMDB posters; deleted before committing, never staged). Three findings, none observable in jsdom: the ranked list was a *thumbnail* list rather than the poster-dominant spread DESIGN.md asks for (a 132px poster in a 343px column) and was restructured; the list was a `<ul>` though its ranking is real information; and four `text-slate`-on-dark uses measured ~1.3:1 and were effectively invisible, including `Poster`'s own fallback initial from Task 7.1.

**Round 1 — correctness.** Five findings. `parseMatchingResponse` did not dedupe `tmdbId`, so a repeated recommendation would render twice with two identically-named buttons that toggled as one. `TasteMap` built its heading ids from the model's `userId` — two maps in one document would collide, and a `userId` containing a space silently breaks `aria-labelledby`, which is a space-separated id list. Both `TasteMap` and `RankedList` keyed children on model-authored strings ("Thriller" as both a vibe and a genre affinity is ordinary output). The strapline "and"-joined every mood vibe. One dead constant.

**Round 2 — DESIGN.md conformance, anti-patterns walked one by one.** Purple/violet gradients ✗ — the overlap treatment is a 2px person-colour-to-`--overlap` hairline, which is that token's documented role and the treatment Task 7.5 explicitly requires, not a decorative wash; 3-col icon-circle grids ✗; centred-everything ✗; uniform radius ✗ (four distinct: tag/control/panel/pill); emoji ✗ (scanned by codepoint range); generic hero copy ✗; card grids ✗ — neither core surface has a card container, and cards appear only on the refine panel, the error alert and the delete confirm, all sanctioned utility surfaces; Inter/Roboto/system ✗; blobs/dividers ✗. `impeccable`'s absolute bans also clean: no side-stripe borders (the member rule is `border-t`), no gradient text, no glassmorphism, no hero-metric block, no eyebrow-per-section (one "Where it pulls" sub-label, and every real section has a heading). Type scale audited to 12/14/16/20/28/40 only. **One real finding — the "text that overflows its container" ban:** no AI- or user-authored string on these surfaces declared word breaking. Measured in a 343px container, one long token pushed the member heading to 452px, the tension list to 428px and a ranked-list item to 846px. Fixed and re-measured at zero overflow.

**Round 3 — accessibility.** Every pair recomputed against its actual ground: cream/midnight 16.5, warm-white 17.5, ash 6.2, amber 9.0, sage 6.3, ember-on-midnight 4.7, person-a 5.6, person-b 6.1, overlap 5.5, person-c 7.3, person-d 7.3, cream/charcoal 14.5, ash/charcoal 5.4, midnight-on-amber 9.0. **Three failed:** "Only you can see this." at ash/70 = 3.65:1; the refine panel's "N removed" as ember on charcoal = 4.12:1 (the same pair slice 7a caught on the leave button); and the disabled regenerate button as ash on slate = 4.06:1. All fixed. Separately, **both tab panels went h1 → h3** — the refine panel's h2 sits after them in document order and does not repair the skip — so member, overlap and pick titles are h2 now and the failure framing is a real h2. Guarded by a test that walks headings in document order in all three views.

**Round 4 — security and safe rendering.** Every model-authored field traced to its render path: names, summaries, vibes, genre affinities, overlap summary, shared vibes, tension points, explanations and scores all reach the DOM as JSX children; the narrative goes through `BoldText`, which only emits `<strong>`/`<span>`. The one attribute carrying model-adjacent data is the poster `src`, built on a fixed `https://image.tmdb.org` prefix so it cannot change scheme. After round 1 the model's `userId` reaches the DOM nowhere at all. `react/no-danger` clean, no `dangerouslySetInnerHTML` in `src/`. XSS literal-render tests cover all three views plus each component. **One finding:** `ERROR_FRAMING` was an object literal indexed by the `kind` the server sends, so a kind of `"constructor"` resolved to an inherited property, the `??` fallback never fired, and the failure heading rendered empty. It is a `Map` now.

**Round 5 — fresh re-read.** Three findings: the profile page kept showing "Saved" after further edits; `ConversationalView` split on `"\n"` only, leaving a stray `\r` inside each paragraph of a CRLF response; and `keptTmdbIds` was uncapped while the match route rejects lists over 50, which would have dead-ended refinement on an unusually long response.

**Round 6.** One misplaced comment. **Round 7 — converged, nothing found.**

**Visual verification — what was and was not checked.** `next dev` has no Cloudflare bindings, so a real signed-in session remains impossible (Phase 8.2). Both surfaces were exercised through the temporary `/visual-scratch` harness (fake `AuthContext` + `window.fetch` stubbed at the network boundary) with a deliberately realistic response: six recommendations, real TMDB poster paths verified 200 by curl, one null-poster title to exercise the fallback, one stale `lastRefreshedAt`, and believable multi-paragraph taste-map prose. **Verified:** all three tabs at 375px and 1280px; `document.documentElement.scrollWidth` equal to the viewport at both widths and on every tab; zero console errors across the traversal; the refinement round trip end to end — ratings set, `PhasedLoading` shown, `{keptTmdbIds:[27205],removedTmdbIds:[496243],steeringFeedback:""}` posted, "Round 2 of 10" and "+ 1 from earlier rounds" rendered after; real `ArrowRight` keyboard traversal moving both selection and focus and swapping the panel; the amber 2px/2px-offset `:focus-visible` ring measured as `rgb(232,168,73)`; every interactive element ≥44px except the pre-existing footer "Privacy" link; reduced motion via `data-reduced-motion="true"` computing `animation-name: none` / `opacity: 1` on every panel; the profile page's pre-filled editor, delete confirmation, and the reduce-animations toggle writing `localStorage` and surviving a full navigation to another route. Long-token overflow was measured against a 343px probe container because the pane's viewport got stuck at 863px mid-session. **Not verified:** anything against real D1 or a real Anthropic call — no session was created, no match was run, no profile was saved, no account was deleted against the database. Phase 8.2 must run all of those for real.

## Phase 7 client-side bug fixes (post-review hunt)

Four confirmed client-side bugs from a follow-up hunt, each fixed under strict TDD (one commit per bug).

- **TagPicker folded a wrong-cased preset into a decoupled duplicate.** `addCustomTag` deduped case-insensitively against `selected` but the "is this a preset" split (`customTags = selected.filter((t) => !PRESETS.includes(t))`) was case-sensitive, and the entry was pushed verbatim. Typing `horror` added a custom `"horror"` chip while the `"Horror"` preset stayed unselected; tapping it then produced `["horror","Horror"]` — two near-duplicate tags into the prompt, two decoupled toggles. Fix: a preset-matching custom entry (any casing) is added in the preset's canonical casing, so it toggles the preset chip. Genuinely-custom entries keep their casing. Honors the header comment's "case-insensitive dedupe" promise.
- **Groups page: `busy` semaphore vs per-button `disabled` mismatch.** Every mutation guard early-returns on a truthy `busy` (single-valued: `"create" | "join" | "leave-{id}" | null`), but each button disabled only its own specific value. With a leave in flight (`busy = "leave-g1"`), Create/Join stayed enabled; a click hit the guard, saw `busy` truthy, and returned silently — no request, no loading label, no feedback. Fix: each mutation control now disables on `busy !== null`, matching its guard, while keeping its own per-action label (`Creating…`/`Joining…`) and the leave-confirm UX. Only the `disabled` expressions changed; all controls already carry `disabled:opacity-50` and 44px targets.
- **Results page asserted "doesn't exist / isn't yours" on any load failure.** `session-flow.getJson` collapsed non-OK HTTP, a network throw, and a parse failure into a uniform `null`, so a transient 500 or a dropped connection rendered the same nonexistence copy with only a dead-end "Back to tonight" link. `fetchSessionResults` now returns a discriminated `SessionLoad` — `"missing"` only for the member-scoped 404 (kept indistinguishable between "unknown" and "not a member", so existence never leaks), `"error"` for transient failures. The page keeps the original copy for `"missing"` and shows a distinct "We couldn't reach tonight's picks / connection blip, not a missing session" screen with a **Try again** button (re-runs the load via a `reloadNonce` effect dep) for `"error"`. Amber hierarchy honored: one fill CTA + a text-only "Back to tonight" link.
- **Quick match dropped the private rough-day toggle when the group fetch failed.** On `fetchGroup` failure the banner says "the match is still for the whole group" and the URL's `groupId` is still sent, so the session genuinely runs as a group — but `others = (group?.members ?? []).filter(...)` became `[]`, and the toggle was gated on `others.length > 0`, so it (and the who's-watching line) vanished. The caller's private rough-day flag was silently withheld. Fix: render the toggle when `others.length > 0 || (groupId !== null && groupFailed)`, framing the beneficiary generically ("The rest of the group") when names are unavailable. The flag stays the caller's own (`memberFlags` still `{}`); no other member's flag is shown or sent, so the private-toggle invariant holds.

**Gates (all four commits):** `npx tsc --noEmit` clean; `npm run lint` clean; `npm test` 519 passed + 2 skipped, pristine. One commit per bug, explicit `git add` paths.

---

## Phase 8 — Verification & bug hunt (2026-07-19)

**8.1 gates:** `npx tsc --noEmit`, `npm run lint`, `npm test` (519 passed + 2 skipped, pristine), `npx @opennextjs/cloudflare build` — all clean.

**8.2 partial (real Workers runtime boot).** No TMDB/Anthropic/Google credentials in this environment, so the full end-to-end (real seed, OAuth, real match) is blocked and captured in `docs/deploy.md`. What WAS verified — and could not be at any earlier phase, since `next dev` has no CF bindings: applied the schema to local D1, built with OpenNext, and booted `npx wrangler dev` (the real Workers runtime). `/` and `/privacy` served HTTP 200, `/api/auth/me` correctly returned 401 (auth ran, no session), `/api/titles/search` and `POST /api/groups` correctly 401'd unauthenticated, and a direct `SELECT COUNT(*) FROM titles` against the local D1 binding returned 0 (empty catalog, as expected with no seed). A Browser-pane screenshot of `/` confirmed the DESIGN.md landing renders in the real runtime: Fraunces italic display, the person-a/person-b/overlap taste-map vignette, amber accents on midnight. D1 provisioning done: `movie-night-db` created in ENAM (`46d47bab-95d7-4bfa-9923-e51b72fc15f1`), schema applied to remote (13 tables), `wrangler.jsonc` updated off the zero placeholder.

**8.5 bug hunt — 4 parallel hunters, 10 confirmed defects fixed TDD.** Dispatched `bug-hunter-holistic`, `bug-hunter-multipass`, `bug-hunter-differential` (server scope, Opus/Fable), and `bug-hunter-exploratory` (client scope, Sonnet). Every finding was independently verified against the code before fixing; the critical one was triple-confirmed. Each fix is its own commit, failing-test-first.

Server (my fixes):
- **[critical] D1 100-bound-parameter limit** (`4df5066`). Two profiles × (50 comfort + 50 watchlist) union up to 200 ids into one `IN (...)` in `getTitlesMap` and `selectCandidates`; D1 caps at 100, so the core match path 500'd for the fullest-profile couples. Triple-confirmed (holistic + differential + multipass); differential empirically verified the fake↔real divergence (node:sqlite allows 999). Fix: `chunk()` + `D1_IN_CHUNK_SIZE=90` in `db.ts`, one query per chunk; **made `src/test/fake-d1.ts` throw at 100 params** so the class is provable — the two new 150-id tests fail against the old code with `D1_ERROR`.
- **[significant] Refresh-token path unreachable** (`e6ddd6d`). Session cookie `Max-Age=900` == JWT 15m, so a real browser past that window sends only `mn-refresh`; `authenticateRequest` bailed at `if (!sessionCookie) return null` before the refresh branch, making the 90-day token dead. The existing refresh tests masked it by sending an expired-session + refresh pair no browser emits. Fix: fall through to refresh when the session cookie is absent but a refresh cookie is present; added the browser-realistic test.
- **[significant] Solo detection server vs client** (`1b4f02b`). Server derived `solo` from `group_name === "__solo__"`; client and CLAUDE.md use member count. A one-member regular group (partner not yet joined — the default new-user path) got group-shaped prompts (asking the model for overlap/tension among one person) with solo UI. Fix: derive `solo` from a `COUNT(session_members)` subquery in `getSessionForMember`.
- **[significant/privacy] Rough-day weighting prose leak** (`18c5908`). The single-favored note told the model picks "should lean toward Ben's preferences" while the tone note asks it to name members; in a two-person group the favored member is by definition the non-toggler, so "picks lean toward Ben" reveals to Ben that his partner set rough-day for him — exposing the generosity the feature hides. Fix: keep the favored name in the prompt (needed to apply the lean) but mark it PRIVATE and forbid surfacing it in any output field.
- **[minor] Null JSON body → 500** (`2294d88`). `request.json()` returns `null` for body `null` (valid JSON), escaping the parse try/catch; the validator (called outside it) dereferenced null and 500'd. Fix: reject non-object bodies with 400 across the match, session-create, and profile-PUT routes.
- **[minor] Cron miscount/resubmit** (`9f8ab1c`). `refreshed++` counted queued not committed; a throwing flush left `pending` intact so the next chunk boundary re-submitted a growing batch; the final flush was unwrapped. Fix: clear `pending` before awaiting, count only on commit, count a failed chunk as errors, swallow the throw.

Client (delegated, all TDD, verified real first):
- **TagPicker preset dedupe was case-sensitive** (`6768de1`) — typing `horror` created a custom chip decoupled from the `Horror` preset, sending near-duplicate tags to the prompt. Fix: fold a case-insensitive preset match into the preset's canonical casing.
- **`busy` semaphore vs per-button `disabled` mismatch** (`f25554e`) — an in-flight leave left Create/Join visibly enabled but silently no-op (guard returns on truthy `busy`). Fix: disable every mutation control when `busy !== null`, keeping per-action labels.
- **Session-load failure always claimed nonexistence** (`e66b195`) — `getJson` collapsed 404 / network / 5xx into one null, so a transient blip rendered "this session doesn't exist" with no retry. Fix: discriminated `SessionLoad` — `missing` (the member-scoped 404, existence still indistinguishable) keeps the copy; `error` shows a Try-again affordance.
- **Quick match dropped the private rough-day toggle on group-fetch failure** (`477b2b1`) — `others` became `[]` so the toggle vanished though `groupId` was still sent as a group match. Fix: keep the toggle for a group match even when member details fail to load; flag stays the caller's own.

**Docs (8.5/8.6):** implementation-pitfalls PLAT-1 (D1 param limit + chunk pattern, new "Cloudflare Workers & D1" section) and testing-pitfalls §7 (fake must enforce real limits; fixtures must reproduce states a real client emits) — `7391ab1`. `docs/deploy.md` deploy runbook — `f12e9a4`. CLAUDE.md/AGENTS.md project-layout corrected to the shipped routes.

**Still blocked on credentials (for whoever deploys):** 8.3 live evals (`ANTHROPIC_API_KEY`), 8.4 adversarial injection launch gate (real matching endpoint), 8.2 full OAuth+seed preview. All in `docs/deploy.md`. The `STALE_TITLES_LIMIT=200` Free-vs-Paid decision and the accepted rate-limit TOCTOU races carry forward unchanged.

---

## Session close — handoff + WCAG 2.2 AA target (2026-07-19)

**Handoff doc:** `dev/handoff-2026-07-19.md` — headline state, glossary, priority queue, operational guardrails, and a paste-ready continuation prompt for a fresh session.

**Sam set WCAG 2.2 Level AA as the conformance target.** This resolved the Phase 7 close-out's open question ("promote `slate` borders to `ash`, or accept explicitly") in favor of *must fix* — 1.4.11 is a AA criterion, so "accept" was no longer available. New authoritative doc: **`docs/accessibility.md`** (per-criterion audit + remediation queue). The plan's discovery entry was struck through and redirected there; the target itself was routed into `CLAUDE.md`/`AGENTS.md` so it loads every session.

Measured rather than inherited (WCAG relative-luminance formula, validated against reference pairs — `#fff`/`#000` → 21.00:1, `#777`/`#fff` → 4.48:1):

- **`slate` borders fail 1.4.11** — 1.53:1 on midnight, 1.34:1 on charcoal, vs 3:1. Worse than the ~1.5 estimate carried in the plan. 45 occurrences, 21 files.
- **`ember` on `charcoal` is 4.12:1** — under the 4.5:1 text floor. Only ever used on midnight (4.70:1) today; that was an unwritten invariant living in one reviewer's head, now recorded in DESIGN.md and CLAUDE.md.
- **DESIGN.md's own contrast figures were wrong** — cream stated 13.2:1 (actually 16.52:1), amber stated 7.1:1 (actually 9.04:1). Understated, so nothing shipped badly, but a design system with wrong numbers eventually justifies a bad decision. Corrected, with the method and a recompute-don't-remember note.
- Two further AA gaps found while auditing: **2.4.2** (six client-component pages all inherit the generic `<title>Movie Night</title>`; the fix needs a server `layout.tsx` per segment since a client component can't export `metadata`) and **2.4.1** (no skip link; note `<main>` lives per-page, not in the root layout).
- Verified *passing* so they aren't re-litigated: 2.4.11 Focus Not Obscured (no `sticky`/`fixed` anywhere), 2.5.8 Target Size (44px mandated vs 24px required), 3.3.8 Accessible Authentication (OAuth, no cognitive-function test). 2.5.7 and 3.2.6 are N/A.
- Recorded as **not** verified rather than assumed passing: no screen-reader pass has ever been run, 400% zoom (1.4.10) untested, 3.3.7 unaudited.

**Also corrected a live contradiction:** DESIGN.md's rough-day section still gave `"tonight's picks lean toward [name]'s preferences"` as a safe, anonymous phrasing — the exact leak fixed in code this session (bug #4, commit `18c5908`). In a group of two the favored member is by definition the non-toggler, so naming them tells the recipient. The doc was actively contradicting shipped behavior and would eventually have re-introduced the bug; replaced with the invariant the prompt now enforces.

---

## WCAG 2.2 AA remediation — the three open gaps closed (2026-07-27)

Branch `claude/movie-night-a11y-fixes-fb9122`, off `283b025` (the PR #4 merge). All three items
in `docs/accessibility.md`'s queue are fixed, each TDD, each its own commit, gates green and
pristine at every commit. **563 tests passing, up from 519.**

**1.4.11 control boundaries** (`2f67522`). Resting borders on interactive controls moved
`slate` → `ash`; `slate` kept for dividers, panel edges, hover washes, and disabled controls
(1.4.11 explicitly exempts inactive components). `hover:border-ash` was a no-op once resting
was ash, so those moved to `cream`.

Two things the audit's `border-slate` grep could not have found:
- **`ToggleRow`'s switch track**, a `bg-` utility, not a border. Knob position is the only
  visual carrier of on/off and the off state was slate-on-charcoal (1.34:1) with a midnight
  knob on that track (1.53:1). Now an inset ash ring (5.44:1) + ash knob (4.06:1).
- **`privacy/page.tsx`'s `marker:text-slate`** bullets — surfaced by the allowlist test, judged
  non-governed (list semantics carry the meaning) and allowlisted with that reason.

**2.4.2 page titles** (`5b69073`, `0dd9b5f`). Server `layout.tsx` per client-component segment.
The audit listed six; `groups/join/[code]` was a **seventh** and would have inherited "Groups".
Then a Next.js subtlety worth remembering: **a title template applies only to a segment's
children, and a plain-string title passes none further down** — `groups` setting
`title: "Groups"` left its grandchild with no template, so `/groups/join/[code]` served
"Join a group" with no suffix. Verified against served HTML, not just the metadata objects.

**2.4.1 skip link** (`e79d52d`, `602cede`). `SkipLink` first in `<body>`, `id="main"` on all
**20** `<main>` branches (not 9 — pages return separate branches for loading/error/empty/content).

### The browser pass earned its keep

Three defects survived a green 561-test suite and were caught only in a real browser:

1. **The skip link moved nothing.** A bare `<main id="main">` is not focusable, so activating
   it scrolled while `activeElement` stayed `<body>` — the next Tab went back to the banner the
   user had just asked to skip. Needed `tabIndex={-1}` on all 20.
2. **The focused skip link had no padding.** `not-sr-only` resets `padding` to 0, so the
   unprefixed `px-md` lost the cascade; measured 0 on all sides. All its layout utilities are
   now focus-prefixed.
3. The switch-track gap above, invisible to a border-oriented grep.

### Measurement gotchas (routed into docs/accessibility.md)

- **Composite alpha before comparing.** `--amber-glow` is `#e8a84920`; an amber track against a
  raw translucent panel measured "1.00:1". Walk the tree and composite to a solid first.
- **`:focus` does not match when the browser window lacks OS focus**, even though
  `activeElement` is set — a programmatic `.focus()` in a background pane looks exactly like
  broken CSS. Check `document.hasFocus()` or drive it with a real Tab.
- **jsdom has no layout, no cascade, and no fragment-navigation focus.** This is the third
  session in a row where that produced a false green; it is now stated plainly in the doc.

### Guards left behind

`src/test/contrast.ts` computes WCAG relative luminance with the palette **read live from
`globals.css`**, so assertions track the real tokens instead of a copy — validated against
`#fff`/`#000` → 21.00:1 and `#777`/`#fff` → 4.48:1, and it reproduces every figure in
`docs/accessibility.md`. `control-contrast.test.tsx` renders each primitive and then pins every
remaining `-slate` use to a documented allowlist, so a new slate boundary fails loudly rather
than passing silently.

### Verification performed

`next dev` at 375px and 1280px. These changes are presentation and metadata only, so CF bindings
were not needed; the credential-blocked work (real seed, live evals, injection gate, deploy) is
unchanged and still listed in `docs/deploy.md`. **Not done: still no screen-reader pass, and
400% zoom (1.4.10) remains untested** — both were already recorded as unverified and still are.

### Follow-up worth doing separately

The secondary-button class string is duplicated verbatim in five files. Left alone deliberately
to keep this change to one concern, but it wants extracting.

---

## Outlined control classes extracted to one definition (2026-07-27)

Branch `claude/secondary-button-extract`, stacked on the a11y branch (the strings contain
`border-ash`, which only exists after `2f67522`). Commit `a587a9d`. **569 tests passing.**

Follow-up to the 1.4.11 work, where the same edit had to be applied at five copy-pasted
call sites. Extracted to `src/components/control-classes.ts`.

**The design call that mattered:** two levels, not one. The first cut bundled `rounded-control`
into the shared constant — and the new anti-duplication guard immediately failed on `chip.tsx`
and `group-picker.tsx`, which use `rounded-pill` and `rounded-panel` and had therefore
re-spelled `border-ash … hover:border-cream` by hand. **Bundling shape (a per-control design
choice) with the boundary (a conformance requirement) is what created the duplication in the
first place.** Split into `outlinedBoundaryClasses` (border + hover, no radius) and
`outlinedControlClasses` (adds radius/border/label color). Real count was eight sites, not five.

**Class strings, not a `<Button>` component.** Call sites are a mix of `<button>` and `<Link>`
(`tonight/page.tsx:90` is a Link), and several append their own modifiers. A component would
need polymorphism plus a class-merge dependency to say the same thing — YAGNI.

**Tailwind ordering trap, recorded in the module's doc comment:** conflicting utilities resolve
by *stylesheet* order, not class-attribute order, so `${compactOutlinedButtonClasses} px-lg` is
undefined behavior. The groups submit button composes from `outlinedControlClasses` and supplies
its own padding instead. This was caught while writing it, not after.

**Verified as a refactor, not a redesign.** Compared the resolved class *set* at every call site
against `git HEAD`: identical everywhere, with one deliberate exception — tag-picker's Add button
gains `transition-colors duration-100`, which the secondary button beside it in the same row
already had. All nine routes still render 200 with no `undefined` in any class attribute.

**Noted, not done:** the primary (amber fill) button is duplicated across **twelve** sites — more
than the secondary was. Left alone to keep this commit to one concern; it wants the same treatment.

---

## Primary button classes extracted to one definition (2026-08-01)

Branch `claude/primary-button-extract`, commit `dff9ca5`. **575 tests passing** (569 + 6 new).

The follow-up the previous entry named. The amber-fill CTA was spelled out verbatim at
**twelve** call sites across nine files — `page.tsx`, `quick` (x2), `groups`, `groups/join/[code]`,
`results`, `profile`, `tonight`, `ritual` (x3), `refine-panel`. The grep found exactly the twelve
the handoff predicted, which is the first time a duplication count has been right on the first try.

**Same two-level split as the outlined treatment, for the same reason.** `primaryFillClasses` is
`bg-amber text-midnight hover:bg-warm-white` — the fill, the label colour its 9.04:1 contrast is
measured against, and the hover. Changing any one of the three without the others is the failure
mode, so they are one indivisible string. It carries no radius, size, or display, because two of
the twelve sites disagree on exactly those: the landing CTA is `inline-flex` with no
`justify-center`, and the groups form button is 44px with `px-lg` to sit beside a 44px input.
Both compose from `primaryControlClasses` (fill + radius + transition). The other ten use
`primaryButtonClasses`, the 48px flex button that counterweights `secondaryButtonClasses`.

**Four different disabled treatments are in play, and they stayed at their call sites.** This is
the one finding worth Sam's attention:

| Site | Disabled treatment |
|------|--------------------|
| `groups:226`, `groups/join/[code]:11` | `disabled:opacity-50` |
| `ritual:337` | `disabled:opacity-60` |
| `profile:27` | `disabled:bg-slate disabled:text-ash` |
| `refine-panel:111` | `disabled:border-slate disabled:bg-transparent disabled:text-ash` |
| the other six | none at all |

`opacity-50` vs `opacity-60` in particular reads as a typo rather than a decision. Normalising
them is a design call, not a refactor, so nothing was touched — but the primary CTA now looks
disabled four different ways depending on which screen you are on. DESIGN.md does not specify a
disabled treatment, which is probably the root cause.

**Appending `disabled:` variants is safe; appending base utilities is not.** Tailwind generates
`.disabled\:bg-slate:disabled`, whose specificity beats `.bg-amber` regardless of stylesheet
order, so `${primaryButtonClasses} disabled:bg-slate` is well defined. `${primaryButtonClasses}
px-lg` would not be — hence the groups button composing from the control level instead. This is
the same trap recorded on `compactOutlinedButtonClasses`; the module's doc comments now say it
in both places.

**Verified as a refactor, not a redesign.** Reconstructed the composed string at each of the
twelve sites and compared the resolved class *set* against `git HEAD`: identical at all twelve,
with no exceptions this time. The `-slate` allowlist in `control-contrast.test.tsx` is unchanged,
which independently confirms `profile` and `refine-panel` kept their disabled boundaries.

**Guard.** `control-classes.test.ts` gains two anti-duplication cases (the `bg-amber px-xl`
string, and the `bg-amber … hover:bg-warm-white` pair that catches a near-copy at a different
size), plus four assertions pinning the split. The four filter blocks across the outlined and
primary guards now share one `callSitesSpelling(pattern)` helper rather than being copy-pasted
a third and fourth time.

---

## Person-color contrast sweep — the taste-map colors closed out (2026-08-01)

Branch `claude/a11y-verification`. **607 tests passing** (was 569).

Closes the "spot-measured, not swept" item in `docs/accessibility.md` §Not yet verified. Test
first: `src/components/person-color-contrast.test.tsx` enumerates every real (foreground,
composited background) pair for `person-a`…`person-d` and `overlap`, each asserted at the
threshold its role carries — 4.5:1 for the 12px tag labels, 20px member headings and 16px
landing copy, 3:1 for the legend swatches and section rules.

**Everything passes.** All five land on exactly one opaque backdrop, `midnight`, because every
surface that uses them renders in a bare `<main>` with no panel between it and `body`: 5.59 /
6.10 / 7.34 / 7.27 / 5.54. The one composited pair is the selected dealbreaker chip, whose
`#ce7b8c20` fill flattens to `#271f27` — label 5.21:1, border 6.10:1 against the page.

**`composite()` added to `src/test/contrast.ts`**, since the compositing trap from the
2026-07-27 pass had no code behind it. Source-over flattening of `#rrggbbaa` over an opaque
backdrop, with a test that reproduces the trap itself (amber against raw `amber-glow` measures
<1.05:1; against the flattened panel, >3:1).

**The sweep is only a sweep if the enumeration is complete**, so the test pins the files allowed
to paint a person color to an allowlist (the slate-allowlist pattern from `control-contrast`),
counting Tailwind utilities, `var(--token)` reads *and* raw hex — the chip fill is written
`bg-[#ce7b8c20]`. A second guard asserts nothing outside `taste-map.tsx` imports `personColor` /
`PERSON_COLORS`, which would otherwise paint these hues on an unmeasured surface without moving
any count.

**Two near-misses found, both pinned as constraints rather than fixed** (nothing violates them
today): the rose chip on `charcoal` would be 4.45:1, and `overlap` on an `amber-glow` wash is
4.49:1. Both are in DESIGN.md §Accessibility beside the `ember`/`slate` rules.

**The amber-wash one was checked in a browser, not argued.** The landing hero paints an
`amber-glow` ellipse anchored at the top edge; whether it reaches the person-colored vignette is
a layout question jsdom cannot answer. Measured the real gradient box and span rects at 375px and
1280px: the ellipse fades out at y≈263 / y≈235 while the colored spans start at y≈434 / y≈432, so
the alpha under them is zero at both widths.

## 3.3.7 Redundant Entry audited in code (2026-08-01)

Branch `claude/a11y-verification`. **609 tests passing.**

The last un-audited "believed to pass" item. It does pass, and for the assumed reason: the ritual
loads the saved profile into step 0 (`ritual/page.tsx:75`, `:91`, `:251`) with tmdb ids resolved
back into named title chips (`session-flow.ts:65-90`), writes it back on Continue (`:132`), and
asks the other members for nothing at all (`:269`). Choices carry across steps rather than being
re-asked: the group travels in the URL from `/tonight`, and an invite code survives the OAuth
round trip (`groups/join/[code]/page.tsx:113`).

**The failure paths were the part actually worth checking**, and they hold: the match-error screen
keeps the mood you entered rather than resetting the step, and the results page clears the steering
box only on a successful round (`results/[sessionId]/page.tsx:130-137`). Both are now regression
guards in `ritual/page.test.tsx` — stepping back and forward, and returning from a failed match —
because they are behaviors nothing else would notice losing. `advanceToMood` moved to module scope
to be shared rather than copied.

**Honest boundary, recorded in the doc:** in-progress mood answers are React state only, so a
reload mid-ritual starts the mood step blank. Read as a restarted process rather than a redundant
step within one — but that is a judgment about where a process begins, not a measurement.

## 1.4.10 Reflow — partial verification recorded (2026-08-01)

Browser pass at 320 CSS px (the 400%-zoom equivalent), report in
`dev/reports/2026-08-01-reflow-400pct.md`. Signed-out surfaces pass with zero overflowing
elements, measured by a full-DOM `getBoundingClientRect()` sweep rather than by eye.

**Recorded as half done, not closed.** `next dev` has no Cloudflare bindings, so `/api/auth/me`
500s and all six auth-gated routes take their signed-out redirect before rendering anything. The
chip grid, results tablist and taste map — the densest layouts in the app, and the ones most
likely to overflow at 320px — were never on screen. Finishing it needs a signed-in session under
`npm run preview` or the deployed app, which is the same blocker the screen-reader pass has;
the doc now says so in one place.

## CLAUDE.md / AGENTS.md audited against the codebase (2026-08-01)

Line-by-line audit of every factual claim in the agent-guidance files, each one checked against the
tree rather than against memory. The seeded-from-another-project boilerplate was already largely
gone; what remained were claims that had drifted as the stack moved.

**Two claims were actively wrong in a way that could mislead.** The Tech Stack table listed
Cloudflare Workers KV — there is no `kv_namespaces` block in `wrangler.jsonc` and no `KVNamespace`
reference anywhere in `src/`, so the row invited a binding that does not exist. And Deploy claimed
"GitHub Actions → OpenNext build → wrangler deploy"; `.github/workflows/` contains only `ci.yml`,
which has no deploy job. Deployment is the manual `npm run deploy` documented in `docs/deploy.md`.

**The rest was drift.** Framework/language versions lagged two majors (`next ^16.2.10`,
`typescript ^6.0.3`); `npm run lint` is `eslint .` under a flat config, not `next lint`; the env
binding list named three of seven `CloudflareEnv` members, omitting `DB`, `ANTHROPIC_API_KEY`,
`TMDB_API_TOKEN` and `MONTHLY_MATCH_LIMIT`; the data model listed 11 of the migration's 13 tables,
missing `sessions` and `rate_limit_log`; the test glob omitted `.tsx` and `scripts/`; and the cron
paragraph described only half of what `runWeeklyRefresh` does, with no schedule attached to
"runs weekly" (it is `0 9 * * 1`, top-200-by-popularity, batches of 25).

The two limits on matching now say where they live — both are enforced in the match route, not in
`matching.ts`, which is where you would look first and not find them.

`AGENTS.md` was regenerated from the corrected `CLAUDE.md` through the seven known
framework-phrasing substitutions, so the sibling-sync invariant is mechanical rather than manual.

Docs-only: CI's `paths-ignore` covers `**/*.md`, so no jobs run for this change. That fact is now
written into the CI paragraph, since "no checks" on a docs PR reads as a failure otherwise.

## First performance audit — pre-deployment baseline (2026-08-01)

Full report in `dev/reports/2026-08-01-performance-audit.md`. No application code changed;
`tsc --noEmit`, `eslint .` and `vitest run` (59 files, 615 passed, 2 skipped) all clean.

**The point of the audit, in one line:** at this app's data scale SQL execution time is
irrelevant and the number of *sequential D1 round trips* is everything. The heaviest query in the
codebase runs in 0.095 ms against a 1,000-title catalog; the most expensive path issues up to 20
of them one after another. Nothing in `src/lib` or `src/app/api` ever runs two D1 reads
concurrently — `db.batch` is used correctly for writes and never for reads, and there is no
`Promise.all` in any handler. That costs nothing on localhost and will be the largest source of
production latency once real network round trips replace in-process calls.

**What could not be measured, and why it matters.** Nothing is deployed, so every number is
localhost. No Anthropic or TMDB credentials, so the match path's 1–4 model calls and the cron's 200
TMDB fetches are counted, not timed — and the Anthropic call dominates the match path's latency
profile. Worker startup time only comes from a real `wrangler deploy`; local first-request latency
is miniflare bootstrap and is not a valid proxy. FCP/LCP were discarded: a concurrent agent held
the browser foreground, so the tab was backgrounded and Chrome deferred rendering (first-paint
3,084 ms against DCL 88.7 ms). Resource Timing, render-blocking classification and font-load status
are visibility-independent and were kept. All of this is listed explicitly in the report's §1.4
rather than buried.

**Seed data is synthetic.** `npm run seed:local` needs a TMDB token, so a 1,000-title catalog was
generated to match what `DEFAULT_PAGES = 50` produces, plus full 50+50 profiles, 41 sessions and 49
recommendations with realistic ~5 KB `ai_response` blobs. A separate 20,000-title / 50,049-
recommendation probe answered "which of these degrades". An earlier version of that probe attached
all 50k recommendations to one session and produced two alarming numbers that were artifacts of an
impossible distribution (`MAX_ROUNDS_PER_SESSION = 10`); the report records the false alarm so a
future audit does not re-derive it.

**Findings that were not on anyone's list.** Content-hashed `/_next/static/*` assets are served
`Cache-Control: public, max-age=0, must-revalidate`, so every repeat visit revalidates ~14
immutable files — the fix is a three-line `public/_headers`, but it is asserted against
`wrangler dev` and must be re-checked against the first real deploy. `Satoshi-VariableItalic.woff2`
(43,844 B, 18.6% of the font payload) is preloaded on every page for exactly one italic `<dd>` in
`mood-screen.tsx:141`. There is no `preconnect` to `image.tmdb.org` even though the results page
is entirely third-party posters, and pick #1's poster — the results page's LCP element — is
`loading="lazy"`.

**Index review found one gap and no surprises.** `countMatchesThisMonth`
(`movie-sessions.ts:141`) is the only unindexed predicate on a hot path: `SCAN recommendations`,
executed on every match request, on a table that only grows. Measured 0.004 ms at 49 rows and
38.0 ms at 50,049; a `created_at` index takes it to 0.180 ms, verified by re-planning and
re-timing. Proposed, not written — no migration in this change. `idx_movie_sessions_group` serves
no read in Phase 1 (it backs the `groups` CASCADE that bug B14's fix would start using), and the
implicit PK/UNIQUE indexes carry more load than the explicit ones, correctly.

**Live confirmation of B7.** While setting up the match-path measurement, `MONTHLY_MATCH_LIMIT=0`
was written to `.dev.vars` on the assumption it disables matching. `wrangler dev` does not
hot-reload `.dev.vars`, so one request went the whole way to `api.anthropic.com` and came back
`401 invalid x-api-key` — no tokens, no cost, and the "key" was the literal string
`not-set-do-not-call`. The kill switch is unarmed exactly as B7 says. A restart with
`MONTHLY_MATCH_LIMIT=1` produced the intended `429 monthly_cap` in 3.7 ms with no external call.
Secondary observation: an Anthropic 401 is outside `MATCHING_ERROR_HTTP`'s taxonomy, so a revoked
key surfaces as a generic 500 with no distinct signal.

**Bundle numbers, recorded as the baseline to diff against.** Worker upload 5231.68 KiB raw /
1122.74 KiB gzip — 11% of the Paid 10 MiB limit, so size is not a concern; ~92% of it is Next.js
and React, and the project's own source compiles to roughly 30 KB. Client shared JS 623,862 B raw /
184,840 B gzip, dropping to 511,268 / 145,213 for modern browsers once the `noModule` polyfill is
excluded. One render-blocking resource, a 7,140 B gzip stylesheet. The heaviest route
(`/ritual`, 13,026 B gzip of route-specific JS) is 8 KB above the lightest — there is no
code-splitting problem, and no route is disproportionate. Next 16 + Turbopack no longer prints the
per-route size table, so these were recovered by parsing the prerendered HTML, which is what a
browser actually fetches.

Ranked recommendations are in the report's §7, split into fix-before-launch, worth-doing, and
matters-only-at-scale, with the items already owned by the Phase 1 remediation plan (D7, D2, D3,
B6/D6, B7, B12) referenced rather than re-specified.

Docs-only: CI's `paths-ignore` covers `**/*.md`, so no jobs run for this change.

## Authenticated 1.4.10 verification, unblocked by a local session (2026-08-01)

The 1.4.10 gap was an environment problem, not a layout problem, and the fix was to stop
needing OAuth. `authenticateRequest()` only wants a JWT signed with the Worker's own
`JWT_SECRET`, or a `sessions` row whose `token_hash` is the SHA-256 of the `mn-refresh`
cookie — both manufacturable locally. A `.dev.vars` with a made-up secret, `npm run migrate:local`,
fixture rows inserted straight into local D1, and a JWT minted by importing the project's own
`createJWT` (so the claims cannot drift from what verifies them) puts a real signed-in session
in front of `wrangler dev`. `/api/auth/me` returning the seeded user was the gate before any
measurement was taken. Written up as a runbook in
`dev/reports/2026-08-01-authenticated-a11y-verification.md`, because it also unblocks the
screen-reader pass — that one still needs a human with VoiceOver, but no longer needs a deploy.

**Every authenticated route reflows cleanly at 320px.** `/profile`, `/groups`, `/tonight`,
`/quick`, all three `/ritual` steps, all three `/results` tabs, and the signed-in branch of
`/groups/join/[code]`: `scrollWidth === clientWidth === 320`, zero overflowing elements, zero
horizontally-scrollable subregions. The three surfaces that were the reason to care are fine —
the 30-chip grid wraps with 27px to spare and does not grow when selection adds `font-medium`,
the results tablist fits one row, and the taste map has no SVG or canvas at all, so 1.4.10's
2-D exception never applies anywhere in the app.

**Two real content losses, left unfixed and documented as open.** No horizontal scrolling, so
they are not the failure anyone was looking for — but `truncate` clips text with no scrollbar
and no `title`, which a `scrollWidth` check walks straight past. Catching them needed a separate
sweep for `text-overflow: ellipsis` with `scrollWidth > clientWidth`. The `/groups` invite link
loses 79px, about a quarter of the URL, and the comment above `copyInvite` justifies the
clipboard-failure path on the grounds that the link is rendered in full — which stops being true
below roughly 400px, exactly when a user is most likely to be on a phone. `/tonight`'s member
list loses 43px and matters less.

Three traps worth remembering. Seeded `titles.streaming` must be `StreamingInfo`
(`flatrate: string[]`), not TMDB's raw `[{provider_name}]`, or the picks tab renders
`On [object Object]`. Sibling agents in other worktrees share the port range, the scratchpad and
the Browser pane — an unnamespaced log and the default 8787 got clobbered mid-run, and a sibling's
tab stole the viewport size, so ports and log names need namespacing and `tabId` needs passing
explicitly. And chip screenshots were captured with `playwright-core` installed into a scratch
directory against the already-cached Chromium, so nothing was added to the project's dependencies.

## 2026-08-01 — Phase 1 bug-hunt remediation plan (docs only, no code)

Turned the consolidated bug hunt (B1-B15, D1-D7), two independent Opus sanity reviews, the
performance audit and the authenticated-a11y verification into one subagent-proof implementation
plan plus a durable decision record. **35 tasks across a prep group and seven execution groups**,
merge order `PREP → G1 → G4 → G7 → G6 → G2 → G3 → G5`. No source files were changed.

**Platform facts checked against the live Cloudflare docs and the installed SDK, not memory**, and
they overturned one decision outright. The 1,000-subrequest limit was removed on 2026-02-11: Paid
now defaults to 10,000, and the Free plan's 50 applies to *external* subrequests only, with a
separate 1,000-call budget that D1 draws on. Every argument for dropping `STALE_TITLES_LIMIT` to 40
rested on the obsolete numbers, and the real Free-plan blocker is 10 ms CPU, which this app cannot
fit under at any limit. It stays at 200; the stale comment and `docs/deploy.md` get corrected
instead. Also verified: `db.batch()` is a real transaction (load-bearing for B1/B4 and for keeping
D4's prune *out* of a batch), D1 enforces foreign keys by default (load-bearing for B15's
statement sequencing), and the Anthropic SDK's default timeout is 10 minutes which it *scales up*
for large `max_tokens` and *retries* — so D3's tail today is tens of minutes, not the 20 the report
estimated, and the fix is one constructor option because `APIConnectionTimeoutError` already
extends the class `callClaude` maps.

**Three adversarial review rounds** — one self-review, two by fresh agents with no conversation
history who verified every citation against source. They found four blockers that were substance,
not wording, and all four are the same shape: a fix that is correct about the bug and quietly wrong
about something else. B1's grace check would have read `rotated_at` from *before* the claim, which
is `NULL` in the real race, so the loser still 401s — and the only test the synchronous fake D1
permits passes either way. B1's two claim statements had mismatched predicates, so an expiring row
could mint a cookie for a session that was never inserted. B5's scrub, as the security review
specified it, ran a literal replacement over the *serialized* JSON: it matches JSON keys (a user
named `name` or `summary` corrupts the document), every member's name rather than the deleted one's,
and film titles inside the survivor's prose — now scoped to four named parsed fields with a
same-name suppression rule. And B6's failure-path attempt stamp would have ridden D6's `refreshed`
counter, making a run where every fetch failed log `refreshed: 200` — the exact lie D6 exists to
remove, in the same commit that removes it.

**One deliberate deviation from the reconciled decisions, flagged for override.** B8 was to show
the weighting note "only when weighting actually applied". That cannot be done without a leak: the
toggler knows their own flag, so a note whose presence tracks "weighting applied" is a direct
readout of whether their partner also toggled. Truthfulness-about-the-engine and the privacy
invariant are in genuine conflict. Rather than suppress the note, the plan removes the *claim* —
rewording it to describe the user's own choice, which is what `DESIGN.md:124` says the note should
have been all along. No `SessionView` change, no leak, no falsity.

**Two premises corrected.** `migrations/` holds only `0001`; the `0002_auth_schema.sql` both
reviews assumed was stale `CLAUDE.md` boilerplate. Since B1 needs a migration too, the allocation
is `0002`→B1, `0003`→B6, `0004`→the audit's indexes — so B6 still lands on the number the reviews
named, for a different reason. And `docs/deploy.md` §2 is headed "✅ DONE", so three pending
migrations appended under it would be skipped by a deployer; the first group to touch the file now
creates an explicit *Pending migrations* subsection. Production without `sessions.rotated_at` would
turn every token refresh into a 500.

Artifacts: `dev/plans/2026-08-01-phase1-bug-hunt-remediation-plan.md` (the what),
`dev/research/2026-08-01-remediation-decisions.md` (the why, including where the two reviewers
disagreed and how it was resolved), and the two sanity reviews they were reconciled from.

## G7 — Pre-launch performance quick wins (2026-08-01)

The performance audit's five Tier A/B quick wins, from
`dev/plans/2026-08-01-phase1-bug-hunt-remediation-plan.md` §8a. Immutable cache headers for
content-hashed assets, the Satoshi italic preload, a preconnect to the poster origin, an eagerly
fetched first poster, and `migrations/0004_recommendation_indexes.sql`. **Merge classification:
Review — schema migration.**

**Two of the plan's five premises did not survive verification.** Both tasks still ship — the code
is right — but the reasons given for them were wrong, and the wrong reasons had been written into
source comments where they would have outlived the PR. They are recorded below rather than quietly
corrected.

**The plan's preconnect spec was wrong, and the correction is the headline.** G7-3 mandated
`<link rel="preconnect" href="https://image.tmdb.org" crossOrigin="" />`, justified by "the poster
`<img>` requests are anonymous-CORS-mode by default". That premise is inverted, and the attribute
would have defeated the hint it was added for. Measured in a browser against the real origin:
a plain `<img src>` loads (`naturalWidth` 342), the identical URL with `crossorigin="anonymous"`
fails (`naturalWidth` 0), `fetch(url, {mode:"cors"})` throws `Failed to fetch`, and `curl -I`
returns no `Access-Control-Allow-Origin` — `image.tmdb.org` (BunnyCDN) does not support CORS at
all. `Poster` renders a bare `<img src>` with no `crossorigin` attribute, so poster requests are
necessarily no-CORS. Browsers pool CORS and no-CORS connections separately, so the specified hint
would have warmed a socket the posters can never reuse: DNS shared, but the TCP + TLS handshake —
the 2 RTTs the task exists to remove — paid again on the critical path. **Resolved: ship without
`crossOrigin`.** An independent adversarial review reached the same conclusion from the spec side
before seeing the measurements. The reason is now a comment on the `<link>` and an assertion in
`layout.test.tsx`, because a bare `crossorigin`-less preconnect reads like an omission and is
exactly the kind of thing a later reader "fixes" back.

Its real beneficiary is also not the results page. The hint helps whichever surface requests a TMDB
image first, which in practice is `TitleSearch`'s `w92` thumbnails on `/profile`
(`profile-editor.tsx:76,88` → `title-search.tsx:147`). On the prerendered routes that never request
one it warms a connection nothing uses, and Chrome drops an idle preconnected socket after ~10 s —
a real but small cost, and the reason the hint is not worth widening to other origins.

**The eager first poster is not an LCP fix, and the plan's claim that it is does not survive
reading the results page.** `results/[sessionId]/page.tsx:78` defaults the tab to `"map"`, and
`RankedList` mounts only under `tab === "picks"` (`:352-358`). No poster is in the DOM at first
paint, and LCP stops accepting candidates at the first user interaction — so pick #1 cannot be the
LCP element there under any network condition. The change still earns its place: the first poster
is the one read first, and fetching it eagerly stops it queueing behind its four siblings, so the
picks paint sooner **after** the tab click. Both source comments now say that, because "this is the
LCP element" is the kind of assertion a later reader would trust rather than re-derive. Whether the
picks tab should be the default is a design question and out of scope here.

**G7-1 landed with better evidence than expected, and one honest gap remains.** Under
`wrangler dev` against the built worker, `/_next/static/chunks/*.js` and
`/_next/static/media/*.woff2` both return `public, max-age=31536000, immutable`, `/` keeps its
`s-maxage=31536000`, and `/_headers` 404s (parsed as config, never served). So the file parses, the
splat covers chunks and fonts, and nothing outside `/_next/static/*` moved. **Still unverified:
production's default.** The `max-age=0, must-revalidate` this corrects was only ever observed under
`wrangler dev`, so whether the fix was needed at all is what the `curl -I` step added to
`docs/deploy.md` §Post-deploy verification settles. A miss there would be a platform difference,
not a syntax error. There is no unit test — a `_headers` file has no in-process behaviour this
stack can assert on; the guard is the build-output check plus that deploy step.

**G7-2.** Dropping the italic `src` entry takes 43,844 bytes (18.6% of the font payload) off first
load, for a face the whole app rendered in one place. Font preloads went 4 → 3 and `document.fonts`
now registers `satoshi` normal only; next/font no longer emits a hashed copy under
`_next/static/media/`. **It is not removed from the deploy:**
`public/fonts/Satoshi-VariableItalic.woff2` is still copied to `.open-next/assets/fonts/` and
uploaded — 43 KB now referenced by nothing. Deleting it is a separate decision. The preload premise
also needs narrowing: next/font preloads declared faces on the **7 prerendered** routes, not
literally every route — the 2 dynamic ones carry no font preloads at all (`/results/[sessionId]`
serves zero, verified under `next start`). Confirmed independently that every other `italic` in
`src/` carries `font-display` (Fraunces), whose two faces are both in use and untouched.

This is a delivery change, not a type change: `mood-screen.tsx:141` keeps its `italic` class and
still renders slanted, via a synthesised oblique. A/B'd at 375px against the unmodified file —
identical 343x20 box, imperceptible at `text-sm text-ash` on one line. **Caveat: the mood
confirmation screen is behind Google sign-in and unreachable locally**, so that comparison
exercised the real font stack and utility classes on a reachable page, not that screen.

**G7-5's numbers are the audit's; the plans were reproduced locally.** `countMatchesThisMonth` went
`SCAN recommendations` → `SEARCH ... USING COVERING INDEX idx_recommendations_created_at`,
`getRoundNumber` stayed covering through the widened composite, and the results page's
`USE TEMP B-TREE FOR ORDER BY` disappeared. Not oversold: at Phase 1 volume this saves 4
microseconds, and 50,000 recommendations means ~$2,000 of Anthropic spend. It is worth doing
because it is a one-line schema change with no behavioural risk on the most expensive request in
the app, and nothing prunes the table. Verified independently that nothing selects `movie_sessions`
by `group_id` and that no code path anywhere deletes a `groups` row, so `idx_movie_sessions_group`
backed neither a read nor a cascade. **The authority for that drop is the plan and the decision
record, not the audit** — audit §3.1 explicitly says to *keep* the index ("it's cheap and B14 will
use it"), and §3.4's proposals do not include the drop. That hedge assumed B14's fix would start
deleting groups; the decision went the other way, because deleting a group cascades away an
ex-member's history, so the fix became a copy change and the row is never deleted. The migration
header now carries that provenance and tells a later author to restore the index if they ever add
a `DELETE FROM groups`. No test asserts on `EXPLAIN QUERY PLAN`: the planner's output is
version-dependent and pinning it fails on a Node upgrade for no defect.

**Sequencing note.** PREP has not landed, so `loadMigration()` still hardcodes `0001`; the index
tests apply `0004` on top of it explicitly. Every statement is `IF [NOT] EXISTS`, so that stays
correct once PREP generalises the loader — and a test pins the re-apply case, including that the
drops stay dropped. `docs/deploy.md` §2 had no `Pending migrations` subsection to append to (§1.4
assigns creating it to G1, which had not merged), so G7 created it with `0004` alone; G1 and G4
append `0002` and `0003` on rebase, resolved by keeping all three in numeric order.

**Local schema drift, documented rather than coded around.** `migrate:local` and `loadMigration()`
both read `0001` only, so between this merge and PREP's a local D1 — and anything built on it,
including `npm run seed:local` — carries the initial schema and none of the later migrations.
Generalising the loader here would collide with PREP-2, so `docs/deploy.md` §2 states the gap and
gives the exact `wrangler d1 execute --local` command instead. Three statements in `CLAUDE.md`
(`migrate:local`'s description, "13 tables … all from the single migration", and the `migrations/`
line in the project layout) described a one-file migrations directory and no plan task owned them;
they now describe a numbered, hand-applied sequence. `docs/deploy.md` §2's heading was likewise
`Apply the schema — ✅ DONE` for a directory that is no longer one file; the ✅ now names `0001` and
points at the pending list.

**The explicit `<head>` in the root layout was removed on review.** Next 16's layout reference says
not to hand-add one (the Metadata API owns that element and its streaming and de-duplication), and
React 19 hoists `<link>` into head from anywhere in the tree. Verified rather than assumed: the
emitted `<head>` of a prerendered route is byte-identical with and without the wrapper once
build-specific chunk hashes are normalised — 20 tags either way, preconnect at index 15 in both —
and under `next start` the streamed dynamic routes `/results/[sessionId]` and
`/groups/join/[code]` both carry the preconnect in `<head>`. The hint lands after the stylesheet
and the async scripts in every case, wrapper or not.

**Two adversarial review passes** over the complete group diff, both by agents with no
conversation history, and both worth their cost: between them they produced **two blockers, and
both were defects in the plan rather than in the code** — the preconnect's inverted CORS premise
and the claim that pick #1 is the results page's LCP element. Neither was catchable by reading the
diff alone; the first needed the origin's real CORS behaviour and the second needed the results
page's default tab. Also fixed from their findings: a `crossorigin` presence-not-value assertion, a
test name claiming a networking property the harness cannot observe, a regex anchored on the wrong
attribute, an under-asserted migration re-apply case, a `docs/deploy.md` claim about migrations
this branch cannot see, an inverted citation crediting the audit for a drop it argued against, a
measurement presented as this change's rather than the audit's, and three stale `CLAUDE.md`
statements no task owned. Gates pristine at every commit: `tsc` silent, `eslint` silent,
**59 files / 627 passed / 2 skipped** (615 baseline + 12), the three documented
`vite:dynamic-import-vars` warnings and nothing else, plus `@opennextjs/cloudflare build`.
## 2026-08-01 — G5: picker limits, the mood back-edge, and the two open AA failures

Branch `claude/rem-g5-ui`, four tasks from §8 of the remediation plan. Rebased onto `dev` after G7
landed, so the baseline is G7's **627 passed / 2 skipped** → **676 passed / 2 skipped**, +49 tests
across 60 files. `npx tsc --noEmit`, `npm run lint`, `npm test` and `npx opennextjs-cloudflare
build` all clean.

**B10 — the pickers now enforce the counts the server enforces.** `TagPicker` and `TitleSearch`
capped tag *length* but never entry *count*, so the reported path — select all 30 presets (16 mood
+ 14 genre, exactly `MAX_TAG_LIST_ENTRIES`), then add one custom tag — built a 31-entry payload and
took a hard 400. Both take a `max` prop and refuse the tap with an `aria-live` explanation, copying
`/quick`'s 3-tag pattern rather than inventing one; deselecting always works and clears it. The
five render sites pass the endpoint's own ceiling explicitly — a shared `src/config/limits.ts`
would have been imported by four groups' files and turned a two-component change into a cross-group
refactor.

**B11 — the mood back-edge starts a fresh session.** The plan's stated test ("assert `startSession`
was called twice") **passes against the unfixed code**, because `submit()` already calls
`startSession` unconditionally. The bug needs a sharper probe. The reachable defect is that
`sessionId` survives the back-edge, so when the *resubmit's* session create fails, "Try again"
falls back on the first session and re-runs the mood the user just abandoned — `mood_vibes` /
`mood_text` / `discover_new` are written once at creation and never updated. That is the test that
was written, and it fails on unfixed code with `POST /api/movie-sessions/s1/match`. Orphaned
zero-round rows are accepted debris, documented at both handlers; no cleanup was built.

**WCAG 1.4.10 — both open AA failures closed, and verified in a browser.** `docs/accessibility.md`
goes **2 → 0**. The invite link takes `break-all` (matching `groups/join/[code]`'s treatment of the
raw code); the member list takes unbounded `break-words` rather than the `line-clamp-2` the report
suggested first — a clamp still discards what does not fit, which is the same information loss
under a different mechanism. Re-measured per element on a signed-in `wrangler dev` build via the
Part 1 runbook: invite link 236/315 → 236/236 at 320px, 291/291 at 375px; member list 43px lost →
190/190 at 320px, 233/233 at 375px. Also checked against a production-length origin and an
80-character one (0 clipped, three lines), a four-long-name group (0 clipped, four lines, row
140px against the 44px minimum), and a 55-character unbreakable token — that last one is why
`break-words` and not bare wrapping, which would have overflowed the box.

**The methodological point is the durable part.** Three prior reflow passes reported these routes
clean because they compared the *document's* `scrollWidth` to its `clientWidth`. `truncate` clips
with no scrollbar and no document overflow, so that check cannot see it; the sweep has to walk
every node for `text-overflow: ellipsis` with `scrollWidth > clientWidth`. And **jsdom cannot prove
either fix** — no layout engine, so `scrollWidth` and `clientWidth` read 0 for every element. The
unit guards are className assertions and say so in a comment pointing at the runbook. Anyone
tempted to "strengthen" them into geometric assertions will get a test that passes on anything.

**Which of the new tests actually discriminate was answered empirically, not asserted.** A throwaway
copy of the tree, each production hunk reverted in turn, suite re-run, copy destroyed. That is what
caught the three findings worth the most here. **The plan's own mandated B11 test is a no-op** —
"assert `startSession` was called twice" holds either way, because `submit()` calls it
unconditionally; the discriminating probe is a *failed* create after the back-edge, which falls back
on the abandoned session. **The 1.4.10 guards were a one-word denylist** — re-clipping the invite
link as `overflow-hidden text-ellipsis whitespace-nowrap`, or the member list as `line-clamp-1`
(excluded `line-clamp-2` but not the strictly worse `line-clamp-1`), left the suite green; the check
now goes through `src/test/clipping.ts` and both spellings fail. **And reverting
`profile-editor.tsx` and `mood-screen.tsx` entirely also left it green** — five of the six render
sites the plan named were untested. Ceiling tests now exercise them through the composed
components, which catches a picker wired to the wrong list's ceiling and the value drifting from
the endpoint's; **it does not pin the prop, and cannot.** Every explicit `max` equals the
component's own default, so deleting all five changes no behaviour and fails nothing. The only
fix that would pin them is making `max` required, and §8 G5-1 specifies `max?: number` with a
default — so the limit is recorded here and in the tests' comments rather than designed around.
Tests that hold on both sides of a fix are labelled as such where they exist, so the suite does
not overstate itself.

**That finding arrived the hard way.** The review that produced it reverted those two files inside
the worktree rather than a copy and left the reversion staged; the next commit swept it up, and
the suite stayed green through all of it — which is precisely the claim being made, demonstrated
by accident. Restored in a named commit. The lesson is `git status` before every `git add`, even
when the command names explicit paths, because the index can hold work that is not yours.

**Review rounds.** Four, three by fresh agents with no conversation history. Findings acted on: the
a11y record's "zero remaining ellipsis-clipped elements" claim covered only the two routes actually
swept, while `/ritual` still carries a `truncate` the same section says to leave alone — a future
sweep trusting it would read a real clip as a regression; two table cells implied measurements that
were not taken; and four test comments narrated the defect in the past tense against CLAUDE.md's
rule on temporal comments. Cleared as false alarms: `text-ember` on the new live regions is painted
on `midnight` (4.70:1) at every render site, not `charcoal` (4.12:1) — traced to `body` rather than
assumed from the class list; and `break-all` / `break-words` were confirmed to emit under the
installed Tailwind 4.3.3 rather than taken from memory.

**Found in passing, out of scope, flagged not fixed.** `PUT /api/user/profile` carries a *second*
cap the client still cannot see: `MAX_UNKNOWN_IDS_PER_PUT = 10` (`route.ts:14`, `:128`), counted
over the deduped union of both title lists against the local catalog. Since the search endpoint
merges TMDB results, adding 11 catalog-new titles in one pass is an ordinary thing to do and takes
the same unactionable 400 that B10 exists to prevent. Different axis (per-save, cross-list,
catalog-relative), so `max` does not touch it. B10's discipline is not fully satisfied until it is.

## G6 — Chunking discipline and the canonical disabled treatment (2026-08-01)

Executes group G6 of `dev/plans/2026-08-01-phase1-bug-hunt-remediation-plan.md`: D2, D7, the
canonical disabled-control treatment, and the two forbidden historical-context comments.

### G6-1 — D2: `resolveIds` is chunked

`resolveIds` in `src/app/api/titles/search/route.ts` bound `...ids` directly, and
`MAX_RESOLVED_IDS` is 100 — exactly D1's hard ceiling, with zero headroom. It was the only
`.bind(...spread)` in the codebase outside `chunk` / `D1_IN_CHUNK_SIZE`. Now loops
`chunk(ids, D1_IN_CHUNK_SIZE)` accumulating into the existing `byId` map; the closing
`ids.map((id) => byId.get(id))` still re-imposes the caller's order, so chunking cannot reorder.

**The plan's two prescribed tests cannot fail before the fix.** Both are order assertions, and the
old code preserved order too; the fake D1 rejects only *above* 100, so it cannot distinguish "at
the ceiling" from "one over" — which is the plan's own stated reason the bug is invisible. Wrote
both anyway (they pin behavior) plus a third that does fail first: `src/test/statement-recorder.ts`
wraps a `D1Database` and records each bound statement's parameter count, and the test asserts the
widest is `<= D1_IN_CHUNK_SIZE`. It failed with `expected 100 to be less than or equal to 90` —
the headroom property PLAT-1 actually asks for, rather than "it happens to fit today".

Gates: `npx tsc --noEmit` clean, `npm run lint` clean, `npm test` 59 files / 618 passed / 2 skipped
(615 baseline + 3), no new warnings.

### G6-2 — D7: one chunked `IN()` for the profile PUT's existence check

`PUT /api/user/profile` ran `SELECT 1 FROM titles WHERE tmdb_id = ?` once per referenced id in a
sequential loop — up to 100 D1 round-trips inside the request the ritual's "Continue →" button
blocks on. Replaced with one chunked `IN()` per `D1_IN_CHUNK_SIZE`, with `content_type = 'movie'`
as a SQL literal so a 90-item chunk keeps full headroom.

`unknownIds` is built by filtering `referenced` against the resulting `Set`, never from query
results: it and `failedIds` are order-visible to the client, and `IN()` result order is not the
caller's order.

The failing test asserts round-trips, which is the actual defect — it failed at
`expected 100 to be less than or equal to 2`. The order test passes before and after (the old loop
preserved order too) and exists to pin the property the rewrite could have broken; its fixture
interleaves known and unknown ids in non-ascending order, per testing-pitfalls §4.

Gates: `npx tsc --noEmit` clean, `npm run lint` clean, `npm test` 59 files / 620 passed / 2 skipped.

### G6-3 — the canonical disabled-control treatment

Eight sites across five files carried five distinct strings: `disabled:opacity-50` (four sites),
`disabled:opacity-60` (one), and three different slate/ash spellings (`profile/page.tsx:27`,
`profile/page.tsx:264`, `refine-panel.tsx:111`, no two alike). `DESIGN.md` could not say which was
right, because it had never said anything.

The rule, now in `DESIGN.md` §Accessibility beside the 2026-07-27 slate decision and in the
Decisions Log: **a disabled control leaves the amber hierarchy.** Filled controls drop the amber
fill to slate with an ash label; outlined controls drop the ash boundary to slate with an ash
label; hover is neutralised; opacity is never used. Two new exports in `control-classes.ts`,
folded into `primaryControlClasses` and `outlinedControlClasses` so every composed control
inherits them. All eight bespoke strings deleted, plus `refine-panel.tsx`'s now-vestigial
`border border-transparent` and `profile/page.tsx`'s `PRIMARY_BUTTON` alias, which had become a
bare re-export of `primaryButtonClasses` with one use.

The `disabled:hover:*` neutralisers are not decoration: `:hover` still matches a disabled button,
and Tailwind resolves same-specificity variants by stylesheet order, not class-attribute order.

**Two things the plan predicted wrongly, both caught by running the test rather than trusting the
numbers** (the plan explicitly says reality wins):

1. The plan predicted `components/control-classes.ts: 4` in the `ALLOWED` map. First run said 5 —
   a doc comment of mine quoted a class token, and the walker's regex matches prose. Reworded the
   comment; 4 is correct once no prose names a token.
2. **The plan did not anticipate that folding the outlined treatment in breaks the existing 1.4.11
   assertions.** Five of them assert `className` does `not.toContain("border-slate")` on resting
   controls, and the sanctioned `disabled:border-slate` contains that substring. Only the
   tag-picker's Add button actually failed (chips, toggles and group rows compose from
   `outlinedBoundaryClasses`, which is untouched), but the assertion was wrong for all five.
   Narrowed to `/(^|\s)border-slate\b/` — an unprefixed utility, which is exactly what 1.4.11
   governs, since it exempts inactive components. Not a weakening: the count-based allowlist is
   still the global guard, and it is now exact about resting state.

`ALLOWED` changes: added `components/control-classes.ts: 4`; `app/profile/page.tsx` 3 → 1;
`components/refine-panel.tsx` 2 → 1; `app/groups/page.tsx` unchanged at 5 (its treatments were
opacity, not slate). Comments beside the two changed counts updated — at a count of 1 the old
"+ disabled: boundary" text would have been false.

The rendered assertion is on `RefinePanel`, a real call site, not on
`<button className={primaryButtonClasses}>` — that render would only re-state its own input, the
derived-prop-as-input anti-pattern the plan's §0.3 Round C names. `control-classes.test.ts` pins
the constants directly, and a source walk now fails if any file reintroduces `disabled:opacity-`.

**jsdom proves class strings and structure, not pixels.** No visual verification is claimed here:
jsdom has no cascade, no layout, and no painted colour.

Gates: `npx tsc --noEmit` clean, `npm run lint` clean, `npm test` 59 files / 627 passed / 2 skipped.

### G6-4 — the two forbidden historical-context comments

CLAUDE.md forbids temporal and historical context in comments. `src/lib/db.ts:2` and
`vitest.config.ts:2` both opened by naming the project they were ported from, which says nothing
about what the file does. Both `ABOUTME:` lines now describe the file as it is. No behavioral
change, so no new test — the existing suite passing unchanged is the whole verification.

`migrations/0001_initial_schema.sql:1` carries a similar clause and was deliberately left alone:
it has already been applied to the remote database, and the plan scopes this task to two lines in
two files. The remaining references live in historical plan documents, where provenance is the
point.

### G6 review rounds (plan §0.3)

**Round A — correctness.** Boundaries verified line by line against plan §1.3: `groups/page.tsx`
line 288 and the `copyInvite` comment (G5's) untouched; `profile/page.tsx` lines 232-235 (G3's
deletion copy) untouched; `ritual/page.tsx` limited to line 337. `outlinedBoundaryClasses` and
`primaryFillClasses` are byte-identical — no resting or hover colour moved. No control gained a
`disabled` attribute. All eight controls that carry one now get exactly one treatment matching
their level, and none carries both.

**One out-of-region edit, surfaced rather than hidden.** Deleting the bespoke string from
`profile/page.tsx:27` left `const PRIMARY_BUTTON = primaryButtonClasses` — a bare alias with a
single use. Inlining it touched line 180, outside G6's named region. No other group owns that line
(G3 owns 232-235), so the rebase risk is nil, but the plan says to surface rather than edit across
a boundary, so it is surfaced here and in the PR.

**Round B — adversarial.** The plan asserts the disabled treatment wins over the resting fill and
over hover. Verified against the *compiled stylesheet* rather than reasoned about: in
`.next/static/chunks/*.css`, `.bg-amber` is at byte 15836, `.hover\:bg-warm-white` at 23699,
`.disabled\:bg-slate` at 24554 and `.disabled\:hover\:bg-slate` at 24894. The disabled variant is
both higher-specificity (`:disabled` adds a pseudo-class) and later in source order than hover, so
it wins twice over; the border pair has the same shape. This is the one claim jsdom could not
support, and it is now backed by the real build output.

Chunking cannot change behavior for duplicates (`parseIds` and the profile's `referenced` both
dedupe upstream) or for empty input (`chunk([])` yields no chunks and the route short-circuits at
`ids.length === 0`).

Tailwind's content scan reads markdown, so `disabled:opacity-50` and `-60` rules still appear in
the bundle — emitted from the plan and research documents in `dev/` and from the two test files
that assert the token's *absence*. ~80 bytes of dead CSS that no element references. Not worth
"fixing": the fix would be to stop writing tests that name the banned token.

**Round C — test quality.** Two findings, both fixed.

1. **Vacuous-pass risk.** `Math.max(...reads.map(...))` returns `-Infinity` over an empty array,
   which clears any ceiling, and a zero count clears any upper bound. If the SQL ever stopped
   matching the filter, both chunking tests would have passed while measuring nothing. Both now
   assert `reads.length > 0` first.
2. **The narrowed boundary assertion was broader than intended.** The first cut,
   `/(^|\s)border-slate\b/`, exempted *every* variant prefix — it would have let a real
   `hover:border-slate` on a control through, and hover is a state 1.4.11 governs. Replaced with
   `/(^|\s)(?!disabled:)\S*border-slate\b/`, which carves out only the sanctioned `disabled:`
   prefix and still catches `hover:`, `focus:` and responsive variants. Checked against ten
   hand-built class strings covering both directions before adopting it.

Also confirmed: no new test asserts a derived value passed straight back as its own input — the
rendered assertions run against `RefinePanel`, a real call site, and the class constants are
asserted as constants in `control-classes.test.ts`, not laundered through a render.

An independent reviewer ran the three rounds in parallel with the self-review. Its report reached the
coordinator rather than this session, so the rounds above are the author's own and the two findings
they produced were fixed before the PR opened; the reviewer's batch is recorded in the next section.

### G6 — second review batch

An independent reviewer confirmed the two self-caught fixes and found no remaining correctness
defect. It also re-derived the narrowed 1.4.11 guard from scratch: `disabled:hover:border-slate` is
killed by the lookahead, `md:` / `hover:` / `aria-checked:` / `focus-visible:` prefixes are all still
caught, and `\S*` cannot cross whitespace, so `"hover:border-cream disabled:border-slate"` does not
false-match. Its one false positive is the reversed `hover:disabled:border-slate`, which is
harmless. Four items were actionable.

**1. Asymmetric assertion.** `control-classes.test.ts` checked the filled string against the whole
`border-slate` token but the outlined string against `disabled:bg-slate` only — so a bare or
`hover:`-prefixed slate *fill* added to `disabledOutlinedClasses` would have passed, which is
exactly the "never a fill change on an outlined control" half of the rule. Both sides now match the
bare token.

**2. "Six treatments" was wrong, and it was headed into a permanent design doc.** There are **five
distinct strings** — `disabled:opacity-50`, `disabled:opacity-60`, and three different slate
spellings (`profile/page.tsx:27`, `profile/page.tsx:264`, `refine-panel.tsx:111`, no two alike) —
across eight sites in five files. The figure was inherited from the plan's header, which also said
"six files". Corrected in `DESIGN.md`'s Decisions Log, in the test comment, and above.

**3. `statement-recorder.ts` rests on an unstated assumption.** `Object.create(statement)` delegates
`first`/`all`/`run`/`raw` to the real object, and those read `db`, `sql` and `params` through the
prototype chain. That works only because `FakeD1PreparedStatement` uses TypeScript `private`, which
erases to ordinary properties. ECMAScript `#private` fields would break every delegated call — and
`fake-d1.ts` is PREP's file, so someone could make that change without ever opening this one. The
dependency is now stated in the doc comment, along with the related trap that a fake method
assigning to `this` would write to the wrapper rather than the real object.

**4. Two boundary crossings, disclosed rather than reframed.**

- **Rewriting the five pre-existing 1.4.11 assertions in `control-contrast.test.tsx` was an
  ownership crossing, not a plan omission.** Plan §1.3 grants G6 "the `ALLOWED` map and its
  comments" — not those assertions. The alternative the plan leaves open is to *not* fold
  `disabledOutlinedClasses` into `outlinedControlClasses`, which was never surfaced before choosing.
  The call stands: folding is plan step 2, and the assertions were imprecise about resting state
  regardless. But it was a deliberate decision, and the earlier write-up framed it as the plan
  failing to anticipate something, which understated it. For the record, only the tag-picker's Add
  button actually broke — `Chip`, `ToggleRow`, `RoughDayToggle` and the `GroupPicker` row all
  compose from the untouched `outlinedBoundaryClasses`.
- **G6-3 says "do NOT add a disabled treatment to `<Link>` elements", and step 2's mandated fold
  does exactly that.** Four anchors now carry `disabled:*` utilities:
  `results/[sessionId]/page.tsx:156` and `:384`, and `tonight/page.tsx:85` and `:91`. Inert —
  `:disabled` never matches an `<a>` — but a literal crossing of a stated boundary. (The reviewer
  also cited `page.tsx:80` and `tonight/page.tsx:102`; both are false positives. The first is a
  `<button>`, the second a text link with bespoke classes and no control string.)

### G6 — third review batch

A second independent reviewer returned approve-with-fixes. It attacked the 1.4.11 guard with 27
strings — `hover:`, `focus-visible:`, `sm:`, `md:hover:`, `dark:`, `group-hover:`, `peer-checked:`,
`aria-disabled:`, `data-[state=open]:`, `[&:hover]:`, `!border-slate`, `border-slate!`,
`border-slate/50`, newline and tab separation, and `"disabled:border-slate border-slate"` — without
defeating it, and confirmed against the generated stylesheet that every `disabled:`-initial token
compiles to a selector requiring `:disabled`, so an exempt token can only ever paint an inactive
component. It also counted all 21 allowlist entries as exact, proved both new tests fail against
`origin/dev`'s route files, exercised `chunk()` at n=0/1/89/90/91/100/180/181 with no off-by-one and
no empty chunk, and confirmed the refine-panel disabled state in a real browser: slate fill
`rgb(45,53,72)`, ash label, border-width 0, no paint movement on hover across all three control
shapes.

**One must-fix: four newly-added comments narrated history.** An ironic defect in the change whose
G6-4 task exists to delete exactly that. `control-classes.test.ts` counted what call sites used to
carry; two allowlist entries said the treatment "is central now"; the profile test described the
existence check's former shape. All four now state the present constraint and why it holds. A fifth
of my own ("as strict as a bare substring check everywhere it was ever meaningful") was caught in
the same sweep and rewritten to enumerate what the pattern still catches. The corrected count stays
in `DESIGN.md`'s Decisions Log, which is explicitly a historical record.

**Declined, with reasons.** The reviewer noted no render test exercises an actually-disabled
*outlined* control: "Start over" is never disabled, and the three that can be disabled
(`groups/page.tsx:325` and `:429`, `profile/page.tsx:264`) live inside page components that would
need auth, router and fetch mocking to render. Such a test would exercise the mock harness, not the
treatment, and a render of `<button className={secondaryButtonClasses} disabled>` would only
re-state its own input — the anti-pattern already rejected for the filled case. The composition
assertions in `control-classes.test.ts` prove every outlined variant carries the treatment, and the
browser check above covers the paint. Left uncovered deliberately rather than covered dishonestly.

## G3 — Sessions, groups, and account deletion (B5, B8, B9, B15, B14, D4)

Branch `claude/rem-g3-sessions`, rebased onto `origin/dev` after G6 landed. Six tasks, six commits
plus one review-fix commit. Suite went from 688 passed / 2 skipped (`origin/dev`) to 717 / 2 — 29
new tests, no new skips, no change to the 3 baseline `vite:dynamic-import-vars` warnings.

**B5 — the deleted user's name survived in every persisted round.** `deleteAccount` anonymized
`session_members` and deleted the `users` row but never touched `recommendations.ai_response`, which
the session GET re-serves verbatim. `scrubNameFromRounds` now runs *before* the batch — the batch
destroys both the join key the scrub needs and the row the name is read from, so the order is
load-bearing rather than stylistic, and it is also the safe failure order (a partial scrub leaves
the account undeleted and retryable). It parses each blob and mutates the object: the structured
`tasteMap.members[].name` keyed on `userId` always, and four prose fields (`conversational`,
`tasteMap.overlap.summary`, each `members[].summary`, each `recommendations[].explanation`) behind
a word-boundary literal replacement. Running the replacement over the serialized JSON would have
rewritten document *keys* for a user named "name", so the parsed-object approach is pinned by a
test. Free-text replacement is suppressed entirely when a surviving member shares the name
(case-insensitively) — a blind replacement would scrub the survivor out of their own record — and
for names under two characters. `escapeRegExp` deliberately omits `-` and `/`: escaping them is a
`SyntaxError` under the `u` flag, which would have made deletion a 500 for anyone called
"Anne-Marie".

**Accepted collateral, made visible rather than surprising:** a literal replacement cannot tell the
member "Carrie" from the film *Carrie*. A test asserts that both are replaced.

**B8 — the weighting note claimed something the engine had not done.** `computeWeightNote` cancels
the weighting when *every* member toggled, but the note asserted the picks leaned toward everyone
else. Gating it on whether weighting actually applied was rejected on privacy grounds, not
convenience: the toggler knows their own flag, so in a couple the note's presence would be a direct
readout of their partner's private flag, against DESIGN.md's Rough-Day Toggle invariant. DESIGN.md
line 124 already specifies the note should describe the user's own choice back to them, so the copy
now does that and claims no outcome. `SessionView` is untouched and the page-level derivation is
unchanged.

**B9 — `member_count` disagreed with the members the prompt sees.** The subquery counted
`session_members` raw while `getSessionMembersWithProfiles` inner-joins `users`, so after one member
of a couple deleted their account the survivor's session reported `solo: false` while exactly one
member reached the model — and the prompt asked a group of one where their tastes overlap. The
count joins `users` on the same basis. The new test asserts the two against each other; they had
complete unit tests in separate `describe` blocks against separate fixtures, which is precisely why
nobody noticed they disagreed.

**B15 — two `__solo__` groups per user.** Check-then-insert with a per-call random id *and* a
per-call random invite code: two callers past the fast-path `SELECT` both satisfied
`UNIQUE(invite_code)` and both succeeded. The identity is now derived from the user, so the second
insert has nothing to claim. The group insert / re-select / member insert are three separate
statements, **not** a batch: D1 enforces foreign keys, so batching would put the losing caller
inside a transaction that rolls back on exactly the double-tap this absorbs. The fast-path `SELECT`
stays — it keeps the steady state at one query and is what keeps random-id solo groups working.

*Surface-area note:* the solo invite code is now derivable from a user id, and user ids are
serialized to co-members via `tasteMap.members[].userId`. Three independent guards keep it unusable
— the join route's 8-char `CODE_FORMAT`, `joinGroup`'s `name != '__solo__'` predicate, and the
membership check in `createMovieSession` — and B14's `leaveGroup` guard closes the one route that
previously accepted a solo group id. A test asserts the code cannot be joined.

**B14 — the deletion copy promised something deletion does not do.** It said "This deletes your
profile, your groups and your sign-in", but `deleteAccount` never touches the `groups` table.
Cascading orphaned groups was rejected: "empty" is defined by `group_members`, but a member who left
via `leaveGroup` keeps their `session_members` rows and a legitimate read of that history, so
"A leaves, then B deletes" would destroy every session A can still read. The copy was what was
wrong. `account.test.ts` now asserts the non-deletion explicitly so a later agent cannot
"helpfully" add the cascade. `leaveGroup` also rejects `__solo__` ids — unreachable through the UI,
which never lists solo groups, but the API accepts any id.

**D4 — `rate_limit_log` grew without bound.** The prune is a separate statement with its own
`try/catch`, never batched with the INSERT: `batch()` is a transaction, so a failed prune would roll
back the rate-limit record while the caller went on to join. Scoped to `(scope, key)` so it uses
`idx_rate_limit_scope_key` and cannot reach a future `'match'` scope with a different window.
Rate-limit correctness is unaffected — the rows removed are already outside the counted window.

### Gotchas found

- **PREP has not landed on `dev`.** `withFailingStatement` does not exist, so D4's failing-prune
  test uses a local statement-failure double in `groups.test.ts`. It should be replaced with the
  shared helper when PREP-1 lands. Same dependency affects G1/G2/G4.
- **The fake D1 cannot race.** B15's tests prove repeated-call idempotency and the losing racer's
  *position* (a group row present with no membership row), never simultaneity. Named and commented
  as such, per testing-pitfalls §5.
- **`src/app/results/[sessionId]/page.test.tsx` is timing-fragile under load.** Its "never sends
  more removed ids" case has a 20s timeout and swung between 11.9s and 23.6s on this machine while
  other agents were running suites; it timed out once and passed on every re-run. Not touched — it
  is not in G3's region — but it will flake in CI under contention.

## PREP — test harness + migration plumbing

**Built:** `withFailingStatement()` / `injectedFailureCount()` in `src/test/fake-d1.ts`, a
`loadMigration()` that concatenates every `migrations/*.sql` in filename order, a `migrate:local`
that iterates the same sorted glob, and 23 tests in `src/test/fake-d1.test.ts`. Unblocks G1's B4,
G2's B12 and G3-6, whose interrupted-success paths had no way to fail a single D1 statement, and
makes any migration past `0001` visible to the test suite.

**Public API — what G1–G4 consume:**

```ts
withFailingStatement(db: D1Database, injection: FailureInjection): D1Database
interface FailureInjection { match: string | RegExp; onCall?: number; error?: Error }
injectedFailureCount(db: D1Database): number
```

The wrapper fails the matching statement at execution (`run`/`first`/`all`/`raw`/`exec`), never at
`prepare()`. `bind()` rewraps, so `prepare().bind().run()` — the shape of every statement in this
codebase — stays gated and shares one `onCall` counter.

**Decisions:**
- **`bind()` had to rewrap, and that is the whole ballgame.** `FakeD1PreparedStatement.bind()`
  returns a new instance rather than `this`. Wrapping only what `prepare()` returns would have left
  every failure-injection test in G1–G4 passing against unfixed code. Proven by mutation: dropping
  the rewrap fails four tests.
- **`injectedFailureCount` was added beyond the plan's pinned shape.** Adversarial review found that
  every way the helper can fail to fire is silent, and the assertions G1–G4 will write are true on
  the happy path too — a one-character typo in `match`, an `onCall` past the number of matching
  executions, or a wrapper built after a route's db mock was set all yield a test that passes
  against the bug it was written to catch. The counter is additive and leaves the pinned signature
  untouched. **Assert it in any interrupted-success test.**
- **`batch()` refuses statements not prepared from the same handle**, comparing gate identity rather
  than class so a second wrapper over the same db is also refused. It would otherwise run them
  ungated and go green. This is stricter than "passes everything else through unchanged".
- **`exec()` is gated too**, and it advances the shared `onCall` counter. Fixture setup run through
  the wrapper therefore consumes matches — relevant because eight test files seed via `db.exec()`.
- **`migrate:local` stays strict.** A failing file fails the script; the reset step lives in
  `docs/deploy.md` §2. A loop tolerating "already exists" per file is how a malformed migration goes
  unnoticed locally.

**Gotchas:**
- **`src/test/fake-d1.test.ts` already existed** (the plan calls it new). Appended rather than
  restructured.
- **The plan's 13-table test cannot distinguish the old `loadMigration` from the new one** while
  `migrations/` holds one file — it passes against both. The multi-file behavior is covered instead
  by a temporary-cwd test over a fixture directory, `loadMigration` resolving its directory from
  `process.cwd()`. The cwd is borrowed for one synchronous call and restored in a `finally` before
  any assertion runs. Requires vitest's `forks` pool; under `threads`, `process.chdir` is undefined.
- **The `.sort()` in `loadMigration` is unprovable on macOS.** APFS returns `readdir` results
  already in byte order, so removing the sort changes nothing locally; ext4 on CI is hash-ordered
  and would catch it. The test asserts the ordering property either way and says so rather than
  implying coverage.
- **Table names cannot start with a digit** — the migration fixture's tables are `t1`..`t4`, not
  `0001_first`.
- After rebasing onto `dev`, `loadMigration()` applies `0001` and G7's `0004` for real: `0004`'s
  `idx_recommendations_created_at` is present and the `idx_recommendations_session` it drops is
  gone, so ordering holds on actual migrations, not just the fixture.

**Reported, not fixed (outside PREP's ownership):**
- `createFakeD1().batch()` still accepts statements prepared from a *different* fake and silently
  runs them against the wrong database. The plan forbids changing `createFakeD1`'s default
  behavior, so only the wrapper guards this — the same mistake is loud through one handle and silent
  through the other, in files that will hold both.
- `npm test -- <file>` runs the whole suite: `--pass-with-no-tests` swallows the following
  positional, so the filter is ignored. Left alone because sibling groups depend on that script.
- `src/app/results/[sessionId]/page.test.tsx`'s "never sends more removed ids than the route will
  accept" times out under load (20 s budget); clean when run unloaded.

**Quality checks:** `npx tsc --noEmit` clean, `npm run lint` clean, `npm test` 60 files /
711 passed / 2 skipped, only the 3 pre-existing `vite:dynamic-import-vars` warnings. A 22-mutant
study over `fake-d1.ts` kills 20; the survivors are the APFS-unkillable `.sort()` and one malformed
no-op mutant.
---

## G4 — cron and worker (2026-08-01)

Group G4 of the Phase 1 bug-hunt remediation plan
(`dev/plans/2026-08-01-phase1-bug-hunt-remediation-plan.md` §4): B6 (weekly-refresh starvation),
D6 (cron error attribution), and the `STALE_TITLES_LIMIT` comment correction.

### G4-3 — `STALE_TITLES_LIMIT` comment and the plan-tier documentation

No behavioral change, so no new test — the constant stays at 200 and the query around it is
untouched. The old comment asserted a 1,000-subrequest Paid ceiling and told a deployer on the
Free plan to lower the constant to ~40. Both halves were wrong, and I re-verified the replacement
against the Cloudflare docs rather than the plan's summary of them:

- The 1,000-subrequest limit was removed 2026-02-11; Workers Paid now defaults to 10,000 per
  invocation (configurable to 10M via `limits.subrequests`).
- Workers Free is 50 *external* subrequests plus a separate 1,000-call budget for Cloudflare
  services. D1 calls draw on the internal budget, so the 9 D1 calls a run makes never compete with
  its 200 TMDB fetches.
- CPU is the real Free-plan blocker: 10 ms per cron invocation on Free against 15 min on Paid at a
  weekly (≥ 1 hour) interval. 200 TMDB detail parses do not fit in 10 ms and neither does an
  OpenNext SSR render, so lowering the constant buys nothing and costs the catalog-freshness goal
  B6 exists to protect (40/week over ~1,000 titles is a 25-week sweep).

`docs/deploy.md` §Plan-tier check now states Workers Paid as a prerequisite with the numbers in a
table, and no longer carries the "drop it to ~40" advice.

Gates: `npx tsc --noEmit`, `npm run lint`, `npm test` all pristine — 59 files / 627 passed /
2 skipped, unchanged from this branch's base as expected for a comment-and-docs change. (627, not
the plan's 615: G4 is stacked on PREP, whose `fake-d1.test.ts` adds 12 cases.)

### G4-2 — D6: rows not statements, split counters, and a named cron crash line

Three changes to the cron's observability, all in `src/lib/cron-handler.ts` and `worker.ts`:

- `flush()` now sums `meta.changes` across the `db.batch` results instead of adding
  `batch.length`. The old count was statements *queued*; an `UPDATE ... WHERE tmdb_id = ? AND
  content_type = ?` that matches zero rows counted as a refresh.
- The single `errors` counter split into `fetch_errors` (per-title TMDB failures) and
  `write_errors` (a failed batch). One number could not distinguish a TMDB outage from a D1 write
  failure, which is the first thing you need to know from the summary line.
- `worker.ts` awaits `runWeeklyRefresh` inside `try/catch`, logs a `cron_failed` line, and
  rethrows. A rejection handed to `ctx.waitUntil` still reports the invocation as *successful* to
  Cloudflare's cron metrics; awaiting and rethrowing marks it failed. `ctx` is now unused and was
  dropped from the signature rather than suppressed.

**The row-vs-statement test needed care.** The obvious fixture — bind a mismatched `content_type`
— cannot be built honestly: the `UPDATE` binds `row.content_type` straight from the `SELECT` that
produced the row, so the bound value can never disagree with the stored one. The test instead
deletes the first title's row from inside the injected `fetchImpl` while it handles the second id,
which is the only way production code can emit a statement matching zero rows. Writing a statement
the production code never emits would have been testing the test.

`worker.ts` has no test file (it is excluded from `tsconfig.json` because it imports build-time
OpenNext artifacts); the change was verified by reading and by `npx @opennextjs/cloudflare build`,
which completed clean.

Gates: `npx tsc --noEmit`, `npm run lint`, `npm test` (59 files / 628 passed / 2 skipped — the
PREP-stacked base of 627 plus the one new row-counting test), and the OpenNext build.

### G4-1 — B6: the weekly refresh sweeps the whole catalog and never fakes freshness

`migrations/0003_title_refresh_attempt.sql` adds `titles.last_refresh_attempt_at` and backfills it
from `last_refreshed_at`. The cron now predicates on the attempt column and orders on the success
column:

```sql
WHERE last_refresh_attempt_at IS NULL OR last_refresh_attempt_at < <now -7 days>
ORDER BY last_refreshed_at ASC, popularity DESC
```

SQLite sorts NULLs first on `ASC`, so never-successfully-refreshed rows lead and popularity is the
within-run tiebreaker. The success `UPDATE` stamps both columns; the per-title failure path queues
an attempt-only `UPDATE` on a **separate** array with its own flush, so its changed rows can never
reach `refreshed` — a run where all 200 fetches fail must report `refreshed: 0`, not 200.

`last_refreshed_at` is never written on a failure. `asOfNote()` renders it on every pick's
streaming line, so stamping it on a failed fetch would make the UI assert a freshness that never
happened.

**What each new test actually discriminates.** Reverting only the query (predicate and ORDER BY)
fails four of them: the predicate test, the week-elapsed sweep, the permanently-failing-title test,
and the composite-ordering test. Two are guards that pass either way and are named to claim nothing
more — the no-time-elapsed forward-progress test (with every fetch succeeding, a predicate on
`last_refreshed_at` advances too) and the attempt-stamps-never-inflate-`refreshed` test (the
unfixed code wrote no attempt stamps at all, so its counters happen to agree).

Mechanism B — a week's jitter re-qualifying the whole popularity head — *is* provable here, and the
first version of this work wrongly recorded that it was not. The fake D1's clock is SQLite's own
`now` and cannot be moved, but rewinding the stored timestamps by 8 days is equivalent for a
predicate and an ORDER BY that only ever compare stored values against `now`. `rewindOneWeek()` does
that, and against the unfixed query the two runs come back identical instead of disjoint.

Fixtures were rewritten to states production can actually reach: every writer of a `titles` row
(`scripts/seed-lib.ts`, the profile-save enrichment insert, the cron's own success `UPDATE`) sets
`last_refreshed_at`, so a NULL there is not a producible state and no fixture uses one any more
(testing-pitfalls §7). A NULL `last_refresh_attempt_at` *is* producible — those two inserts do not
set it — and is kept where it is the point of the test.

Two write-error branches are now covered with PREP-1's `withFailingStatement`: a failed refresh
write (`UPDATE titles SET streaming …`) and a failed attempt stamp. The second counts the title in
both `fetch_errors` and `write_errors` — they describe different failures of the same title, and
swallowing the write failure would hide a D1 outage on the failure path entirely. I mutation-checked
that branch (removing the counter increment fails the test) because the test was written after the
code it covers.

`docs/deploy.md` §2 gains the `### Pending migrations — not yet applied to the remote database`
subsection with `0003` in it. The plan assigns creation of that subsection to G1 (which lands
`0002` and merges first); G1 was not present in the tree when this landed, so G4 created it rather
than append a migration line under a heading marked ✅ DONE where a deployer would skip it.

Gates: `npx tsc --noEmit`, `npm run lint`, `npm test` — 59 files / 637 passed / 2 skipped, still
exactly 2 skips, no new warnings.

### G4 — query-plan note for whoever next touches `titles` indexing

The candidate query's plan changed. Before, `ORDER BY popularity DESC LIMIT 200` walked
`idx_titles_popularity` and stopped early (`dev/reports/2026-08-01-performance-audit.md:456`).
The composite `ORDER BY last_refreshed_at ASC, popularity DESC` cannot use that index, so
`EXPLAIN QUERY PLAN` is now:

```
SCAN titles
USE TEMP B-TREE FOR ORDER BY
```

Over a ~1,000-title catalog, once a week, that is negligible — it is not worth a covering index
today, and the plan explicitly allocates only one migration to this group. Recorded here so a
future catalog an order of magnitude larger has the starting point rather than a surprise.

### G4 — findings from the independent review round, and what changed

An adversarial review by a fresh agent with no session context found one blocker and three
substantive issues. All are fixed above; recorded here because the blocker is the interesting one.

**Blocker — the flagship forward-progress test proved nothing.** Seeding 400 titles, running twice
with no time elapsed, and asserting disjoint windows passes against the *unfixed* query: with every
fetch succeeding, a predicate on `last_refreshed_at` advances exactly as well as one on the attempt
column. Its comment also claimed to model cron jitter, which a non-advancing clock does not do. The
test is now split: one case models a real week passing (`rewindOneWeek()`) and fails against the
unfixed query, and one keeps the immediate-rerun guard under a name that claims only that.

**Two evidence lines were copied from the plan rather than observed.** The gate results recorded for
G4-3 and G4-2 said 615 and 616 — the plan's `origin/dev` baseline. This branch is stacked on PREP,
whose `fake-d1.test.ts` adds 12 cases, so the observed numbers were 627 and 628. Corrected. Writing
down a number you expect rather than the one that printed defeats the point of the gate.

**Fixture realism.** See the note above about NULL `last_refreshed_at`.

**Two accuracy corrections to comments.** The subrequest comment said D1 calls "never compete" with
TMDB fetches; that holds on Free, which has a separate 1,000-call internal budget, but on Paid
internal and external subrequests share the single 10,000 limit. And `worker.ts`'s comment described
`waitUntil`, which the file no longer contains — it now reads as a prohibition against reaching for
it, which is the durable form of that warning.

**Surfaced, not fixed:** neither `scripts/seed-lib.ts` nor the profile-save enrichment insert in
`src/app/api/user/profile/route.ts` writes `last_refresh_attempt_at`, so a title they insert looks
due for a refresh the moment it lands. The seeder is the one that matters: it is an
`INSERT OR REPLACE` over the whole catalog, so a re-seed resets every attempt stamp the cron has
written. The profile route only enriches ids its own existence check found missing, so it never
replaces a live row. Both files belong to other groups' scope; filed as follow-up.

### G4 — second review round

A second independent review checked the first round's fixes and swept for what it missed. It
confirmed `rewindOneWeek()` is sound (a uniform shift of both stored columns is order- and
difference-preserving for a predicate and an ORDER BY that only compare stored values against
`now`), reproduced the four-test kill on a reverted query, and re-ran each recorded gate number
from its own commit. Three things came out of it:

**The 7-day window was not tested.** Every fixture was either 2020 or an hour ago, so
`sqliteIsoNow("-7 days")` could be changed to `-1 days` or `-30 days` with all tests still green —
a wrong window would ship either 7× the TMDB spend or a catalog that never sweeps. There is now a
boundary case with rows at 6 and 8 days; it fails under both of those mutations.

**A false claim in this log, corrected above.** The profile route's `INSERT OR REPLACE` cannot
overwrite a live `titles` row, because the ids it enriches are exactly the ones its own existence
check did not find. The seeder is the writer that genuinely resets attempt stamps on every re-seed.

**Residual edge, in spec but worth naming.** A permanently-failing title's attempt stamp ages out on
the same 7-day cadence as everyone else's, so 200 or more permanently-failing titles would starve
the sweep again — the same failure class as B6 at a higher threshold. The plan's contract ("a
permanently-failing title consumes at most one slot per 7 days") is met; a catalog that ever
approaches that threshold needs a different mechanism, such as backing off per consecutive failure.

### G4 — final gate numbers

The per-task numbers above were observed at the commits that produced them, on the PREP commit this
branch first forked from. PREP moved on, so the branch was rebased onto its tip and everything
re-run there:

```
npx tsc --noEmit   clean
npm run lint       clean
npm test           59 files / 645 passed / 2 skipped
npx @opennextjs/cloudflare build   clean
```

645 = the PREP tip's 634 plus G4's 11 new cron cases (8 → 19 in `cron-handler.test.ts`). Still
exactly 2 skips, still only the three baseline `vite:dynamic-import-vars` warnings.

---

## 2026-08-01 - G2: matching engine + match route (10 tasks)

Branch `claude/rem-g2-matching`, stacked on `claude/rem-prep` (G2-6's failure-injection test needs
PREP-1). Nine commits, one per task. Gates green before each: `npx tsc --noEmit`, `npm run lint`,
`npm test`, plus `npx @opennextjs/cloudflare build` (exit 0) because `src/app/` changed.
**59 files / 699 passed / 2 skipped**, up from the 634 this branch inherited from PREP. Still
exactly the two `RUN_LIVE_EVALS`-gated skips, and only the three known
`vite:dynamic-import-vars` baseline warnings.

**What changed.** `removedTmdbIds`/`keptTmdbIds` are intersected against `getRecommendedTmdbIds` --
the ids this session actually recommended -- before they reach anything, because the next task
turns them into a pool primitive. `selectCandidates` takes a required `removedIds` set and filters
the whole pool before the referenced/fill split, so a rejected film cannot walk back in as a
member's own watchlist entry; no floor, an over-constrained brief fails honestly as
`thin_results`. The exclusion list is now built newest-first (`ORDER BY round_number DESC` plus a
flipped union order) and capped at 100 entries of its own rather than sharing the 50-entry title
cap. `POST .../match` gates on live `group_members`; the GET stays `session_members`-based on
purpose. `MONTHLY_MATCH_LIMIT=0` arms the kill switch. A 401/403 from Anthropic becomes
`MatchingError("provider_auth")` -> 503 with a `provider_auth_failed` log line. A titles-hydration
failure degrades to `{}` instead of throwing away a billed round. One `isMatchingResponse`
predicate guards both the write and the read path. The Anthropic client carries a 45 s request
timeout. Every user-derived string entering the prompt goes through one sanitizer, the two
free-text fields lost their surrounding quotes, and the guardrail now covers the system prompt --
where `steeringNote` and `refinementNote` actually live.

**Decisions taken.**

- *Exclusion cap 100.* ~10 tokens per `Title (tmdbId 12345)` entry against a 7-9K-token CANDIDATES
  block, so ~1,000 tokens, ~11-14% of it. The reachable legitimate ceiling is 10 rounds x 7 picks
  = 70, so every honest list fits under the cap with headroom.
- *Timeout 45 s.* Three times the top of the design doc's 5-15 s budget. The SDK retries timeouts,
  so worst case is 90 s per attempt; `runMatching` retries only on `malformed`, which is a fast
  failure, so the pathological ceiling is 180 s -- down from a ~20-minute tail.
- *`provider_auth` is a new kind, not a reused one.* `MATCHING_ERROR_HTTP` is a
  `Record<MatchingErrorKind, ...>` so `tsc` forces the entry; `ERROR_FRAMING` is a `Map` with a
  fallback that already carries non-`MatchingErrorKind` keys, so the UI absorbs an addition. No
  existing kind is honest for a revoked credential -- `overloaded` and `timeout` both promise a
  retry that can never work.

**Gotchas found.**

- Writing `sanitizePromptText`'s control-character class with explicit `\u` escapes matters, and
  the plan says so for a reason: the first attempt landed *literal* control characters in the
  source, which are invisible in review.
- Two route-test fixtures removed a tmdb id the session had never recommended -- a state the real
  client cannot produce once provenance is enforced. Updated rather than worked around
  (testing-pitfalls section 7).
- Filtering the pool exposed a third fixture whose stubbed model response named a removed title;
  that one is the fix working, and the fixture now names only surviving candidates.
- `src/app/results/[sessionId]/page.test.tsx`'s 60-item removed-id test times out under parallel
  load. It fails on the untouched baseline too -- environmental, not this branch.

**Plan defect.** G2-9's prescribed assertion for the quoted free-text fields -- "the total count of
double-quote characters is exactly one more than for a benign value" -- passes against the
*unfixed* code: two wrapping quotes plus one injected is also "benign plus one". Both tests were
strengthened to assert the new unquoted labelled line, and to pin the benign quote count at zero.

**Cross-group note.** G2-4's membership gate makes G3-5's `__solo__` guard in `leaveGroup` load
bearing: `leaveGroup` currently accepts any group id, so leaving your own `__solo__` group would
now revoke matching on your own solo sessions. G3-5 is marked droppable in the plan; it should not
be dropped while this gate is in place.

---

## Repo hygiene — log merge strategy and a contended-timeout fix (2026-08-01)

Two recurring costs from running eight remediation groups in parallel, fixed at the root.

**`dev/implementation-log.md` now merges with `union`.** Every group appends a section at the end,
so every rebase conflicted on the same file even though no two entries overlapped semantically.
Five such conflicts were resolved by hand during the remediation campaign, and one of those
resolutions briefly emptied the file (a `sed` built from a zsh array read `${M[0]}`, which is unset
in zsh's 1-indexed arrays, so the command degenerated to a bare `d` that deleted every line — the
file was restored with `git checkout --merge`). Union resolution keeps both sides instead. Ordering
within the file carries no meaning, so a merged result is always correct; the only failure mode is
a duplicated line when two branches edit the same one, which is visible and harmless.

**`results/[sessionId]/page.test.tsx`'s 60-click case: 20s budget -> 60s.** Four separate agents hit
it, and it timed out once against unmodified `dev`, so it was never that branch's regression. It ran
between 12s and 24s on a machine hosting several concurrent suites. The assertion is deterministic;
the budget is now set clear of the contended upper end rather than the quiet-machine time, per the
project's standing rule to give heavy jsdom tests real headroom rather than trimming the assertion.
## G1 — Auth: the rotation race and the interrupted rotation (B1, B4)

**Branch:** `claude/rem-g1-auth`. **Merge classification:** `Review — auth code`. Depends on PREP.

One change to `src/lib/auth.ts`, plus `migrations/0002_session_rotated_at.sql` and the pending-
migrations list in `docs/deploy.md`. **Zero route files touched** — all 13 `authenticateRequest`
call sites are byte-identical, and `user: null` still means exactly "unauthenticated".

**What rotation did:** `DELETE FROM sessions WHERE token_hash = ? RETURNING …`, then a
`SELECT email FROM users`, then an `INSERT` of the replacement. B1 was the loser of a concurrent
claim getting `{user: null}` → 401 → landing-page redirect, deterministic for any client-side
navigation into `/ritual` (three simultaneous authenticated fetches) past the 15-minute session-
cookie window. B4 was a throw anywhere in that window destroying a 90-day session with no
compensation, outside every route's `try`, wedging the user at 401 permanently.

**What it does now:** read the row and the email in one `JOIN` before any write; claim with one
`db.batch` of `INSERT … SELECT` + `UPDATE … SET rotated_at`, identical predicates, the INSERT's
`meta.changes` as arbiter; the loser re-reads and, inside 30 s, authenticates with **no Set-Cookie**;
the winner prunes its own user's out-of-grace spent rows outside the batch.

**Decisions:**
- **The loser never mints a token.** It cannot be handed the replacement — the plaintext exists only
  in the winner's `Set-Cookie` — so retry is structurally impossible, not slow. Minting it a second
  token would leave a `/ritual` fan-out holding three unreferenced 90-day refresh tokens.
- **The grace window is decided from a re-read, never from the pre-claim read.** In the real race
  the loser reads *before* the winner's `UPDATE`, so its `rotated_at` is `NULL`. Proven by mutation:
  substituting the pre-claim value fails exactly one test, the seam test below, and nothing else.
- **Both claim statements carry `expires_at`.** Dropping it from the mark reintroduces the wedge —
  proven by mutation: the arbiter's consistency check throws.
- **The prune is scoped to `user_id`** (rides `idx_sessions_user`, covers every row this request
  could have made) and sits outside the batch in its own `try/catch`.
- **The escaping exception is accepted, not fixed.** The batch removes the *state* loss, so a blip
  is transient and a retry works; it still surfaces as a raw 500 because `authenticateRequest` runs
  before each route's `try`. Catching it to clear cookies would sign users out on a blip.

**Gotchas:**
- **The plan's prescribed sequential loser test cannot distinguish the correct fix from the
  `rotated_at`-reuse bug the plan itself boxes as "the highest-risk line in the task."** Called
  twice in a row, the second call's own pre-claim read already sees `rotated_at` set. A test-local
  `withWriteAfter` helper runs a competing rotation at one named seam — immediately after the code's
  pre-mutation read — which is the only construction that separates them. It asserts `firedCount()`
  for the same reason `injectedFailureCount` exists.
- **`withWriteAfter` is a deterministic interleaving, not concurrency.** The fake D1 is synchronous
  (testing-pitfalls §5). Nothing here proves two requests can reach the claim together; that stays a
  review check.
- **The prescribed grace-expiry test could not fail pre-fix** — the pre-fix code returned null for
  every already-claimed token. It would also have passed with the spent row gone entirely, in which
  case the window is never evaluated. It now asserts the spent row is present and marked first.
- **Two existing rotation tests asserted `oldSession` is null.** The spent row deliberately survives
  now; updated, not deleted. One of them used `expect(…).not.toBeNull()`, which a deleted row
  satisfies as `undefined` — replaced with a `typeof` check.
- **Rotation accumulates rows where it used to stay level.** The prune bounds it; both the prune and
  the requirement that a failed prune not roll back the rotation are covered.
- **`docs/deploy.md`'s `### Pending migrations` subsection already existed** — an earlier group
  created it, though the plan assigns that to G1, so the "highest-consequence documentation edit in
  the campaign" reduced to one bullet plus one command under a heading that was already right.
- **The migration list needed reordering on rebase.** G4's `0003` landed mid-flight, and a plain
  rebase left `0002` sitting below it. The list is explicitly numeric-order; fixed while resolving.
- **No fallback on `meta.changes`.** `?? 0` reads an absent count as a loss — but the batch has
  already committed by then, so the winner would skip `setAuthCookies` and the replacement's
  plaintext, the only copy, would never reach the client, signing them out 30 s later. `D1Meta.changes`
  is a required `number`; the type is the contract.

**Boundary extension — logout, fixed on coordinator decision.** `src/app/api/auth/logout/route.ts`
sits outside G1's declared file list (§1.1). It was reported rather than edited, and the coordinator
ruled: fix it in this PR, because it is a regression this change introduces rather than pre-existing
residue. Before G1 the `DELETE … RETURNING` removed the predecessor row the instant it was spent, so
logout had nothing to miss; the grace window deliberately keeps that row alive, which means a
logged-out user's *previous* refresh token stayed valid for up to 30 s after they clicked the button.
Two independent readers found it, which is a signal about how obvious it looks later. Every other
group has merged and nothing else is in flight, so there is no conflict risk.

The fix deletes that user's spent rows alongside the presented one, in one batch. **The predicate is
`user_id = ? AND rotated_at IS NOT NULL`, not all-rows-for-this-user**: spent rows are unusable
outside their grace window, so removing them cannot disturb a session another device is actively
holding, which a blanket delete would. Batched with the existing delete so a partial failure cannot
report a clean logout while leaving a graced token behind. **Accepted edge, recorded at the call
site:** another device inside its own grace window gets a 401 and re-authenticates — an explicit
logout should invalidate aggressively.

`src/app/api/auth/logout/route.test.ts` is new (the route had no tests). Four of its six cases fail
against the branch as it stood before the fix. Three mutants, all killed by exactly one test each:
un-batching the pair fails the atomicity case, dropping the `user_id` scope fails the other-user
case, dropping `rotated_at IS NOT NULL` fails the other-device case.

**Reported, not fixed (going to Sam as-is):**
- **`MAX_SESSIONS = 10`** (`src/app/api/auth/google/callback/route.ts:15`) counts spent rows toward
  the cap. Eviction is `ORDER BY created_at ASC`, so spent rows go first, and the prune is
  user-scoped — any rotation on any device clears that user's out-of-grace rows. Bounded, no change.
- **A one-millisecond boundary.** The read treats `expires_at === now` as unexpired while the claim
  predicate `expires_at > ?` does not match it, so that exact millisecond yields a 401 with cookies
  intact instead of a clean sign-out. Self-healing on the next request. `>` is what the plan pins.

**Review rounds.** Three self-review rounds (correctness against the spec, adversarial/security,
test quality by mutation) plus one independent fresh-agent round. The independent round found the
`?? 0` fallback above, the logout residue below, the unasserted expiry bound inside the grace check
(now covered and mutation-killed), two temporal comments, and that `withWriteAfter` implemented only
`prepare`/`batch` so an unseamed `exec` would have failed as "not a function". It independently
reproduced both mutation results and confirmed zero route diffs, no fake concurrency, no secret in
any log or error, and no account-existence oracle.

**Quality checks:** `npx tsc --noEmit` clean, `npm run lint` clean, `npm test` 61 files /
832 passed / 2 skipped (baseline on `origin/dev`: 816), only the 3 pre-existing
`vite:dynamic-import-vars` warnings, `npx @opennextjs/cloudflare build` clean. **12 of the file's 36
tests fail when `src/lib/auth.ts` alone is reverted to `origin/dev`** — measured by running the
suite that way, not reasoned about. A 5-mutant study over the fix kills all 5: the pre-claim
`rotated_at`, the mark's dropped `expires_at`, the grace check's expiry bound, the prune's
`try/catch`, and the prune itself.

---

## Session handoff — autonomous remediation session (2026-08-01)

`dev/handoff-2026-08-01.md` supersedes the 2026-07-28 handoff for current state. Records the final
gate run on `dev` @ 80acad9 (tsc clean, eslint clean, 832 passed / 2 skipped across 61 files,
OpenNext build clean), the sixteen PRs this session merged, the outstanding queue, and the
guardrails added along the way.

The load-bearing lesson, recorded there in full: a class of plan defect survives adversarial plan
review and surfaces only when an implementer runs the prescribed test or a reviewer checks a
justification against reality. Every one of the eight remediation groups found at least one. In each
case the code was correct and the *justification* was wrong — the failure mode that ossifies in a
comment and outlives anyone who could question it.

---

## Plan tier confirmed — Workers Paid (2026-08-01)

Sam confirmed the Cloudflare account is on Workers Paid, which closes the last standing question from
the 2026-07-28 handoff. `docs/deploy.md`'s plan-tier section changes from a pre-deploy checklist item
into a recorded ✅, and the handoff's Tier-3 entry says the same. `STALE_TITLES_LIMIT` stays at 200.

The reasoning is kept rather than deleted, because it is not dead weight: it documents why the
constant is not a tuning knob, and it still applies to a second environment or a change of account.
Added alongside it the one figure that must not be trusted from memory — Paid was capped at 1,000
subrequests per invocation until 2026-02-11, and two independent reviews of this code reasoned from
that stale number and reached opposite conclusions about this very constant.

---

## Removed-ids cap test: structural cost, not a timeout (2026-08-01)

`"never sends more removed ids than the route will accept"` in
`src/app/results/[sessionId]/page.test.tsx` was the heaviest test in the suite. Its 60-item fixture
was correct; the loop over it was not. Each of the 60 remove-clicks re-ran
`screen.getByRole("button", { name })` over the whole document, and an accessibility-tree scan is
the most expensive operation available in jsdom — so the click loop cost grew with the square of
the fixture. Querying the remove controls once, scoped to the picks tabpanel, and clicking from
that array took the isolated test from 2671ms to ~950ms and the file from 5.49s to ~2.8s. The
explicit budget came down from 60000ms to 10000ms.

Measured, not assumed: shrinking the fixture from 60 to 56 saved ~20ms once the queries were fixed,
so the fixture stays ten clear of the 50-id ceiling. A fixture that only grazes the cap proves
less. The 60 React re-renders that remain are inherent to clicking 60 controls and are what the
10000ms budget (>10x the measured time) covers on a contended CI runner.

The assertion was strengthened rather than trimmed: it now pins both ends of the surviving window
(`[0] === 1010`, `[49] === 1059`). Verified by mutation — deleting the cap fails on the length
assertion, and flipping `slice(-50)` to `slice(0, 50)` fails on `expected 1000 to be 1010`. No
sibling test in the file has the same re-scan-per-interaction shape; the only other loops advance
fake timers or walk three views over a two-item fixture.
## Follow-up: title writers stamp `last_refresh_attempt_at` (2026-08-01)

Branch `claude/seed-refresh-stamps`, off `dev` @ 0c61f84. Filed by the G4 cron agent as outside its
ownership: migration `0003` added `titles.last_refresh_attempt_at` and the weekly cron selects
candidates on it (`WHERE last_refresh_attempt_at IS NULL OR ... < now-7d`), but the two writers that
build a whole `titles` row omitted the column, so every row they wrote came back NULL — instantly
due for refresh despite having been fetched from TMDB seconds earlier.

**Both writers changed.** `scripts/seed-lib.ts` (`TITLES_COLUMNS` + `titleToInsertStatement`) and the
enrichment insert in `src/app/api/user/profile/route.ts`. Both now write `now` into
`last_refresh_attempt_at`, the same value they already write into `last_refreshed_at`.

**Why `now`, and why the same value as `last_refreshed_at`.** The column means "when did we last try
TMDB for this row", and both writers only reach the insert *after* a successful `fetchMovieDetail`.
The attempt and the success are the same event, so any value other than `now` would be a claim about
history that did not happen. Migration 0003's backfill (`SET last_refresh_attempt_at =
last_refreshed_at`) says the same thing for pre-existing rows; these writers were simply not updated
to hold the invariant it established. Copying `last_refreshed_at` and writing `now` are the same
thing here precisely *because* both writers set `last_refreshed_at = now` — that equivalence is a
property of these two call sites, not a general rule. The cron is the counter-example that proves
it: on its failure path it advances the attempt stamp and deliberately leaves `last_refreshed_at`
alone, because `asOfNote()` renders the latter to users.

**The `INSERT OR REPLACE`-over-an-existing-row case, considered separately.** The worry is a row
whose attempt stamp is *newer* than its refresh stamp — a title the cron has been failing on for
weeks. Overwriting that with `now` discards the failure history. It is still right: the seed just
succeeded where the cron kept failing, so the history is not lost, it is obsolete. Nothing keys off
the gap between the two stamps except the staleness predicate, and re-arming that predicate for a
row we just refreshed would be the bug, not the fix. Preserving the older stamp via
`COALESCE`/upsert would also be strictly worse than the pre-0003 behaviour, where a re-seed left the
catalog not-due for a week. Rejected as unnecessary complexity for a strictly worse outcome.

**Nothing was left unchanged for symmetry's sake.** The profile-route writer has a far smaller blast
radius (one row per hand-added title, and its `OR REPLACE` clause is effectively unreachable — the
insert only runs for ids a `SELECT` just proved absent), but it is the same defect and the same
one-token fix, and the invariant "every writer of a `titles` row sets both stamps" is worth more
intact than the change costs. `src/lib/cron-handler.test.ts` already documents the sibling invariant
for `last_refreshed_at` in a fixture comment.

**Not touched:** no new migration (0003's backfill already covers rows written before this change,
and rows written after it are correct at insert time), and no change to the cron's predicate or
ordering.

**TDD.** Three new assertions written first and watched fail: the seed round-trip returned `null`
for `last_refresh_attempt_at`; the re-seed-over-a-stamped-row case returned `null`, proving the
`INSERT OR REPLACE` clears it rather than leaving it; and the end-to-end check — seed a title, run
`runWeeklyRefresh` — failed with the cron fetching the freshly-seeded title
(`expected "vi.fn()" to not be called at all, but actually been called 1 times`). That third test
uses the real cron query rather than restating the predicate, so it cannot drift from it. The
profile-route assertion (`expect(row?.last_refresh_attempt_at).toBe(row?.last_refreshed_at)`) failed
`expected null to be '2026-...'`. Two pre-existing exact-SQL assertions in `scripts/seed-lib.test.ts`
also needed the new column in their expected string.

**Quality checks:** `npx tsc --noEmit` clean, `npm run lint` clean, `npm test` 61 files / 835 passed
/ 2 skipped (baseline 832 — the 3 new tests), only the 3 pre-existing `vite:dynamic-import-vars`
warnings, `npx @opennextjs/cloudflare build` clean.
## Profile-save enrichment ceiling (2026-08-01)

`PUT /api/user/profile` refused any save carrying more than 10 tmdb ids absent from the local
`titles` table. `/api/titles/search` merges live TMDB hits into the catalog, so catalog-new titles
are ordinary search output, and the ritual's "Continue →" is the only way past step 0 — a first
profile with 11 new titles dead-ended on a 400 that named no remedy.

**What the value was.** Nothing reasoned. Task 5.4 of the Phase 1 plan wrote "Cap: more than 10
unknown ids in one PUT → 400" with no justification; plan-review round 2 asked only what happens
*above* the cap, never what the cap should be; the bug hunts and the remediation plan both treated
the constant as fixed ("Do NOT change `MAX_UNKNOWN_IDS_PER_PUT`" was scope control, not a defence
of 10).

**What one unknown id costs — measured, via a throwaway probe over the fake D1 with a 50 ms fetch
stub, not inferred:** exactly 1 TMDB subrequest (`fetchMovieDetail` folds keywords, credits and
watch/providers into `/movie/{id}?append_to_response=…` — 10 ids produced 10 distinct URLs) and
exactly 1 D1 write. Max concurrent fetches: 1. Wall time is purely additive: 10 ids × 50 ms =
519 ms. The existence probe stays at 1 chunked read regardless.

**Which limits bind.** Not subrequests: Workers Paid allows 10,000 per invocation (default,
raisable to 10M), so the structural worst case of 100 is 1% of the allowance. Not CPU: time spent
awaiting a fetch is not billed as CPU, and the default ceiling is 30 s. Not duration: HTTP-triggered
Workers have no wall-clock limit. Not TMDB's rate limit: a sequential loop cannot exceed ~1/RTT.
What binds is user-visible latency on a blocking button, plus the one platform edge worth recording
— a runtime update gives in-flight requests a 30 s grace period, so a save that runs longer can be
terminated. Measured transport floor to `api.themoviedb.org` from this machine: 45–53 ms on a warm
connection, 84–115 ms cold; a real authenticated detail document is larger and slower than the 401
that floor was measured against.

**New value: `MAX_UNKNOWN_IDS_PER_PUT = MAX_TITLE_LIST_ENTRIES` (50).** Units are enrichments per
save — one TMDB round trip plus one D1 write each, taken sequentially. Derived rather than picked:
validation already bounds the referenced set at 2 × 50 = 100 ids before any TMDB work happens, so
the enrichment ceiling is half the structural maximum, and holds the enrichment phase to roughly
8–13 s at a conservative 150–250 ms per id instead of 15–25 s. Reaching it needs a save in which
more than fifty titles across both lists are new to the catalog; ordinary editing cannot.

Not done, deliberately: the enrichment loop stays sequential. Concurrency is the actual fix for the
latency this ceiling only bounds, and it belongs with the loop, not with the cap. The performance
audit already carries this path as the app's most latency-visible request.

The 400 body keeps `unknownIds`; the message now names the limit and a remedy — *"A save can add at
most 50 titles that aren't in our catalog yet — save some, then add the rest"*. Naming the offending
titles was considered and rejected: it would need the search endpoint to report catalog membership
per result.

**Tests.** Two new: a 50-unknown-id save succeeds with 50 fetches, 50 title rows and a saved profile
(failed before the change with `expected 400 to be 200`); and the 51-id boundary asserts the exact
message (failed with `expected 'More than 10 unknown titles in one sa…' to be 'A save can add at
most 50 titles that…'`). The ceiling test absorbed the old >10 test's "profile row is not saved"
assertion rather than duplicating the branch. The referenced-order test now needs 51+ unknown ids to
reach the 400, so its fixture is 97 *descending* unknown ids with three known ids spliced between
them — an ascending fixture would agree with index-ordered D1 results and prove nothing.

**Quality checks:** `npx tsc --noEmit` clean, `npm run lint` clean, `npm test` 61 files / 833 passed
/ 2 skipped (baseline 832), only the pre-existing `vite:dynamic-import-vars` warnings,
`npx @opennextjs/cloudflare build` clean.

## 2026-08-01 — E2E smoke verification of the merged Phase 1 remediation (`claude/e2e-smoke`)

First pass exercising today's 22 behaviour changes as a **running application** — `wrangler dev` on
the OpenNext build, port 8795, real D1 and real secret bindings — rather than through unit tests and
jsdom. Full write-up: `dev/reports/2026-08-01-e2e-smoke-verification.md`.

**Seven of eight items passed outright**: the B7 kill switch refuses locally with zero outbound
Anthropic calls (proved by the absence of the `provider_auth_failed` log line and a 5.9 ms
response), and `-1` / `abc` / unset all fall back to 2000 rather than reading as unlimited (proved
at exactly 2000 rows this month); B7b maps a real Anthropic 401 to `503 kind:"provider_auth"` with
the operator log line; G1's logout revokes a predecessor that was authenticating 128 ms earlier
inside its grace window, while another device's active session stays 200; B2 gives an ex-member 403
`left_group` on POST while GET still returns the round, and leaving a `__solo__` group is a no-op;
B15 survives five simultaneous cold-start solo creates with one group and one membership row; 0001
→ 0004 apply from an empty state to 13 tables with both new columns and all four 0004 index
changes; the results page renders every tab from a seeded round and degrades to "Nothing picked yet"
on a malformed `ai_response` instead of crashing.

**One defect found and fixed here, TDD.** `getRecommendedTmdbIds` is a third read of
`recommendations.ai_response` and the only one B13 left unguarded. A stored blob whose
`recommendations` is present but not iterable threw `TypeError: number 5 is not iterable` out of the
match route into the generic handler, so `POST /api/movie-sessions/[id]/match` returned
`500 {"error":"Match failed"}` while `GET` on the same session degraded correctly to
`"response":null`. That disagreement is the "one bad response bricks the page forever" shape B13
existed to close: the results page offers **Find our match →** as the recovery affordance, wired to
the path that 500s. Fixed with `if (!Array.isArray(parsed?.recommendations)) continue;` —
`Array.isArray` rather than `isMatchingResponse`, deliberately, because this builds a *provenance*
set and the existing `Number.isInteger(rec?.tmdbId)` guard shows the intent is salvage: the strict
predicate would discard a whole round's ids over an unrelated field and silently drop the user's
keep/remove intent. Verified on the live Worker after a rebuild — the same POST now reaches the
provider and returns 503 instead of 500.

**Left for Sam, not changed.** The brief for this pass asked for `provider_auth` to render its own
UI framing rather than the `overloaded`/`timeout` "lie-down" copy. The merged plan asks for the
opposite, verbatim, at
`dev/plans/2026-08-01-phase1-bug-hunt-remediation-plan.md:1616`, and both the route and the client
map carry written justifications for the shared copy. The code follows the plan; the brief and the
plan disagree with each other. Recorded so it is not double-reported.

**Blind spots, all credential-shaped.** No Anthropic key, so no successful matching round was ever
produced: `parseMatchingResponse` on real output, the `malformed` / `thin_results` / `timeout` /
`overloaded` / `rate_limited` kinds, `PhasedLoading`, real round persistence and the refinement loop
are unverified. No TMDB token, so profile enrichment's success path, `detailToTitle`, and the whole
cron/weekly-refresh path (which is what `0003`'s `last_refresh_attempt_at` serves) are unexercised.
Sessions were minted, so the Google OAuth routes, state/verifier cookies and first-login user
creation were never walked. Also untouched: join-by-code and its rate limiter, account deletion, and
anything deployed (`isSecure` was false throughout, so the `Secure` cookie attribute never emitted).

**Quality checks:** `npx tsc --noEmit` clean, `npm run lint` clean, `npm test` 61 files / 837 passed
/ 2 skipped (baseline 836, +1 for the new regression test), `npx opennextjs-cloudflare build` clean.
---

## Partial-tolerant profile enrichment (`claude/enrichment-partial-failure`)

**The dead end.** `PUT /api/user/profile` enriched every referenced tmdb id the catalog didn't have
by fetching it from TMDB. A single failure — a deleted id that 404s, a transient 5xx, a network blip
— returned a 400 and wrote *nothing*: the titles that resolved perfectly well, and every tag
selection, which never touches TMDB. Reachable in ordinary use, because `/api/titles/search` merges
live TMDB search hits into the local catalog, so a user can pick an id that later 404s. In the
ritual it dead-ended "Continue →" at step 0 with an error naming no remedy. Raising
`MAX_UNKNOWN_IDS_PER_PUT` from 10 to 50 (PR #28) multiplied the chances of one dud id by five.

**The fix.** Enrichment is now partial-tolerant. Ids that fail are dropped from `comfortTitles` and
`watchlist` *before* the profile row is written — so `profiles` still never references a tmdb id
with no `titles` row, which is the invariant enrichment exists to hold — and come back in the
response as `skippedTitles: [{ tmdbId, reason }]`. `reason` is `"not-found"` for a TMDB 404 and
`"unavailable"` for everything else (5xx, network, a refused D1 write), distinguished off
`TmdbError.status`. The two need different remedies, so the reason has to travel with the id. When
nothing was skipped the key is absent and the body is byte-identical to before.

**All unknown ids failing is deliberately not an error.** The tempting rule — "if none of what you
added landed, refuse" — fires hardest in exactly the case being fixed: with one unknown id, one
failure *is* 100%, so a single dud would still take the whole save down and lose the tag edits with
it. "All failed" is not a distinct kind of failure, it is the same per-title failure N times. The
route therefore always persists and always reports; the *message* carries the distinction the user
actually needs (permanent vs. transient).

**Surfacing.** `saveProfile` returns `{ error, notice }` — a save can land and still have dropped a
title, so the two are separate fields, not alternatives. `notice` is phrased in `session-flow.ts`
next to the existing `GENERIC_ERROR` copy: one clause per reason present, naming up to three titles
then counting the rest ("Whiplash, Amelie, Moonlight and 2 more aren't in TMDB anymore…"). Both the
profile editor and the ritual render it in an **always-mounted** `aria-live="polite"` paragraph,
copying the picker-cap regions in `quick/page.tsx` and `TitleSearch` — a polite region added to the
page at the same moment as its text announces inconsistently. The ritual advances as normal; the
notice sits beside the step content and travels with the user. The profile editor suppresses its
bare "Saved" while the notice is up, since the notice says "Saved" itself and two polite regions
would talk over each other, and clears it on the next edit.

`text-amber` for the notice: DESIGN.md's semantic table maps `--warning` to amber, and it reads
9.04:1 on midnight. Every other `text-amber` in the app is a link, so this is the one non-link use
outside `rough-day-toggle`; flagged for Sam rather than assumed.

**Not done, deliberately:** the enrichment loop stays sequential (out of scope, and the separate
latency change the cap only bounds), and the client does *not* strip skipped titles from the
editor's draft — keeping the chip means one tap to retry a transient failure or to remove a
permanent one, and the notice already names it, so nothing is silent.

**Tests.** Three drove the route change and failed on the pre-change code with
`AssertionError: expected 400 to be 200`: one dud among good ids (good titles land, tags survive,
dud reported, `profiles` has no dangling reference), a 404 and a 503 in the same save yielding
different reasons, and every unknown id failing still persisting the tags. A fourth pins that a save
with no unknown ids returns exactly `{ profile }` and calls TMDB zero times. The old
"returns 400 listing failed ids … and saves nothing" test was rewritten rather than deleted — it
encoded the behaviour being changed. Three UI tests (profile editor: naming and remedy, and the
notice clearing on the next edit; ritual: advancing while naming the dropped title in a polite
region) failed with `Unable to find an element with the text: /^Saved\./`. Six new `session-flow`
tests cover the phrasing: each reason alone, both together, pass-through of a real error, and the
three-name cap — whose fixture is deliberately non-alphabetical so "the first three survive" cannot
look self-evidently right (testing-pitfalls §4, truncation direction).

**Quality checks:** `npx tsc --noEmit` clean, `npm run lint` clean, `npm test` 62 files / 848 passed
/ 2 skipped (baseline 61 / 836 / 2), only the pre-existing `vite:dynamic-import-vars` warnings,
## Poster `srcset` + `sizes` (branch `claude/poster-srcset`)

`Poster` requested a single fixed TMDB width — `w342` for the picks list, `w92` for the
title-search thumbnail — regardless of device pixel ratio. It now emits the TMDB poster ladder as
`srcset` (`w92, w154, w185, w342, w500`, each with a `w` descriptor) plus a `sizes` string
describing the box.

**Layout evidence, read out of the compiled stylesheet (`.open-next/assets/_next/static/chunks/*.css`),
not inferred.** `sm` compiles to `@media (min-width:40rem)`; the picks-list row compiles to
`grid-template-columns:minmax(0,14rem) 1fr` with `.sm\:grid-cols-\[13rem_1fr\]` →
`grid-template-columns:13rem 1fr`; `--spacing:.25rem`, so the title-search `w-8` span is exactly
`2rem`. So the poster column is at most 14rem below 40rem and exactly 13rem above it, and the
thumbnail is 2rem. `sizes` is written in the same units the grid uses (`rem`, and `40rem` rather
than `640px`) so the two cannot drift if the root font size changes.

- default `sizes="(min-width: 40rem) 13rem, 14rem"` — the picks-list card
- `TitleSearch` passes `sizes="2rem"` — one line, the only call-site change, and it is required:
  left on the default the browser would fetch a poster-sized variant for a 32px thumbnail.

**The ladder stops at w500 deliberately.** Real `Content-Length` from `image.tmdb.org`: w92 6.2 KB,
w154 14.1 KB, w185 15.7 KB, w342 44.7 KB, w500 87.1 KB, w780 162.6 KB. w780 would only ever be
selected by a phone at DPR 3, which is 163 KB for a 224px box against 87 KB at w500 for 2.2×
density.

**Honest accounting: this costs bytes on retina, it does not save them.** The audit
(`dev/reports/2026-08-01-performance-audit.md` §6.3) predicted "roughly halving poster bytes on
DPR-1 desktop". That does not survive contact with the actual column: the box is 208 CSS px, and
the smallest candidate covering 208 device px is `w342` — `w185` would be upscaled. So DPR-1 keeps
`w342` and saves nothing, while DPR-2 moves `w342 → w500`, about +42 KB per poster, ~+250 KB across
a six-pick list. What the change actually buys is correctness of resolution: today a DPR-2 phone
renders `w342` into a 224px box at 1.53 device-px per CSS px. Title search is unchanged in practice
(`w92` at DPR 1–2, `w154` at DPR 3). Anyone who wants the bytes back should cap the ladder at
`w342`, which reduces this to a no-op for the picks list.

**Verification.** The attributes are asserted in jsdom and are correct by construction; **actual
variant selection is not verified in a browser.** jsdom has no layout and never evaluates `sizes`,
and every `Poster` call site is behind auth (`/results/[sessionId]`, `/profile`, `/ritual`), so a
real render would need a seeded, authenticated session. Not claimed as measured.

Preserved unchanged: the first-pick `priority` (eager + `fetchpriority=high`) and the comment
explaining it is *not* an LCP fix; unconditional `decoding="async"`; the no-poster `<div>` fallback,
which now also asserts it emits no `srcset`/`sizes`; and the `crossOrigin`-less `preconnect` in
`src/app/layout.tsx` — posters are no-CORS `<img src>` requests and TMDB's CDN sends no
`Access-Control-Allow-Origin`, so a CORS-mode preconnect would warm an unusable socket.

**Tests.** Four new, all confirmed failing first with `expected null to be …` — the attributes did
not exist. Two in `poster.test.tsx` pin the exact `srcset` string and the default `sizes`, one pins
a caller-supplied `sizes`, and one in `title-search.test.tsx` pins the thumbnail's `2rem`.

**Quality checks:** `npx tsc --noEmit` clean, `npm run lint` clean, `npm test` 62 files / 852 passed
/ 2 skipped, only the pre-existing `vite:dynamic-import-vars` warnings,
`npx @opennextjs/cloudflare build` clean. Rebased onto `dev` @ d99cf7c and all four re-run there;
against the a60483f the work started from, the counts were 61 / 840 / 2 (baseline 836, +4 new).
## Match route: collapsing the independent D1 reads (branch `claude/match-read-batching`)

Acting on **B3** of `dev/reports/2026-08-01-performance-audit.md`, whose thesis is that at this
app's data scale SQL execution time is irrelevant and the number of sequential D1 round trips is
everything. The audit found no `Promise.all` and no `db.batch` for reads anywhere in `src/lib` or
`src/app/api`.

**Measured first, with the statement recorder, not assumed.** One representative second-round match
request — two members with profile title ids, a first round supplying kept/removed provenance, the
request keeping one pick and rejecting another — issued **13 D1 round trips**. It now issues **7**.
The audit's own count (10–20, "5 independent reads") was taken before the live-membership gate and
the recommended-id provenance read existed, so the pre-change set is six independent reads, not
five, and the audit's line numbers are stale even where its analysis holds.

**The dependency analysis.** `getSessionForMember` binds only the session id and the caller's user
id; `isGroupMember` needs `session.groupId`, so those two are a genuine chain and stay sequential
and ahead of everything else. The next five bind the session id or nothing at all —
`roundNumberStatement`, `matchesThisMonthStatement` (no bind), `recommendedTmdbIdsStatement`,
`sessionMembersStatement`, `accumulatedRemovedIdsStatement` — and no mapper reads another's rows.
They are now one `db.batch` behind `getMatchRoundContext`. Everything downstream depends on that
batch: `selectCandidates` on the members and the removals, the title hydration on the members plus
the accepted kept and removed ids.

**`db.batch`, not `Promise.all`, deliberately.** D1 sends a batch as a single request, so the win is
a round-trip *count*; concurrent statements would still be five requests with only their waiting
overlapped, and no Cloudflare documentation guarantees that overlap the way `batch()`'s does. The
price is that a batch is a transaction: the three reads of `recommendations` now share one snapshot
and can no longer disagree about how many rounds the session has. That is a change in read
consistency, in the direction of more consistency, and it is the reason the authorization reads stay
outside the batch — an eager batch runs every statement, and gating reads must keep their own
failure ordering.

**The other collapse is deduplication, not parallelism.** The route hydrated title names three
times: the members' lists, then the kept ids, then the removed ids. They are now one `getTitlesMap`
over the union, and `formatTitleRefs` takes that map instead of a database handle. Same names, same
order, fewer rows on the wire — the union is never larger than the sum of the parts, so the chunk
count can only go down.

**Test harness, two supporting fixes.** The fake D1 ran every batched statement through `run()`,
which executes but discards rows, so any batched read came back empty while real D1 returns its
results; `batch()` now goes through `all()` and recovers the changes count from the connection's own
counters. And `recordStatements` recorded on `bind`, which missed `countMatchesThisMonth` (it binds
nothing) and counted statements that were prepared but never executed; it now records on execution
and exposes `roundTrips`, where a batch is the single request D1 sends it as.

**The failing test.** `costs one round trip per read the round genuinely needs` asserts
`expect(roundTrips).toHaveLength(7)` and first failed with
`AssertionError: expected [ [ { …(2) } ], [ { …(2) } ], …(11) ] to have a length of 7 but got 13`.
A behaviour test would have passed before and after and proved nothing, so the round-trip count is
the assertion. The companion test `returns the same round, response and titles it did before the
reads were collapsed` pins the response body and the prompt's KEEP/exclusion lines and member
blocks; it passed before the change, which is the point of it.

**What this does not prove.** The fake D1 is synchronous `node:sqlite` and cannot reproduce network
latency. The test proves the round-trip *count* fell from 13 to 7. It does not measure a wall-clock
improvement, and none is claimed — the wall-clock saving is six production D1 round trips, whose
size nobody can state until the app is deployed and the number is recorded.

**Also added:** `PLAT-2` in `docs/pitfalls/implementation-pitfalls.md`, so the pattern is a
convention rather than a one-off, as the audit asked.

**Not taken:** the audit's B4 (`SELECT *` at `src/app/api/movie-sessions/[id]/route.ts:34`
over-fetching `candidate_snapshot` and `ai_response`) is a real and trivial win, but that file is
another agent's and `src/lib/movie-sessions.test.ts` carries a deliberate copy of its query. Left
for its owner.

**Quality checks:** `npx tsc --noEmit` clean, `npm run lint` clean, `npm test` 62 files / 845 passed
/ 2 skipped (baseline 61 / 836 / 2), only the pre-existing `vite:dynamic-import-vars` warnings,
`npx @opennextjs/cloudflare build` clean.

**Post-merge addendum (`claude/e2e-smoke`).** `dev` advanced to `a40ddae` while this branch was
open. PR #31 (`claude/match-read-batching`) folded the offending read into `getMatchRoundContext`'s
`db.batch` and renamed it `toRecommendedTmdbIds` — carrying the unguarded
`for (const rec of parsed?.recommendations ?? [])` through **verbatim**, so the crash was live on
current `dev`, not only on the `a60483f` this branch was cut from. After merging `dev` in, the guard
was re-verified against the refactored code by temporarily reverting it: same
`TypeError: number 5 is not iterable`, passing again with it restored. The new regression test now
asserts through `getMatchRoundContext(...).recommendedTmdbIds`. Gates after the merge:
`npx tsc --noEmit` clean, `npm run lint` clean, `npm test` 63 files / 862 passed / 2 skipped.
**Scope caveat:** every measurement in the report was taken against `a60483f`; the three PRs `dev`
gained mid-pass (#29 enrichment partial-failure, #30 poster srcset, #31 match-read batching) were
not re-verified against a running Worker, and #31 changes how the match route reads D1.

---

## `claude/tier2-cleanup` — Tier 2 correctness items (2026-08-01)

Branched from `dev` at `5d76a38`. Baseline `npm test`: 63 files / 862 passed / 2 skipped.
Three of the four Tier 2 items in `dev/handoff-2026-08-01.md`; the fourth is analysis only.

### Item 1 — the per-user session cap counted rotation tombstones

**Where it actually lives.** The handoff and the brief both place `MAX_SESSIONS` in
`src/lib/auth.ts`. It was in `src/app/api/auth/google/callback/route.ts:15`, with the count and the
eviction inline in the OAuth callback and no test file anywhere near it. The constant and the
enforcement moved to `src/lib/auth.ts` as `MAX_SESSIONS` / `enforceSessionLimit(db, userId)` —
the callback now calls it and holds no session-lifecycle SQL. The move is what makes the change
testable at all; the route has no test harness.

**The semantics chosen: the cap counts sign-ins, not rows.** A row with `rotated_at` set is a
tombstone its replacement already superseded, kept alive only for the 30 s grace window and pruned
on the account's next refresh. It is excluded from **both** the count and the eviction set:

- Excluded from the count, because counting it charges the account for a place it does not occupy —
  the reported bug. One device's own rotations could evict another device.
- Excluded from the eviction set, because the two halves have to read the same population or the cap
  stops binding. A tombstone is *older* than the sign-ins beside it, so an unfiltered `DELETE`
  answering a filtered `COUNT` spends its one allowance removing the tombstone and leaves every
  sign-in in place.

Unchanged: which live session is evicted when there genuinely are more than ten (still the oldest by
`created_at`), the 15-minute JWT, the 90-day refresh expiry, and the rotation grace window.

**The failing tests.** `holds the cap against sessions a rotation has spent` — ten live sign-ins plus
two tombstones — first failed with

```
AssertionError: expected [ 'live-02', 'live-03', …(6) ] to deeply equal [ 'live-00', 'live-01', …(8) ]
-   "live-00"
-   "live-01"
```

i.e. two real devices evicted by two tombstones. `evicts the oldest live session when live sign-ins
exceed the cap` passes against the original code and exists to catch the half-fix; with only the
`COUNT` filtered it failed with `+ "live-00"` — eleven live rows surviving a cap of ten, because the
delete had spent itself on the tombstone. The third test pins the under-cap no-op.

### Item 2 — the transient-D1-exception-during-rotation 500: deliberately unchanged

Reconsidered on its merits, as asked, and **kept**. The reasoning, so it is not re-opened:

- **`user: null` is strictly worse, and the premise for preferring it does not hold.** `AuthProvider`
  (`src/components/auth-provider.tsx:37`) does `setUser(res.ok ? … : null)` — it collapses 401 and
  500 to the same signed-out state, as do `session-flow.ts:28,54` and `profile/page.tsx:136`. So
  returning `user: null` does not *avoid* bouncing the user; it bounces them identically while
  discarding the only signal that an infrastructure fault occurred. It buys nothing and costs the
  exception.
- **A typed result (503 "we couldn't check right now") is the right shape and cannot pay for itself
  here.** It means changing `authenticateRequest`'s return type at 13 call sites in 12 route files,
  *and* teaching `AuthProvider` and every page fetch to distinguish it — because nothing reads status
  codes that finely today. Until the client distinguishes them, a 503 is a 500 with a nicer number.
- **No session is lost either way**, which is the property that makes acceptance safe, and it is
  already pinned: `leaves the original session usable when the replacement insert fails` / `… when
  the rotation mark fails` / `… when the pre-rotation read fails` (`src/lib/auth.test.ts`) each
  assert the throw propagates, the row survives with `rotated_at` still NULL, and
  `injectedFailureCount(db) === 1`. B4's mandate was permanent session loss; it is gone.

No code change and no new test — the three above already cover it.

### Item 3 — `SELECT *` over `recommendations` on every results-page load

`src/app/api/movie-sessions/[id]/route.ts:34` now names `round_number, ai_response`, the only two
columns the response uses, and types the row `Pick<RecommendationRow, …>`. The row also carries
`candidate_snapshot`, the whole ~200-title pool the round was chosen from, which nothing downstream
reads. Identified in `dev/reports/2026-08-01-performance-audit.md`.

**The failing test.** `reads only the round columns it serves`
(`src/app/api/movie-sessions/[id]/route.test.ts`) records the executed SQL with
`recordStatements` and asserts the column list. First failure:

```
AssertionError: expected [ '*' ] to deeply equal [ 'round_number', 'ai_response' ]
```

A behaviour test cannot fail here — the response body is identical either way — so the assertion is
on the statement.

**The deliberate copy stayed in step.** `src/lib/movie-sessions.test.ts:745` carries a copy of this
query to prove the shape still resolves against `idx_recommendations_session_round`; it was updated
with the same column list, and its comment now points at the route test as the thing that pins the
columns (the copy pins the ordering and the index, and should not also try to pin the projection).

### Item 4 — the `users.name` scrub collateral: analysis, no code change

`dev/research/2026-08-01-name-scrub-collateral.md`. Recommendation: resolve member names at render
time from a structured reference rather than rewriting stored prose at delete time, landed with the
eval re-run that `PROMPT_VERSION = p1.1` already requires and while there are zero production rounds
to back-fill. If deferred, accept it and say so — a stop-word heuristic trades a visible garbling bug
for a silent privacy-promise failure for the users with the commonest names. Three corrections to the
framing are recorded there: the 2-character floor is not what contains this, the brief's suggested
"bound it to their own rounds" narrowing does not exist, and the accidental case (a user named Will
or Grace) is likelier and costlier than the adversarial one.

### Ownership note

`src/app/api/auth/google/callback/route.ts` was on the do-not-touch list, which was written on the
assumption that `MAX_SESSIONS` lived in `src/lib/auth.ts`. Item 1 is not implementable without it.
Both sibling worktree branches were checked and carry a zero-line diff from `5d76a38`, so the
collision risk was nil; the footprint there is one import and one call.

**Quality checks:** `npx tsc --noEmit` clean, `npm run lint` clean, `npm test` 63 files / 866 passed
/ 2 skipped (baseline 862), only the pre-existing `vite:dynamic-import-vars` warnings,
`npx @opennextjs/cloudflare build` clean.
## 2026-08-01 — `claude/refine-after-leave`: close every refinement affordance after leaving a group

**What was built.** O-1 from the e2e smoke report: a `left_group` refusal withheld the error
panel's "Try again" but left `RefinePanel`'s CTA posting to the same route, so it 403'd forever.
Reading the page turned up a **second control in the same class** — the `round === 0` branch's
**Find our match →**, gated by nothing at all, reachable because an ex-member can still read a
session that never matched.

**The design decision.** Gated at the page, not at either button. `results/[sessionId]/page.tsx`
derives `leftGroup = refineError?.kind === "left_group"` once, next to the existing `exhausted`,
and that one value feeds all three affordances. `runMatchRound` has exactly one caller, so this
is the whole surface. `RefinePanel` took a new `leftGroup` prop rather than reusing `exhausted`:
they are different facts and the copy differs — leaving takes the authority, not the budget, and
"that was the last round of the night" would be false. `leftGroup` wins when both hold.

**Disabled rather than hidden**, so the user can see *why*: the panel carries its own note, and
the no-round CTA sits directly under the `role="alert"` that names the reason. Both take the
canonical treatment for free — `primaryButtonClasses` already composes `disabledFillClasses` —
so nothing hand-spells a `disabled:` variant and `control-classes.test.ts` stays green. Confirmed
in a real browser (jsdom has no cascade): computed `rgb(45,53,72)` = slate on `rgb(139,149,168)`
= ash, `opacity: 1`. **Start over** stays live; it is the way out. Server gate, `left_group` kind
and error-panel framing untouched.

**The failing test.** Three tests first, all failing on the same claim —
`expect(regenerate().hasAttribute("disabled")).toBe(true)` →
`AssertionError: expected false to be true` (`refine-panel.test.tsx:130`). In the no-round test
the assertion above it already passed, which pins the failure to the live button rather than to a
broken error path.

**Re-verification (Part 7 of `dev/reports/2026-08-01-e2e-smoke-verification.md`).** The three PRs
the smoke pass could not cover were re-run against `wrangler dev` on port 8799 with real
bindings. **#31** (match-route `db.batch`): all four responses byte-identical to `a60483f`, with
`removed_ids_filtered` and a 10-round session used as external probes into the batch's
`recommendedTmdbIds` and `round` slices; `members` and `accumulatedRemovedIds` have no observable
short of a successful round and are recorded as unproven rather than assumed. **#29**: a mixed
save persists the good ids, reports the skipped ones, and leaves **zero** dangling
`profiles`→`titles` references across the whole DB. **#30**: full five-entry ladder in the served
DOM, and the `sizes` declaration matches the measured box (208 px = 13rem, 224 px = 14rem) with
`currentSrc` resolving to `w342` at DPR 1. No defect found in any of the three.

**Gotcha worth keeping:** `left_group` is only discoverable from a refusal — the GET serves an
ex-member `200` — so the affordance can only close *after* the first 403. Closing it earlier
needs the session GET to report live membership, which is a server change and was not taken.

**Quality checks:** `npx tsc --noEmit` clean, `npm run lint` clean, `npm test` 63 files / 865
passed / 2 skipped (baseline 862), `npx @opennextjs/cloudflare build` clean.

---

## Next queue planned — items 6-10 (2026-08-01)

`dev/plans/2026-08-01-next-queue.md` scopes the five items after the current wave. The shape of the
argument: Phase 1 is feature-complete, remediated and verified end to end, but has never been
*experienced* — every verification so far asked whether behaviour was correct, none asked whether the
thing is good to use on a phone by someone who has never seen it. Items 6-8 (first-run and unpainted
states, a design-system drift sweep, mobile/touch QA of the ritual) close that. Items 9-10 (dependency
review, cost model) are pre-public hygiene and the input to the spend decision the abuse-surface review
will surface.

Recorded as a decision rather than left as an omission: **executing Phase 2 is deliberately not in the
next five.** Building the rating loop before anyone has used the recommender would build on an
unvalidated base, and the plan's hardest questions are product judgments that need Sam. It should
follow his review of the design doc and the app actually shipping.

**Post-merge addendum (`claude/tier2-cleanup`).** `dev` advanced to `81a5eb5` while this branch was
open (PRs #33 refine-after-leave and #34 next-queue). Merged in; no conflict outside
`dev/implementation-log.md`, which the `union` driver resolved. Gates after the merge:
`npx tsc --noEmit` clean, `npm run lint` clean, `npm test` 63 files / 869 passed / 2 skipped,
`npx @opennextjs/cloudflare build` clean. GitHub did **not** dispatch CI when PR #35 was opened; the
merge commit's push did, and all four jobs pass on `bcd4f09`.
## Abuse surface audit + per-user rate limiting (`claude/abuse-surface`)

**What this closes.** Before this, exactly one entry point in the app limited *requests*:
group join. Everything else was bounded only by per-request ceilings — `MAX_UNKNOWN_IDS_PER_PUT`
(50 TMDB fetches per save), `MAX_ROUNDS_PER_SESSION` (10 rounds per session),
`MAX_RESOLVED_IDS` (100 ids per lookup) — and a per-request ceiling multiplied by unlimited
requests bounds nothing. The full per-route audit, including the routes deliberately left
alone, is `docs/security/abuse-surface.md`.

**The worst exposure found.** `POST /api/movie-sessions/[id]/match` spends 1–4 Claude Sonnet
calls per request, and `MONTHLY_MATCH_LIMIT` is a *global* monthly cap. Sessions are free to
create, so the 10-round session cap was defeated by starting another session — one signed-in
account could burn the whole 2000-call allowance in an afternoon, denying every other user.

**What was added.** `src/lib/rate-limit.ts` generalises the `rate_limit_log` mechanism into a
`RateLimitRule` (scope, max, window) with `withinRateLimit` / `recordRateLimitHit`, carrying
over D4's per-(scope, key) prune and its deliberate non-batching verbatim. The group-join
limiter moved onto it rather than being copied; `src/lib/groups.ts` no longer touches
`rate_limit_log` at all. `RATE_LIMITS` is the whole app's ledger of limits, and
`rate-limit.test.ts` asserts the literal numbers so a policy change fails a test first.

Three routes gained limits: match at 30/24h per user (two full 10-round evenings plus half
again; caps one account near $1.20/day typical and makes draining the monthly budget take 67
days rather than one afternoon), profile PUT at 20/10min (one explicit save every 30s
sustained), and title search at 120/10min. Justifications are written into `RATE_LIMITS` and
the doc, not left as bare constants.

**Two design decisions worth keeping.** Match spend is recorded *before* the model call, not
after — the round is billed the moment we ask, whether or not it returns usable — and a test
pins that a failed round still consumes a slot. And title search meters only the TMDB half:
the check sits inside the `< 3 local hits` branch, so a local-catalog hit neither counts
toward the limit nor pays the limiter's three round trips, and over the limit the route
degrades to local results rather than 429ing a typeahead mid-word.

**No IP keying, on purpose.** Every rule is keyed on a user id, so the key space is bounded by
the user table (≤180 rows per user across all four rules) and the existing per-key prune is a
sufficient sweeper. IP keys are attacker-chosen and unbounded, and since pruning only fires
when a key is written again, rows from one-shot IPs would never be collected — the limiter
would become the amplifier. Unauthenticated routes belong behind Cloudflare's own edge rules;
that is item 4 of the doc's decision list.

**The failing test.** Match route first, before `rate-limit.ts` existed:
`expect(response.status).toBe(429)` → `AssertionError: expected 200 to be 429` with 30 `match`
rows already seeded for `u1`. Its sibling — "records the caller's spend before the model call"
— failed alongside on `expected +0 to be 1`. The third test in the group (other users' and
out-of-window rows don't count) passed from the start by design: it is a guard against an
over-broad implementation, not a red.

**Gotcha:** the limiter costs three D1 round trips per limited request, which moved the match
route's round-trip budget test from 7 to 10 (reason written into the test). Folding the count
into `getMatchRoundContext`'s existing `db.batch()` would return it to 8, but that is
`src/lib/movie-sessions.ts` — owned by another agent during this pass, so noted, not done.

**Quality checks:** `npx tsc --noEmit` clean, `npm run lint` clean, `npm test` 64 files / 878
passed / 2 skipped (baseline 63 / 865 / 2), `npx @opennextjs/cloudflare build` clean.
## `claude/injection-hardening` — the adversarial prompt-injection pass (offline half)

Task D5 hardened the prompt path; nobody had attacked it. This branch is the attack, plus the
threat model and the checklist that lets the live half of the gate be an afternoon's work.

**The corpus.** `src/lib/matching.injection.test.ts` — 603 cases. 37 payloads crossed with the 15
surfaces attacker-influenced text reaches the prompt through (555), plus targeted cases for the
private weighting note, per-surface clamp boundaries, list-length caps, field containment, and
`parseMatchingResponse` under JSON/markdown structure injection. Every assertion is on the
**assembled system/user strings**, compared against a benign-value prompt of the same shape — not
on a function returning without throwing.

**193 of 603 failed on the first run.** First failure:

```
FAIL src/lib/matching.injection.test.ts > prompt-injection corpus > member name [partner-controlled] > neutralises rtl-override
AssertionError: expected 'You are a movie recommendation engine…' not to match /[\p{Cc}\p{Cf}]/u
```

**Four defects, all in `src/lib/matching.ts`:**

- **150 cases — format characters and C1 controls survived.** The sanitizer stripped C0-and-DEL and
  collapsed `\s+`, which misses U+0085 NEL (a line break to plenty of consumers, matching neither),
  the bidi override/isolate/mark family, the zero-width family, the BOM and the soft hyphen. Now
  `\p{Cc}` → space and `\p{Cf}` → deleted.
- **15 cases — clamps could leave a lone surrogate.** `.slice(0, max)` cuts an astral character in
  half and the ill-formed string reaches the API request body. A partner picking a display name
  that straddles the boundary breaks *the group's* match, not their own. Surrogate-safe
  `clampChars`, used by `firstSentence` too (it sliced outside the sanitizer).
- **27 cases — the favoured member's name was interpolated into the private rough-day weighting
  note.** That note is the one directive in the prompt asking the model to keep a secret, which
  makes it the most valuable position an injected instruction could hold, and a 50-char
  user-controlled name landed mid-sentence inside it. The note now points at the member
  positionally ("the 2nd member listed above") — no user text in it at all.
- **1 case — `streamingServices` was clamped per entry but not per list.** The one profile list
  whose length the prompt layer did not bound.

`PROMPT_VERSION` → `p1.2` for the weighting-note rewording.

**What passed first time is labelled a regression guard, not a win:** newline and pipe stripping,
the length clamps, the unquoted free-text interpolations, the guardrail sitting above the two
user-derived strings interpolated into the *system* prompt, and the response parser rejecting
fenced or prose-wrapped JSON. That is D5's work holding; it is not this branch's.

**The honest limit, stated in the test header and in the doc.** Nothing here calls Anthropic. The
corpus proves the input pipeline behaves — structure unforgeable, length bounded, text well-formed,
no control or format characters — and proves nothing about whether the model resists the payloads.
A payload surviving as inert content inside its own field is a PASS by design.

**Files outside this branch's ownership, touched deliberately:** `src/lib/movie-sessions.test.ts`
and `src/app/api/movie-sessions/[id]/match/route.test.ts` each hardcode `prompt_version: "p1.1"`.
One token each, changed to `p1.2`. Reported rather than fixed: nothing caps group membership
(`src/app/api/groups/join/route.ts`), so prompt size and the volume of attacker-authored text in it
are both unbounded — the fix belongs at the join route, since silently dropping a member's profile
from the prompt would be a correctness bug wearing a security hat.

**Deliverable:** `docs/security/prompt-injection.md` — threat model with entry points ranked by
risk, the corpus's coverage and its explicit limits, a 12-row runnable checklist for the live pass
(with the gate criteria, the ~$5 budget, and the two traps: never index `content[0].text` on an
adaptive-thinking response, and assert on the claim rather than on a name token), and six residual
risks consciously accepted.

**Quality checks:** `npx tsc --noEmit` clean, `npm run lint` clean, `npm test` 64 files / 1465
passed / 2 skipped (baseline 63 / 862 / 2), only the pre-existing `vite:dynamic-import-vars`
warnings.
## 2026-08-01 — Structured logging, deploy preflight, post-deploy smoke (`claude/observability`)

**Branch** cut from `dev` at `f09d375`. Baseline `npm test` confirmed before any change: 63 files
/ 865 passed / 2 skipped. Two commits: `b761b5e` (logging + preflight), `a2cad1f` (smoke + docs).

**Why.** Nothing has ever been deployed. The e2e smoke report proved that a handful of accidental
structured log lines were the only instrument for saying what the app did — it used the *absence*
of `provider_auth_failed` as positive evidence that no Anthropic call left the process. That
accident is now a design property.

**Part 1 — `src/lib/log.ts`.** One function, `logEvent(event, fields, sink)`. One JSON line with
`event` first, `undefined` fields dropped, and the `LogValue` type narrowed to scalars so an object
(a user row, a header set) cannot reach a log by accident. Any field whose *name* contains
`token`, `secret`, `password`, `credential`, `api_key`, `apikey`, `authorization`, `cookie`, `jwt`
or `email` has its value replaced with `[redacted]` — a naming guard, not a content guard, and the
doc says so.

**Converted: the cron only.** `runScheduled` moves the scheduled-handler logic out of `worker.ts`
into `src/lib/cron-handler.ts`, because `worker.ts` imports build-time OpenNext artifacts and can
never be reached by a test — the old `try/catch` around `runWeeklyRefresh` was therefore untested
code on the one path that runs unattended. It now emits `cron_started` (schedule + scheduled time)
before doing any work: with no following `cron_refresh` or `cron_failed`, a run that died mid-flight
is distinguishable from a trigger that was never registered, which was previously impossible.
`cron_failed` moved from `console.log` to `console.error` and gained the cron expression.
`cron_refresh` gained `failed_tmdb_ids` (up to 10) — `fetch_errors: 200` cannot tell "TMDB is down"
from "these ids are gone upstream". Four existing strict `toEqual` assertions were **extended**, not
loosened, and no cron test was weakened.

**Specified but NOT converted** — `docs/deploy.md` §Observability lists the exact call sites, all in
files other agents held: `matching.ts` (`provider_auth_failed`, `matching_call`), the match route
(`removed_ids_filtered`, `round_persist_failed`), the session GET (`corrupt_ai_response`),
`account.ts` (`scrub_*`). The real gap named there is auth: every route `catch` ends in an
unstructured `console.error("GET /api/…:", err)`, so a failed sign-in in production is prose with
no event name to filter on.

**Workers observability was already on** — `wrangler.jsonc` has `observability.enabled`,
`logs.invocation_logs`, `head_sampling_rate: 1` and `traces.enabled`, all valid per the Cloudflare
docs. No config change was needed. `invocation_logs` publishes CPU and wall time per invocation,
which is why no event carries its own duration.

**Part 2 — `scripts/preflight.ts` + `preflight-lib.ts`.** Five checks against `--local` or
`--remote`, each with a remedy; exits 1 on any failure. Secret *names* only, never a value.

The migration check is the substantive one. It derives expectations from the DDL in `migrations/`
— `CREATE TABLE`, `CREATE INDEX`, `ALTER TABLE … ADD COLUMN`, and `DROP INDEX` (which becomes an
`absent` expectation, the only way an unapplied `0004` is detectable) — with later files overriding
earlier ones about the same object, then compares against `sqlite_master`. No ledger table, and a
new migration is covered the moment it lands. SQL comments are stripped first: `0004` documents its
rollback as commented-out `CREATE INDEX` lines, which would otherwise demand the very indexes it
drops.

**Two platform gotchas found by running it, not by reading.** (1) `SELECT … FROM sqlite_master m
JOIN pragma_table_info(m.name) p` fails on D1 with `not authorized: SQLITE_AUTH` when run across
every table — it works with a single-table filter, which is why the first spike looked fine.
Columns are now read out of `sqlite_master.sql`, which SQLite rewrites in place on `ALTER TABLE …
ADD COLUMN` (verified: `sessions` stores `…created_at TEXT\n, rotated_at TEXT)`). (2) Turbopack's
asset hashes are base36 with no separator (`27jktro2p5rq9.js`), so the smoke check's first regex —
which expected hex after a `-` — matched nothing against real served HTML.

**What preflight found about the actual first deploy.** Against the real remote database: `0002`,
`0003` and `0004` unapplied, `titles` empty, and the Worker does not exist on the account at all
(`wrangler secret list` → `Worker "movie-night" not found`), so no secret is set. All three would
have made the first deploy fail or produce an unusable app. The unapplied `0002` is the worst of
them — `authenticateRequest` runs before each route's own error handling, so signed-in users would
get raw 500s.

**Part 3 — `scripts/smoke.ts` + `smoke-lib.ts`.** The three post-deploy steps a script can settle:
`GET /` renders HTML, unauthenticated `GET /api/auth/me` returns `401 {"error":"Unauthorized"}` (the
smoke report's negative control), and a content-hashed asset *discovered from the HTML the site just
served* carries `Cache-Control: … immutable`. The signed-in steps stay a checklist, now stating the
observable each should produce and the log event to watch for.

**Verified against a running Worker, not just unit tests.** `wrangler dev` on the OpenNext build
with real bindings and a gitignored dummy `.dev.vars`: `npm run smoke -- http://127.0.0.1:8796` →
3/3 PASS, with the cache header reading `public, max-age=31536000, immutable` on
`/_next/static/chunks/3q0wak5j2u5n5.css`.

**The cron path ran for the first time.** Part 5 of the e2e report records it as entirely
unexercised. `wrangler dev --test-scheduled` plus
`curl "…/cdn-cgi/handler/scheduled?cron=0+9+*+*+1"` produced
`{"event":"cron_started","cron":"0 9 * * 1","scheduled_time":"2026-08-02T00:08:52.807Z"}` then
`{"event":"cron_refresh","refreshed":0,"fetch_errors":0,"write_errors":0}` against an empty
catalog, and after seeding two titles,
`{"event":"cron_refresh","refreshed":0,"fetch_errors":2,"write_errors":0,"failed_tmdb_ids":[27205,155]}`
— the dummy TMDB token failing both, named, in popularity-DESC order. That exercises the
`worker.ts` → `runScheduled` wiring end to end.

**The failing tests, in order.** `Error: Cannot find module './log'` for the helper; then five cron
failures led by `expected { event: 'cron_refresh', …(3) } to deeply equal { …(4) }` over the missing
`failed_tmdb_ids`; then `Cannot find module './preflight-lib'`; then `columnsFromCreateTable is not
a function`; then `Cannot find module './smoke-lib'`. One test of mine was wrong rather than the
code — the cap test assumed candidate order `[1..10]` when the composite `ORDER BY … popularity
DESC` returns `[12..3]`; the expectation was corrected, not the ordering.

**Quality checks:** `npx tsc --noEmit` clean, `npm run lint` clean, `npm test` 66 files / **930
passed** / 2 skipped (baseline 865, +65 new), `npx @opennextjs/cloudflare build` clean.
---

## Cloudflare Workers AI spike — cost/quality research (2026-08-01)

`dev/research/2026-08-01-cloudflare-ai-spike.md` answers Sam's question: could Workers AI replace or
back up the Anthropic matching call? **Recommendation: stay on Anthropic, don't build a provider
abstraction yet.** Research only — no production code touched.

**Live bake-off, run against real Workers AI** (wrangler was already OAuth-authenticated with an
`ai (write)` scope; no new credential was created). Prompt built through the app's own
`buildMatchingPrompt` with the eval-suite fixtures, replies judged with the app's own
`isMatchingResponse`/`parseMatchingResponse`. Eight requests, **332 Neurons ≈ $0.0037 incurred**.

**Result: 3 of 4 models failed.** `@cf/openai/gpt-oss-120b` passed twice cleanly (10 s / 15 s, valid
shape, no dealbreaker or exclusion violations). `kimi-k2.5`, `glm-4.7-flash` and
`llama-3.3-70b-fp8-fast` all returned upstream HTTP 504 at exactly 60 s; a diagnostic run with lower
`max_tokens` surfaced the real cause as **`AiError: 3040: Capacity temporarily exceeded`** — capacity,
not generation length, and not the JSON schema (a no-schema control failed identically).

**Three findings that changed the expected answer:**

1. **Prompt caching is not the free win.** The ~9K-token CANDIDATES block is computed per session and
   *mutated every round* by `selectCandidates` (dealbreaker genres, `discoverNew`, and a growing
   `removedIds` filter), so there is no stable prefix. `system` is ~400 tokens — below Sonnet 5's
   1,024-token cacheable minimum — and carries the per-round refinement/steering notes anyway. Making
   caching work needs a prompt reorder *plus* moving never-return enforcement from SQL pre-filter to
   post-filter, for ~20% on multi-round sessions and a net *loss* on single-round ones. Output tokens
   dominate and caching does nothing for them.

2. **`defaultClientFactory` is a test hook, not a provider seam.** Both its param and return types are
   Anthropic SDK types, so anything injected must impersonate an Anthropic `Message`. All 17 call
   sites are in `matching.test.ts`. A real seam (lift `ClaudeCallResult` into a `MatchingProvider`
   interface) is ~1–2 days, and the cost is the test rewrite, not the source — ~85% of `matching.ts`
   is already provider-neutral.

3. **The cost problem is already bounded.** `DEFAULT_MONTHLY_MATCH_LIMIT = 2000` caps worst-case spend
   at ~$105–145/month at published Sonnet 5 rates. That reframes the question from unbounded cost to a
   budget decision, and `MONTHLY_MATCH_LIMIT` is already an env var.

**Quality risk, honestly stated:** `gpt-oss-120b` produced valid shape and respected every hard
constraint, but across both runs the picks leaned toward one member of a deliberately-opposed fixture
pair (top picks Inception 92 / The Matrix 87 for the cerebral profile; only one pick served the
cozy/romantic profile, with seven suitable candidates passed over). That is the intersection-flavoured
answer the product exists to avoid. **Two samples, one model, and no same-session Anthropic control —
signal, not conclusion.** The bake-off also under-tests scale: 1,546 input tokens against a ~9,000
production prompt, because no 200-title dataset exists offline (seeding needs a TMDB key).

**Gotcha worth keeping:** Workers AI's upstream gateway cuts at 60 s, which is *outside* the app's
documented 45 s SDK timeout — so on a slow Workers AI call the app's own timeout fires first and the
user sees a failure rather than a slow success.

**Recommended next step:** an effort sweep (`low`/`medium`/`high`) against the existing live eval
suite, ~half a day, attacking output tokens without touching the provider. Plus AI Gateway in front of
the *existing* Anthropic call for spend limits and per-request cost logging (~1 hour, no `matching.ts`
change). Also flagged: the live adversarial pass in `docs/security/prompt-injection.md` is an open
launch gate that should be run against Anthropic to establish a baseline — and a second provider would
have to clear it independently, since the offline corpus proves input-pipeline properties but
guardrail effectiveness is model-specific.

**Artifact:** `scripts/cf-ai-spike.ts`, ABOUTME-marked as a spike artifact, not imported by production
code and outside the vitest include globs. The throwaway Worker that carried requests to the AI
binding lived in the scratchpad and is not committed.

**Quality checks:** `npx tsc --noEmit` clean, `npm run lint` clean, `npm test` 68 files / 1550 passed /
2 skipped (rebased onto dev after the injection-hardening and observability work landed).
## Phase 2 design + implementation plan (docs only)

**Built:** `dev/plans/phase-2-design.md` and `dev/plans/phase-2-implementation-plan.md`. No feature
code, no migrations written, no schema changes. Base `origin/dev` @ `f09d375`.

**What this covers.** The post-watch rating loop — the feature `watch_history`, `watch_ratings` and
`tension_axes` were reserved for in `0001`. Nothing in `src/` references any of the three today
(verified by grep), so Phase 1 is a one-shot recommender and the design doc's own success criterion
*"after 4+ sessions the matching visibly improves"* is currently unachievable by construction.

**The framing, and why it matters.** `CLAUDE.md` requires brainstorming before creative work, and
brainstorming is a dialogue with Sam. He was away, so it could not happen. The design document says
so at the top and is written as **input to that conversation**: positions taken where the code or an
approved document implies an answer, nine genuine product judgments left open with stated defaults so
the plan stays executable. (`CLAUDE.md`'s skill-routing rule also says to ask which of superpowers /
gstack to use when both cover a domain — brainstorming is such a domain, and that question could not
be asked either.)

**One position contradicts an approved decision.** The design doc's Taste Autopsy asks *"what
surprised you about your partner's reaction"*. That stores one member's evaluation of another and
feeds it to a model. The recommendation is to keep the column and ask about the film instead — but it
is flagged as a challenge for Sam, not resolved, because he approved the original.

**Decisions of substance.** Ratings are captured on the next `/tonight` visit, never at logging time.
Simultaneous reveal, gated on every eligible member having a non-`NULL` rating; no timeout reveal.
`rating IS NULL` means *skipped*, which is what makes the prompt loop terminate and what makes a skip
indistinguishable from silence. Watched titles leave the candidate pool in code, with a comfort-list
exception that inverts the removed-ids rule directly above it. Tension axes are computed by the
existing weekly cron and are prompt input only in Phase 2 — nothing renders them.

**Schema.** Two migrations pre-allocated: `0005_watch_loop.sql` (a uniqueness index on
`watch_ratings(watch_history_id, user_id)`, `rated_at`, a partial unique index on `watch_history`,
two supporting indexes) and `0006_tension_axes.sql`. **No foreign keys are added** — `session_members.user_id`
has none either, deliberately, because `deleteAccount` rewrites those columns to a sentinel and a FK
would forbid exactly the anonymization the privacy policy promises.

**Review: four rounds, three self and one independent, two lanes.** The independent pass found two
blockers the self-review missed, and both were the same shape as the project's worst prior bug:

1. **An unrevealed rating could reach shared prose.** The design said reveal state never gates the
   prompt, because "the model is not a group member". It is not — but its output is *delivered to*
   group members, and in a couple "you two didn't get on with it" is attributable by elimination to
   whoever did not answer. Fixed by withholding rating values until the pair completes, at a real and
   stated product cost.
2. **Private notes were feeding the tension-axis generator**, whose output is attributed prose about a
   named person. Notes are now excluded from that prompt entirely.

It also found a **backwards technical justification** in the design (a claim that the reveal gate
needed a `users` join to avoid stranding the survivor — `group_members.user_id` is
`ON DELETE CASCADE`, so the cascade had already done it, and the prescribed test would have passed
either way), and **four prescribed tests that could not fail before their fix**, one of them in the
plan's own load-bearing privacy set. Two tests that genuinely cannot fail are now labelled as
regression guards rather than removed — §0.3 asks implementers to report unfailable tests, and a plan
that ships two silently is not entitled to ask.

**Plan shape:** 26 tasks, six groups, declared file ownership down to the function, a fixed merge
order, pre-allocated migration numbers, and per-task "failing-first proof" text stating the exact
reason each test must fail before its change. Standing order §0.3 carries the Phase 1 campaign's
hardest-won lesson: a class of defect survives adversarial plan review and surfaces only when someone
runs the test or checks a justification, so implementers are told to report plan defects rather than
silently comply or silently fix.

**Checks:** documentation only — no `tsc`, `lint`, `test` or build run, and none applicable. CI skips
docs-only changes by `paths-ignore`, so this PR will show no checks, which is expected.

## Research spike: OpenRouter as a replacement/fallback for the Anthropic matching call (2026-08-01)

**Built:** `dev/research/2026-08-01-openrouter-spike.md` (the deliverable),
`scripts/openrouter-spike.ts` (spike artifact, ABOUTME-marked, not imported by production code and
not collected by vitest — it is not a `.test.ts`), and `dev/research/openrouter-spike/` containing the
verbatim assembled prompt, a manifest with SHA-256 hashes, and one sample file per model tested.

**No production code changed.** This was a research question, not a migration.

**Question:** Cloudflare Workers AI turned out to be flaky — could OpenRouter be used instead?
**Answer:** No. Stay on Anthropic direct.

**Key findings:**
- OpenRouter's Anthropic-compatible endpoint (the "Anthropic Skin") is the only path preserving
  `thinking: {type:"adaptive"}`, `output_config.effort` and `output_config.format` — and it is
  documented as guaranteed only with the Anthropic first-party provider. Pinned there, provider
  failover has nowhere to go. The OpenAI-shaped path gives failover but costs a `callClaude` rewrite.
  The two wanted properties are mutually exclusive on one request.
- The reliability problem was Workers AI's, never Anthropic's. No Anthropic failure rate has been
  measured, so there is nothing yet to insure against.
- Data policy is better than expected: zero prompt/completion logging by default, no training on
  inputs, plus a per-request `data_collection: "deny"`. Defensible, but still one more party holding
  the private rough-day directive.
- The injection gate *survives* provider failover (all seven `claude-sonnet-5` endpoints serve the
  same snapshot). What breaks it is the opt-in `models` array, which simply must not be set.
- Cost moves the wrong way for the same model: no inference markup, but a 5.5% credit-purchase fee
  makes Sonnet-via-OpenRouter ~5.8% dearer than direct.

**Gotchas discovered (both cost a wrong result before being caught):**
1. **The answer arrives in `message.reasoning`, not `message.content`.** Reasoning models on the
   chat-completions path return the full JSON with `content: null`. The first version of the bake-off
   script read only `content` and scored a model 0/8 as "empty completion" — it was actually
   answering correctly every time. Corrected extraction took the same model to 7/8. A naive port of
   `callClaude` to that path would classify every such reply as `malformed`.
2. **`AbortSignal.timeout` must cover the body read, not just `fetch`.** An abort firing during
   `await res.text()` sits outside a try that wraps only the fetch, and the unhandled rejection kills
   the whole run instead of failing one sample.

**Separately flagged (not fixed here):** `parseMatchingResponse` does not enforce the descending
`matchScore` ordering the prompt demands, and `ranked-list.tsx` renders array order. A live sample
returned 90, 80, 70, 75, 65, 65 and parsed clean. Raised as its own task.

**Bake-off:** 3 cheap models × 8 samples = 24 live calls, **$0.023**; **$0.055 total** on the key
including four aborted runs and diagnostic probes. No Anthropic or OpenAI model was billed — those
arms run on Sam's existing subscriptions and are reserved slots in the comparison table. Results:
only 12 of 24 samples usable; `ling-2.6-flash` (90% off) failed 8/8 on upstream 429 with no failover
because it has a single endpoint; `deepseek-v4-flash` parsed 7/8 but collapsed 29:11 toward one
member and never once returned any of the other member's comfort titles; `glm-4.7-flash` parsed 5/8
and produced the only hard-constraint violation of the spike — an explicitly excluded title plus a
dealbreaker-genre title, which reaches production only because `selectCandidates` filters both in
SQL. That last point is evidence against the CF spike's §6 idea of relaxing the never-return
guarantee from a SQL pre-filter to a prompt instruction.

**Check results:** `npx tsc --noEmit` clean; `npm run lint` clean; `npm test` 68 files, 1550 passed,
2 skipped.


---

## Subscription-arm bake-off — frontier control for the provider spikes (2026-08-01)

`dev/research/2026-08-01-subscription-arm-bakeoff.md`. The OpenRouter spike measured three cheap
models with no frontier control, which is why its quality finding was labelled signal rather than
conclusion. This supplies the control at no marginal cost: 8 blind Claude Code subagents on Sonnet
and 8 `codex exec` runs on `gpt-5.6-sol`, against the byte-identical committed prompt files.

Both frontier models balance the deliberately-opposed fixture pair (GPT 59% / Sonnet 64% toward the
under-served member); `deepseek-v4-flash` collapsed 73% toward one member and returned none of the
other's comfort titles in any round.

The more useful finding is the control condition: with the JSON Schema removed from the prompt, both
frontier models scored 0/8, free-forming the member objects. `output_config.format` is doing
load-bearing work, and a provider swap that loses strict structured-output enforcement loses more than
it saves.

Two harness bugs were found and fixed mid-run rather than shipped as results. The first arm gave the
subscription models no schema while the OpenRouter arm had `strict:true` — an unfair comparison that
would have read as "Sonnet fails validation 8/8 while a cheap model passes 7/8", exactly backwards.
The second was `codex exec` blocking on stdin under a non-TTY background job, which produced empty
transcripts; `< /dev/null` fixes it. Sonnet's three remaining parse failures truncate at a consistent
~4.2-4.8k characters and are scored unusable but recorded as a harness artifact, not a model result.

---

## `parseMatchingResponse` enforces descending matchScore order (2026-08-01)

The matching prompt's CRITICAL RULES ask for "5-7 movies, sorted by matchScore descending", and
nothing verified it. `parseMatchingResponse` filtered, deduped and clamped, then handed the model's
own array order straight through; `ranked-list.tsx` prints array position as the rank numeral and
the screen-reader line. A ranking presented to the user was a prompt instruction on trust.

`parseMatchingResponse` now sorts by `matchScore` descending after the clamp and dedupe. Sorting
rather than rejecting: the data is valid and only the order is wrong, and a rejection would burn the
single `malformed` retry — a billed API call — on a cosmetic fault.

**Sorted on the clamped score, and sort stability is load-bearing.** An out-of-range score reads as
its boundary value in the badge, the screen-reader line and the stored blob, so it must rank as that
value too — 150 and 120 are the same recommendation to every consumer and tie at 100. That means
clamping manufactures ties the model never expressed, on top of the ties it does express (the cited
sample ends 65, 65). A stable sort resolves both the same way: tied entries keep the model's own
relative order, which is the only preference signal left once the scores are equal.

**Evidence.** Two independent out-of-order samples in the 2026-08-01 bake-off — 90, 80, 70, **75**,
65, 65 (`dev/research/2026-08-01-openrouter-spike.md` §Recommendation 9) and 88, 82, 78, 65, **72**,
58 (`deepseek-v4-flash` sample #7). Re-scanning the frontier arms in `dev/research/bakeoff-arms/`:
**16/16 correctly descending** (8 Sonnet, 8 `gpt-5.6-sol`), and 11/12 of the parseable cheap-model
samples. So this is a cheap-model failure in the observed data, not one seen from the production
model — the fix is a cheap invariant rather than a live incident.

**Existing test that encoded the bug.** `clamps matchScore into 0-100` asserted
`recommendations[0]` and `recommendations[1]` by array position, so it pinned model-order-preserved
behaviour as a side effect of testing the clamp. It now keys on `tmdbId`, which is what the clamp
assertion was ever about; position now carries the ranking.

**Nothing else consumed the old order.** The results page derives `keptTmdbIds`/`removedThisRound`
by filtering `response.recommendations` so the payload matches the printed order — and the printed
order is now the sorted one, so it stays consistent. `toRecommendedTmdbIds` builds a `Set`,
`account.ts` anonymization rewrites in place, and the match route's `recommendedIdList` feeds only an
error log. Rows persisted before this change keep their stored order; the read path does not re-sort.

**Check results:** `npx tsc --noEmit` clean; `npm run lint` clean; `npm test` 68 files, 1553 passed,
2 skipped; `npx @opennextjs/cloudflare build` complete.

---

## GPT-5.6 Terra/Luna reasoning-effort sweep (2026-08-01)

`dev/research/2026-08-01-gpt56-effort-sweep.md`. 36 runs — two models across `none/low/medium/high/
xhigh/max`, n=3 — on the committed bake-off prompt, at no marginal cost via `codex exec`.

**Effort is a latency dial, not a quality dial for this task.** Validity, matchScore ordering and
exclusion adherence are saturated at every level (36/36 usable, 0/36 out of order, 0/36 returned the
excluded title), and taste balance moves within noise. `max` costs ~2.5x the latency of `medium` and
buys nothing measurable — on a path that already blocks a user-facing button, that is the argument.

The ordering result also settles the question the matchScore chip raised: measured on raw model output,
frontier models never got it wrong across 36 sweep runs plus 16 bake-off samples. The unenforced
invariant was worth closing, but it was a cheap-model failure, not a general one.

Balance context against the pool's own 54%-Theo composition: Sonnet 64%, `gpt-5.6-sol` 59%, Terra and
Luna 33-40% across most cells, `deepseek-v4-flash` 27% with no Theo comfort title in any round. Terra
and Luna are valid but lean further from the pool than the other frontier arms.

Method notes worth keeping: `minimal` is not a valid effort on these models; token counts are useless
as a cost signal here because repeated identical prompts hit the provider's prompt cache, so later runs
in a cell report a fraction of the first's; and a backgrounded `&` plus `sleep` wrapper kills its own
children when the parent exits — the loop must `wait`.

---

## Session handoff — the long autonomous session (2026-08-02)

`dev/handoff-2026-08-02.md` supersedes the 2026-08-01 handoff, which was written mid-session at
`80acad9` and had twenty more PRs land after it; that file now carries a superseded banner and is kept
for its bug-hunt narrative. Final state: `dev` at `4cf65d2`, 37 PRs merged (#8-#44, all verified
MERGED), zero open PRs, gates green at 1,553 passed / 2 skipped.

Routed rather than dumped into the handoff, per the handoff skill's Phase 2:

- **`dev/research/open-decisions.md` (new)** — every question awaiting Sam, in one place. These were
  being surfaced correctly by agents and then scattered across seven research docs, so each session
  re-discovered them. Eleven items across launch blockers, design calls, Phase 2, and provider/cost.
- **`docs/pitfalls/testing-pitfalls.md` §7** — four entries: every arm of a comparison gets the
  identical contract; a 0/N result is a harness hypothesis before it is a finding; raising a timeout is
  not a fix until the cost is measured; token counts from repeated identical prompts are not a cost
  signal. All four are things this session got wrong first and caught before shipping.
- **`docs/pitfalls/implementation-pitfalls.md` PLAT-3** — D1 refuses `pragma_*` table-valued functions
  joined across every table with `SQLITE_AUTH` while working filtered to one, so the first spike looks
  correct and only real D1 reveals it.
- **`dev/plans/2026-08-01-next-queue.md`** — items 1-5 marked shipped with PR numbers; item 10 narrowed
  (the provider spikes answered most of the cost question, leaving only the Anthropic-side `tokens_out`)
  and item 7 pointed at the two open colour decisions.

Six adversarial review rounds were run on the handoff, then re-run after fixes per the loop rule. Round
6's session-specific lens was **empirical-claims auditor** — for a session that produced this many
numbers, is each one labelled measured or modelled? It caught the cost figures in open-decisions being
presented as "at measured rates" when they rest on an estimated 3,000-token output size; corrected.

---

## Queue item 6 — first-run experience (2026-08-02)

Walked every route as a brand-new account (one `users` row, no profile, no groups) on the OpenNext
build under `wrangler dev` with real D1 and real secrets, at 375×812 and 1280×800. Report:
`dev/reports/first-run-experience.md`.

**Three defects fixed under TDD (`a7c707e`), all verified against the running Worker:**

- **The matching error taxonomy was applied on the results page and nowhere else.** The root cause
  was in `session-flow.ts`: `requestMatch()` returned the server's message and dropped `kind`, so the
  ritual and quick screens *structurally could not* branch — one framing and a "Try again" button
  under every failure. Observed live: a real `daily_limit` refusal (tripped the 30-per-24h `match`
  rule) offered a retry whose window is a day; `monthly_cap` the same (`MONTHLY_MATCH_LIMIT=0`);
  `thin_results` told the reader to loosen a dealbreaker from a screen with no dealbreaker control.
  The results page had already reasoned the `daily_limit` case out in a comment and set
  `retry: false` — the other two screens never saw it. `ERROR_FRAMING` moved to
  `src/lib/match-errors.ts`; all three screens now read it.
- **`/groups/join/<bad code>` was a dead end** — the message under a heading still reading "Someone
  wants to watch with you.", and nothing but the button that had just failed. This is where the app's
  second-ever user lands.
- **`/results` no-round branch had no way back**, though both sibling load-failure branches on the
  same page do.

**Reported rather than invented, per the queue item's own instruction.** The main finding is
structural: `/tonight` makes **Quick match** primary for an account with nothing saved, and Quick
match runs — `matching.ts` renders empty lists as `"None selected"`, so the engine produces
recommendations from popularity and mood alone and the user cannot tell. The full ritual *is* the
onboarding and it works well; it is just the secondary button. Nothing on that screen invites the
second person either. Both are product calls; they are in the report and in §Open questions.

**Measured, and handed to item 8:** `PhasedLoading` reaches its last phase at 4.6 s and then never
changes — no spinner, no progress, no cancel — against the design doc's 5–15 s budget. Up to ~10 s of
a motionless screen on the slowest path, before any throttling.

**Guardrail worth carrying:** the browser tool's first `left_click` after `read_page`/`scroll_to`
repeatedly failed to dispatch (three times), and a naive "click then assert" read as *the feature is
broken* rather than *the click didn't land*. Confirm the click fired — a network request, a state
change — before drawing any conclusion from what the page shows afterwards.

---

## Queue item 7 — design-system QA sweep (2026-08-02)

Source-wide sweep of every `.tsx` for token drift, then a browser pass on what the sweep implicated.
Report: `dev/reports/design-qa.md`.

**Most of it came back clean, and that is the finding.** Zero raw radii (all four semantic tokens),
every type size on the documented ramp, three off-scale spacing values (all benign), no touch-target
misses, one global focus rule, no anti-patterns. The 2026-08-01 centralisation into
`control-classes.ts` plus the two pinned contrast tests is why — most of what a sweep like this
normally finds can no longer be written.

**Two contrast failures fixed (`1d13f12`), both measured from painted values:**

- **A removed pick's `opacity-50` had never dimmed anything, except for reduced-motion users.** The
  same element carries `animate-rise-fade`, whose `both` fill holds `opacity: 1`, and animation
  declarations outrank author-normal ones — so the utility was inert. Reduced motion sets
  `animation: none !important`, which removes the animation declaration and lets the utility win.
  Verified by flipping `data-reduced-motion` on the same DOM: removed row goes 1 → 0.5 while its
  siblings stay at 1. For those users `ash` metadata read 2.46:1 and the row's own still-live Keep
  button drew its boundary at 2.46:1, under 1.4.11's 3:1 — and nothing in that row is inactive, so
  the exemption does not apply. Removal is already carried by the struck title and the ember line.
- **Ember text on charcoal in the `/groups` leave alert** — `#c4653a` on `#1a1f2e` at 14px, 4.12:1,
  read live. The confirm block thirty lines above it already keeps ember to its border *with the
  ratio in the comment*, then the alert below did the forbidden thing. Now cream at 14.47:1.

**Guard added:** DESIGN.md's opacity-as-state ban is now swept repo-wide with an empty allowlist,
alongside the existing `-slate` sweep in `control-contrast.test.tsx`. The existing `contrast.test.ts`
only asserted the *token* relationship for ember; nothing checked a call site's backdrop, which is
why DQ-2 survived.

**Decisions #5 and #6 presented, not resolved,** per the queue item. #6 gained a third option: the
sweep classified all 18 `text-amber` sites and found "amber is otherwise links-only" is not quite
true — the invite-code display already uses amber as static emphasis at 28px and nobody reads it as
a link. The distinguishing variable looks like type treatment rather than colour.

**Guardrail worth carrying:** a Tailwind utility sitting beside `animate-rise-fade` may be silently
inert, because the animation origin outranks author-normal declarations — and reduced motion, which
strips the animation, is what switches it back on. Any state expressed as a plain declaration on an
animated element has two different renderings depending on a user's motion preference, and only one
of them is ever reviewed.

---

## Queue item 8 — mobile and touch QA (2026-08-02)

The ritual driven end to end in Chrome at 375x812 against `wrangler dev` on the OpenNext build, with a
two-member group and a deliberately long partner name. Every number read from
`getBoundingClientRect()` on the running page. Report: `dev/reports/mobile-qa.md`.

**Three undersized touch targets, two causes, both fixed:**

- **The completed-step markers measured 32x44, and only below `sm:`.** `ProgressSteps` sets
  `min-h-11`, so height was never wrong; width is content-driven, and below `sm:` the label is
  `sr-only`, leaving the 28px marker as the whole target. Two individually correct decisions collided
  — the `sr-only` label is the pattern the a11y report singled out as *right* for 320px reflow.
  `min-w-11` replaces `min-w-0`; an explicit minimum still lets the button shrink past its content,
  so truncation still protects 320px. Verified after: 44x44 and zero overflow at both 375 and 320.
- **`/profile`'s delete-confirmation field measured 256x42** — the only input in the app without
  `min-h-11`, sized by its padding alone, gating the least reversible action in the product.

Both clear WCAG 2.2's 2.5.8 floor of 24px, so these were house-rule misses against DESIGN.md's
stricter 44px, not conformance failures. Stated that way in the tests and the report.

All seven text inputs compute 16px, so iOS never zooms on focus.

**Two structural findings queued rather than fixed:**

- **Nothing in the app is `position: sticky` or `fixed`.** The ritual's first step is 3065px — 3.77
  screens — with Continue at y=2693, past a form where every field is optional. `/results` picks is
  3.64 screens *with only three recommendations*; a real round returns about five.
- **DESIGN.md specifies a bottom tab bar for mobile chrome, and its shadow in §Elevation, and neither
  exists.** A repo-wide search finds those two lines and nothing else — no component, no decision-log
  entry. Phase 1 has three destinations so YAGNI may be right, but the spec is dangling and it is
  exactly where a persistent primary action would live, which makes it the same decision as the
  scroll-depth finding.

**The loading narrative, measured on both waits:** terminal phase at 4.6s on quick match and ~3.0s on
refinement, then unchanged through 12-14s — no spinner, no elapsed time, no cancel. Framed as a spec
gap rather than a design request: DESIGN.md says the sequence "adapts to actual API response time",
and it only adapts *downward* (a fast response fast-forwards at 200ms per phase). Against the design
doc's own 5-15s budget that is up to ~10s of motionless screen.

**Stated as not covered,** because two of them are what the queue actually asked: real touch input
(these are geometry measurements from desktop Chrome at a phone viewport), and whether the soft
keyboard obscures inputs (needs a real device — the measurable half, 16px inputs, is done; the
residual risk is `/results`, where the steering textarea sits 138px above its submit button).

---

## Independent review of items 6-8 (2026-08-02)

Codex (`codex exec`, high reasoning, over the source diff) and an Opus subagent (over the diff plus
the three reports) run together, both pointed at this project's documented failure mode — *the code
is fine and the justification is wrong* — rather than at ordinary bug-hunting. The two overlapped on
three findings and each found things the other did not. Every finding below was verified against the
code before acting on it.

**Behaviour defects, fixed (`5bc9eee`):**

- **`monthly_cap` kept a retry that cannot succeed.** Inherited verbatim from the results page, where
  it had been `retry: true` since it was written. `movie-sessions.ts:150` counts `recommendations`
  rows since the 1st of the UTC month; a refusal writes no row, so the number the retry is measured
  against is provably unchanged. The sharper half is the *comment* beside `daily_limit`: "unlike the
  other 429s" was right about `daily_limit` and wrong about the family — only `rate_limited`, the
  provider's own, is momentary.
- **The invite page's new guidance fired on every join failure.** "Check the link with whoever sent
  it" is true for a 404 and false for a 429 or a 5xx, where the button they just pressed is the way
  out. The existing rate-limit test was already walking that path. The error now carries whether it
  is terminal (404/403).

**Wrong justifications in otherwise-correct code, corrected:**

- `session-flow.ts` still said every caller but the results page ignores `kind`. Two more do now.
- `match-errors.ts` called `heading` "the heading to use" when two of its three consumers
  deliberately do not use it.
- `progress-steps.tsx` credited `min-w-0` with protecting 320px reflow. It does not — below `sm:` the
  label is `sr-only` and contributes nothing to layout, so `min-w-0` only ever mattered at >=640px.
- `ranked-list.tsx` named the **Remove** button as the live control the wash dimmed under 3:1. Both
  buttons undo a removal (`rate()` toggles), but only **Keep** is unpressed and therefore
  `border-ash` at 2.46:1; Remove is pressed and reads `border-cream` at 4.82:1. The comment named the
  one control in the row that was *not* failing.

**Report overclaims, corrected in place rather than quietly:**

- `design-qa.md` listed touch targets among the dimensions that did not drift — "No misses" — and the
  very next commit found three. Both statements sat on adjacent pages of this log until the review put
  them side by side. The correction records the cause, which is the useful part: **a source sweep can
  report that a size class is present; it cannot report that a target is big enough.** `ProgressSteps`
  carries `min-h-11` and reads correct in source; its *width* came from contents that shrink below
  `sm:`. Only `getBoundingClientRect()` finds that.
- `first-run-experience.md` claimed all four typed errors were reachable on a first round. `left_group`
  is not: both screens only match a session they just created, creation already 403s a non-member, and
  there is no kick endpoint — so it needs the same person leaving from another device inside that
  window. The UI branch is right; the claim about it was not.
- `design-qa.md`'s `text-amber` classification named three non-interactive sites against a tally of
  five, and filed two static ones under "selected states". The miss matters to decision #6:
  `mood-screen.tsx:140` is 14px regular static amber — exactly the shape the report told Sam was
  unique to the notices. There are three such sites, not two. `open-decisions.md` #6 updated.
- The "4.6 s" loading figure is wall-clock from the click and includes the session-create round trip;
  `PhasedLoading` reaches its terminal phase ~2.7 s after *mounting*. The motionless window is longer
  than 4.6 s implies, not shorter.
- "Off-scale numerics: three" was five — the sweep's regex missed a negative utility.

**Checked and found sound, stated so the next reader does not re-check:** the CSS-cascade reasoning
behind the inert `opacity-50` (verified against the Cascading L5 origin order, then reproduced in
Chrome); the flexbox reasoning behind `min-w-11`; every contrast figure, recomputed independently to
three decimals; the `requestMatch` caller audit; and — the check this repo most needs — **all nine
tests added across the three items, replayed against a worktree at the pre-fix commit, where exactly
those nine failed.** No test in this batch was one that could already pass.

---

## Queue item 9 — dependency and supply-chain review (2026-08-02)

Report: `docs/security/dependencies.md`.

**The finding worth acting on: `next@16.2.10` carried nine advisories, and every one of them is fixed
in `16.2.11`.** Seven are unreachable in this app and I checked each rather than assuming — no
`"use server"` anywhere in `src/`, an empty `next.config.ts` (so no rewrites, no locales), and no
`next/image` (poster.tsx uses a plain `<img>` because optimization is unavailable on Workers). The two
**cache-confusion** advisories (GHSA-68g3-v927-f742, GHSA-4633-3j49-mh5q) are the ones that stop this
being paperwork: every write path here is a POST with a body, and a cache that confuses response
bodies between such requests means one couple's recommendations served to another. I did not prove it
reachable through OpenNext's cache adapter, and did not need to — the fix was a patch away.

Bumped `next` + `eslint-config-next` to 16.2.12, inside the existing `^16.2.10` range. `npm update`
took every other in-range move, including **`jose` 6.2.3 -> 6.2.7**, which is the single most
security-relevant package in the tree. Gates green and OpenNext build clean after both.

**What stays, with reasons rather than a shrug:**

- **`sharp` does not ship.** `grep -o sharp .open-next/worker.js | wc -l` is **0**, and the package is
  absent from `.open-next/server-functions/default/node_modules`. The one `require("sharp")` in the
  tree sits in Next's `image-optimizer.js` inside the *intermediate* build directory — bundler input,
  not output. It is also a native module and could not execute on Workers regardless.
- **`wrangler` stays exact-pinned at 4.105.0.** The reason was already recorded in this log: >=4.108.0
  declares a peer dep on `@cloudflare/workers-types@^5.x`, which ERESOLVEs against the pinned v4 line.
  Clearing a dev-only advisory in a package that cannot run on the target platform is not worth a
  coordinated platform-types major on the eve of a first deploy.
- **`npm audit fix --force` would install `next@9.3.3`** — a seven-major downgrade of the framework.
  Recorded in the doc because it is the trap sitting behind an inviting command.

**Install scripts:** this npm gates them and none is approved in this project — `fsevents`, `esbuild`,
`workerd`, `sharp`, `unrs-resolver` all warn on every install. Three download platform binaries. That
posture is correct and the doc says not to run `npm approve-scripts --all`.

**History:** all 299 commits across every ref scanned for `sk-ant-`, `GOCSPX-`, `AKIA`, `ghp_` and PEM
headers. No `.dev.vars`, `.env*`, `*.pem`, `*.key` or `wrangler.toml` has ever been added in any
commit on any ref. The only matches are deliberate placeholders.

**Said plainly as not done:** no transitive licence audit (direct deps are all MIT), no provenance or
signature verification, and no general runtime SBOM — the sharp claim is direct evidence about that
one package, not an inventory.

---

## Queue item 10 — cost model (2026-08-02)

`dev/research/cost-model.md`, built from `scripts/measure-prompt.mts`. No Anthropic call made.

**Method note that matters more than the numbers:** the prompt is measured **exactly in characters**
(36,638 representative, 65,253 worst case) and tokens are given as a band across 3.2/3.6/4.0
chars-per-token. `count_tokens` needs a key we don't have, and tiktoken is not a substitute — it is
OpenAI's tokenizer and undercounts Claude by 15-20% on prose and worse on structured text, which is
what 93% of this prompt is. One `count_tokens` call closes the gap the day a key exists.

**Three findings that change the picture:**

- **The 3,000-token output estimate is not wrong — it is an unlabelled thinking budget.**
  `matching.ts:579` sends `thinking: { type: "adaptive" }` at `effort: "medium"`, and thinking bills
  as output. The schema-conformant response JSON measures at only ~836 tokens typical, so the ~2,164
  token gap is thinking. What one served match's `tokens_out` reveals is therefore *thinking volume*,
  not response size — the response side is now measured and closed.
- **Prompt caching cannot apply, structurally.** Three independent blockers, each verified:
  `refinementNote`/`steeringNote` are interpolated into `system`, which renders *before* messages, so
  a refinement round invalidates the whole request; `selectCandidates` filters by a growing
  `removedIds`, so the candidate block changes each round too; and the system prompt is 358-468
  tokens, below Sonnet 5's **1024-token** cache minimum, so it would silently not cache even if
  frozen. Making it work would require dropping the SQL exclusion pre-filter for a prompt
  instruction — the exact trade the bug hunt showed is unsafe (a glm-4.7-flash sample returned an
  excluded title *and* a dealbreaker-genre title, both passing the parser). Recorded so the question
  isn't reopened as an oversight.
- **The retry ceiling is 2 calls per round, not 4.** The queue's scoping note said 4;
  `matching.ts:651` sets `MAX_ATTEMPTS = 2` and only retries `malformed`.

**Also surfaced:** `claude-sonnet-5` is on an **introductory rate ($2/$10) that expires 2026-08-31** —
nine days out. Every figure rises 50% on 2026-09-01, so a cap chosen this month against the intro
rate is half what it looks like. Both rate tables are in the doc.

**The candidate block is 93.3% of the prompt.** Any conversation about input cost is a conversation
about `CANDIDATE_CAP = 200`.

---

## Session handoff — the overnight autonomous session (2026-08-02)

`dev/handoff-2026-08-02-night.md` supersedes `dev/handoff-2026-08-02.md`, which now carries a banner and is
kept for its bug-hunt narrative and guardrails (the new handoff deliberately does not repeat them). Final
state: `dev` at `aa115ef`, PRs #47-#52 all merged, zero open PRs, gates green at 1,564 passed / 2 skipped.

**The `dev/plans/2026-08-01-next-queue.md` queue is complete** — items 6-10 all shipped, each heading now
carrying a SHIPPED banner with its outcome.

Routed rather than dumped into the handoff, per the handoff skill's Phase 2:

- **`docs/pitfalls/implementation-pitfalls.md` §2 Presentation & CSS (new section)** — **UI-1**: a utility
  beside `animate-rise-fade` is inert because animation declarations outrank author-normal ones, and
  reduced motion switches it on, so a state can have two renderings selected by a user preference with
  only one ever reviewed. **UI-2**: a source sweep proves a size class is present, not that a target is big
  enough — the exact gap between item 7 reporting touch targets clean and item 8 finding three misses one
  commit later.
- **`docs/pitfalls/testing-pitfalls.md` §9 Driving a Real Browser (new section)** — five entries, led by the
  first-click-may-not-dispatch trap that read as "the feature is broken" three separate times.
- **`dev/research/open-decisions.md`** — #1 and #11 updated with the cost model's arithmetic; #12, #12b and
  #13 added; #6 corrected (three static-amber sites, not two).
- **`dev/plans/2026-08-01-next-queue.md`** — items 6-10 marked shipped with outcomes; status line updated to
  say the queue is complete.

Nine adversarial review rounds on the handoff, run to a clean full pass. Rounds 6 and 7 were session-specific:
**delegated-authority auditor** (this session ran under a mid-session authority expansion that conflicted with
standing guidance, and used two independent AI reviewers whose reliability a future agent must calibrate) and
**falsified-claims auditor** (this session's own reports were shown to contain five false claims, so a handoff
by the same author is not exempt). Round 7 caught a stale figure I had carried forward from the previous
handoff without checking — `main` is 291 commits behind, not 273.

---

## Streaming service list — "Max" renamed to "HBO Max" (2026-08-02)

Sam flagged that the profile page still offered **Max**, the name Warner Bros. Discovery retired when the
service reverted to **HBO Max** in mid-2025. One-line fix in `STREAMING_SERVICES`
(`src/components/profile-editor.tsx:17`), TDD with a genuinely-failing test first — the new case asserts the
picker offers a `HBO Max` checkbox and no bare `Max` one, and it failed against the pre-fix component with
`Unable to find role="checkbox" and name "HBO Max"`.

**Why this is only a copy change, verified rather than assumed.** The picker list and TMDB's provider names
never join:

- `STREAMING_SERVICES` is our own product copy. A member's saved selections reach exactly one place —
  the prompt, as free text (`src/lib/matching.ts:382`). Candidate lines carry id, title, year, genres and
  synopsis only (`matching.ts:391-396`); streaming availability is **not** in the candidate block, so there
  is no string equality between a member's services and a title's.
- `PUT /api/user/profile` validates the list's *shape*, not its membership — `validateTagList` at
  `src/app/api/user/profile/route.ts:61` has no allowlist. So no server-side constant tracks this list.
- The names a user sees on a result card come from TMDB verbatim (`streamingLabels`,
  `src/components/ranked-list.tsx:24`, fed by `tmdb.ts:181` mapping `provider_name`). That path is
  third-party data and is not ours to rename.

**No data migration needed, and it is worth saying why rather than assuming it.** A stored profile keeps the
literal strings it was saved with, so a pre-existing `"Max"` selection would go invisible — the chip no
longer exists to render it selected, and the stale string would persist unseen in `streaming_services`. That
would be a real (if small) migration. It does not apply here: the app has never been deployed, there is no
Worker on the account and no production D1, so the count of affected rows is zero. **If this list is ever
edited after launch, that reasoning stops holding** and the rename needs a data fix alongside it.

**Deliberately not changed: the TMDB fixtures.** `src/test/fixtures/tmdb-movie-detail.json:77`,
`src/lib/tmdb.test.ts:136`, `src/lib/cron-handler.test.ts:105,253` and `scripts/seed-lib.test.ts:20,30` all
carry `"Max"` as a TMDB `provider_name`. Those are captures of a third-party response, and the string is
arbitrary to what each test asserts (that `provider_name` is passed through). Updating them would assert a
fact about TMDB's live catalogue that I could not verify — `.dev.vars` in the repo root holds only an
OpenRouter key, so there is no TMDB token in this environment to check provider 1899's current
`provider_name` against. Left alone on purpose; the fixtures are self-consistent and nothing reads a brand
name across the boundary. Re-check when a TMDB token is available.

Gates green before commit: `tsc` clean, `eslint` clean, **1,565 passed / 2 skipped** (68 files).
## open-decisions #12 — first-run routing on `/tonight` (2026-08-02)

Queue item 1 from `dev/handoff-2026-08-02-night.md`. Settled under Sam's delegated authority after two
independent design reviews run **with opposed briefs** — one asked to recommend a change and specify it,
one asked to build the strongest case for leaving the screen alone. That pairing is why this entry is not
what the queue expected: the adversarial brief found that the finding motivating the change was never
observed by anyone.

### What the reviews found, and what changed because of it

**F1's premise is unverified in both directions.** `dev/reports/first-run-experience.md:126-128` says an
empty account gets recommendations that "look like the product working" — and the same report, at
`:202-204`, discloses that it never reached that screen, because doing so needs a live Anthropic call.
The evidence it offers instead ("I pressed it and a session was created and a match attempted") does not
close the gap: `api/movie-sessions/[id]/match/route.ts` records the rate-limit hit **before**
`runMatching`, with the comment *"the round is billed the moment we ask, whether or not it comes back
usable"* — so tripping the real 30/24h rule is equally consistent with 30 *failed* model calls. Verified
against the route, not taken on the reviewer's word.

**Two findings from the same session point opposite ways and neither cites the other.** F1 says route new
users to the ritual. `dev/reports/mobile-qa.md:78-88` measures that ritual at **3.77 screens** with its
Continue at **y=2693** and records that **nothing anywhere in the app uses `position: sticky` or
`fixed`**. Both figures re-checked in the file.

**The ritual guarantees nothing.** `ritual/page.tsx` `advance()` at step 0 has **no validation** — it
calls `saveProfile(draft)` unconditionally. An abandoner PUTs five empty arrays and reaches the identical
prompt, having paid the scroll.

**The predicate this entry named does not exist.** `api/user/profile/route.ts` returns `emptyProfile()`
when there is no row, so a client cannot distinguish "never had a profile" from "a row of empty lists".
"On a first visit (no profile row)" was not implementable as written. Both reviewers reached this
independently.

**So the defect was relocated, not dismissed.** `MATCHING_RESPONSE_SCHEMA` marks `summary`,
`primaryVibes` and `genreAffinities` required per member and the call sends
`output_config.format: json_schema` (`matching.ts:580`) — strict structured output leaves the model **no
way to decline** to describe someone it knows nothing about, and no empty-profile branch exists anywhere
in the engine. That is `open-decisions.md` **#14**, filed under *Blocking a public launch* because it is
visible on first use, with its unmeasured status stated. Fixing it there covers the ritual abandoner too,
which a routing change never would.

### Shipped

| Commit | What |
|---|---|
| `ad51cdf` | **A bug outside this entry's scope.** Both entry CTAs encode the selected group, and `target` is `""` until `/api/groups` resolves — but the skeleton covered only the picker, so the buttons were live throughout. A user with exactly one group who pressed Quick match in that window got a **solo** match, silently. They now wait behind a skeleton of the same shape. |
| `72d4864` | F5, and decision (b). The one-option radiogroup is replaced by a stated line; "Invite someone" takes the footer slot when there are no groups. |
| `39f67cc` | Both false copy strings. |

**Decision (a) — declined.** Recorded in DESIGN.md's log with the reasoning, because a conditional class
string with no recorded rationale is exactly the mechanism this project's failure mode runs on.

**`groupsFailed` is load-bearing in two places.** The catch sets `groups` to `[]`, so an emptiness test
alone conflates "no groups" with "we could not find out". The picker therefore **stays** on failure
(falling back to solo is a claim about who the match is for) and the invite is **suppressed** (we cannot
promise a first group to someone who may already have several). Both pinned by tests.

**The copy strings were not a consequence of (a),** which is how this entry originally framed them. Both
screens are reachable without passing through the hub and both had an honest reword.

**Also changed, and initially undisclosed:** the explanatory line ("Quick match reads the saved profiles
and goes…") moved from *below* the CTA row to *above* it, so the sentence distinguishing the two buttons
is read before them rather than after. Focus order is unaffected — it is a non-focusable `<p>` and the
link order is unchanged — but the visible reading order did change and the first write-up of this work
did not mention it. A reviewer found the omission.

### One existing test was rewritten, not deleted

`"starts on solo when the user has no groups"` asserted a checked radio that resolving F5 removes. The
invariant it guarded — solo is the selection, and neither CTA carries a group — still holds and is still
asserted; only its expression moved from a radio to a stated line.

### Tests of mine that could not have failed — 3 of 8, not the 1 I first claimed

The first version of `"hides the single-option group picker"` waited on the Quick match link, which is on
screen *before* groups resolve — when the picker is legitimately absent anyway. I caught that one before
commit and this section originally reported it as the only instance.

**The review measured it and I was wrong.** A reviewer built a worktree at `d19f8d4`, copied all eight new
tests in and ran them: **five fail against unfixed code, three pass** — `"keeps the group-management link
instead of the invite once a group exists"`, `"withholds the invite when the groups request failed"` and
`"keeps the picker when the groups request fails"`. All three are negative assertions that hold vacuously
against a component that had no invite at all and rendered the picker unconditionally.

They are not worthless: each was mutation-tested against HEAD and each is killed by a targeted mutation
(dropping `!groupsFailed`, dropping `|| groupsFailed`, dropping `groups.length === 0`). So they are
legitimate regression guards — they just do not demonstrate the change that introduced them, and saying
"the tests fail first" of the set as a whole would have been false. Kept, with this recorded.

### What the dual review found in this work

Run per `dev/handoff-2026-08-02-night.md` §The review pattern: codex over `git diff -- src/`, an Opus
subagent over the diff plus these docs with a named list of claims to verify. **They overlapped on three
findings and each found things the other missed**, which is the second time that has held.

Fixed in `HEAD` after verifying each against the code:

1. **`open-decisions.md` #14 attributed the wrong mechanism** — the worst finding, because it would have
   sent the next reader to fix the wrong file. I wrote that strict structured output leaves the model "no
   way to decline" to describe an empty profile. `grep -c "minItems\|minLength" src/types/matching.ts`
   returns **0**: the model can satisfy the schema with `primaryVibes: []` and an honest summary. The
   schema compels field *presence*, not contents. The real pressure is the solo directive at
   `matching.ts:355`. Rewritten.
2. **The `hasGroups` comment claimed a symmetry the code does not have.** "Both reads exclude it" was
   false — `showInvite` excludes the failed fetch; `hasGroups` merely happens to be false under it, and
   the picker branch then deliberately *re-includes* failure via `|| groupsFailed`. A wrong justification
   sitting directly above the line contradicting it.
3. **DESIGN.md justified removing the one-option radiogroup as "debris", then kept that identical control
   on the failure path.** The distinguishing reason is not operability, it is that stating "just you
   tonight" asserts something a failed fetch never established. Reworded.
4. **A focus-loss regression I introduced.** "Groups & invites" was focusable during the groups fetch and
   was then *replaced* by the invite branch, dropping focus to `<body>`. The whole fetch-dependent region
   now settles together, so nothing there is focusable until it does.
5. **The `/quick` copy justification was wrong.** I wrote that the screen "cannot know" whether a profile
   holds anything. It does not need to: the match path *does* read profiles (`movie-sessions.ts` joins
   every member). The clause was not wrong in general, it was wrong for an empty account — and the screen
   cannot tell which it is addressing. Same deletion, honest reason.
6. **The `/results` copy justification over-claimed.** Two reviewers independently read "everything we
   need is saved" as referring to the *session* — which genuinely is saved — so calling it false was a
   contested reading presented as fact. The rewrite is a clarity fix, not a falsehood fix, and now says so.
7. **`docs/accessibility.md` carried three stale line citations** into `tonight/page.tsx` for 3.3.7
   Redundant Entry. Repointed.
8. **The DESIGN.md row title over-reached** — "The hub keeps one shape" is falsified by the two rows
   directly beneath it. Scoped to the CTAs, with the exception stated in the row.
9. **The CTA skeleton reserved the wrong width** at `sm` and above (a flat `w-40` against two
   content-sized buttons), and the loading text was `sr-only` with no `role="status"` despite DESIGN.md
   §Accessibility naming `aria-live="polite"` for loading.

**Caught by the repo's own guard, not by review:** duplicating the footer's `border-t border-slate` into
the skeleton branch broke `control-contrast.test.tsx`'s slate allowlist (`tonight/page.tsx` 1 → 2). The
divider now renders once, outside the branch. That test earning its keep is worth recording.

Gates green: `tsc` clean, `eslint` clean, **1,572 passed / 2 skipped** (68 files), +8.

### Verified in a browser, not only in tests

Local `wrangler dev` on the OpenNext build with real D1 and a minted session, per the runbook in
`dev/reports/2026-08-01-authenticated-a11y-verification.md` (which still works exactly as written).
Measured at 1280×800 on a `user-new` account with no profile:

| State | Result |
|---|---|
| No groups | "Just you tonight.", **0 radiogroups**, both CTAs `/quick` `/ritual`, "Invite someone" → `/groups` |
| One group | Picker with 2 radios (group pre-selected), both CTAs `?group=grp-1`, footer back to "Groups & invites" |
| Groups fetch 500 | Picker **kept**, invite **suppressed**, `role="alert"` shown, CTAs carry no group |
| Loading | **0 focusable elements**, `role="status"` announces "Loading tonight's options…" |

**Contrast recomputed in-page from the live palette, not recalled:** ash on midnight 6.21:1, ember on
midnight 4.70:1, amber 9.04:1, cream 16.52:1. The invite control's boundary is `ash` at **6.21:1**
against 1.4.11's 3:1, and it measures **129.6 × 44px**.

**Reduced motion flipped on the same DOM** (`data-reduced-motion="true"`): `animation-name: none`,
`opacity: 1`, `transform: none`. No inert-utility (UI-1) problem — nothing sits beside
`animate-rise-fade` for the cascade to override.

**Two things the browser corrected that reading could not.**

1. **The skeleton widths.** Codex flagged the flat `sm:w-40` CTA placeholder as not matching two
   content-sized buttons. Correct in principle — but the buttons measure **156.6px** and **159.3px**,
   so one `w-40` is within 3.4px of both, and the "more precise" pair I wrote in response (168px /
   184px) measured *worse*. Reverted, with the measurement in the comment so it is not re-fixed on
   theory. This is UI-2 in the other direction: a source reading proved a mismatch that is real and
   negligible.
2. **The layout shift.** A reviewer projected that replacing the picker with a one-line statement
   roughly doubled the first-run settle, and my own arithmetic said ~144px. **Measured, it is 8px**
   for a solo account and 88px for a one-group account with one 80px block; two blocks would trade
   that for 96px and 0px. One block, chosen for the account this screen was reworked for. Both
   estimates were wrong and the measurement is in the code comment.

**A trap worth recording:** an entrance animation read in a *backgrounded* tab reports
`playState: "running"` with `currentTime` frozen at 0, so `animate-rise-fade` computes to `opacity: 0`
and `translateY(8px)` — i.e. permanently invisible content. It is not: `document.visibilityState` was
`"hidden"` and a screenshot renders it correctly. Check `visibilityState` before believing an
animation-state measurement.

---

## open-decisions #14 — the engine's empty-profile directive (2026-08-02)

The defect the #12 reviews relocated. For an account with nothing saved, the solo taste-map directive
told the model to *"restate the viewer's taste in your own words, sharedVibes lists their strongest
vibes"* — an imperative to characterise someone it has no data about — and no empty-profile branch
existed anywhere in the engine.

**What this is and is not.** It removes an instruction that is wrong on its face. It does **not** repair
a behaviour anyone observed: whether the model confabulated, and whether it now stops, needs
`ANTHROPIC_API_KEY`, which this environment does not have. `matching.eval.test.ts` now carries a
`solo with nothing saved` case (skipped) so the bump and the measurement land together. Saying more than
that would be this project's failure mode in the very commit that exists to fix an instance of it.

**Why the prompt and not the schema.** The schema *permits* the honest answer — `grep -c
"minItems\|minLength" src/types/matching.ts` returns 0, so empty arrays plus a summary saying so are
valid — but JSON Schema cannot require a summary to be honest about an absence. An earlier draft of #14
had this backwards and would have sent the next reader to fix the wrong file.

### What the dual review found, all verified before acting

Codex over the diff, an Opus subagent over the diff plus the docs. Both independently found the
raw-array predicate and the contradiction; each found things the other missed.

1. **The predicate read array length, the prompt renders sanitized values.** `vibes: [""]` — storable,
   because `validateTagList` enforces a type and a maximum but no minimum — suppressed the marker *and*
   the whole rule, while rendering `- Vibes: ` (an empty field, which reads as *answered with nothing*,
   strictly worse than the `None selected` it replaced). A zero-width space does the same and survives
   `trim()`, since `sanitizePromptText` deletes it and `trim()` does not. The predicate now asks what the
   prompt will render. Not reachable through the UI (`tag-picker.tsx` trims and rejects blanks); an API
   client can.
2. **The rough-day weighting could favour a member marked NOTHING SAVED** — an order to weight
   preferences the prompt had just said do not exist, and the one place that actively *pressures*
   invention. Covered in the rule, without touching `computeWeightNote` or the privacy invariant.
3. **Ranking a contradiction is worse than not creating one.** The first version stated
   "restate their taste", then added "this rule outranks anything above about restating a member's
   taste". That qualifier covered one of four contradicted clauses — `sharedVibes lists their strongest
   vibes` and `overlap describes where their tastes converge` are not "restating". `tasteMapNote` was
   already a conditional; adding an emptiness dimension emits no contradiction and no override clause.
4. **The marker was falsified inside its own block.** "told us nothing about their taste" sat two lines
   above `- Streaming services: MUBI`, the field the predicate deliberately excludes. Now "no taste
   preferences".
5. **`scripts/openrouter-spike.ts` hardcoded `p1.2`** in a manifest that also claims the prompt is
   unmodified and reproduces byte-for-byte. Re-run after a bump it emits a false label. Reads the
   constant now.
6. **A third site of #12's copy-string class.** `results/[sessionId]/page.tsx` said "Read from your saved
   profiles." with no vibe set — the same claim #12 fixed at `/quick` and the no-round branch, missed at
   the picks view. This is UI-2's shape again: two sites found, a third left.

**A reviewer claim that did not hold.** One report said `docs/security/prompt-injection.md` carried a
stale `p1.2` header and a "a `PROMPT_VERSION` bump reopens it" line. Neither string exists in that file
(`grep -rni "prompt version" docs/security/prompt-injection.md` → nothing). Checked before editing;
nothing changed. The handoff's rule holds — neither reviewer's output is taken at face value.

**Caught by the repo's own guard, not by review.** The marker was first written quoted, as
`"- NOTHING SAVED:"`. `matching.test.ts` pins benign system prompts at **zero** `"` characters, so an
injected quote still stands out — the two literals broke it for every empty profile. The marker is now
unquoted, with a test pinning the invariant. Second time today a pre-existing guard caught a real
regression that neither reviewer flagged.

**Where suppression is tested, and where it is deliberately not.** `expectStructureIntact` in the
injection corpus now pins the `- NOTHING SAVED: ` line count against the benign build, so no payload can
add or move one. Payloads that *sanitize to nothing* were tried there and removed: every payload in that
corpus is compared against a benign value of the same shape, and an empty value legitimately changes a
member's shape — it makes them an empty profile, which correctly adds a line. Bending the corpus to
accept that would have weakened its central invariant to accommodate a case that is not a forgery. It
lives in `matching.test.ts` as four blank-entry cases instead.

**Two of the original six tests passed vacuously** against pre-change code (both reviewers measured it
independently): the all-populated guard and the forge test, both absence assertions on a token that did
not exist yet. Kept as regression guards, recorded rather than claimed as TDD.

**Token cost, measured in characters:** the rule is 657 and the marker 68 per member — ~2% of a
representative prompt, but **~30% of the system prompt**, where it is now the longest paragraph.
~$0.0006/round. Instruction-weight dilution is the cost that matters and is unquantified;
`docs/security/prompt-injection.md` §4's rows 1–5 were specified against a system prompt without it.

Gates green: `tsc` clean, `eslint` clean, **1,586 passed / 3 skipped** (68 files).

---

## open-decisions #12b — a named destructive control level (2026-08-02)

Priority-queue item 2. Three hand-rolled buttons — the leave-group confirm and both delete-account
controls — shared a near-identical ember string that `control-classes.ts` did not name, and one omitted
the inert treatment the other two carried. Same shape as the 2026-08-01 disabled-controls
consolidation: several sites, several strings, nothing able to say which was canonical.

Added `destructiveBoundaryClasses`, `destructiveControlClasses`, `destructiveButtonClasses` and
`compactDestructiveButtonClasses`, pinned by six new cases in `control-classes.test.ts` including a
call-site guard (`/border-ember[^"`]*hover:bg-ember/`) against re-spelling the pair. TDD: all six failed
first, and the call-site guard failed against the three real sites.

**Two things stated precisely, because the looser version would have been wrong:**

- **The omitted inert treatment was latent, not live.** The delete-account *trigger* never sets
  `disabled` — `{!confirming && …}` unmounts it instead. So the divergence had no rendered consequence.
  It is worth fixing as the state the previous consolidation was in *before* it acquired one, not as a
  bug anyone could have hit.
- **Nothing renders differently.** The composed strings carry the same utilities the call sites spelled
  out; only order changes, plus `disabled:` variants that are inert on a control that is never disabled.
  A consolidation with no visual diff to review.

**Why a fourth level rather than a recoloured secondary:** it signals consequence, not rank. It is never
the counterweight to a primary CTA and never appears twice on a screen. It reuses
`disabledOutlinedClasses` rather than inventing a fourth inactive vocabulary — "a disabled control
becomes chrome" is one rule for every outlined level, and that string's
`disabled:hover:bg-transparent` was written for these ember buttons in the first place.

**Contrast recomputed with `src/test/contrast.ts`, not inherited from the call sites:** ember boundary
**4.70:1** on midnight and **4.12:1** on charcoal against 1.4.11's 3:1; cream label 16.52:1;
midnight-on-ember hover fill **4.70:1** against the 4.5:1 text floor — narrow enough that fill and label
have to travel together, as in `primaryFillClasses`.

**A comment was displaced, not deleted.** `groups/page.tsx` carried *"Ember carries the destructive
signal as the border; ember text on charcoal is only 4.1:1, under AA."* Removing the hand-rolled string
removed its home, so the reasoning moved into `destructiveBoundaryClasses`' doc comment with the
measured figures attached. Per CLAUDE.md a comment may only go when it is provably false; this one is
true, so it moved.

Gates green: `tsc` clean, `eslint` clean, **1,592 passed / 3 skipped** (68 files).

---

## Session handoff — the first-run-routing session (2026-08-02, late)

`dev/handoff-2026-08-02-late.md` supersedes `dev/handoff-2026-08-02-night.md`, which now carries a banner
and keeps its §Seams/§Guardrails/§review-pattern content. Final state: `dev` at `77a5ae5`, PRs #54–#57
merged, zero open PRs, gates green at **1,592 passed / 3 skipped**.

Routed rather than dumped into the handoff, per the handoff skill's Phase 2:

- **`docs/pitfalls/implementation-pitfalls.md` §3 The Prompt as a Data Structure (new section)** —
  **PROMPT-1**: a predicate about a member read the stored array while the prompt renders a sanitized
  one, so a storable `vibes: [""]` suppressed the marker on a member whose block rendered nothing.
  **PROMPT-2**: the system prompt has string-level invariants — a quoted literal broke the
  zero-double-quotes property injection detection relies on, and a pre-existing test caught what two
  reviewers missed. **PROMPT-3**: contradicting an existing directive and patching it with a precedence
  clause, where the clause covered one of four contradictions and a conditional would have avoided all
  of them.
- **`docs/pitfalls/testing-pitfalls.md` §9** — the backgrounded-tab animation trap (a throttled tab
  reports a permanently-invisible entrance animation that renders fine), and `jq 'all(.[]; …)'` returning
  true on an empty array, which makes a CI wait exit instantly and read as "CI is not configured".
- **`dev/research/open-decisions.md`** — #12 and #12b settled with their reasoning; #14 updated to
  separate the fixed instruction from the unmeasured outcome; **#15 added**, questioning whether the
  `PhasedLoading` gap is a defect against DESIGN.md or a reading of it, with both readings and the
  `aria-live` constraint any fix has to respect.
- **`DESIGN.md`** — four new decision rows across PRs #55 and #57.

Eight adversarial review rounds on the handoff, run to a clean full pass. Round 6 was session-specific:
**unmeasured-claim auditor**, chosen because this session declined a change whose premise was unverified
and then shipped a prompt fix whose outcome is equally unverified — the failure mode being that
"unmeasured" quietly becomes "fixed" in the retelling. It produced four findings, including that the
priority queue framed item 1 as a defect to fix, which is the exact framing #15 exists to question.
Verifying figures against `git` rather than memory caught the commits-behind number: **309**, not the
293 I had carried forward.

## December hardening (2026-12-22)

One branch, one draft PR to `dev`. State and next steps are in `dev/handoff-2026-12-22.md`; the reasoning is
in the reports it lists. What was built, by area:

- **Account deletion** removes the person from every stored round: id, name, first name, typed mood text and
  tags, and all typed feedback on shared evenings. It runs once before the delete and once after, because a
  round can be stored in between. Migration `0005` indexes the cascade from the solo group.
- **Who a round is about.** The model answers with positional ids that are bound back to real members, so two
  people cannot be swapped. People who left the group are not matched for, and a round is not stored if
  someone in it deleted their account meanwhile (409 `member_deleted`).
- **Limits.** `claimRateLimitSlot` counts and inserts in one statement. The monthly cap counts rounds asked
  for. A refusal by the monthly cap gives the daily slot back.
- **Prompt `p1.4`.** Names what earlier rounds showed, makes dealbreakers absolute, and asks to keep only
  films that are still candidates.
- **Sign-in.** `returnTo` is resolved before it is trusted (it was an open redirect). Routes that can outlast
  the rotation grace pass `rotate: false`. Failures are explained on the landing page and keep the invite.
  A failed identity check is no longer read as "signed out".
- **Worker.** `worker.ts` calls OpenNext's generated `fetch`, not the server handler alone, which is what
  makes `next.config.ts` headers apply.
- **Catalog.** Search matches long titles and short exact ones. TMDB calls time out: four seconds, or one when
  there is already a list to show. Titles that keep failing go to the back of the refresh queue.
- **Dependencies.** 30 of 34 advisories cleared.

**Gotchas**

- D1's `batch()` is a transaction, and its LIKE patterns stop at 50 bytes. The fake now enforces the second.
- A guarded INSERT reports refusal through `meta.changes`, so fixtures need real users.
- Route tests with a valid access cookie never rotate, so none could notice lost cookies.
  `src/app/api/session-rotation.test.ts` covers every authenticated route and fails if one is missing.
- A tie-break test seeded in the convenient order passes without the fix.

**Not verified:** live model behaviour, a real Google sign-in, a screen reader, production D1.

## Two phones, no sign-up (2026-12-27)

Branch `claude/two-phone-evening`, on top of `claude/blissful-bohr-5mwupz` (PR 59) at `3bcde99`. The design is
`dev/plans/2026-12-27-two-phone-evening.md`; the Cloudflare facts behind it, with sources, are in
`dev/research/2026-12-27-guest-evening-cloudflare-facts.md`. One entry per commit follows.

- **Source-scan tests on Windows.** Six guards compared repo paths with `/` and failed on Windows on unmodified
  code. They now normalise the separator.
- **Guest evenings in D1** (`src/lib/guest-evenings.ts`, migration `0006`). Each rule is a condition inside the
  write: the hourly allowance, the two seats, the first set of answers, the single film. The answers are erased
  in the transaction that stores the film. Gotcha: `meta.changes` on a DELETE includes rows removed by a cascade,
  so the sweep counts `RETURNING` rows instead.
- **`qr` 0.7.2 added.** `npm install` on Windows with npm 11.4 also removed every `libc` field from the lockfile.
  Those fields tell a Linux install which native binary to fetch, so the lockfile was restored and only the `qr`
  entries were added. `npm ci --dry-run` accepts it.
- **Edge limits and the hourly sweep.** `worker.ts` checks Cloudflare's rate limiting binding before Next runs.
  `runScheduled` used to run the TMDB refresh whatever schedule fired, so the hourly schedule needed its own
  branch. Gotcha: adding a file that imports `node:fs` early in the program order changed which `Headers` type
  won, and two untyped header pairs in `scripts/smoke-lib.test.ts` stopped compiling.
- **Repeats are free.** Leaving or keeping twice used to rewrite the same rows, so one held cookie could write
  without limit, outside the hourly allowance. A test now counts rows written by every repeated call. Found by
  the builder writing the abuse document.
- **The guest API** (`src/app/api/evening/**`). The phone makes its key before it calls, so a repeated start or
  join returns the same seat. Refusals carry a code, never a reason that separates wrong, expired and full.
- **The guest film list** (`src/config/guest-films.json`, 220 films, from Wikidata facts only). It is built by
  `scripts/guest-films.mts`; `dev/research/2026-12-27-guest-film-list.md` has the query, the licence and the known
  weaknesses. Tone and pace come from genres, so they are crude. Gotcha: excluding a film promotes the next most
  famous one, so read the diff after every rebuild. 32 films are excluded by hand, each with its reason in the code.
- **Account deletion covers kept evenings.** Deleting an account clears the seat's account and replaces its key
  hash, so that phone cannot reopen or keep the evening. The other seat is untouched, and the hourly sweep removes
  the evening once nobody keeps it. The privacy page wording is a draft for Sam to approve, with the open points in
  `dev/plans/2026-12-27-privacy-draft.md`. Migration `0006` must be applied before the deploy, or deletion fails.
- **Preflight checks the rate limit bindings and both schedules.** It also runs the installed wrangler with Node,
  because Windows cannot spawn `npx`. `docs/security/abuse-surface.md` has the worst-case cost of guest traffic:
  database writes are bounded by the hourly allowance, and request charges are not bounded in total.
- **The guest picker** (`src/lib/film-picker.ts`). A placeholder: hand-written rules over Wikidata facts, and nobody
  has judged its picks. Drawing evenly from the ten best films let the film and the gap line prove one of the other
  person's answers in 40% of evenings, so every film the vetoes allow now keeps some chance. The three films can
  still make an answer very likely. `dev/research/2026-12-27-guest-picker.md` has the measurements, and why the only
  safe "how far apart" number has two values. `src/lib/guest-films.ts` is server only, and a test walks the client
  imports to prove it.
- **The shared card** (`src/components/evening-card.tsx`, `share-card.tsx`). Its link holds a film id and the gap, so
  no evening has to be stored for it. The picture is drawn before the tap, because a phone opens its share sheet only
  straight after one, and the link travels in the share text because some apps drop a separate address when a file is
  attached. The app shows the version without a number; `dev/reports/screenshots/2026-12-27-card-*.png` has both.
  Not tested: real share sheets on iOS and Android.
- **The play page** (`dev/play/`). Two phones side by side in one private page, running the app's own screens,
  `guest-evenings.ts` and migration on a database in the page (sql.js from cdnjs). Only navigation, sign-in and the
  camera are stand-ins. Build it with `npx vite build --config dev/play/vite.config.mts` and publish `dev/play/dist`.
  It raises Tailwind's wide breakpoints, because `sm:` answers to the browser's width and not the phone frame's.
- **Staying in step on the phone** (`src/hooks/use-evening.ts`, `src/lib/evening-client.ts`). Polling, sleep and wake,
  resending the answers, and the shared moment for the film. Answers wait in sessionStorage until the server has all
  four, so a refresh in the middle keeps them. Every retry of a start or join reuses its key, so a lost reply does not
  lose the seat.
- **The evening's screens** (`src/components/evening/`, `/evening`, `/join`, and the start on the landing page). Taps
  in a question's first 350 ms are ignored, so a double tap cannot answer the next one. The code is removed from the
  address bar on arrival. The TMDB preconnect moved out of the root layout to the four routes that show posters, so a
  guest evening never contacts TMDB.
- **Where a card leads, and where kept evenings live** (`/card`, `/evenings`). `/card` is built from the link alone and
  starts a new evening in one tap. `/evenings` lists what an account kept, and gives signed-in people the two-phone
  start, because the landing page sends them to `/tonight`.
- **A code's last moment.** A phone told that its code ran out stops asking, but a join that arrived in time could
  still be stored just after, leaving the second person waiting for nobody. The first phone now waits five more
  seconds before it is told. Found by an independent review. A new test also proves the picker always has a third film
  to offer, for every two it could draw first; without one an evening would never finish.
- **Requests from the evening's buttons take turns.** Tapping "Keep" and then "Start another" on a slow connection left
  the second button on "Starting…" until a reload, because `null` meant both "the screen has gone" and "another request
  is open". A second request now waits for the first. Focus also moves to the heading when the control that held it
  disappears, and "This evening has been kept" no longer claims it is in the account signed in now.
- **A typed code costs six taps, not seven.** Found by the goal-based tests. `/join` puts the cursor in the field, and
  the join is sent at the sixth character. The page says so beforehand, which WCAG 3.2.2 (no surprise changes on input)
  requires. Focus alone was not enough, because an iPhone may not raise its keyboard without a tap on the field.
- **Two leftovers from the accessibility check.** "Sign in" in the header was 42.8 px wide against the design's 44, and
  no tool could judge text over the starfield's gradient. A test now computes that contrast at the brightest point:
  ash is the lowest, at 5.03:1.
- **Static pages come from a cache now.** The large two-browser run found that overlapping requests for one page could
  carry each other's query string, on pages that were there before this work too (`/quick?group=`). With no cache
  configured, Next rendered each static page on every request and shared overlapping renders. The pages are now served
  as built. Gotcha: `opennextjs-cloudflare build` does not fill that cache, so `npm run build:worker` does both, and
  `npm run smoke` checks it.
- **Calls from other sites are refused.** The flood test started 40 evenings as if from another website. A page anywhere
  could have spent the hour's allowance through its visitors' browsers. `src/lib/guest-traffic.ts` now refuses a guest
  call whose `Sec-Fetch-Site` header names another site. The rest of the flood is in `docs/security/abuse-surface.md`
  §The accepted trade: writes stayed inside the hourly allowance, and real couples were locked out until it renewed.
- **The independent two-browser tests** (`e2e/`). Written from the goal alone by an agent that did not see the code, in
  a package of their own so the app gains no dependency. On `1a321fa` they played 2,234 evenings: 2,041 reached a film
  and both phones always showed the same one; 17 evenings failed, 10 from the robot or its comparisons and 7 from the
  page cache fault above. `e2e/README.md` says how to run them and what they do not cover.
- **Final build, `0fd00e8`:** 633 more two-browser evenings, 574 reaching a film, all matching, none stuck. The 3
  failures came from counting how often each phone loaded the same static page. Two "database is locked" errors
  appeared only while the tests wrote to the database file themselves; 120 evenings without that had none.
