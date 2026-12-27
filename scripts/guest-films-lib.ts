// ABOUTME: Pure helpers for the guest film list — Wikidata query text, response parsing, eligibility
// ABOUTME: rules, quota selection and output — split from scripts/guest-films.mts to be unit-testable.
import { GUEST_FILM_GENRES, type GuestFilmGenre } from "../src/lib/guest-film-axes";
import type { GuestFilm as StoredFilm } from "../src/types/evening";

export const MIN_FILMS = 150;
export const MAX_FILMS = 250;

const MIN_YEAR = 1960;
const MIN_MINUTES = 70;
const MAX_MINUTES = 200;

/** One film as stored in src/config/guest-films.json, with its genres held to the vocabulary. */
export interface GuestFilm extends StoredFilm {
  genres: GuestFilmGenre[];
}

/** What Wikidata says about a film, before any rule is applied. */
export interface FilmFacts {
  id: string;
  sitelinks: number;
  title: string | null;
  types: string[];
  genres: string[];
  countries: string[];
  languages: string[];
  directors: string[];
  years: number[];
  minutes: number[];
  /** Wikidata names a film this one follows. */
  isSequel: boolean;
  /** Series in which Wikidata names a predecessor of this film. */
  laterInSeries: string[];
}

interface SparqlValue {
  type: string;
  value: string;
}

export interface SparqlResponse {
  results: { bindings: Record<string, SparqlValue | undefined>[] };
}

/**
 * Films that pass every rule and still do not belong in a couple's first
 * suggestions, with the reason. Three kinds: sexual violence or the
 * sexualization of minors, atrocity or torture shown at length, and entries
 * whose Wikidata facts mislead the rules.
 */
export const EXCLUDED_FILMS: Record<string, string> = {
  Q657977: "Salò, or the 120 Days of Sodom: sexual torture throughout",
  Q181086: "A Clockwork Orange: sexual violence",
  Q536560: "Lolita: sexual abuse of a minor",
  Q83767: "The Blue Lagoon: sexualizes minors",
  Q475693: "Oldboy: incest and torture",
  Q327681: "Dogville: repeated sexual violence",
  Q269331: "Precious: sexual abuse of a minor",
  Q459057: "Monster: sexual violence",
  Q25139: "American Beauty: sexualizes a minor",
  Q47221: "Taxi Driver: child prostitution",
  Q487181: "Requiem for a Dream: sexual degradation",
  Q128761: "Two Women: sexual violence, including against a minor",
  Q745973: "Malèna: sexual violence",
  Q209667: "Volver: sexual abuse of a minor",
  Q136163067: "Obsession: a woman forced into a relationship by magic",
  Q123185887: "Anora: explicit sex, which its comedy and drama genres hide",
  Q188035: "Apocalypto: torture and mass killing shown at length",
  Q3023357: "12 Years a Slave: torture and sexual violence",
  Q483941: "Schindler's List: genocide shown at length",
  Q150804: "The Pianist: genocide shown at length",
  Q157556: "The Boy in the Striped Pajamas: genocide, with children as victims",
  Q223884: "Hotel Rwanda: genocide shown at length",
  Q19816400: "Son of Saul: genocide shown at length",
  Q1130395: "Come and See: atrocities shown at length",
  Q51668: "The Passion of the Christ: torture shown at length",
  Q274520: "Grave of the Fireflies: children starving in wartime, which an animation's tone score hides",
  Q11252497: "Bad Cat: many sitelinks but little known, and its cartoon genres hide crude adult content",
  Q20751338: "Rock Dog: many sitelinks but little known",
  Q165713: "Star Wars: Episode I: a prequel released fourth, listed without a predecessor",
  Q23894626: "Black Widow: continues earlier Marvel films, listed only under their shared universe",
  Q155018: "The Name of the Rose: made in English, but its listed languages and countries point to Italian",
  Q596623: "The Leopard: an Italian film, but its listed languages and countries point to French",
};

