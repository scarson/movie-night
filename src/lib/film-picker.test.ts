// ABOUTME: Tests for the guest film picker over every pair of answers: the vetoes always hold, neither
// ABOUTME: phone is favoured, every question matters, and one evening does not repeat the last.

import { describe, expect, it } from "vitest";
import { contenders, feelsDifferent, pickEvening } from "@/lib/film-picker";
import { filmAxes } from "@/lib/guest-film-axes";
import { GUEST_FILMS, guestFilmView } from "@/lib/guest-films";
import { tasteGap } from "@/lib/taste-gap";
import { ALL_ANSWERS, QUESTIONS } from "@/test/possible-answers";
import {
  FAMILIARITIES,
  LENGTHS,
  MOODS,
  VETOES,
  type EveningAnswers,
  type GuestFilm,
} from "@/types/evening";

const OPTIONS = { length: LENGTHS, mood: MOODS, familiarity: FAMILIARITIES, veto: VETOES };
const FILMS = new Map(GUEST_FILMS.map((film) => [film.id, film]));

const answers = (changes: Partial<EveningAnswers> = {}): EveningAnswers => ({
  length: "medium",
  mood: "laugh",
  familiarity: "familiar",
  veto: "none",
  ...changes,
});

/** A repeatable stand-in for the random source: a fixed sequence, evenly spread over 0 to 1. */
function sequence(start = 0): () => number {
  let step = start;
  return () => (++step * 0.6180339887498949) % 1;
}

function facts(id: string): GuestFilm {
  const film = FILMS.get(id);
  if (!film) throw new Error(`${id} is not on the list`);
  return film;
}

const has = (film: GuestFilm, ...genres: string[]) => genres.some((genre) => film.genres.includes(genre));

/** The chance of each film, by id, for one pair of answers. Worked out once for each pair. */
const known = new Map<string, Map<string, number>>();
function chances(first: EveningAnswers, second: EveningAnswers): Map<string, number> {
  const key = [...Object.values(first), ...Object.values(second)].join();
  let found = known.get(key);
  if (!found) {
    found = new Map(contenders(first, second).map(({ film, chance }) => [film.id, chance]));
    known.set(key, found);
  }
  return found;
}

/** How far apart two sets of chances are: 0 for the same films, 1 for none in common. */
function distance(a: Map<string, number>, b: Map<string, number>): number {
  let total = 0;
  for (const id of new Set([...a.keys(), ...b.keys()])) {
    total += Math.abs((a.get(id) ?? 0) - (b.get(id) ?? 0));
  }
  return total / 2;
}

