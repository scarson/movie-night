// ABOUTME: Builds src/config/guest-films.json, the film list for evenings without sign-in, from
// ABOUTME: Wikidata's public query service. Uses only Wikidata facts, which are CC0.
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  FILM_LIMITS,
  FILM_QUOTAS,
  MAX_FILMS,
  MIN_FILMS,
  buildCandidateQuery,
  buildFactsQuery,
  checkFilm,
  chunk,
  countFilms,
  parseCandidates,
  parseFacts,
  retryDelayMs,
  selectFilms,
  serializeFilms,
  unmetQuotas,
  type GuestFilm,
  type SparqlResponse,
} from "./guest-films-lib";

const ENDPOINT = "https://query.wikidata.org/sparql";
const USER_AGENT = "movie-night-film-list/1.0";
const OUTPUT = "src/config/guest-films.json";

const MIN_SITELINKS = 40;
const FILMS_PER_REQUEST = 400;
const PAUSE_BETWEEN_REQUESTS_MS = 2_000;
const MAX_ATTEMPTS = 4;
const REQUEST_TIMEOUT_MS = 90_000;

const MOST_FAMOUS_FILMS = 50;
const TARGET_FILMS = 220;

function sleep(ms: number): Promise<void> {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
}

async function runQuery(query: string): Promise<SparqlResponse> {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "User-Agent": USER_AGENT, Accept: "application/sparql-results+json" },
      body: new URLSearchParams({ query }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (response.ok) return (await response.json()) as SparqlResponse;

    const retryable = response.status === 429 || response.status >= 500;
    if (!retryable || attempt + 1 >= MAX_ATTEMPTS) {
      throw new Error(`Wikidata answered ${response.status} ${response.statusText}`);
    }
    const delay = retryDelayMs(attempt, response.headers.get("Retry-After"));
    console.warn(`Wikidata answered ${response.status}; trying again in ${delay / 1000}s...`);
    await sleep(delay);
  }
}

function printCounts(films: GuestFilm[]): void {
  console.log("Genres:", countFilms(films, (film) => film.genres));
  console.log("Decades:", countFilms(films, (film) => [`${Math.floor(film.year / 10) * 10}s`]));
  console.log("Languages:", countFilms(films, (film) => [film.language]));
  for (const { name, min, matches } of FILM_QUOTAS) {
    console.log(`  ${name}: ${films.filter(matches).length} (at least ${min})`);
  }
}

async function main(): Promise<void> {
  const sitelinks = parseCandidates(await runQuery(buildCandidateQuery(MIN_SITELINKS)));
  console.log(`Found ${sitelinks.size} films with at least ${MIN_SITELINKS} sitelinks. Reading their facts...`);

  const responses: SparqlResponse[] = [];
  for (const ids of chunk([...sitelinks.keys()], FILMS_PER_REQUEST)) {
    await sleep(PAUSE_BETWEEN_REQUESTS_MS);
    responses.push(await runQuery(buildFactsQuery(ids)));
  }

  const eligible: GuestFilm[] = [];
  const rejections: Record<string, number> = {};
  for (const facts of parseFacts(responses, sitelinks)) {
    const checked = checkFilm(facts);
    if ("film" in checked) eligible.push(checked.film);
    else rejections[checked.rejected] = (rejections[checked.rejected] ?? 0) + 1;
  }
  console.log(`${eligible.length} films are eligible. Rejected:`, rejections);

  const films = selectFilms(eligible, {
    base: MOST_FAMOUS_FILMS,
    target: TARGET_FILMS,
    quotas: FILM_QUOTAS,
    limits: FILM_LIMITS,
  });
  printCounts(films);

  const problems = unmetQuotas(films, FILM_QUOTAS);
  if (films.length < MIN_FILMS || films.length > MAX_FILMS) {
    problems.push(`${films.length} films, outside ${MIN_FILMS}-${MAX_FILMS}`);
  }
  if (problems.length > 0) throw new Error(`List not written. ${problems.join("; ")}`);

  writeFileSync(resolve(process.cwd(), OUTPUT), serializeFilms(films), "utf-8");
  console.log(`Wrote ${films.length} films to ${OUTPUT}`);
}

main().catch((err) => {
  console.error("Film list script failed:", err);
  process.exit(1);
});