/** Films Wikidata records as following another one, but which are widely watched without it, with the reason. */
export const STANDALONE_SEQUELS: Record<string, string> = {
  Q17738: "Star Wars: Episode IV: the first film made, listed as following a later prequel",
  Q41483: "The Good, the Bad and the Ugly: shares no plot with the films before it",
  Q151904: "Casino Royale: restarts the James Bond story",
  Q163872: "The Dark Knight: a self-contained story",
  Q1757288: "Mad Max: Fury Road: needs nothing from the earlier films",
};

const FILM_TYPES = {
  film: "Q11424",
  featureFilm: "Q24869",
  animatedFilm: "Q202866",
  animatedFeatureFilm: "Q29168811",
  animeFilm: "Q20650540",
};

export function buildCandidateQuery(minSitelinks: number): string {
  return `SELECT DISTINCT ?film ?sitelinks WHERE {
  VALUES ?type { ${Object.values(FILM_TYPES).map((id) => `wd:${id}`).join(" ")} }
  ?film wdt:P31 ?type ; wikibase:sitelinks ?sitelinks .
  FILTER(?sitelinks >= ${minSitelinks})
}`;
}

/**
 * Asks for one row per value: P31 type, P57 director, P136 genre, P155 follows,
 * P364 original language, P495 country of origin, P577 publication date and
 * P2047 duration, plus each P179 series whose entry for the film names a
 * predecessor. "mul" is Wikidata's label shared by all languages, which many
 * items carry in place of an English one.
 */
export function buildFactsQuery(ids: string[]): string {
  for (const id of ids) {
    if (!/^Q\d+$/.test(id)) throw new Error(`Not a Wikidata item id: ${id}`);
  }
  return `SELECT ?film ?p ?v ?vLabel (LANG(?v) AS ?lang) WHERE {
  VALUES ?film { ${ids.map((id) => `wd:${id}`).join(" ")} }
  {
    VALUES ?p { rdfs:label wdt:P31 wdt:P57 wdt:P136 wdt:P155 wdt:P364 wdt:P495 wdt:P577 wdt:P2047 }
    ?film ?p ?v .
  } UNION {
    ?film p:P179 ?entry .
    ?entry ps:P179 ?v ; pq:P155 [] .
    BIND(p:P179 AS ?p)
  }
  FILTER(!isLiteral(?v) || LANG(?v) IN ("", "en", "mul"))
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". }
}`;
}

export function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let start = 0; start < items.length; start += size) chunks.push(items.slice(start, start + size));
  return chunks;
}

/** The part after the last "/" or "#": the QID of an entity address, or the name of a property's. */
function lastSegment(address: string): string {
  return address.slice(Math.max(address.lastIndexOf("/"), address.lastIndexOf("#")) + 1);
}

function compareIds(a: string, b: string): number {
  return Number(a.slice(1)) - Number(b.slice(1));
}

export function parseCandidates(response: SparqlResponse): Map<string, number> {
  const sitelinks = new Map<string, number>();
  for (const { film, sitelinks: count } of response.results.bindings) {
    if (film && count) sitelinks.set(lastSegment(film.value), Number(count.value));
  }
  return sitelinks;
}

/** Everything read about one film so far: labels by language, and values by property. */
interface FilmRows {
  titles: Map<string, string>;
  linked: Map<string, Map<string, string>>;
  plain: Map<string, string[]>;
}

