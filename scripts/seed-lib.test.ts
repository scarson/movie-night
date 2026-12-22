// ABOUTME: Tests for the seed script's pure helpers — SQL statement construction
// ABOUTME: (escaping, NULL handling, JSON serialization) and .dev.vars parsing.
import { describe, expect, it, vi } from "vitest";
import { runWeeklyRefresh } from "../src/lib/cron-handler";
import { createFakeD1, loadMigration } from "../src/test/fake-d1";
import {
  parseDevVars,
  parseSeedArgs,
  titleToInsertStatement,
  wranglerSeedArgs,
  type SeedTitle,
} from "./seed-lib";

const BASE_TITLE: SeedTitle = {
  tmdbId: 27205,
  title: "Inception",
  year: 2010,
  genres: ["Action", "Science Fiction"],
  synopsis: "A thief who steals corporate secrets.",
  posterPath: "/9gk7adHYeDvHkCSEqAvQNLV5Uge.jpg",
  voteCount: 36421,
  voteAverage: 8.369,
  popularity: 83.952,
  topCast: ["Leonardo DiCaprio", "Joseph Gordon-Levitt"],
  keywords: ["dream", "subconscious"],
  streaming: { link: "https://example.com/watch", flatrate: ["Max"] },
};

describe("parseSeedArgs", () => {
  it("defaults to 50 pages and no target, which writes the SQL without applying it", () => {
    expect(parseSeedArgs([])).toEqual({ pages: 50, target: null });
  });

  it("reads the target and the page count in either order", () => {
    expect(parseSeedArgs(["--remote", "--pages", "25"])).toEqual({ pages: 25, target: "remote" });
    expect(parseSeedArgs(["--pages", "3", "--local"])).toEqual({ pages: 3, target: "local" });
  });

  it("falls back to the default page count for a missing, zero or non-numeric value", () => {
    expect(parseSeedArgs(["--pages"]).pages).toBe(50);
    expect(parseSeedArgs(["--pages", "0"]).pages).toBe(50);
    expect(parseSeedArgs(["--pages", "many"]).pages).toBe(50);
  });

  it("refuses both targets at once, as npm run seed:local -- --remote would pass", () => {
    expect(() => parseSeedArgs(["--local", "--remote"])).toThrow("--local and --remote are mutually exclusive");
  });
});

describe("wranglerSeedArgs", () => {
  it("names the remote database explicitly, because wrangler runs an unflagged execute locally", () => {
    expect(wranglerSeedArgs("remote")).toEqual([
      "wrangler",
      "d1",
      "execute",
      "movie-night-db",
      "--remote",
      "--file=scripts/seed.sql",
    ]);
  });

  it("names the local database for a local seed", () => {
    expect(wranglerSeedArgs("local")).toEqual([
      "wrangler",
      "d1",
      "execute",
      "movie-night-db",
      "--local",
      "--file=scripts/seed.sql",
    ]);
  });
});

