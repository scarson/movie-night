// ABOUTME: Tests for GET /api/titles/search — auth gating, literal title matching and ranking,
// ABOUTME: and the TMDB merge for searches the local catalog may not answer.

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { NextRequest } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { createFakeD1, loadMigration } from "@/test/fake-d1";
import { recordStatements } from "@/test/statement-recorder";
import { D1_IN_CHUNK_SIZE } from "@/lib/db";
import { createJWT } from "@/lib/auth";

vi.mock("@opennextjs/cloudflare", () => ({
  getCloudflareContext: vi.fn(),
}));

const JWT_SECRET = "test-jwt-secret";

function fakeEnv(db: D1Database): CloudflareEnv {
  return {
    DB: db,
    GOOGLE_CLIENT_ID: "test-client-id",
    GOOGLE_CLIENT_SECRET: "test-client-secret",
    JWT_SECRET,
    ANTHROPIC_API_KEY: "test-anthropic-key",
    TMDB_API_TOKEN: "test-tmdb-token",
  };
}

function seedUser(db: D1Database, id: string) {
  return db
    .prepare("INSERT INTO users (id, google_id, email, name, created_at) VALUES (?, ?, ?, 'Sam', ?)")
    .bind(id, `g-${id}`, `${id}@example.com`, "2026-01-01T00:00:00.000Z")
    .run();
}

function seedTitle(
  db: D1Database,
  tmdbId: number,
  title: string,
  popularity = 50,
  contentType: "movie" | "tv" = "movie"
) {
  return db
    .prepare(
      `INSERT INTO titles (tmdb_id, content_type, title, year, genres, synopsis, poster_path, popularity, created_at)
       VALUES (?, ?, ?, 2020, '["Drama"]', 'Synopsis.', '/p.jpg', ?, '2026-01-01T00:00:00.000Z')`
    )
    .bind(tmdbId, contentType, title, popularity)
    .run();
}

async function search(q: string | null, userId = "u1"): Promise<Response> {
  const jwt = await createJWT({ userId, email: `${userId}@example.com` }, JWT_SECRET);
  const url =
    q === null
      ? "https://example.com/api/titles/search"
      : `https://example.com/api/titles/search?q=${encodeURIComponent(q)}`;
  const { GET } = await import("./route");
  return GET(new NextRequest(url, { headers: { cookie: `mn-session=${jwt}` } }));
}

/** Calls the route with a raw query string (for the ids= / popular= modes). */
async function lookup(queryString: string, userId = "u1"): Promise<Response> {
  const jwt = await createJWT({ userId, email: `${userId}@example.com` }, JWT_SECRET);
  const { GET } = await import("./route");
  return GET(
    new NextRequest(`https://example.com/api/titles/search?${queryString}`, {
      headers: { cookie: `mn-session=${jwt}` },
    })
  );
}

function tmdbSearchResponse(entries: Array<{ id: number; title: string }>) {
  return {
    page: 1,
    results: entries.map((e) => ({
      id: e.id,
      title: e.title,
      overview: "",
      release_date: "2019-05-01",
      genre_ids: [18],
      poster_path: "/tmdb.jpg",
      vote_count: 10,
      vote_average: 7,
      popularity: 5,
    })),
    total_pages: 1,
    total_results: entries.length,
  };
}

/** A fetch stub answering every TMDB search with the given entries. */
function stubTmdbSearch(entries: Array<{ id: number; title: string }>) {
  const fetchStub = vi.fn(
    async (_input: RequestInfo | URL) =>
      new Response(JSON.stringify(tmdbSearchResponse(entries)), { status: 200 })
  );
  vi.stubGlobal("fetch", fetchStub);
  return fetchStub;
}