export function parseFacts(responses: SparqlResponse[], sitelinks: Map<string, number>): FilmFacts[] {
  const rowsByFilm = new Map<string, FilmRows>();
  for (const { film, p, v, vLabel, lang } of responses.flatMap((response) => response.results.bindings)) {
    if (!film || !p || !v) continue;
    const id = lastSegment(film.value);
    const rows = rowsByFilm.get(id) ?? { titles: new Map(), linked: new Map(), plain: new Map() };
    rowsByFilm.set(id, rows);

    const property = lastSegment(p.value);
    const value = lastSegment(v.value);
    if (property === "label") {
      rows.titles.set(lang?.value ?? "", v.value);
    } else if (/^Q\d+$/.test(value)) {
      const items = rows.linked.get(property) ?? new Map<string, string>();
      items.set(value, vLabel?.value ?? value);
      rows.linked.set(property, items);
    } else {
      rows.plain.set(property, [...(rows.plain.get(property) ?? []), v.value]);
    }
  }

  return [...rowsByFilm].map(([id, rows]) => {
    // The label service answers with the QID itself when an item has no label.
    const labels = (property: string) =>
      [...(rows.linked.get(property) ?? [])]
        .filter(([itemId, label]) => label !== itemId)
        .sort(([a], [b]) => compareIds(a, b))
        .map(([, label]) => label);
    // An unknown date or duration arrives as an address, which parses to NaN.
    const numbers = (property: string) =>
      (rows.plain.get(property) ?? []).map((value) => Number.parseFloat(value)).filter(Number.isFinite);

    return {
      id,
      sitelinks: sitelinks.get(id) ?? 0,
      title: rows.titles.get("en") ?? rows.titles.get("mul") ?? null,
      types: labels("P31"),
      genres: labels("P136"),
      countries: labels("P495"),
      languages: labels("P364"),
      directors: labels("P57"),
      years: numbers("P577"),
      minutes: numbers("P2047"),
      isSequel: rows.linked.has("P155"),
      laterInSeries: labels("P179"),
    };
  });
}

/**
 * Which of the hundreds of Wikidata genre labels count as each genre. Labels no
 * pattern matches ("flashback film", "buddy film") say nothing about a genre
 * and are dropped.
 */
const GENRE_PATTERNS: Record<GuestFilmGenre, RegExp> = {
  // A black comedy is no answer to "something light", so that label alone does not make a comedy.
  comedy: /(?<!black )comedy|parody|satir|slapstick|mockumentary/i,
  romance: /romance|romantic|chick flick/i,
  drama: /drama|tragedy|trial film/i,
  thriller: /thriller|suspense|\bspy\b/i,
  crime: /crime|gangster|heist|noir|\bcop\b|police|detective|prison film/i,
  mystery: /mystery|detective/i,
  "science fiction": /science fiction|cyberpunk|dystopian|apocalyptic|space opera|time-travel|alien invasion/i,
  fantasy: /fantasy|fairy tale|magic realist|sword and sorcery/i,
  animation: /(?<!live-action\/)animat(ed|ion)|\banime\b/i,
  family: /family|children/i,
  action: /(?<!live[- ])\baction\b|superhero|martial arts|kung fu|wuxia|swashbuckler/i,
  adventure: /adventure|swashbuckler|treasure hunt|pirate/i,
  horror: /horror|slasher|zombie/i,
  musical: /musical/i,
  war: /\bwar\b/i,
  western: /(?<!space )western/i,
  history: /historical|period drama|sword-and-sandal|medieval|samurai/i,
  documentary: /(?<!pseudo-)documentary/i,
};

/** Genres nobody should meet in a first suggestion made to two people the app knows nothing about. */
const UNSUITABLE_GENRES = /erotic|porn|exploitation|propaganda|\brape\b|snuff|splatter|\bgore\b|cannibal|extreme cinema|bdsm/i;

/** Item types that show the entry is something other than one feature film. */
const NOT_A_FEATURE_FILM = /television|short film|series|franchise|video album/i;

export function normalizeGenres(genreLabels: string[], typeLabels: string[]): GuestFilmGenre[] {
  return GUEST_FILM_GENRES.filter(
    (genre) =>
      genreLabels.some((label) => GENRE_PATTERNS[genre].test(label)) ||
      (genre === "animation" && typeLabels.some((label) => GENRE_PATTERNS.animation.test(label)))
  );
}

const LANGUAGE_NAMES: Record<string, string> = {
  "American English": "English",
  "Australian English": "English",
  "British English": "English",
  "Brazilian Portuguese": "Portuguese",
  Chinese: "Mandarin",
  "Standard Chinese": "Mandarin",
  "Yue Chinese": "Cantonese",
};

