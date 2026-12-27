// ABOUTME: Tests for the guest film list's pure helpers — query text, response parsing, eligibility,
// ABOUTME: quota selection and output — plus checks that the committed list meets its own quotas.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GUEST_FILM_GENRES, filmAxes, type GuestFilmGenre } from "../src/lib/guest-film-axes";
import {
  EXCLUDED_FILMS,
  FILM_QUOTAS,
  MAX_FILMS,
  MIN_FILMS,
  STANDALONE_SEQUELS,
  buildCandidateQuery,
  buildFactsQuery,
  checkFilm,
  chunk,
  countFilms,
  normalizeGenres,
  parseCandidates,
  parseFacts,
  retryDelayMs,
  selectFilms,
  serializeFilms,
  unmetQuotas,
  type FilmFacts,
  type GuestFilm,
  type SparqlResponse,
} from "./guest-films-lib";

const ENTITY = "http://www.wikidata.org/entity/";
const DIRECT = "http://www.wikidata.org/prop/direct/";
const LABEL = "http://www.w3.org/2000/01/rdf-schema#label";

function response(rows: Record<string, string>[]): SparqlResponse {
  return {
    results: {
      bindings: rows.map((row) =>
        Object.fromEntries(
          Object.entries(row).map(([key, value]) => [
            key,
            { type: value.startsWith("http") ? "uri" : "literal", value },
          ])
        )
      ),
    },
  };
}

const fact = (film: string, property: string, value: string, valueLabel = value) => ({
  film: ENTITY + film,
  p: DIRECT + property,
  v: value,
  vLabel: valueLabel,
  lang: "",
});

const FACTS: FilmFacts = {
  id: "Q100",
  sitelinks: 70,
  title: "A Film",
  types: ["film"],
  genres: ["comedy film"],
  countries: ["France"],
  languages: ["French"],
  directors: ["Someone"],
  years: [1999],
  minutes: [100],
  isSequel: false,
  laterInSeries: [],
};

const FILM: GuestFilm = {
  id: "Q100",
  title: "A Film",
  year: 1999,
  minutes: 100,
  genres: ["comedy"],
  countries: ["France"],
  language: "French",
  directors: ["Someone"],
  sitelinks: 70,
};

describe("queries", () => {
  it("asks for films above the fame threshold only", () => {
    expect(buildCandidateQuery(40)).toContain("FILTER(?sitelinks >= 40)");
  });

  it("names each requested film and never asks for another catalog's identifiers", () => {
    const query = buildFactsQuery(["Q1", "Q22"]);
    expect(query).toContain("wd:Q1 wd:Q22");
    // P4947 is the TMDB film id and P345 the IMDb id.
    expect(query).not.toMatch(/P4947|P345\b/);
  });

  it("refuses an id that is not a QID instead of splicing it into the query", () => {
    expect(() => buildFactsQuery(["Q1 } DROP"])).toThrow("Not a Wikidata item id: Q1 } DROP");
  });
});

describe("chunk", () => {
  it("splits into full batches and a remainder", () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunk([], 2)).toEqual([]);
  });
});

describe("parseCandidates", () => {
  it("reads ids and sitelink counts", () => {
    const parsed = parseCandidates(response([{ film: `${ENTITY}Q42`, sitelinks: "77" }]));
    expect(parsed).toEqual(new Map([["Q42", 77]]));
  });
});