describe("pickEvening over every pair of answers", () => {
  // One pass over all 144 x 144 pairs, shared by the tests below.
  const random = sequence();
  const evenings = ALL_ANSWERS.flatMap((first) =>
    ALL_ANSWERS.map((second) => ({ first, second, result: pickEvening(first, second, random) }))
  );
  const shown = evenings.flatMap(({ first, second, result }) =>
    [result.film, ...result.alternatives].map((view) => ({
      vetoes: [first.veto, second.veto],
      film: facts(view.id),
    }))
  );
  const shownUnder = (veto: EveningAnswers["veto"]) =>
    shown.filter(({ vetoes }) => vetoes.includes(veto)).map(({ film }) => film);

  it("covers all 20,736 pairs", () => {
    expect(evenings).toHaveLength(144 * 144);
  });

  it("always gives one film and exactly two alternatives, all different", () => {
    const wrong = evenings.filter(
      ({ result }) =>
        result.alternatives.length !== 2 ||
        new Set([result.film.id, ...result.alternatives.map((film) => film.id)]).size !== 3
    );
    expect(wrong).toEqual([]);
  });

  it("never shows a horror film, or a dark crime, thriller or war film, after 'nothing scary'", () => {
    const films = shownUnder("scary");
    expect(films.length).toBeGreaterThan(0);
    expect(films.filter((film) => has(film, "horror"))).toEqual([]);
    const titles = new Set(films.map((film) => film.title));
    for (const title of ["The Dark Knight", "Joker", "Saving Private Ryan", "Taxi Driver"]) {
      expect(titles).not.toContain(title);
    }
  });

  it("never shows a drama or a war film after 'nothing sad'", () => {
    const films = shownUnder("sad");
    expect(films.length).toBeGreaterThan(0);
    expect(films.filter((film) => has(film, "drama", "war"))).toEqual([]);
  });

  it("never shows a film that is not in English after 'no subtitles'", () => {
    const films = shownUnder("subtitles");
    expect(films.length).toBeGreaterThan(0);
    expect(films.filter((film) => film.language !== "English")).toEqual([]);
  });

  it("does show each kind of film when nobody ruled it out", () => {
    const free = (veto: EveningAnswers["veto"]) =>
      shown.filter(({ vetoes }) => !vetoes.includes(veto)).map(({ film }) => film);
    expect(free("scary").some((film) => has(film, "horror"))).toBe(true);
    expect(free("sad").some((film) => has(film, "drama"))).toBe(true);
    expect(free("subtitles").some((film) => film.language !== "English")).toBe(true);
  });

  it("offers alternatives that differ from the pick, and from each other, in genre or mood", () => {
    const alike = (a: GuestFilm, b: GuestFilm) =>
      a.genres.length === b.genres.length && a.genres.every((genre) => b.genres.includes(genre));
    const wrong = evenings.filter(({ result }) => {
      const [pick, one, two] = [result.film, ...result.alternatives].map((view) => facts(view.id));
      return alike(pick, one) || alike(pick, two) || alike(one, two);
    });
    expect(wrong).toEqual([]);
  });

  it("always has a third film to offer, whichever two are drawn first", () => {
    const stuck: string[] = [];
    for (const [index, mine] of VETOES.entries()) {
      for (const theirs of VETOES.slice(index)) {
        const allowed = contenders(answers({ veto: mine }), answers({ veto: theirs })).map(({ film }) => ({
          film,
          axes: filmAxes(film),
        }));
        for (const first of allowed) {
          const seconds = allowed.filter((film) => feelsDifferent(film, first));
          if (seconds.length === 0) stuck.push(`${mine}/${theirs}: ${first.film.title}`);
          for (const second of seconds) {
            if (!seconds.some((film) => feelsDifferent(film, second))) {
              stuck.push(`${mine}/${theirs}: ${first.film.title}, ${second.film.title}`);
            }
          }
        }
      }
    }
    expect(stuck).toEqual([]);
  });

  it("gives screens the same view of each film as the film list does, and the gap", () => {
    for (const { first, second, result } of evenings.slice(0, 500)) {
      expect(result.film).toEqual(guestFilmView(result.film.id));
      expect(result.alternatives).toEqual(result.alternatives.map((film) => guestFilmView(film.id)));
      expect(result.gap).toBe(tasteGap(first, second));
    }
  });

  it("takes well under 5 ms a call", () => {
    const started = performance.now();
    for (const { first, second } of evenings.slice(0, 2000)) pickEvening(first, second);
    expect((performance.now() - started) / 2000).toBeLessThan(5);
  });
});

