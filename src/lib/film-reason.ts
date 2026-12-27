// ABOUTME: Writes the one sentence shown under a film, from facts about the film alone.
// ABOUTME: It never sees anyone's answers, so it cannot say anything about them.

import { filmAxes } from "@/lib/guest-film-axes";
import type { GuestFilm } from "@/types/evening";

/**
 * What to call a film, from its genres. The first line whose genres are all present
 * wins, so a line stands above the ones it is more telling than: a war film with
 * music in it is a war drama, not a musical.
 */
const KINDS: readonly (readonly [genres: readonly string[], kind: string])[] = [
  [["animation", "musical"], "animated musical"],
  [["animation", "comedy"], "animated comedy"],
  [["animation", "adventure"], "animated adventure"],
  [["animation", "fantasy"], "animated fantasy"],
  [["animation"], "animated film"],
  [["western", "war"], "western"],
  [["war", "drama"], "war drama"],
  [["war", "comedy"], "war comedy"],
  [["war"], "war film"],
  [["thriller", "horror"], "thriller"],
  [["science fiction", "comedy"], "science fiction comedy"],
  [["science fiction", "adventure"], "science fiction adventure"],
  [["science fiction", "action"], "science fiction action film"],
  [["science fiction", "thriller"], "science fiction thriller"],
  [["science fiction", "drama"], "science fiction drama"],
  [["science fiction"], "science fiction film"],
  [["thriller", "mystery"], "mystery thriller"],
  [["thriller", "crime"], "crime thriller"],
  [["thriller", "action"], "action thriller"],
  [["fantasy", "adventure"], "fantasy adventure"],
  [["western"], "western"],
  [["mystery"], "mystery"],
  [["romance", "musical"], "romantic musical"],
  [["comedy", "musical"], "musical comedy"],
  [["family", "musical"], "family musical"],
  [["fantasy", "musical"], "musical fantasy"],
  [["romance", "comedy", "drama"], "romantic comedy-drama"],
  [["romance", "comedy"], "romantic comedy"],
  [["romance", "drama"], "romantic drama"],
  [["romance"], "romance"],
  [["crime", "drama"], "crime drama"],
  [["crime", "comedy"], "crime comedy"],
  [["crime"], "crime film"],
  [["fantasy", "drama"], "fantasy drama"],
  [["fantasy", "comedy"], "comic fantasy"],
  [["fantasy"], "fantasy"],
  [["family", "comedy"], "family comedy"],
  [["comedy", "drama"], "comedy-drama"],
  [["comedy", "adventure"], "comic adventure"],
  [["comedy"], "comedy"],
  [["history", "adventure"], "historical adventure"],
  [["history", "drama"], "historical drama"],
  [["history"], "historical film"],
  [["thriller"], "thriller"],
  [["horror"], "horror film"],
  [["adventure"], "adventure"],
  [["action"], "action film"],
  [["family"], "family film"],
  [["drama"], "drama"],
  [["documentary"], "documentary"],
  [["musical"], "musical"],
];

/** Genres for which a dark tone is a plain description rather than a view of the film. */
const DARK_GENRES = ["crime", "thriller", "war", "horror"];

function manner(film: GuestFilm): string {
  const { tone, pace } = filmAxes(film);
  if (tone >= 0.8 && film.genres.some((genre) => DARK_GENRES.includes(genre))) return "dark ";
  if (tone <= -1.3) return "light-hearted ";
  if (pace >= 1.3) return "fast-moving ";
  if (pace <= -1.5) return "unhurried ";
  return "";
}

function kindOf(film: GuestFilm): string {
  const match = KINDS.find(([genres]) => genres.every((genre) => film.genres.includes(genre)));
  const language = film.language === "English" ? "" : ` in ${film.language}`;
  return `${manner(film)}${match?.[1] ?? "film"}${language}`;
}

const DECADES: Record<number, string> = {
  1920: "the twenties",
  1930: "the thirties",
  1940: "the forties",
  1950: "the fifties",
  1960: "the sixties",
  1970: "the seventies",
  1980: "the eighties",
  1990: "the nineties",
};

function eraOf(year: number): string {
  const decade = Math.floor(year / 10) * 10;
  return DECADES[decade] ?? `the ${decade}s`;
}

function lengthOf(minutes: number): string {
  if (minutes < 90) return "under an hour and a half";
  if (minutes < 100) return "about an hour and a half";
  if (minutes < 116) return "under two hours";
  if (minutes < 125) return "about two hours";
  if (minutes < 140) return "over two hours";
  if (minutes < 160) return "about two and a half hours";
  if (minutes < 172) return "over two and a half hours";
  if (minutes < 190) return "about three hours";
  return "over three hours";
}

const withArticle = (words: string) => `${/^[aeiou]/.test(words) ? "an" : "a"} ${words}`;
const capitalised = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

/** The same film always gets the same sentence; the wording varies from film to film. */
export function filmReason(film: GuestFilm): string {
  const kind = kindOf(film);
  const era = eraOf(film.year);
  const length = lengthOf(film.minutes);
  const wordings = [
    `${capitalised(withArticle(kind))} from ${era}, ${length} long.`,
    `${capitalised(length)} with ${withArticle(kind)} from ${era}.`,
    `From ${era} comes ${withArticle(kind)}, ${length} long.`,
    `${capitalised(withArticle(kind))} that runs ${length}, made in ${era}.`,
  ];
  if (film.directors.length === 1) {
    wordings.push(`${film.directors[0]}'s ${kind} from ${era}, ${length} long.`);
  }
  return wordings[Number(film.id.slice(1)) % wordings.length];
}