describe("GET /api/titles/search", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns 401 when unauthenticated", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);

    const { GET } = await import("./route");
    const response = await GET(new NextRequest("https://example.com/api/titles/search?q=alien"));
    expect(response.status).toBe(401);
  });

  it("returns empty results for a missing or sub-2-char query without querying anything", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(db, "u1");
    await seedTitle(db, 1, "Alien");
    const fetchStub = vi.fn();
    vi.stubGlobal("fetch", fetchStub);

    expect(await (await search(null)).json()).toEqual({ results: [] });
    expect(await (await search("a")).json()).toEqual({ results: [] });
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it("treats % and _ as characters to find, so a wildcard-only query cannot dump the catalog", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(db, "u1");
    await seedTitle(db, 1, "Alien");
    await seedTitle(db, 2, "Blade Runner");
    await seedTitle(db, 3, "100% Wolf");
    stubTmdbSearch([]);

    expect(await (await search("%%")).json()).toEqual({ results: [] });
    expect(await (await search("__")).json()).toEqual({ results: [] });
    const body = await (await search("100% w")).json<{ results: Array<{ tmdbId: number }> }>();
    expect(body.results.map((r) => r.tmdbId)).toEqual([3]);
  });

  it("finds a title longer than D1's 50-byte LIKE pattern limit", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(db, "u1");
    await seedTitle(db, 120, "The Lord of the Rings: The Fellowship of the Ring");
    await seedTitle(db, 129, "千と千尋の神隠しと長い長い題名の映画です");
    stubTmdbSearch([]);

    for (const [query, tmdbId] of [
      ["the lord of the rings: the fellowship of the ring", 120],
      ["千と千尋の神隠しと長い長い題名の映画です", 129],
    ] as const) {
      const response = await search(query);
      expect(response.status).toBe(200);
      const body = await response.json<{ results: Array<{ tmdbId: number }> }>();
      expect(body.results.map((r) => r.tmdbId)).toEqual([tmdbId]);
    }
  });

  it("ranks an exact title first, then prefixes, then popularity", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(db, "u1");
    for (let i = 1; i <= 10; i++) await seedTitle(db, i, `Brother Bear ${i}`, 100 + i);
    await seedTitle(db, 20, "Hercules", 60);
    await seedTitle(db, 21, "Hereditary", 70);
    await seedTitle(db, 22, "Her", 5);
    const fetchStub = stubTmdbSearch([]);

    const body = await (await search("her")).json<{ results: Array<{ tmdbId: number }> }>();

    expect(body.results.map((r) => r.tmdbId)).toEqual([22, 21, 20, 10, 9, 8, 7, 6, 5, 4]);
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it("matches the local catalog case-insensitively, ordered by popularity, capped at 10", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(db, "u1");
    for (let i = 1; i <= 12; i++) {
      await seedTitle(db, i, `ALIEN Part ${i}`, 100 - i);
    }
    stubTmdbSearch([]);

    const body = await (await search("alien")).json<{ results: Array<{ tmdbId: number }> }>();
    expect(body.results).toHaveLength(10);
    expect(body.results[0]).toEqual({ tmdbId: 1, title: "ALIEN Part 1", year: 2020, posterPath: "/p.jpg" });
  });

  it("asks TMDB when no local hit is the exact title, and puts TMDB's exact match first", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(db, "u1");
    // A full page of substring hits, so an appended match would be cut off.
    for (let i = 1; i <= 12; i++) await seedTitle(db, i, `Split ${i}`, 100 - i);
    const fetchStub = stubTmdbSearch([
      { id: 500, title: "It Follows" },
      { id: 346364, title: "It" },
    ]);

    const body = await (await search("it")).json<{ results: Array<{ tmdbId: number }> }>();

    expect(fetchStub).toHaveBeenCalledTimes(1);
    expect(body.results.map((r) => r.tmdbId)).toEqual([346364, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it("does not call TMDB when 3+ local hits include the exact title", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(db, "u1");
    await seedTitle(db, 1, "Alien");
    await seedTitle(db, 2, "Aliens");
    await seedTitle(db, 3, "Alien 3");
    const fetchStub = vi.fn();
    vi.stubGlobal("fetch", fetchStub);

    const body = await (await search("alien")).json<{ results: unknown[] }>();
    expect(body.results).toHaveLength(3);
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it("merges TMDB results (deduped, local first) when fewer than 3 local hits", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(db, "u1");
    await seedTitle(db, 1, "Alien", 90);
    const fetchStub = vi.fn(async (input: RequestInfo | URL) => {
      void input;
      return new Response(
        JSON.stringify(
          tmdbSearchResponse([
            { id: 1, title: "Alien" }, // duplicate of the local hit — must dedupe
            { id: 348, title: "Alien: Covenant" },
          ])
        ),
        { status: 200 }
      );
    });
    vi.stubGlobal("fetch", fetchStub);

    const body = await (await search("alien")).json<{ results: Array<{ tmdbId: number; title: string; posterPath: string }> }>();
    expect(fetchStub).toHaveBeenCalledTimes(1);
    expect(String(fetchStub.mock.calls[0][0])).toContain("/search/movie");
    expect(body.results.map((r) => r.tmdbId)).toEqual([1, 348]);
    expect(body.results[0].posterPath).toBe("/p.jpg"); // local wins the dedupe
    expect(body.results[1]).toEqual({ tmdbId: 348, title: "Alien: Covenant", year: 2019, posterPath: "/tmdb.jpg" });
  });

  it("falls back to local-only results when the TMDB call fails (error logged, not thrown)", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(db, "u1");
    await seedTitle(db, 1, "Alien");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("boom", { status: 500 })));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await search("alien");
    expect(response.status).toBe(200);
    const body = await response.json<{ results: Array<{ tmdbId: number }> }>();
    expect(body.results.map((r) => r.tmdbId)).toEqual([1]);

    // The outage is logged (captured here to keep test output pristine).
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(String(errorSpy.mock.calls[0][1])).toContain("500");
    errorSpy.mockRestore();
  });
  it.each([
    ["briefly when the catalog already has a list to show", 3, 1_000],
    ["for the full deadline when it does not", 2, 4_000],
  ])("waits on TMDB %s", async (_case, localHits, expected) => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(db, "u1");
    for (let i = 1; i <= localHits; i++) await seedTitle(db, i, `Alien ${i}`);
    stubTmdbSearch([{ id: 348, title: "Alien" }]);
    const deadline = vi.spyOn(AbortSignal, "timeout");

    await search("alien");

    expect(deadline.mock.calls).toEqual([[expected]]);
    deadline.mockRestore();
  });

  describe("per-user TMDB fallback rate limit", () => {
    function seedFallbacks(db: D1Database, key: string, count: number, at: string) {
      const rows = [];
      for (let i = 0; i < count; i++) {
        rows.push(
          db
            .prepare("INSERT INTO rate_limit_log (scope, key, at) VALUES ('title_search', ?, ?)")
            .bind(key, at)
            .run()
        );
      }
      return Promise.all(rows);
    }

    function countFallbacks(db: D1Database, key: string) {
      return db
        .prepare("SELECT COUNT(*) as count FROM rate_limit_log WHERE scope = 'title_search' AND key = ?")
        .bind(key)
        .first<{ count: number }>();
    }

    it("serves local results without calling TMDB once the caller has spent 120 fallbacks in 10 minutes", async () => {
      // Degrade rather than 429: the picker already renders a TMDB outage as
      // local-only results, and a typeahead that starts erroring mid-word is a
      // worse answer than a shorter list.
      const db = createFakeD1(loadMigration());
      vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
      await seedUser(db, "u1");
      await seedTitle(db, 1, "Alien");
      await seedFallbacks(db, "u1", 120, new Date(Date.now() - 60 * 1000).toISOString());
      const fetchStub = vi.fn();
      vi.stubGlobal("fetch", fetchStub);

      const response = await search("alien");

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        results: [{ tmdbId: 1, title: "Alien", year: 2020, posterPath: "/p.jpg" }],
      });
      expect(fetchStub).not.toHaveBeenCalled();
    });

    it("meters only searches that actually reach TMDB, not local-catalog hits", async () => {
      const db = createFakeD1(loadMigration());
      vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
      await seedUser(db, "u1");
      await seedTitle(db, 1, "Alien");
      await seedTitle(db, 2, "Aliens");
      await seedTitle(db, 3, "Alien 3");
      vi.stubGlobal("fetch", vi.fn());

      await search("alien");

      expect((await countFallbacks(db, "u1"))?.count).toBe(0);
    });

    it("records a hit for a search that does reach TMDB", async () => {
      const db = createFakeD1(loadMigration());
      vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
      await seedUser(db, "u1");
      await seedTitle(db, 1, "Alien");
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => new Response(JSON.stringify(tmdbSearchResponse([{ id: 99, title: "Alien Resurrection" }])), {
          status: 200,
          headers: { "content-type": "application/json" },
        }))
      );

      await search("alien");

      expect((await countFallbacks(db, "u1"))?.count).toBe(1);
    });

    it("does not count another user's fallbacks, or this user's from outside the window", async () => {
      const db = createFakeD1(loadMigration());
      vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
      await seedUser(db, "u1");
      await seedTitle(db, 1, "Alien");
      await seedFallbacks(db, "u2", 120, new Date(Date.now() - 60 * 1000).toISOString());
      await seedFallbacks(db, "u1", 120, new Date(Date.now() - 15 * 60 * 1000).toISOString());
      const fetchStub = vi.fn(async () => new Response(JSON.stringify(tmdbSearchResponse([])), {
        status: 200,
        headers: { "content-type": "application/json" },
      }));
      vi.stubGlobal("fetch", fetchStub);

      await search("alien");

      expect(fetchStub).toHaveBeenCalled();
    });
  });
});