describe("parseFacts", () => {
  const sitelinks = new Map([["Q42", 77]]);

  it("collects each property of a film", () => {
    const [facts] = parseFacts(
      [
        response([
          { film: `${ENTITY}Q42`, p: LABEL, v: "The Film", vLabel: "The Film", lang: "en" },
          fact("Q42", "P31", `${ENTITY}Q11424`, "film"),
          fact("Q42", "P136", `${ENTITY}Q157443`, "comedy film"),
          fact("Q42", "P495", `${ENTITY}Q142`, "France"),
          fact("Q42", "P364", `${ENTITY}Q150`, "French"),
          fact("Q42", "P57", `${ENTITY}Q5`, "Jane Doe"),
          fact("Q42", "P577", "2001-04-25T00:00:00Z"),
          fact("Q42", "P2047", "122"),
        ]),
      ],
      sitelinks
    );
    expect(facts).toEqual({
      id: "Q42",
      sitelinks: 77,
      title: "The Film",
      types: ["film"],
      genres: ["comedy film"],
      countries: ["France"],
      languages: ["French"],
      directors: ["Jane Doe"],
      years: [2001],
      minutes: [122],
      isSequel: false,
      laterInSeries: [],
    });
  });

  it("marks a film that follows another one", () => {
    const [facts] = parseFacts([response([fact("Q42", "P155", `${ENTITY}Q41`, "Part One")])], sitelinks);
    expect(facts.isSequel).toBe(true);
  });

  it("collects the series in which a film has a predecessor", () => {
    const row = { ...fact("Q42", "P179", `${ENTITY}Q77`, "Iron Man"), p: "http://www.wikidata.org/prop/P179" };
    expect(parseFacts([response([row])], sitelinks)[0].laterInSeries).toEqual(["Iron Man"]);
  });

  it("prefers the English title and falls back to the one shared by all languages", () => {
    const shared = { film: `${ENTITY}Q42`, p: LABEL, v: "Amélie", vLabel: "Amélie", lang: "mul" };
    const english = { ...shared, v: "Amelie", lang: "en" };
    expect(parseFacts([response([shared])], sitelinks)[0].title).toBe("Amélie");
    expect(parseFacts([response([shared, english])], sitelinks)[0].title).toBe("Amelie");
    expect(parseFacts([response([english, shared])], sitelinks)[0].title).toBe("Amelie");
  });

  it("orders linked items by QID, whatever order the rows arrive in", () => {
    const rows = [
      fact("Q42", "P57", `${ENTITY}Q900`, "Second"),
      fact("Q42", "P57", `${ENTITY}Q12`, "First"),
      fact("Q42", "P57", `${ENTITY}Q12`, "First"),
    ];
    expect(parseFacts([response(rows)], sitelinks)[0].directors).toEqual(["First", "Second"]);
    expect(parseFacts([response([...rows].reverse())], sitelinks)[0].directors).toEqual(["First", "Second"]);
  });

  it("drops values Wikidata marks as unknown and labels that are only a QID", () => {
    const [facts] = parseFacts(
      [
        response([
          fact("Q42", "P577", "http://www.wikidata.org/.well-known/genid/abc"),
          fact("Q42", "P57", `${ENTITY}Q12`, "Q12"),
        ]),
      ],
      sitelinks
    );
    expect(facts.years).toEqual([]);
    expect(facts.directors).toEqual([]);
  });
});

describe("normalizeGenres", () => {
  it.each<[string, GuestFilmGenre[]]>([
    ["romantic comedy film", ["comedy", "romance"]],
    ["science fiction horror film", ["science fiction", "horror"]],
    ["comedy drama", ["comedy", "drama"]],
    ["melodrama", ["drama"]],
    ["film noir", ["crime"]],
    ["slasher film", ["horror"]],
    ["superhero film", ["action"]],
    ["children's film", ["family"]],
    ["cinematic fairy tale", ["fantasy"]],
    ["Spaghetti Western", ["western"]],
    ["historical film", ["history"]],
    ["mockumentary", ["comedy"]],
  ])("maps %s", (label, expected) => {
    expect(normalizeGenres([label], [])).toEqual(expected);
  });

  it("drops labels outside the vocabulary", () => {
    expect(normalizeGenres(["film based on a novel", "black comedy film", "live-action/animated film"], [])).toEqual([]);
  });

  it("reads animation from the item's type, where Wikidata usually records it", () => {
    expect(normalizeGenres(["family film"], ["film", "animated film"])).toEqual(["animation", "family"]);
    expect(normalizeGenres(["fantasy film"], ["anime film"])).toEqual(["fantasy", "animation"]);
  });

  it("returns each genre once, in vocabulary order", () => {
    expect(normalizeGenres(["horror film", "crime film", "crime drama film"], [])).toEqual(["drama", "crime", "horror"]);
  });
});