describe("titleToInsertStatement", () => {
  it("builds an exact upsert statement for a fully-populated title", () => {
    const sql = titleToInsertStatement(BASE_TITLE, "2026-07-18T00:00:00.000Z");

    expect(sql).toBe(
      "INSERT INTO titles (tmdb_id, content_type, title, year, genres, synopsis, poster_path, vote_count, vote_average, popularity, top_cast, keywords, streaming, seasons, last_refreshed_at, last_refresh_attempt_at, created_at, updated_at) VALUES " +
        "(27205, 'movie', 'Inception', 2010, '[\"Action\",\"Science Fiction\"]', 'A thief who steals corporate secrets.', '/9gk7adHYeDvHkCSEqAvQNLV5Uge.jpg', 36421, 8.369, 83.952, " +
        "'[\"Leonardo DiCaprio\",\"Joseph Gordon-Levitt\"]', '[\"dream\",\"subconscious\"]', '{\"link\":\"https://example.com/watch\",\"flatrate\":[\"Max\"]}', NULL, " +
        "'2026-07-18T00:00:00.000Z', '2026-07-18T00:00:00.000Z', '2026-07-18T00:00:00.000Z', '2026-07-18T00:00:00.000Z') " +
        "ON CONFLICT(tmdb_id, content_type) DO UPDATE SET title = excluded.title, year = excluded.year, genres = excluded.genres, synopsis = excluded.synopsis, poster_path = excluded.poster_path, " +
        "vote_count = excluded.vote_count, vote_average = excluded.vote_average, popularity = excluded.popularity, updated_at = excluded.updated_at, " +
        "top_cast = excluded.top_cast, keywords = excluded.keywords, streaming = excluded.streaming, last_refreshed_at = excluded.last_refreshed_at, last_refresh_attempt_at = excluded.last_refresh_attempt_at;"
    );
  });

  it("escapes a single quote in the title by doubling it", () => {
    const sql = titleToInsertStatement({ ...BASE_TITLE, title: "Ocean's Eleven" }, "2026-07-18T00:00:00.000Z");

    expect(sql).toContain("'Ocean''s Eleven'");
    expect(sql).not.toMatch(/[^']'Ocean's Eleven'/);
  });

  it("escapes a single quote in the synopsis", () => {
    const sql = titleToInsertStatement(
      { ...BASE_TITLE, synopsis: "It's a heist movie about dreams." },
      "2026-07-18T00:00:00.000Z"
    );

    expect(sql).toContain("'It''s a heist movie about dreams.'");
  });

  it("escapes a single quote inside a JSON-serialized array value", () => {
    const sql = titleToInsertStatement({ ...BASE_TITLE, topCast: ["Ke Huy Quan's Cameo"] }, "2026-07-18T00:00:00.000Z");

    expect(sql).toContain('\'["Ke Huy Quan\'\'s Cameo"]\'');
  });

  it("emits a bare NULL literal (not a quoted string) for a null year", () => {
    const sql = titleToInsertStatement({ ...BASE_TITLE, year: null }, "2026-07-18T00:00:00.000Z");

    expect(sql).toContain("'Inception', NULL, '[\"Action\",\"Science Fiction\"]'");
  });

  it("emits a bare NULL literal for a null poster_path", () => {
    const sql = titleToInsertStatement({ ...BASE_TITLE, posterPath: null }, "2026-07-18T00:00:00.000Z");

    expect(sql).toContain("'A thief who steals corporate secrets.', NULL, 36421");
  });

  it("always emits a bare NULL for seasons (movies only)", () => {
    const sql = titleToInsertStatement(BASE_TITLE, "2026-07-18T00:00:00.000Z");

    expect(sql).toContain(
      ", NULL, '2026-07-18T00:00:00.000Z', '2026-07-18T00:00:00.000Z', '2026-07-18T00:00:00.000Z', '2026-07-18T00:00:00.000Z') ON CONFLICT"
    );
  });

  it("serializes empty arrays and an empty streaming object as valid JSON, not NULL", () => {
    const sql = titleToInsertStatement(
      { ...BASE_TITLE, genres: [], topCast: [], keywords: [], streaming: {} },
      "2026-07-18T00:00:00.000Z"
    );

    expect(sql).toContain("'[]'");
    expect(sql).toContain("'{}'");
    expect(sql).not.toContain("NULL, NULL");
  });

  it("coerces a non-numeric popularity value to 0 instead of interpolating it raw (SQL injection defense)", () => {
    const hostile = { ...BASE_TITLE, popularity: "1); DROP TABLE titles;--" as unknown as number };

    const sql = titleToInsertStatement(hostile, "2026-07-18T00:00:00.000Z");

    expect(sql).not.toContain("DROP TABLE");
    expect(sql).toContain("36421, 8.369, 0, '[\"Leonardo DiCaprio\",\"Joseph Gordon-Levitt\"]'");
  });
});

describe("titleToInsertStatement numeric coercion", () => {
  it("coerces NaN-producing vote_count to 0", () => {
    const hostile = { ...BASE_TITLE, voteCount: Number.NaN };
    const sql = titleToInsertStatement(hostile, "2026-07-18T00:00:00.000Z");

    expect(sql).toContain(", 'A thief who steals corporate secrets.', '/9gk7adHYeDvHkCSEqAvQNLV5Uge.jpg', 0, 8.369, 83.952,");
  });

  it("truncates a non-integer tmdbId to an integer via Math.trunc", () => {
    const sql = titleToInsertStatement({ ...BASE_TITLE, tmdbId: 27205.9 }, "2026-07-18T00:00:00.000Z");

    expect(sql).toContain("(27205, 'movie'");
  });
});

describe("titleToInsertStatement — real SQLite round-trip (data-integrity check)", () => {
  // These execute the generated SQL against the same node:sqlite engine the
  // fake D1 (and, per the Phase 1 group review, real D1 itself) run on —
  // proving the statement is genuinely valid SQL and the escaped values
  // decode back to the exact original strings, not just "looks escaped."
  async function execAndRead(sql: string) {
    const db = createFakeD1(loadMigration());
    await db.exec(sql);
    return db.prepare("SELECT * FROM titles WHERE tmdb_id = ?").bind(BASE_TITLE.tmdbId).first<Record<string, unknown>>();
  }

  it("round-trips a title containing single quotes, a backslash, and a newline exactly", async () => {
    const hostileTitle = "Ocean's \"Eleven\": A Heist\\Tale\nPart Two";
    const sql = titleToInsertStatement({ ...BASE_TITLE, title: hostileTitle }, "2026-07-18T00:00:00.000Z");

    const row = await execAndRead(sql);

    expect(row).not.toBeNull();
    expect(row!.title).toBe(hostileTitle);
  });

  it("round-trips unicode and emoji characters in the title and synopsis exactly", async () => {
    const unicodeTitle = "七人の侍 🎬✨";
    const unicodeSynopsis = "Un film sur des samouraïs — 侍 — protecting a village. 🗡️";
    const sql = titleToInsertStatement(
      { ...BASE_TITLE, title: unicodeTitle, synopsis: unicodeSynopsis },
      "2026-07-18T00:00:00.000Z"
    );

    const row = await execAndRead(sql);

    expect(row!.title).toBe(unicodeTitle);
    expect(row!.synopsis).toBe(unicodeSynopsis);
  });

  it("round-trips a genres/streaming payload attempting a SQL-statement-close injection as literal JSON text, not executable SQL", async () => {
    const hostileGenre = "Action'); DROP TABLE titles; --";
    const sql = titleToInsertStatement({ ...BASE_TITLE, genres: [hostileGenre] }, "2026-07-18T00:00:00.000Z");

    const db = createFakeD1(loadMigration());
    await db.exec(sql);
    // If the injection had escaped the string literal, this table would no longer exist.
    const stillExists = await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='titles'").first();
    expect(stillExists).not.toBeNull();

    const row = await db.prepare("SELECT genres FROM titles WHERE tmdb_id = ?").bind(BASE_TITLE.tmdbId).first<{
      genres: string;
    }>();
    expect(JSON.parse(row!.genres)).toEqual([hostileGenre]);
  });

  it("round-trips an empty string title/synopsis (not confused with NULL)", async () => {
    const sql = titleToInsertStatement({ ...BASE_TITLE, synopsis: "" }, "2026-07-18T00:00:00.000Z");

    const row = await execAndRead(sql);

    expect(row!.synopsis).toBe("");
  });
});

describe("titleToInsertStatement — refresh bookkeeping", () => {
  const NOW = new Date().toISOString();

  function fakeEnv(db: D1Database): CloudflareEnv {
    return {
      DB: db,
      GOOGLE_CLIENT_ID: "test-client-id",
      GOOGLE_CLIENT_SECRET: "test-client-secret",
      JWT_SECRET: "test-jwt-secret",
      ANTHROPIC_API_KEY: "test-anthropic-key",
      TMDB_API_TOKEN: "test-tmdb-token",
    };
  }

  it("stamps last_refresh_attempt_at with the seed timestamp, matching last_refreshed_at", async () => {
    const db = createFakeD1(loadMigration());

    await db.exec(titleToInsertStatement(BASE_TITLE, NOW));

    const row = await db
      .prepare("SELECT last_refreshed_at, last_refresh_attempt_at FROM titles WHERE tmdb_id = ?")
      .bind(BASE_TITLE.tmdbId)
      .first<{ last_refreshed_at: string; last_refresh_attempt_at: string }>();
    expect(row!.last_refresh_attempt_at).toBe(NOW);
    expect(row!.last_refresh_attempt_at).toBe(row!.last_refreshed_at);
  });

  it("re-seeding a title the cron has already stamped rewrites the attempt stamp rather than clearing it", async () => {
    const db = createFakeD1(loadMigration());
    await db
      .prepare(
        `INSERT INTO titles (tmdb_id, content_type, title, popularity, last_refreshed_at, last_refresh_attempt_at, created_at)
         VALUES (?, 'movie', 'Inception', 83.952, ?, ?, ?)`
      )
      .bind(BASE_TITLE.tmdbId, "2020-01-01T00:00:00.000Z", "2020-06-01T00:00:00.000Z", "2020-01-01T00:00:00.000Z")
      .run();

    await db.exec(titleToInsertStatement(BASE_TITLE, NOW));

    const row = await db
      .prepare("SELECT last_refresh_attempt_at FROM titles WHERE tmdb_id = ?")
      .bind(BASE_TITLE.tmdbId)
      .first<{ last_refresh_attempt_at: string | null }>();
    expect(row!.last_refresh_attempt_at).toBe(NOW);
  });

  it("leaves a freshly seeded title out of the weekly refresh's candidate set", async () => {
    const db = createFakeD1(loadMigration());
    await db.exec(titleToInsertStatement(BASE_TITLE, NOW));

    const fetchStub = vi.fn();
    const lines: string[] = [];
    await runWeeklyRefresh(fakeEnv(db), fetchStub as unknown as typeof fetch, (line) => lines.push(line));

    expect(fetchStub).not.toHaveBeenCalled();
    expect(JSON.parse(lines[0])).toMatchObject({ refreshed: 0, fetch_errors: 0, write_errors: 0 });
  });
});

describe("titleToInsertStatement — re-seeding and failed enrichment", () => {
  const FIRST_SEED = "2026-07-18T00:00:00.000Z";
  const RESEED = "2026-08-20T00:00:00.000Z";
  const { topCast: _topCast, keywords: _keywords, streaming: _streaming, ...UNENRICHED } = BASE_TITLE;

  async function rowAfter(...statements: string[]) {
    const db = createFakeD1(loadMigration());
    for (const statement of statements) await db.exec(statement);
    const { results } = await db.prepare("SELECT * FROM titles").all<Record<string, unknown>>();
    expect(results).toHaveLength(1);
    return results[0];
  }

  it("records no refresh for a title whose enrichment failed, so the weekly refresh takes it first", async () => {
    const row = await rowAfter(titleToInsertStatement(UNENRICHED, FIRST_SEED));

    expect(row).toMatchObject({
      title: "Inception",
      top_cast: "[]",
      keywords: "[]",
      streaming: "{}",
      last_refreshed_at: null,
      last_refresh_attempt_at: null,
      created_at: FIRST_SEED,
    });
  });

  it("keeps an existing row's enrichment and stamps when the re-seed could not enrich it", async () => {
    const row = await rowAfter(
      titleToInsertStatement(BASE_TITLE, FIRST_SEED),
      titleToInsertStatement({ ...UNENRICHED, popularity: 12.5 }, RESEED)
    );

    expect(row).toMatchObject({
      popularity: 12.5,
      top_cast: JSON.stringify(BASE_TITLE.topCast),
      keywords: JSON.stringify(BASE_TITLE.keywords),
      streaming: JSON.stringify(BASE_TITLE.streaming),
      last_refreshed_at: FIRST_SEED,
      last_refresh_attempt_at: FIRST_SEED,
      updated_at: RESEED,
    });
  });

  it("replaces every enriched field on a successful re-seed, keeping created_at", async () => {
    const row = await rowAfter(
      titleToInsertStatement(BASE_TITLE, FIRST_SEED),
      titleToInsertStatement(
        { ...BASE_TITLE, title: "Inception (Restored)", topCast: ["Elliot Page"], keywords: [], streaming: {} },
        RESEED
      )
    );

    expect(row).toMatchObject({
      title: "Inception (Restored)",
      top_cast: '["Elliot Page"]',
      keywords: "[]",
      streaming: "{}",
      last_refreshed_at: RESEED,
      last_refresh_attempt_at: RESEED,
      created_at: FIRST_SEED,
      updated_at: RESEED,
    });
  });
});

describe("parseDevVars", () => {
  it("parses simple KEY=VALUE lines", () => {
    const vars = parseDevVars("TMDB_API_TOKEN=abc123\nJWT_SECRET=xyz789\n");

    expect(vars).toEqual({ TMDB_API_TOKEN: "abc123", JWT_SECRET: "xyz789" });
  });

  it("ignores blank lines and #-comments", () => {
    const vars = parseDevVars("# comment\n\nTMDB_API_TOKEN=abc123\n  # another comment\n");

    expect(vars).toEqual({ TMDB_API_TOKEN: "abc123" });
  });

  it("strips matching surrounding double or single quotes from values", () => {
    const vars = parseDevVars('TOKEN_A="quoted-value"\nTOKEN_B=\'single-quoted\'\n');

    expect(vars).toEqual({ TOKEN_A: "quoted-value", TOKEN_B: "single-quoted" });
  });

  it("ignores lines with no '=' instead of throwing", () => {
    const vars = parseDevVars("not-a-valid-line\nTMDB_API_TOKEN=abc123\n");

    expect(vars).toEqual({ TMDB_API_TOKEN: "abc123" });
  });

  it("splits only on the first '=' so values containing '=' survive intact", () => {
    const vars = parseDevVars("JWT_SECRET=abc=def=ghi\n");

    expect(vars).toEqual({ JWT_SECRET: "abc=def=ghi" });
  });

  it("returns an empty object for empty content", () => {
    expect(parseDevVars("")).toEqual({});
  });
});