describe("GET /api/titles/search?ids= (saved-id resolution)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns 401 when unauthenticated", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);

    const { GET } = await import("./route");
    const response = await GET(new NextRequest("https://example.com/api/titles/search?ids=1,2"));
    expect(response.status).toBe(401);
  });

  it("resolves ids in the order requested, skipping unknown ids, without calling TMDB", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(db, "u1");
    await seedTitle(db, 1, "Alien", 10);
    await seedTitle(db, 2, "Arrival", 90);
    const fetchStub = vi.fn();
    vi.stubGlobal("fetch", fetchStub);

    // Requested order is the user's saved order — NOT popularity order.
    const body = await (await lookup("ids=2,999,1")).json<{ results: Array<{ tmdbId: number }> }>();
    expect(body.results.map((r) => r.tmdbId)).toEqual([2, 1]);
    expect(body.results[0]).toEqual({ tmdbId: 2, title: "Arrival", year: 2020, posterPath: "/p.jpg" });
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it("ignores non-integer id entries and returns empty when none survive", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(db, "u1");
    await seedTitle(db, 1, "Alien");
    vi.stubGlobal("fetch", vi.fn());

    expect(await (await lookup("ids=abc,,1.5")).json()).toEqual({ results: [] });
    expect(await (await lookup("ids=")).json()).toEqual({ results: [] });
  });

  it("caps resolution at 100 ids", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(db, "u1");
    for (let i = 1; i <= 120; i++) await seedTitle(db, i, `Title ${i}`);
    vi.stubGlobal("fetch", vi.fn());

    const ids = Array.from({ length: 120 }, (_, i) => i + 1).join(",");
    const body = await (await lookup(`ids=${ids}`)).json<{ results: unknown[] }>();
    expect(body.results).toHaveLength(100);
  });

  it("resolves a full 100-id profile in the requested order", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(db, "u1");
    for (let i = 1; i <= 100; i++) await seedTitle(db, i, `Title ${i}`);
    vi.stubGlobal("fetch", vi.fn());

    // Reversed, so a result set that merely came back in row order would fail.
    const requested = Array.from({ length: 100 }, (_, i) => 100 - i);
    const body = await (
      await lookup(`ids=${requested.join(",")}`)
    ).json<{ results: Array<{ tmdbId: number }> }>();
    expect(body.results.map((r) => r.tmdbId)).toEqual(requested);
  });

  it("keeps every statement under D1's parameter ceiling, with headroom", async () => {
    // MAX_RESOLVED_IDS is 100 and D1 rejects only above 100, so an unchunked
    // resolution sits at the ceiling with zero headroom: one added fixed parameter,
    // or one raised profile cap, breaks it in production only. The fake cannot tell
    // "at the limit" from "one over", so the width itself is what gets asserted —
    // docs/pitfalls/implementation-pitfalls.md PLAT-1.
    const base = createFakeD1(loadMigration());
    const { db, statements } = recordStatements(base);
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(base, "u1");
    for (let i = 1; i <= 100; i++) await seedTitle(base, i, `Title ${i}`);
    vi.stubGlobal("fetch", vi.fn());

    const requested = Array.from({ length: 100 }, (_, i) => i + 1);
    const body = await (
      await lookup(`ids=${requested.join(",")}`)
    ).json<{ results: Array<{ tmdbId: number }> }>();

    expect(body.results).toHaveLength(100);
    const reads = statements.filter((s) => /SELECT[\s\S]*FROM titles/.test(s.sql));
    // Guards the assertion below against passing vacuously: an empty filter would
    // make Math.max return -Infinity, which clears any ceiling.
    expect(reads.length).toBeGreaterThan(0);
    expect(reads.length).toBeLessThanOrEqual(Math.ceil(100 / D1_IN_CHUNK_SIZE));
    expect(Math.max(...reads.map((s) => s.boundParams))).toBeLessThanOrEqual(D1_IN_CHUNK_SIZE);
  });

  it("preserves the caller's order across the chunk boundary", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(db, "u1");
    for (let i = 1; i <= 100; i++) await seedTitle(db, i, `Title ${i}`);
    vi.stubGlobal("fetch", vi.fn());

    // Interleaves ids from either side of the 90-item boundary, so a result set
    // ordered per chunk would surface as the first chunk's ids bunching in front.
    const requested: number[] = [];
    for (let i = 0; i < 50; i++) requested.push(i + 1, i + 51);
    const body = await (
      await lookup(`ids=${requested.join(",")}`)
    ).json<{ results: Array<{ tmdbId: number }> }>();
    expect(body.results.map((r) => r.tmdbId)).toEqual(requested);
  });

  it("takes precedence over q so a stray query can't change the resolved set", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(db, "u1");
    await seedTitle(db, 1, "Alien");
    await seedTitle(db, 2, "Arrival");
    vi.stubGlobal("fetch", vi.fn());

    const body = await (await lookup("ids=1&q=arrival")).json<{ results: Array<{ tmdbId: number }> }>();
    expect(body.results.map((r) => r.tmdbId)).toEqual([1]);
  });
});

