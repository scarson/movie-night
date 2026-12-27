# The guest film picker: rules, measurements, limits

**This is a placeholder. Nobody has evaluated whether its picks are good.** The numbers below describe how it
behaves, not how well it chooses. The app must make no claim about the quality of a pick.

Code: `src/lib/film-picker.ts` (the pick), `src/lib/taste-gap.ts` (the line on where two tastes differ most),
`src/lib/film-reason.ts` (the sentence under a film). Design: `dev/plans/2026-12-27-two-phone-evening.md` (the
whole two-phone evening). Measured on 2026-12-27 with the 220 films then in `src/config/guest-films.json`, over
all 144 x 144 pairs of answers, each pair counted equally. Real answers will not be spread equally.

## Rules

**Vetoes.** A film either person ruled out is removed before anything is scored.

| Veto | Removes |
|---|---|
| scary | Every horror film; every crime, thriller or war film whose tone is 0.7 or darker |
| sad | Every drama, every war film, and anything with a tone of 1 or darker |
| subtitles | Every film whose original language is not English |

"Sad" is deliberately wide. Genres cannot tell a sad drama from a cheerful one: *Life Is Beautiful* is listed as
a comedy and drama, *Brokeback Mountain* scores a middling tone. Removing only the darkest dramas would have
let both through. The cost is that cheerful films listed as dramas go too. With both people's vetoes
applied, at least 61 films always remain, and at least 25 are left to choose the last alternative from.

**One person's fit** is 0.3 length + 0.4 mood + 0.3 familiarity, each from 0 to 1.

- Length: full marks up to 96 minutes for short, 98 to 128 for medium, 140 and up for long, then falling.
- Mood: half from distance to the mood's place on the tone and pace axes, half from its genres.
- Familiarity: how far a film is from famous, recent and in English, against how far the person wants to go.

**Two people's score** is 0.75 of the lower fit plus 0.25 of the higher. It is the same whichever phone is first.

**Chance.** The six best films share the highest chance. Below them the chance falls
to about a third for every 0.03 of score. Every film the vetoes allow keeps some chance. The random numbers come
from `crypto.getRandomValues`.

**Alternatives.** Drawn the same way, with a slower fade (0.06), from films that share less than half their
genres with each film already chosen, or differ from it by 0.7 or more in tone.

## Measurements

| What | Result |
|---|---|
| Time per call in Node | 0.11 ms |
| Highest chance any film has, for any pair of answers | 15.1% |
| Films picked in at least 1 evening in 1,000 | 155 of 220 |
| Share of picks taken by the ten most picked | 24.7% |
| Picks scoring more than 0.15 below the best film | 8.0% |

The last row is the price of the chance rule: about one evening in twelve gets a film that fits clearly less well
than the best one available. A few films are almost never picked (*Yojimbo*, *Fanny and Alexander*,
*Andrei Rublev*).

**How much each question matters.** One person changes one answer. The number is how much of the pick's chance
moves to other films, from 0% (no effect) to 100% (no film in common), averaged over all pairs.

| Length | Mood | Familiarity | Veto |
|---|---|---|---|
| 47.1% | 53.5% | 30.3% | 36.7% |

The test requires at least 20% for each.

**How often each gap occurs.** Mood 36.6%, length 24.7%, familiarity 24.4%, close 14.4%.

## What a person could work out about the other's answers

The gap line alone never settles an answer: for every viewer, every gap and every question, at least two answers
stay possible. It can still make one very likely. In the worst case one answer holds 10 of the 11 remaining
possibilities, because "furthest apart" from someone at one end usually means the other end.

The film adds to that, and so do the alternatives. The table assumes someone who has the source code and the
film list, knows their own answers, and calculates the odds exactly. "Best guess right" compares with 33% for
length and familiarity and 25% for mood and veto when guessing blind.

| Shown | Length | Mood | Familiarity | Veto | Some answer over 95% likely |
|---|---|---|---|---|---|
| Gap only | 59% | 48% | 57% | 25% | never |
| Film only | 57% | 50% | 47% | 43% | 4% of evenings |
| Film and gap | 71% | 65% | 64% | 43% | 25% |
| Three films and gap (what is really shown) | 79% | 74% | 70% | 57% | 50% |

So the honest statement is: the screen never **proves** an answer about length, mood or familiarity, because every
allowed film is always possible. Someone who does the calculation can still be nearly sure of one answer in about
half of evenings. Two people on a sofa will not do that, but the app must not say it is impossible.

The veto is different, because it is a hard rule. A subtitled horror drama proves nobody ruled anything out. The
three films settle the other person's veto as "none" in about 1% of evenings.

An earlier version drew evenly from the ten best films only. There the film and gap proved at least one answer in
40% of evenings, and three films in 88%. That is why every film keeps a chance.

What would reduce this further, in order of effect: leave out the alternatives, leave out the gap line, or fade
more slowly, which makes picks fit worse.

## A number for "how far apart"

`dev/play/taste-distance.ts` was meant to give a card variant a small number. **No useful one was found.** Shown
next to the gap, the number may only say "close" (1) or "not close" (2), which the gap already says.

The tests add up the steps between two people's answers, with every weighting of 1 to 3 per question, and split the
result at every possible point. Every split lets some viewer name an answer. At one of them, someone who chose
short, laugh and familiar, and sees "familiarity" with a high number, knows the other person chose "surprise". A scale
with more levels gives away at least as much as one split. This covers sums of steps, not every number one could
invent; a number with random error added might pass, but it would sometimes be false.

A card that shows a number instead of the gap could split at 2 or fewer steps against 3 or more: that leaves two
answers possible on every question. Both together do not.

Run those tests with `npx vitest run --config dev/play/vitest.config.mts`. The app's own test run does not collect
`dev/`, and `--dir dev/play` finds nothing because the app's configuration only includes `src/` and `scripts/`.

## Known weaknesses

- Tone and pace come from genres, so films with the same genres look alike and a wrong genre in Wikidata is a
  wrong pick.
- "No subtitles" uses the original language. An English-language film with long subtitled scenes, such as
  *Inglourious Basterds*, is allowed.
- "Nothing scary" and "nothing sad" are only as good as the genres. *WALL-E* is allowed after "nothing
  sad".

## What a replacement must keep

- `pickEvening(first, second)` returning one film, exactly two different alternatives, and the gap.
- Both vetoes, on all three films, with no exceptions.
- The same treatment of both phones.
- A chance for every film the vetoes allow, so the film proves nothing about the other three answers.
- `tasteGap` unchanged, or changed only with `src/lib/taste-gap.test.ts` still passing.
- Reasons made from facts about the film alone.

`src/lib/film-picker.test.ts` checks all but the last of these; `src/lib/film-reason.test.ts` checks the sentences.
