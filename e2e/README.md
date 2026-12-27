# Two-browser evenings

These tests play whole evenings on two phones, in two real browser contexts, against the app running on this machine
with its real local database. An agent wrote them from the goal alone, without seeing the app's code or its unit tests.
They are a separate package, so the app gains no dependency, and CI does not run them.

## Run

In the repository root, on a computer with a migrated local database and a `.dev.vars` file:

```bash
npm run build:worker
npx wrangler dev --port 8787 --var GUEST_EVENINGS_PER_HOUR:100000
```

Then, in `e2e/`:

```bash
npm ci && npx playwright install chromium
npm run evenings -- --base http://127.0.0.1:8787 --repo .. --evenings 200
npm run a11y -- --base http://127.0.0.1:8787 --repo ..
npx tsx src/overlap.ts --base http://127.0.0.1:8787
npx tsx src/plain-http.ts
```

The flood test needs the app's real limits, so start the server without `--var` for it:

```bash
npm run flood -- --base http://127.0.0.1:8787 --repo ..
```

Use only a throwaway local database. The tests write to its file, delete test accounts, and leave thousands of rows.
They read `JWT_SECRET` from `.dev.vars` to sign in test users, and never print it.

## Reading the results

- `runs/<name>/summary.txt` has the totals, and `evenings.jsonl` has one line for each evening, with its evidence.
- `src/plain-http.ts` plays one evening the way two phones on home Wi-Fi reach a local server: without HTTPS, where
  browsers withhold the clipboard and the share sheet.
- `npm run selftest` proves that the leak detector catches defects planted in a stand-in app.
- The flood test ends in FAIL by design of its rules. "Answering with invented cookies" counts a reply of "you have no
  evening" as a success, though nothing is stored. "Starting evenings from 5000 addresses" fails because real couples
  are locked out until the next hour. That one is true, and it is the trade described in
  `docs/security/abuse-surface.md` §The accepted trade (bounded database writes over an always-open door).

## Not covered

Real Google sign-in, real phones and their cameras, Safari, a real screen reader, and Cloudflare's own rate limiter.
