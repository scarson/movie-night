# Bug hunt: full app, consolidated

**Date:** 2026-12-22. **Code hunted:** `268de16`.
**Inputs:** `2026-12-22-full-app-{exploratory,holistic,multipass}.md`, `dev/reports/2026-12-22-security-review.md`,
`dev/reports/2026-12-22-mutation-testing.md`

Ids: X exploratory, H holistic, M multipass, S security. The reports hold the evidence and reproductions;
this file says what each finding came to. Hashes are on `claude/blissful-bohr-5mwupz`.

The three hunters and the security reviewer worked separately. The worst defect was found by all four.

## Fixed

| # | Finding | Found by | Commit |
|---|---|---|---|
| 1 | **Account deletion left the person's name in stored rounds.** The scrub matched on a userId the model was never told. Tension points were not scrubbed, nor names changed since the round was stored | X1 X2 X8 H1 M1 S2 | `e29e53f` |
| 2 | **Open redirect after sign-in.** `returnTo` accepted a tab, a newline or an encoded backslash | X4 M2 S1 | `f3b538b` |
| 3 | A person who left a group still had their current profile sent to the model | X5 H3 M5 S3 | `6794ec4` |
| 4 | Rate limits did not hold under parallel requests: 200 matches passed a limit of 30 | S4 | `9642acb` |
| 5 | The monthly cap did not count paid rounds that came back unusable | S5 | `9642acb` |
| 6 | "Show me different options" with nothing rated sent the same request again | H2 M6 | `d96cb61` |
| 7 | No prompt rule covered the dealbreakers the genre filter cannot catch | H11 | `d96cb61` |
| 8 | One person's keep could contradict the other's remove in one prompt | M11 | `d96cb61` |
| 9 | `seed.ts --remote` wrote to the local database and exited 0 | X3 H5 M3 | `eac3385` |
| 10 | A re-seed that could not reach TMDB wiped good data and stamped it fresh | X9 M16 | `1c49035` |
| 11 | Long titles returned 500, because D1 caps LIKE patterns at 50 bytes | X7 M9 | `17a0d21` |
| 12 | Short exact titles ("Her", "It") could not be found | H6 | `557385e` |
| 13 | Titles that always fail kept taking a slot in the weekly refresh | H7 M12 | `bd1fb77` |
| 14 | A slow match could sign the user out: the rotated cookie arrived after the grace window | M4 | `4f7bb83` |
| 15 | Deleting an account led to the signed-in hub | X6 H4 M7 | `1956156` |
| 16 | "Saved" was shown over edits the save did not carry | H8 M10 | `bde18a0` |
| 17 | Sign-out could fail silently, or without clearing cookies | H9 M15 | `7c7552e`, `8eda5ed` |
| 18 | One failed identity check ejected a signed-in user | H10 | `8eda5ed` |
| 19 | A former member was offered a retry that could never work | H12 | `6a247ac` |
| 20 | A malformed invite link had no way out | H13 | `c06928a` |
| 21 | A failed sign-in told the user nothing | H14 M14 | `4ea81a0` |
| 22 | Provider failures left nothing in the logs | M13 | `c5e6728` |
| 23 | Deletion kept what a solo user had typed, and their rate-limit rows | M8 S8 | `e29e53f`, `6fea636` |
| 24 | No security headers, and no limit on request body size | S10 S11 | `6966fcd`, `20119fa` |
| 25 | A link could choose the OAuth `state`, because the cookie was decoded twice. The same decode broke sign-in when `returnTo` held a `%` | S7 | `cecd4a1` |
| 26 | False or incomplete statements on the privacy page | S6 | see `src/app/privacy/page.tsx` |

Design concerns raised in the reports and fixed: a round stored after a member deleted their account
mid-match (`6794ec4`); a paid call with fewer than three candidates, where failure is certain (`9642acb`);
TMDB requests with no timeout (`308794d`); the earlier of two simultaneous rounds being the one shown
(`7aa6fbf`); the preflight column parser (`729d37d`).

## Not fixed

| Item | Why |
|---|---|
| S9, old invite codes readmit people who left | Product rule: open decision #19 |
| A lost response is billed twice | Open decision #21 |
| Whether "different" is a hard rule | Open decision #18 |
| Streaming services reach the prompt but cannot influence the picks | Open decision #20 |
| Nothing checks that a kept film came back, or that the write-up matches the list | Needs real model output to size. The live eval has never run |
| A kept film can leave the candidate pool in discovery mode | Rare: someone has to add it to a list between rounds. Noted only |
| A deletion landing in the milliseconds between the name scrub and its batch | Closing it needs a lock D1 does not offer. Noted only |

## Why the tests did not catch these

- **Impossible fixtures.** Every deletion test used a model reply holding real database ids, which the
  prompt never contained. All of them passed while the feature did nothing. Stubbed replies are now built
  from the request (`src/test/model-reply.ts`).
- **A fake kinder than D1.** The fake accepted any LIKE pattern. It enforces the 50-byte limit now. This is
  the second time the fake has hidden a hard limit; the parameter cap was the first.
- **Revocation tested from one side.** Tests proved a leaver could not start a match. None asked what the
  remaining members could still do with the leaver's data.
- **Sequential tests of concurrent rules.** The rate limiter was tested one request at a time.
- **A clock that never moved.** The refresh queue was tested with runs back to back, never a week apart.
- **Mocked navigation.** The post-deletion test asserted a `replace` call, not where the person ended up.
- **Route files with no tests:** the OAuth callback, sign-in start, `me` and account deletion.

Mutation testing agreed from the other direction: 119 of 153 designed faults were caught, and the survivors
cluster on rotated cookies, name scrubbing and stop-reason handling.
