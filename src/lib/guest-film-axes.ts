// ABOUTME: Turns a film's genres, running time and Wikidata sitelink count into the three axes the
// ABOUTME: guest picker compares: tone (light to dark), pace (gentle to intense) and familiarity.

/** The whole genre vocabulary of src/config/guest-films.json, in the order genres are listed there. */
export const GUEST_FILM_GENRES = [
  "comedy",
  "romance",
  "drama",
  "thriller",
  "crime",
  "mystery",
  "science fiction",
  "fantasy",
  "animation",
  "family",
  "action",
  "adventure",
  "horror",
  "musical",
  "war",
  "western",
  "history",
  "documentary",
] as const;

export type GuestFilmGenre = (typeof GUEST_FILM_GENRES)[number];

/** The facts the axes are computed from. */
export interface FilmAxisFacts {
  genres: readonly string[];
  minutes: number;
  sitelinks: number;
}

export interface FilmAxes {
  /** -2 light … +2 dark, to one decimal. */
  tone: number;
  /** -2 gentle … +2 intense, to one decimal. */
  pace: number;
  /** 0 least famous … 2 most famous, within an already well-known list. */
  familiarity: 0 | 1 | 2;
}

const AXIS_LIMIT = 2;
const SHORT_FILM_MINUTES = 95;
const LONG_FILM_MINUTES = 150;
const LENGTH_ADJUSTMENT = 0.5;
const FAMOUS_SITELINKS = 60;
const MOST_FAMOUS_SITELINKS = 80;

/**
 * Where each genre sits on the two genre-derived axes.
 *
 * Genre-derived tone is a coarse stand-in for how a film feels: a black comedy
 * scores light because it is a comedy, and two very different dramas score the
 * same. The numbers describe genres, never individual films, so no film's
 * position is anyone's opinion of that film.
 */
const GENRE_POSITIONS: Record<GuestFilmGenre, { tone: number; pace: number }> = {
  comedy: { tone: -2, pace: 0 },
  romance: { tone: -1, pace: -1 },
  drama: { tone: 1, pace: -1 },
  thriller: { tone: 1, pace: 1 },
  crime: { tone: 1, pace: 1 },
  mystery: { tone: 1, pace: 0 },
  "science fiction": { tone: 0, pace: 1 },
  fantasy: { tone: -1, pace: 0 },
  animation: { tone: -1, pace: 0 },
  family: { tone: -2, pace: 0 },
  action: { tone: 0, pace: 2 },
  adventure: { tone: -1, pace: 1 },
  horror: { tone: 2, pace: 1 },
  musical: { tone: -1, pace: 0 },
  war: { tone: 2, pace: 1 },
  western: { tone: 0, pace: 0 },
  history: { tone: 1, pace: -1 },
  documentary: { tone: 0, pace: -1 },
};

function isKnownGenre(genre: string): genre is GuestFilmGenre {
  return Object.hasOwn(GENRE_POSITIONS, genre);
}

function average(values: number[]): number {
  return values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;
}

function toAxis(value: number): number {
  const limited = Math.max(-AXIS_LIMIT, Math.min(AXIS_LIMIT, value));
  // Adding 0 turns the -0 that rounding can produce into 0.
  return Math.round(limited * 10) / 10 + 0;
}

function lengthAdjustment(minutes: number): number {
  if (minutes <= SHORT_FILM_MINUTES) return LENGTH_ADJUSTMENT;
  if (minutes >= LONG_FILM_MINUTES) return -LENGTH_ADJUSTMENT;
  return 0;
}

function familiarityOf(sitelinks: number): FilmAxes["familiarity"] {
  if (sitelinks >= MOST_FAMOUS_SITELINKS) return 2;
  return sitelinks >= FAMOUS_SITELINKS ? 1 : 0;
}

/**
 * The rule:
 * - tone is the mean tone of the film's genres;
 * - pace is the mean pace of its genres, plus half a step for a film of 95
 *   minutes or less and minus half a step for one of 150 minutes or more;
 * - familiarity is the sitelink count (how many Wikimedia pages exist for the
 *   film) split at 60 and 80.
 *
 * Year and language take no part: treating old or foreign-language films as
 * slower or darker would be a prejudice, not a fact. A film with no known
 * genre sits in the middle, moved only by its length.
 */
export function filmAxes(film: FilmAxisFacts): FilmAxes {
  const positions = film.genres.filter(isKnownGenre).map((genre) => GENRE_POSITIONS[genre]);
  return {
    tone: toAxis(average(positions.map((position) => position.tone))),
    pace: toAxis(average(positions.map((position) => position.pace)) + lengthAdjustment(film.minutes)),
    familiarity: familiarityOf(film.sitelinks),
  };
}
