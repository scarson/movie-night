// ABOUTME: Chooses one film and two alternatives from two people's answers, by hand-written rules
// ABOUTME: over Wikidata facts. The one function a better matcher would replace.

import { filmAxes, type FilmAxes } from "@/lib/guest-film-axes";
import { GUEST_FILMS, guestFilmView } from "@/lib/guest-films";
import { tasteGap } from "@/lib/taste-gap";
import type { EveningAnswers, EveningResult, FilmView, GuestFilm } from "@/types/evening";

/** The best few films count as equally good and share the same, highest chance. */
const FAVOURITES = 6;
/**
 * How far below the favourites a score must fall for a film to have about a third of
 * their chance. Alternatives fade more slowly, because three films say more about the
 * answers behind them than one does.
 */
const PICK_FADE = 0.03;
const ALTERNATIVE_FADE = 0.06;

/** How much each question counts towards one person's fit. They sum to 1. */
const QUESTION_WEIGHT = { length: 0.3, mood: 0.4, familiarity: 0.3 };
/** How much the less happy person counts. Above a half, so a film one of them would hate loses. */
const LOWER_FIT_WEIGHT = 0.75;

/** The running times that suit each answer fully, and how much to lose per minute outside them. */
const RUNNING_TIMES: Record<EveningAnswers["length"], { from: number; to: number; lossPerMinute: number }> = {
  short: { from: 0, to: 96, lossPerMinute: 1 / 40 },
  medium: { from: 98, to: 128, lossPerMinute: 1 / 40 },
  long: { from: 140, to: Infinity, lossPerMinute: 1 / 60 },
};

/** Each mood as a place on the tone and pace axes, and the genres that speak for it. */
const MOOD_TARGETS: Record<
  EveningAnswers["mood"],
  { tone: number; pace: number; genres: Record<string, number> }
> = {
  laugh: { tone: -1.2, pace: 0.4, genres: { comedy: 1 } },
  warm: { tone: -0.6, pace: -0.6, genres: { romance: 1, family: 0.8, musical: 0.8, animation: 0.6 } },
  guess: { tone: 0.6, pace: 0.4, genres: { mystery: 1, thriller: 0.9, crime: 0.7, "science fiction": 0.4 } },
  shake: { tone: 1.2, pace: 0.8, genres: { horror: 1, war: 1, thriller: 0.7, crime: 0.6, action: 0.6 } },
};
/** The distance on the axes at which a film no longer suits a mood at all. */
const MOOD_REACH = 3;

/** How far from the usual each answer asks to go, from 0 (a famous recent film in English) to 1. */
const DISTANCE_WANTED: Record<EveningAnswers["familiarity"], number> = {
  familiar: 0,
  different: 0.4,
  surprise: 0.8,
};

const DARK_TONE = 0.7;
const FRIGHTENING_WHEN_DARK = ["crime", "thriller", "war"];

type RatedFilm = { film: GuestFilm; axes: FilmAxes };
const RATED_FILMS: readonly RatedFilm[] = GUEST_FILMS.map((film) => ({ film, axes: filmAxes(film) }));

const atLeastZero = (value: number) => Math.max(0, value);
const hasAny = (film: GuestFilm, genres: readonly string[]) =>
  genres.some((genre) => film.genres.includes(genre));

/**
 * What each veto rules out:
 * - scary: every horror film, and every crime, thriller or war film with a dark tone;
 * - sad: every drama, every war film, and anything as dark as a plain drama. Genres
 *   cannot tell a sad drama from a cheerful one, so all of them go;
 * - subtitles: every film whose original language is not English.
 */
const RULED_OUT: Record<EveningAnswers["veto"], (rated: RatedFilm) => boolean> = {
  scary: ({ film, axes }) =>
    film.genres.includes("horror") ||
    (axes.tone >= DARK_TONE && hasAny(film, FRIGHTENING_WHEN_DARK)),
  sad: ({ film, axes }) => hasAny(film, ["drama", "war"]) || axes.tone >= 1,
  subtitles: ({ film }) => film.language !== "English",
  none: () => false,
};

function lengthFit(wanted: EveningAnswers["length"], minutes: number): number {
  const { from, to, lossPerMinute } = RUNNING_TIMES[wanted];
  const minutesOutside = Math.max(0, from - minutes, minutes - to);
  return atLeastZero(1 - minutesOutside * lossPerMinute);
}