describe("checkFilm", () => {
  it("turns complete facts into a film", () => {
    expect(checkFilm(FACTS)).toEqual({ film: FILM });
  });

  it.each<[string, Partial<FilmFacts>, string]>([
    ["no title", { title: null }, "no English title"],
    ["no year", { years: [] }, "no year"],
    ["a year before 1960", { years: [1959] }, "before 1960"],
    ["no duration", { minutes: [] }, "no duration"],
    ["a duration under 70 minutes", { minutes: [69] }, "duration outside 70-200"],
    ["a duration over 200 minutes", { minutes: [201] }, "duration outside 70-200"],
    ["no mapped genre", { genres: ["flashback film"] }, "no mapped genre"],
    ["no country", { countries: [] }, "no country"],
    ["no language", { languages: [] }, "no language"],
    ["no director", { directors: [] }, "no director"],
    ["a sequel", { isSequel: true }, "sequel"],
    ["a later film in the series its title names", { title: "A Film: Again", laterInSeries: ["A Film"] }, "sequel"],
    ["a TV film", { types: ["film", "television film"] }, "not a feature film"],
    ["a film series", { types: ["film", "film series"] }, "not a feature film"],
    ["an erotic film", { genres: ["drama film", "erotic drama film"] }, "unsuitable genre"],
    ["an exploitation film", { genres: ["action film", "exploitation film"] }, "unsuitable genre"],
    ["a propaganda film", { genres: ["war film", "propaganda film"] }, "unsuitable genre"],
  ])("rejects %s", (_name, change, reason) => {
    expect(checkFilm({ ...FACTS, ...change })).toEqual({ rejected: reason });
  });

  it("accepts the duration and year limits themselves", () => {
    expect(checkFilm({ ...FACTS, minutes: [70], years: [1960] })).toHaveProperty("film");
    expect(checkFilm({ ...FACTS, minutes: [200] })).toHaveProperty("film");
  });

  it("uses the earliest year and the shortest cut within the limits", () => {
    expect(checkFilm({ ...FACTS, years: [2003, 2001], minutes: [45, 131, 120] })).toEqual({
      film: { ...FILM, year: 2001, minutes: 120 },
    });
  });

  it("accepts a later entry in a studio's or a shared universe's list of films", () => {
    expect(checkFilm({ ...FACTS, laterInSeries: ["list of Pixar films", "James Bond"] })).toHaveProperty("film");
  });

  it("rejects the films on the exclusion list and accepts the listed standalone sequels", () => {
    expect(checkFilm({ ...FACTS, id: Object.keys(EXCLUDED_FILMS)[0] })).toEqual({ rejected: "excluded by hand" });
    expect(checkFilm({ ...FACTS, id: Object.keys(STANDALONE_SEQUELS)[0], isSequel: true })).toHaveProperty("film");
  });

  describe("language", () => {
    const language = (languages: string[], countries: string[]) => {
      const checked = checkFilm({ ...FACTS, languages, countries });
      return "film" in checked ? checked.film.language : checked.rejected;
    };

    it("prefers English for a film made in an English-speaking country", () => {
      expect(language(["German", "English"], ["Germany", "United States"])).toBe("English");
    });

    it("prefers the language of the country of origin over a secondary English", () => {
      expect(language(["German", "Italian", "English"], ["Italy"])).toBe("Italian");
    });

    it("falls back to the first language when no country matches", () => {
      expect(language(["Persian", "English"], ["France"])).toBe("Persian");
    });

    it("merges regional names of one language", () => {
      expect(language(["American English"], ["United States"])).toBe("English");
      expect(language(["Standard Chinese"], ["Taiwan"])).toBe("Mandarin");
    });
  });
});

describe("selectFilms", () => {
  const films = [90, 80, 70, 60, 50].map((sitelinks, index) => ({ ...FILM, id: `Q${index + 1}`, sitelinks }));
  films[4] = { ...films[4], genres: ["horror"] };
  const horror = { name: "horror", min: 1, matches: (film: GuestFilm) => film.genres.includes("horror") };

  it("takes the most famous first, then tops up each quota below the fame line", () => {
    expect(selectFilms(films, { base: 2, target: 2, quotas: [horror], limits: [] }).map((f) => f.id)).toEqual(["Q1", "Q2", "Q5"]);
  });

  it("fills up to the target by fame once the quotas are met", () => {
    expect(selectFilms(films, { base: 1, target: 4, quotas: [horror], limits: [] }).map((f) => f.id)).toEqual([
      "Q1",
      "Q2",
      "Q3",
      "Q5",
    ]);
  });

  it("gives the same answer for the same films in another order, with ties broken by id", () => {
    const tied = films.map((film) => ({ ...film, sitelinks: 50 }));
    const options = { base: 3, target: 3, quotas: [], limits: [] };
    expect(selectFilms([...tied].reverse(), options)).toEqual(selectFilms(tied, options));
    expect(selectFilms(tied, options).map((f) => f.id)).toEqual(["Q1", "Q2", "Q3"]);
  });

  it("stops taking films of a kind once its limit is reached, however famous they are", () => {
    const limits = [{ max: 1, matches: (film: GuestFilm) => film.genres.includes("comedy") }];
    expect(selectFilms(films, { base: 3, target: 5, quotas: [horror], limits }).map((f) => f.id)).toEqual(["Q1", "Q5"]);
  });

  it("reports a quota the candidates cannot fill", () => {
    expect(unmetQuotas(films, [{ ...horror, min: 3 }])).toEqual(["horror: 1 of 3"]);
    expect(unmetQuotas(films, [horror])).toEqual([]);
  });
});

