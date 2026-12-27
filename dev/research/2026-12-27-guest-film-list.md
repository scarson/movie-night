# The film list for evenings without sign-in

`src/config/guest-films.json` holds 220 well-known feature films for the guest evening picker. It was
built on 2026-12-27 from Wikidata alone.

| What | Where |
|---|---|
| Script that queries Wikidata and writes the list | `scripts/guest-films.mts` |
| Query text, eligibility rules, genre mapping, quotas, exclusion list | `scripts/guest-films-lib.ts` |
| Rule that derives tone, pace and familiarity | `src/lib/guest-film-axes.ts` |

## Regenerating

```bash
npx tsx scripts/guest-films.mts
npx vitest run scripts/guest-films-lib.test.ts
```

The script needs no key and makes seven requests, about a minute and a half in all. It writes nothing
if a quota cannot be met. Read the diff before committing it: a run can bring in films nobody has
looked at, both because Wikidata changes and because excluding one film promotes the next most famous.
The committed list took several rounds of this.

## Licence

Wikidata's licensing page says structured data in the main, Property, Lexeme and EntitySchema
namespaces is released under Creative Commons Zero (CC0), and that text in other namespaces is
CC BY-SA 4.0: <https://www.wikidata.org/wiki/Wikidata:Licensing>, read on 2026-12-27. Every field in the
list comes from structured data in the main namespace (item labels and statements), so CC0 covers it and
no attribution is required.

Nothing comes from TMDB, MovieLens, IMDb or Wikipedia text. Wikidata also stores TMDB and IMDb
identifiers; the query does not ask for them, and a test checks that.

## Source and query

Endpoint: `https://query.wikidata.org/sparql`, sent as POST with the User-Agent
`movie-night-film-list/1.0`. The script pauses two seconds between requests and, on a 429 or 5xx answer,
waits 5, 10 and then 20 seconds, or as long as `Retry-After` asks if that is longer.

First, the candidates. The types are film, feature film, animated film, animated feature film and anime
film. The sitelink count is how many Wikimedia pages exist for the film, and is the only fame signal.

```sparql
SELECT DISTINCT ?film ?sitelinks WHERE {
  VALUES ?type { wd:Q11424 wd:Q24869 wd:Q202866 wd:Q29168811 wd:Q20650540 }
  ?film wdt:P31 ?type ; wikibase:sitelinks ?sitelinks .
  FILTER(?sitelinks >= 40)
}
```

Then the facts, for 400 films at a time (the ids go in the first `VALUES`):

```sparql
SELECT ?film ?p ?v ?vLabel (LANG(?v) AS ?lang) WHERE {
  VALUES ?film { wd:Q595 wd:Q2345 }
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
}
```

P31 is type, P57 director, P136 genre, P155 follows, P364 original language, P495 country of origin,
P577 publication date, P2047 duration and P179 series. The `mul` label matters: about a third of these
films have no English label, only the one shared by all languages.

## Selection

Of 2,174 candidates, 1,436 were eligible. The rest were sequels (441), released before 1960 (181), in an
unsuitable genre (60), excluded by hand (32), outside 70 to 200 minutes (15), not a single feature film
(4), or without a language (3) or a duration (2). A film that fails several rules is counted under the
first.

- **Sequels** are films with a P155 "follows" statement, or with a predecessor in a series that the
  film's own title names. Five are let back in, each with its reason in the code, because they are
  widely watched alone.
- **Unsuitable genres** are erotic, pornographic, exploitation, propaganda, splatter and similar labels.
- **The exclusion list** names 32 films with a reason each: sexual violence or the sexualization of
  minors, atrocity or torture shown at length, and films whose Wikidata facts mislead the rules. These
  are judgment calls made from general knowledge of the films, not from Wikidata.
- **Order:** the 50 most famous eligible films, then the most famous films that fill each quota, then the
  most famous of the rest up to 220. At most 35 may be animated, because children's animation has a page
  in many small Wikipedias and would otherwise crowd the list.

## What is in it

A film counts once under each of its genres.

| Genre group | Films |
|---|---|
| Comedy | 78 |
| Romance | 41 |
| Thriller, crime or mystery | 72 |
| Science fiction or fantasy | 93 |
| Drama | 150 |
| Animation or family | 45 |
| Action or adventure | 104 |
| Horror | 20 |

| Decade | 1960s | 1970s | 1980s | 1990s | 2000s | 2010s | 2020s |
|---|---|---|---|---|---|---|---|
| Films | 16 | 21 | 27 | 40 | 57 | 44 | 15 |

| Language | Films |
|---|---|
| English | 170 |
| Japanese | 13 |
| Russian | 8 |
| German, Italian | 6 each |
| French | 5 |
| Hindi | 4 |
| Spanish | 3 |
| Cantonese, Korean, Mandarin, Portuguese, Swedish | 1 each |

63 films run 105 minutes or less.

The vocabulary has 18 genres: comedy, romance, drama, thriller, crime, mystery, science fiction, fantasy,
animation, family, action, adventure, horror, musical, war, western, history and documentary. No
documentary made the list. "Black comedy" alone does not count as comedy, so that a dark film is less
likely to answer a request for something light.

## Known weaknesses

- **Tone derived from genres is crude.** It averages the film's genres, so two very different dramas
  score the same, and a stray label moves a film: Wikidata's labels make *Apocalypse Now* partly a
  comedy. Do not present the number as a fact about a film.
- **Genres are uneven.** Some films carry eight genres and some one; *The Mitchells vs. The Machines* is
  listed as science fiction only.
- **Fame leans American.** Sitelinks favour US studio films, and children's animation most of all. The 50
  films not in English are exactly the quota, so fame alone would bring fewer. Outside Japan, the non-English films lean toward
  classics that critics admire.
- **No availability.** Nothing says where, or whether, a film can be streamed. The newest films may still
  be in cinemas.
- **No age ratings or content warnings.** The exclusion list is one review by eye, not a content check.
  Violent and adult films remain, such as *Scarface* and *The Exorcist*.
- **The language is a guess for multilingual films.** Wikidata lists every language spoken without ranking
  them. English wins when an English-speaking country made the film, otherwise the first language that
  belongs to a country of origin does. Two films it got wrong are on the exclusion list, but others may
  remain.
- **Durations can differ from the version people find.** Where Wikidata lists several cuts, the shortest
  between 70 and 200 minutes is used.