function moodFit(wanted: EveningAnswers["mood"], { film, axes }: RatedFilm): number {
  const { tone, pace, genres } = MOOD_TARGETS[wanted];
  const closeness = atLeastZero(1 - Math.hypot(axes.tone - tone, axes.pace - pace) / MOOD_REACH);
  const genreMatch = Math.max(...film.genres.map((genre) => genres[genre] ?? 0));
  return (closeness + genreMatch) / 2;
}

/** 0 for a famous recent film in English, 1 for a lesser-known old one in another language. */
function distanceFromUsual({ film, axes }: RatedFilm): number {
  const obscurity = 1 - axes.familiarity / 2;
  const age = film.year >= 1990 ? 0 : film.year >= 1970 ? 0.5 : 1;
  const foreign = film.language === "English" ? 0 : 1;
  return 0.4 * obscurity + 0.3 * age + 0.3 * foreign;
}

function fit(answers: EveningAnswers, rated: RatedFilm): number {
  const distance = Math.abs(distanceFromUsual(rated) - DISTANCE_WANTED[answers.familiarity]);
  return (
    QUESTION_WEIGHT.length * lengthFit(answers.length, rated.film.minutes) +
    QUESTION_WEIGHT.mood * moodFit(answers.mood, rated) +
    QUESTION_WEIGHT.familiarity * atLeastZero(1 - distance)
  );
}

type Scored = { rated: RatedFilm; score: number };

/** Every film both people can face, best first. The same whichever person comes first. */
function rank(first: EveningAnswers, second: EveningAnswers): Scored[] {
  return RATED_FILMS.filter(
    (rated) => !RULED_OUT[first.veto](rated) && !RULED_OUT[second.veto](rated)
  )
    .map((rated) => {
      const fits = [fit(first, rated), fit(second, rated)];
      const score = LOWER_FIT_WEIGHT * Math.min(...fits) + (1 - LOWER_FIT_WEIGHT) * Math.max(...fits);
      return { rated, score };
    })
    .sort((a, b) => b.score - a.score || a.rated.film.id.localeCompare(b.rated.film.id));
}

/**
 * The chance of each ranked film. Every film keeps a chance, however small, so
 * seeing one never proves what somebody answered about length, mood or familiarity.
 */
function chancesOf(ranked: Scored[], fade: number): number[] {
  const favourite = ranked[Math.min(FAVOURITES, ranked.length) - 1].score;
  const weights = ranked.map(({ score }) => Math.min(1, Math.exp((score - favourite) / fade)));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return weights.map((weight) => weight / total);
}

/** Every film that could be picked for two people, best first, and the chance of each. */
export function contenders(
  first: EveningAnswers,
  second: EveningAnswers
): { film: GuestFilm; chance: number }[] {
  const ranked = rank(first, second);
  const chances = chancesOf(ranked, PICK_FADE);
  return ranked.map(({ rated }, index) => ({ film: rated.film, chance: chances[index] }));
}

/** Another genre for the most part, or clearly lighter or darker. */
export function feelsDifferent(a: RatedFilm, b: RatedFilm): boolean {
  const shared = a.film.genres.filter((genre) => b.film.genres.includes(genre)).length;
  const all = a.film.genres.length + b.film.genres.length - shared;
  return shared / all < 0.5 || Math.abs(a.axes.tone - b.axes.tone) >= 0.7;
}

/** A number from 0 up to but not including 1 that nobody can predict. */
function secureRandom(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
}

function draw(ranked: Scored[], fade: number, random: () => number): RatedFilm {
  let left = random();
  const index = chancesOf(ranked, fade).findIndex((chance) => (left -= chance) < 0);
  // Rounding can leave the chances a hair under 1; the last film takes what remains.
  return ranked.at(index)!.rated;
}

/**
 * Picks one film and two alternatives. All three respect both people's vetoes.
 *
 * Chance decides between films that suit the two about equally, so the same answers
 * give different evenings and a film does not amount to a record of the answers.
 */
export function pickEvening(
  first: EveningAnswers,
  second: EveningAnswers,
  random: () => number = secureRandom
): EveningResult {
  const ranked = rank(first, second);

  const chosen = [draw(ranked, PICK_FADE, random)];
  while (chosen.length < 3) {
    const others = ranked.filter(({ rated }) =>
      chosen.every((earlier) => rated !== earlier && feelsDifferent(rated, earlier))
    );
    chosen.push(draw(others, ALTERNATIVE_FADE, random));
  }

  const [film, ...alternatives] = chosen.map(({ film }) => guestFilmView(film.id) as FilmView);
  return { film, alternatives, gap: tasteGap(first, second) };
}