describe("GET /api/titles/search?popular=1 (quick picks)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns the most popular catalog titles, capped at 12, without calling TMDB", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(db, "u1");
    for (let i = 1; i <= 15; i++) await seedTitle(db, i, `Title ${i}`, i);
    const fetchStub = vi.fn();
    vi.stubGlobal("fetch", fetchStub);

    const body = await (await lookup("popular=1")).json<{ results: Array<{ tmdbId: number }> }>();
    expect(body.results).toHaveLength(12);
    expect(body.results[0].tmdbId).toBe(15); // highest popularity first
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it("returns an empty list on an unseeded catalog rather than erroring", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(db, "u1");
    vi.stubGlobal("fetch", vi.fn());

    expect(await (await lookup("popular=1")).json()).toEqual({ results: [] });
  });
});

describe("GET /api/titles/search with TV rows in the catalog", () => {
  // titles is keyed by (tmdb_id, content_type), so one id can name a film and a
  // show. The pickers hand back bare tmdb ids that everything downstream reads
  // as films.
  async function seedCatalog() {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(db, "u1");
    await seedTitle(db, 1, "Fargo", 10);
    await seedTitle(db, 1, "Fargo: Show With The Film's Id", 98, "tv");
    await seedTitle(db, 2, "Fargo: Show", 99, "tv");
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each(["q=fargo", "ids=1,2", "popular=1"])("returns only the film for ?%s", async (queryString) => {
    await seedCatalog();
    stubTmdbSearch([]);

    const body = await (await lookup(queryString)).json<{ results: Array<{ title: string }> }>();

    expect(body.results.map((r) => r.title)).toEqual(["Fargo"]);
  });
});
