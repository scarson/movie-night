# Two phones, no sign-up: design

**Goal.** Two people on a sofa get from "what should we watch?" to one film with no accounts: at most 6 taps
each, a median of 30 seconds from opening the scanned link to the film showing on both phones, and neither
phone ever receiving the other person's answers.

**Status.** Being built on `claude/two-phone-evening`. Platform facts and their sources are in
`dev/research/2026-12-27-guest-evening-cloudflare-facts.md`.

## The evening, screen by screen

| # | Phone A | Taps | Phone B | Taps |
|---|---|---|---|---|
| 1 | Landing page: "Start on two phones" | 1 | | |
| 2 | QR code, short code | 0 | Scans; the link opens on the first question | 0 |
| 3 | Moves to the first question by itself when B joins | | | |
| 4 | Four questions, one tap each | 4 | Four questions, one tap each | 4 |
| 5 | "They're still answering" | 0 | the same | 0 |
| 6 | The film, on both at the same moment | 0 | | 0 |
| | **Total** | **5** | | **4** |

Optional extras, one or more taps each: Back to change an answer, sharing the card, keeping the evening.

## Questions

One tap answers a question and moves on. Each was chosen because it changes the pick.

| Question | Answers | What the picker does with it |
|---|---|---|
| Length | short, medium, long | Target running time |
| Mood | laugh, warm, guess, shake | Target tone, pace and genres |
| Familiarity | familiar, different, surprise | How famous, how recent, how far from home |
| Veto | scary, sad, subtitles, none | Hard rule: nothing either person vetoed is ever shown |

**No rough-day choice.** The brief allows it but does not ask for it. In a group of two the film itself leans
toward one person, so any version of it can be guessed from the outcome. Leaving it out is the only version
that cannot leak.

**No names.** Typing a name costs more than all four questions. Screens say "you" and "they".

## Keeping two phones in step: polling and a shared reveal time

Each phone asks `GET /api/evening` for its own view, about once a second while it waits for something. When the
second set of answers arrives, the server picks the film and stores it with `reveal_at`, 1.5 seconds ahead.
Every reply carries `revealInMs`, the time left by the server's clock, and each phone counts that down itself.
The 1.5 seconds is longer than one poll, so both phones know the film before either shows it, and the phones'
own clocks are never compared.

Why this and not a live connection ("The Reveal", Approach C in `dev/plans/design-doc.md`, was passed over
because live coordination looked too complex):

- The state is one database row. A refresh, a locked phone and a dropped connection are all the same case: ask
  again. A WebSocket needs that same "ask again" path for recovery, plus the socket.
- A Durable Object would add a second kind of storage, a class exported beside OpenNext's generated worker, and
  a second deployment concern, to save roughly a second.
- The cost is requests. Phones stop asking when hidden and after the reveal.

## Storage: migration 0006

- `guest_evenings`: one row per evening. Code, expiry times, and the result once there is one.
- `guest_seats`: primary key `(evening_id, seat)` with `seat` limited to 1 or 2, so a third person cannot be
  stored. Holds the SHA-256 of the phone's secret, the answers until the pick, and `user_id` once kept.
- `guest_usage`: one row per hour with a count of evenings started.

The answers are erased in the same transaction that stores the film. After the reveal nothing in the database
says who answered what.

An unclaimed evening is unreadable 24 hours after it starts, enforced on every read, and an hourly job deletes
it. A kept evening stays until everyone who kept it has deleted their account.

## Who a phone is

The phone makes a random key before it starts or joins, and the server returns it as the `mn-guest` cookie
(HttpOnly, 24 hours). Because the phone holds the key first, repeating a request whose answer was lost returns
the same seat. No evening id, code or key appears in any page or API address.

The QR code opens `/join#CODE`. A fragment is never sent to a server, so codes do not reach Cloudflare's logs.
A code has 6 characters from 27 letters and digits, lasts 10 minutes, and stops working when the second person
joins. Wrong, expired and full codes get one and the same answer.

## What each phone is told

`GET /api/evening` returns the caller's own stage and whether the other person has joined and finished. The
query behind it does not read the other seat's answers.

After the pick, both phones get the film, a reason built only from facts about the film, two alternatives, and
one line on where the two tastes differ most. A person who knows their own answers must not be able to work out
the other's from that line. `src/lib/taste-gap.test.ts` checks this over every pair of answers: for each
question, at least two different answers stay possible. The veto is never mentioned at all.

The film is chosen from both sets of answers, so it always hints at them, as any joint choice does. Every film the
vetoes allow keeps some chance, so the screen never proves an answer about length, mood or familiarity. It can
still make one very likely: someone with the source code who works out the exact odds could be over 95% sure of
one answer in about half of evenings, and the three films settle the other person's veto as "none" in about 1%.
`dev/research/2026-12-27-guest-picker.md` has the picker's rules, these measurements and what would lower them.

## Limits

1. **At the edge, per address:** Cloudflare's rate limiting binding on starting, joining and polling. Its
   counters are not in D1, so an attacker's addresses never become rows (open decision 3).
2. **In D1, for everyone:** at most `GUEST_EVENINGS_PER_HOUR` starts an hour, counted in one row per hour and
   checked inside the insert. This is the hard bound on table size and write cost. `0` turns the feature off.
3. **No paid call** is reachable from the guest path.

The trade: a flood from many addresses can use up the hour's allowance and real couples are refused until the
next hour. That was chosen over an unbounded bill.

## The picker is a placeholder

`src/lib/film-picker.ts` exports one function that takes two sets of answers and returns film ids. It scores
films from Wikidata facts by hand-written rules. Nobody has measured whether its picks are good, and the app
makes no claim about them. A better matcher replaces that function and nothing else.

## Not built

- Presence ("they closed the page"). A phone that waits can always start over.
- Re-rolling the pick. Two alternatives are on the same screen.
- Turnstile. It needs an account setting from Sam and adds a third-party script. It is the next step if the
  hourly limit is ever reached by a flood.