describe("retryDelayMs", () => {
  it("waits longer after each failure", () => {
    expect([0, 1, 2].map((attempt) => retryDelayMs(attempt, null))).toEqual([5000, 10000, 20000]);
  });

  it("honors a longer Retry-After in seconds and ignores one it cannot read", () => {
    expect(retryDelayMs(0, "60")).toBe(60000);
    expect(retryDelayMs(1, "1")).toBe(10000);
    expect(retryDelayMs(0, "Wed, 21 Oct 2026 07:28:00 GMT")).toBe(5000);
  });
});

describe("serializeFilms", () => {
  it("writes one film per line, sorted by numeric id", () => {
    const text = serializeFilms([{ ...FILM, id: "Q100" }, { ...FILM, id: "Q20" }]);
    expect(text.split("\n")).toHaveLength(5);
    expect((JSON.parse(text) as GuestFilm[]).map((film) => film.id)).toEqual(["Q20", "Q100"]);
  });
});

describe("countFilms", () => {
  it("counts by the given key, with a film counted once under each of its genres", () => {
    const films: GuestFilm[] = [FILM, { ...FILM, genres: ["comedy", "drama"] }];
    expect(countFilms(films, (film) => film.genres)).toEqual({ comedy: 2, drama: 1 });
  });
});

describe("src/config/guest-films.json", () => {
  const text = readFileSync(new URL("../src/config/guest-films.json", import.meta.url), "utf-8").replace(/\r\n/g, "\n");
  const films = JSON.parse(text) as GuestFilm[];

  it("holds an allowed number of films and meets every quota", () => {
    expect(films.length).toBeGreaterThanOrEqual(MIN_FILMS);
    expect(films.length).toBeLessThanOrEqual(MAX_FILMS);
    expect(unmetQuotas(films, FILM_QUOTAS)).toEqual([]);
  });

  it("is exactly what the script would write for these films", () => {
    expect(serializeFilms(films)).toBe(text);
  });

  it("has no duplicate id or title-and-year, no label that is a QID and no excluded film", () => {
    expect(new Set(films.map((film) => film.id)).size).toBe(films.length);
    expect(new Set(films.map((film) => `${film.title} ${film.year}`)).size).toBe(films.length);
    for (const film of films) {
      expect(film.id).toMatch(/^Q\d+$/);
      expect(EXCLUDED_FILMS).not.toHaveProperty(film.id);
      for (const label of [film.title, film.language, ...film.countries, ...film.directors]) {
        expect(label.trim(), film.id).not.toBe("");
        expect(label, film.id).not.toMatch(/^Q\d+$/);
      }
    }
  });

  it("holds only the documented fields, in range", () => {
    for (const film of films) {
      expect(Object.keys(film)).toEqual(Object.keys(FILM));
      expect(film.minutes).toBeGreaterThanOrEqual(70);
      expect(film.minutes).toBeLessThanOrEqual(200);
      expect(film.year).toBeGreaterThanOrEqual(1960);
      expect(film.genres.length).toBeGreaterThan(0);
      expect(film.genres.every((genre) => GUEST_FILM_GENRES.includes(genre))).toBe(true);
    }
  });

  it("offers films on both sides of each axis and in every familiarity bucket", () => {
    const axes = films.map(filmAxes);
    for (const axis of ["tone", "pace"] as const) {
      expect(axes.filter((film) => film[axis] <= -0.5).length, axis).toBeGreaterThanOrEqual(40);
      expect(axes.filter((film) => film[axis] >= 0.5).length, axis).toBeGreaterThanOrEqual(40);
    }
    for (const bucket of [0, 1, 2]) {
      expect(axes.filter((film) => film.familiarity === bucket).length).toBeGreaterThanOrEqual(25);
    }
  });
});