/** Main film languages of the countries that share a credit with others often enough to be ambiguous. */
const COUNTRY_LANGUAGES: Record<string, string[]> = {
  Australia: ["English"],
  Austria: ["German"],
  Brazil: ["Portuguese"],
  Canada: ["English", "French"],
  Denmark: ["Danish"],
  France: ["French"],
  Germany: ["German"],
  "Hong Kong": ["Cantonese"],
  India: ["Hindi"],
  Ireland: ["English"],
  Italy: ["Italian"],
  Japan: ["Japanese"],
  Mexico: ["Spanish"],
  "New Zealand": ["English"],
  "People's Republic of China": ["Mandarin"],
  Poland: ["Polish"],
  Russia: ["Russian"],
  "South Korea": ["Korean"],
  "Soviet Union": ["Russian"],
  Spain: ["Spanish"],
  Sweden: ["Swedish"],
  Taiwan: ["Mandarin"],
  "United Kingdom": ["English"],
  "United States": ["English"],
  "West Germany": ["German"],
};

/**
 * Wikidata lists every language spoken in a film without saying which one
 * leads. English leads when an English-speaking country made the film,
 * otherwise the first language that belongs to a country of origin does.
 */
function leadingLanguage(languageLabels: string[], countries: string[]): string | null {
  const languages = languageLabels.map((label) => LANGUAGE_NAMES[label] ?? label);
  const local = new Set(countries.flatMap((country) => COUNTRY_LANGUAGES[country] ?? []));
  if (languages.includes("English") && local.has("English")) return "English";
  return languages.find((language) => local.has(language)) ?? languages[0] ?? null;
}

/**
 * Wikidata records most sequels as following a film, and some only as a later
 * entry in a series. Such a series counts when the film's title names it:
 * "Iron Man 2" is a later part of Iron Man, while "Brave" is only a later line
 * in the list of Pixar films.
 */
function isLaterPart({ isSequel, laterInSeries, title }: FilmFacts): boolean {
  return isSequel || laterInSeries.some((series) => title?.includes(series));
}

/** Applies every eligibility rule,returning the film or the first rule it fails. */
export function checkFilm(facts: FilmFacts): { film: GuestFilm } | { rejected: string } {
  const { id, sitelinks, title, countries, directors } = facts;
  if (id in EXCLUDED_FILMS) return { rejected: "excluded by hand" };
  if (facts.types.some((type) => NOT_A_FEATURE_FILM.test(type))) return { rejected: "not a feature film" };
  if (facts.genres.some((genre) => UNSUITABLE_GENRES.test(genre))) return { rejected: "unsuitable genre" };
  if (isLaterPart(facts) && !(id in STANDALONE_SEQUELS)) return { rejected: "sequel" };
  if (title === null) return { rejected: "no English title" };

  if (facts.years.length === 0) return { rejected: "no year" };
  const year = Math.min(...facts.years);
  if (year < MIN_YEAR) return { rejected: "before 1960" };

  if (facts.minutes.length === 0) return { rejected: "no duration" };
  const feature = facts.minutes.filter((minutes) => minutes >= MIN_MINUTES && minutes <= MAX_MINUTES);
  if (feature.length === 0) return { rejected: `duration outside ${MIN_MINUTES}-${MAX_MINUTES}` };
  // Several durations mean several cuts, and the longer ones are usually later extended editions.
  const minutes = Math.round(Math.min(...feature));

  const genres = normalizeGenres(facts.genres, facts.types);
  if (genres.length === 0) return { rejected: "no mapped genre" };
  if (countries.length === 0) return { rejected: "no country" };
  const language = leadingLanguage(facts.languages, countries);
  if (language === null) return { rejected: "no language" };
  if (directors.length === 0) return { rejected: "no director" };

  return { film: { id, title, year, minutes, genres, countries, language, directors, sitelinks } };
}

export interface FilmQuota {
  name: string;
  min: number;
  matches: (film: GuestFilm) => boolean;
}