describe("contenders", () => {
  it("can pick every film the two vetoes allow, whatever else either person answered", () => {
    // So a film can point towards an answer but never prove one, the vetoes apart.
    for (const one of VETOES) {
      for (const other of VETOES) {
        const allowed = [...chances(answers({ veto: one }), answers({ veto: other })).keys()].sort();
        expect(allowed.length).toBeGreaterThanOrEqual(40);
        for (const first of ALL_ANSWERS.filter(({ veto }) => veto === one)) {
          const second = answers({ length: "long", mood: "shake", familiarity: "surprise", veto: other });
          const found = chances(first, second);
          expect([...found.keys()].sort()).toEqual(allowed);
          expect(Math.min(...found.values())).toBeGreaterThan(0);
        }
      }
    }
  });

  it("does not depend on which phone's answers come first, for any pair", () => {
    const wrong = ALL_ANSWERS.flatMap((first) =>
      ALL_ANSWERS.filter((second) => {
        const [there, back] = [chances(first, second), chances(second, first)];
        return [...there].some(([id, chance]) => back.get(id) !== chance);
      }).map((second) => [first, second])
    );
    expect(wrong).toEqual([]);
  });

  it("gives several films a real chance and none more than one in six, for every pair", () => {
    for (const first of ALL_ANSWERS) {
      for (const second of ALL_ANSWERS) {
        const all = [...chances(first, second).values()];
        if (Math.max(...all) > 1 / 6) expect.fail(JSON.stringify([first, second, all]));
        if (Math.abs(all.reduce((sum, chance) => sum + chance, 0) - 1) > 1e-9) expect.fail("chances must sum to 1");
      }
    }
  });

  it("changes when any one answer changes, on every question", () => {
    const partners = ALL_ANSWERS.filter((_, index) => index % 5 === 0);
    const average = (question: (typeof QUESTIONS)[number]) => {
      let total = 0;
      let count = 0;
      for (const first of ALL_ANSWERS) {
        for (const second of partners) {
          const before = chances(first, second);
          for (const option of OPTIONS[question]) {
            if (option === first[question]) continue;
            total += distance(before, chances({ ...first, [question]: option }, second));
            count++;
          }
        }
      }
      return total / count;
    };
    for (const question of QUESTIONS) expect(average(question), question).toBeGreaterThan(0.2);
  });

  it("spreads the picks: many films can win, and the ten most picked do not take over", () => {
    const share = new Map<string, number>();
    for (const first of ALL_ANSWERS) {
      for (const second of ALL_ANSWERS) {
        for (const [id, chance] of chances(first, second)) {
          share.set(id, (share.get(id) ?? 0) + chance / ALL_ANSWERS.length ** 2);
        }
      }
    }
    const ordered = [...share.values()].sort((a, b) => b - a);
    // At one evening in a thousand or more, over all pairs of answers.
    expect(ordered.filter((value) => value >= 0.001).length).toBeGreaterThan(GUEST_FILMS.length / 2);
    const top10 = ordered.slice(0, 10);
    expect(top10.reduce((sum, value) => sum + value, 0)).toBeLessThan(0.3);
  });
});

describe("what the answers do to the pick", () => {
  const typical = (first: EveningAnswers, second: EveningAnswers, measure: (film: GuestFilm) => number) =>
    contenders(first, second).reduce((sum, { film, chance }) => sum + chance * measure(film), 0);
  const both = (changes: Partial<EveningAnswers>, measure: (film: GuestFilm) => number) =>
    typical(answers(changes), answers(changes), measure);

  it("picks longer films for people who want longer films", () => {
    const minutes = (film: GuestFilm) => film.minutes;
    expect(both({ length: "short" }, minutes)).toBeLessThan(105);
    expect(both({ length: "medium" }, minutes)).toBeGreaterThan(both({ length: "short" }, minutes) + 5);
    expect(both({ length: "long" }, minutes)).toBeGreaterThan(both({ length: "medium" }, minutes) + 15);
  });

  it("picks comedies for two people who want to laugh and dark films for two who want shaking up", () => {
    expect(both({ mood: "laugh" }, (film) => Number(has(film, "comedy")))).toBeGreaterThan(0.9);
    expect(both({ mood: "shake" }, (film) => Number(has(film, "comedy")))).toBeLessThan(0.2);
    expect(both({ mood: "guess" }, (film) => Number(has(film, "mystery", "thriller", "crime")))).toBeGreaterThan(0.9);
  });

  it("goes further from the usual for people who ask for it", () => {
    const sitelinks = (film: GuestFilm) => film.sitelinks;
    expect(both({ familiarity: "familiar" }, sitelinks)).toBeGreaterThan(both({ familiarity: "surprise" }, sitelinks));
    const elsewhere = (film: GuestFilm) => Number(film.language !== "English" || film.year < 1980);
    expect(both({ familiarity: "surprise" }, elsewhere)).toBeGreaterThan(both({ familiarity: "familiar" }, elsewhere));
  });
});

describe("chance", () => {
  const pair = [answers(), answers({ mood: "guess", familiarity: "surprise" })] as const;

  it("follows the random source it is given", () => {
    expect(pickEvening(...pair, sequence(7))).toEqual(pickEvening(...pair, sequence(7)));
    expect(pickEvening(...pair, () => 0).film.id).not.toBe(pickEvening(...pair, () => 0.999999).film.id);
  });

  it("gives three films at both ends of the random source's range", () => {
    for (const value of [0, 1 - 2 ** -32]) {
      const { film, alternatives } = pickEvening(...pair, () => value);
      expect(new Set([film.id, ...alternatives.map((view) => view.id)]).size).toBe(3);
    }
  });

  it("does not give the same couple the same film every evening", () => {
    const films = new Set(Array.from({ length: 60 }, () => pickEvening(...pair).film.id));
    expect(films.size).toBeGreaterThan(4);
  });
});