function genreQuota(min: number, ...genres: GuestFilmGenre[]): FilmQuota {
  return { name: genres.join("/"), min, matches: (film) => genres.some((genre) => film.genres.includes(genre)) };
}

function decadeQuota(decade: number, min: number): FilmQuota {
  return { name: `${decade}s`, min, matches: (film) => film.year >= decade && film.year < decade + 10 };
}

/** Breadth the list must have, so that fame alone does not fill it with recent American blockbusters. */
export const FILM_QUOTAS: FilmQuota[] = [
  { name: "not in English", min: 50, matches: (film) => film.language !== "English" },
  { name: "105 minutes or less", min: 60, matches: (film) => film.minutes <= 105 },
  decadeQuota(1960, 15),
  decadeQuota(1970, 18),
  decadeQuota(1980, 25),
  decadeQuota(1990, 30),
  decadeQuota(2000, 30),
  decadeQuota(2010, 30),
  decadeQuota(2020, 15),
  genreQuota(50, "comedy"),
  genreQuota(40, "romance"),
  genreQuota(50, "thriller", "crime", "mystery"),
  genreQuota(40, "science fiction", "fantasy"),
  genreQuota(60, "drama"),
  genreQuota(30, "animation", "family"),
  genreQuota(50, "action", "adventure"),
  genreQuota(20, "horror"),
];

export interface FilmLimit {
  max: number;
  matches: (film: GuestFilm) => boolean;
}

/** Children's animation has a page in many small Wikipedias, so by sitelinks alone it would crowd the list. */
export const FILM_LIMITS: FilmLimit[] = [{ max: 35, matches: (film) => film.genres.includes("animation") }];

export function unmetQuotas(films: GuestFilm[], quotas: FilmQuota[]): string[] {
  return quotas
    .map(({ name, min, matches }) => ({ name, min, count: films.filter(matches).length }))
    .filter(({ min, count }) => count < min)
    .map(({ name, min, count }) => `${name}: ${count} of ${min}`);
}

export interface SelectionOptions {
  /** How many films are taken on fame alone before the quotas are looked at. */
  base: number;
  /** The list is filled to this size by fame once the quotas are met. */
  target: number;
  quotas: FilmQuota[];
  limits: FilmLimit[];
}

export function selectFilms(films: GuestFilm[], { base, target, quotas, limits }: SelectionOptions): GuestFilm[] {
  const byFame = [...films].sort((a, b) => b.sitelinks - a.sitelinks || compareIds(a.id, b.id));
  const selected = new Set<GuestFilm>();
  const countSelected = (matches: FilmQuota["matches"]) => [...selected].filter(matches).length;

  const take = (candidates: GuestFilm[], isDone: () => boolean) => {
    for (const film of candidates) {
      if (isDone()) break;
      if (limits.some(({ max, matches }) => matches(film) && countSelected(matches) >= max)) continue;
      selected.add(film);
    }
  };

  take(byFame, () => selected.size >= base);
  for (const { min, matches } of quotas) take(byFame.filter(matches), () => countSelected(matches) >= min);
  take(byFame, () => selected.size >= target);
  return [...selected].sort((a, b) => compareIds(a.id, b.id));
}

/** One film per line keeps the file compact and its diffs readable. */
export function serializeFilms(films: GuestFilm[]): string {
  const lines = [...films].sort((a, b) => compareIds(a.id, b.id)).map((film) => `  ${JSON.stringify(film)}`);
  return `[\n${lines.join(",\n")}\n]\n`;
}

export function countFilms(films: GuestFilm[], keysOf: (film: GuestFilm) => string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const key of films.flatMap(keysOf).sort()) counts[key] = (counts[key] ?? 0) + 1;
  return counts;
}

const FIRST_RETRY_MS = 5_000;

/** Doubles from five seconds, or waits as long as the server's Retry-After asks if that is longer. */
export function retryDelayMs(attempt: number, retryAfter: string | null): number {
  const requested = Number(retryAfter ?? 0) * 1000;
  return Math.max(FIRST_RETRY_MS * 2 ** attempt, Number.isFinite(requested) ? requested : 0);
}
