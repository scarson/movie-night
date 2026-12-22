// ABOUTME: Tests for GET/PUT /api/user/profile — empty defaults, validation limits,
// ABOUTME: and TMDB enrichment of unknown tmdb ids (with the enrichment-ceiling 400 contract).

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { NextRequest } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { createFakeD1, loadMigration } from "@/test/fake-d1";
import { recordStatements } from "@/test/statement-recorder";
import { D1_IN_CHUNK_SIZE } from "@/lib/db";
import { createJWT, sha256 } from "@/lib/auth";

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

function seedUser(db: D1Database, id: string, name: string) {
  return db
    .prepare("INSERT INTO users (id, google_id, email, name, created_at) VALUES (?, ?, ?, ?, ?)")
    .bind(id, `g-${id}`, `${id}@example.com`, name, "2026-01-01T00:00:00.000Z")
    .run();
}

function seedTitle(db: D1Database, tmdbId: number, title: string) {
  return db
    .prepare(
      `INSERT INTO titles (tmdb_id, content_type, title, year, genres, synopsis, popularity, created_at)
       VALUES (?, 'movie', ?, 2020, '["Drama"]', 'Synopsis.', 50, '2026-01-01T00:00:00.000Z')`
    )
    .bind(tmdbId, title)
    .run();
}

async function authedGet(userId: string): Promise<NextRequest> {
  const jwt = await createJWT({ userId, email: `${userId}@example.com` }, JWT_SECRET);
  return new NextRequest("https://example.com/api/user/profile", {
    headers: { cookie: `mn-session=${jwt}` },
  });
}

async function authedPut(userId: string, body: unknown): Promise<NextRequest> {
  const jwt = await createJWT({ userId, email: `${userId}@example.com` }, JWT_SECRET);
  return new NextRequest("https://example.com/api/user/profile", {
    method: "PUT",
    headers: { cookie: `mn-session=${jwt}`, "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function validBody(overrides: Record<string, unknown> = {}) {
  return {
    comfortTitles: [] as number[],
    watchlist: [] as number[],
    vibes: [] as string[],
    dealbreakers: [] as string[],
    streamingServices: [] as string[],
    ...overrides,
  };
}

function tmdbDetail(id: number, title: string) {
  return {
    id,
    title,
    overview: "A movie.",
    release_date: "2015-06-01",
    genres: [{ id: 18, name: "Drama" }],
    poster_path: "/enriched.jpg",
    vote_count: 100,
    vote_average: 7.5,
    popularity: 42.5,
    keywords: { keywords: [{ id: 1, name: "heist" }] },
    credits: { cast: [{ id: 9, name: "Some Actor", character: "Lead", order: 0 }] },
    "watch/providers": { results: { US: { link: "https://tmdb", flatrate: [{ provider_id: 8, provider_name: "Netflix", logo_path: null, display_priority: 1 }] } } },
  };
}

describe("/api/user/profile", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns 401 when unauthenticated (GET and PUT)", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);

    const { GET, PUT } = await import("./route");
    const getRes = await GET(new NextRequest("https://example.com/api/user/profile"));
    const putRes = await PUT(
      new NextRequest("https://example.com/api/user/profile", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(validBody()),
      })
    );

    expect(getRes.status).toBe(401);
    expect(putRes.status).toBe(401);
  });

  it("GET returns empty defaults when no profile row exists", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(db, "u1", "Sam");

    const { GET } = await import("./route");
    const response = await GET(await authedGet("u1"));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      profile: { comfortTitles: [], watchlist: [], vibes: [], dealbreakers: [], streamingServices: [] },
    });
  });

  it("PUT saves the profile and GET round-trips it (upsert on second PUT)", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(db, "u1", "Sam");
    await seedTitle(db, 27205, "Inception");
    await seedTitle(db, 155, "The Dark Knight");

    const { GET, PUT } = await import("./route");
    const body = validBody({
      comfortTitles: [27205],
      watchlist: [155],
      vibes: ["Cozy"],
      dealbreakers: ["Horror"],
      streamingServices: ["Netflix"],
    });
    const putRes = await PUT(await authedPut("u1", body));
    expect(putRes.status).toBe(200);
    expect(await putRes.json()).toEqual({ profile: body });

    const secondBody = validBody({ comfortTitles: [155], vibes: ["Funny"] });
    const putRes2 = await PUT(await authedPut("u1", secondBody));
    expect(putRes2.status).toBe(200);

    const getRes = await GET(await authedGet("u1"));
    expect(await getRes.json()).toEqual({ profile: secondBody });
  });

  it("PUT returns 400 for a malformed JSON body", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(db, "u1", "Sam");

    const { PUT } = await import("./route");
    const response = await PUT(await authedPut("u1", "not json{{{"));
    expect(response.status).toBe(400);
  });

  it("PUT returns 400 (not 500) for a literal null JSON body", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(db, "u1", "Sam");

    const { PUT } = await import("./route");
    const response = await PUT(await authedPut("u1", "null"));
    expect(response.status).toBe(400);
  });

  it("PUT rejects non-array fields and non-integer tmdb ids", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(db, "u1", "Sam");

    const { PUT } = await import("./route");
    expect((await PUT(await authedPut("u1", validBody({ comfortTitles: "nope" })))).status).toBe(400);
    expect((await PUT(await authedPut("u1", validBody({ watchlist: [1.5] })))).status).toBe(400);
    expect((await PUT(await authedPut("u1", validBody({ comfortTitles: ["27205"] })))).status).toBe(400);
    expect((await PUT(await authedPut("u1", { comfortTitles: [] }))).status).toBe(400); // missing fields
  });

  it("PUT rejects title lists over 50 entries and tag lists over 30 entries", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(db, "u1", "Sam");

    const { PUT } = await import("./route");
    const ids51 = Array.from({ length: 51 }, (_, i) => i + 1);
    const tags31 = Array.from({ length: 31 }, (_, i) => `tag${i}`);
    expect((await PUT(await authedPut("u1", validBody({ comfortTitles: ids51 })))).status).toBe(400);
    expect((await PUT(await authedPut("u1", validBody({ vibes: tags31 })))).status).toBe(400);
  });

  it("PUT rejects tags over 30 chars, including a 10k-char string", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(db, "u1", "Sam");

    const { PUT } = await import("./route");
    expect((await PUT(await authedPut("u1", validBody({ vibes: ["x".repeat(31)] })))).status).toBe(400);
    expect(
      (await PUT(await authedPut("u1", validBody({ dealbreakers: ["y".repeat(10_000)] })))).status
    ).toBe(400);
    expect(
      (await PUT(await authedPut("u1", validBody({ streamingServices: [12] })))).status
    ).toBe(400);
  });

  it("PUT accepts boundary values: a 30-char tag and exactly-50-entry title lists", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(db, "u1", "Sam");
    const ids50: number[] = [];
    const rows: string[] = [];
    for (let i = 1; i <= 50; i++) {
      ids50.push(i);
      rows.push(`(${i}, 'movie', 'Seeded ${i}', 2020, '[]', '', 1, '2026-01-01T00:00:00.000Z')`);
    }
    await db.exec(
      `INSERT INTO titles (tmdb_id, content_type, title, year, genres, synopsis, popularity, created_at) VALUES ${rows.join(",")}`
    );

    const { PUT } = await import("./route");
    const response = await PUT(
      await authedPut("u1", validBody({ comfortTitles: ids50, vibes: ["v".repeat(30)] }))
    );
    expect(response.status).toBe(200);
  });

  it("PUT enriches an unknown tmdb id from TMDB and inserts it into titles", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(db, "u1", "Sam");

    const fetchStub = vi.fn(
      async (input: RequestInfo | URL) => {
        void input;
        return new Response(JSON.stringify(tmdbDetail(42, "Enriched Movie")), { status: 200 });
      }
    );
    vi.stubGlobal("fetch", fetchStub);

    const { PUT } = await import("./route");
    const response = await PUT(await authedPut("u1", validBody({ comfortTitles: [42] })));

    expect(response.status).toBe(200);
    expect(fetchStub).toHaveBeenCalledTimes(1);
    expect(String(fetchStub.mock.calls[0][0])).toContain("/movie/42");

    const row = await db
      .prepare("SELECT * FROM titles WHERE tmdb_id = 42 AND content_type = 'movie'")
      .first<Record<string, unknown>>();
    expect(row).toMatchObject({
      title: "Enriched Movie",
      year: 2015,
      poster_path: "/enriched.jpg",
      genres: '["Drama"]',
      top_cast: '["Some Actor"]',
      keywords: '["heist"]',
    });
    expect(row?.last_refreshed_at).toBeTruthy();
    // The fetch that populated this row is an attempt as much as a success, and
    // the weekly refresh picks its candidates off the attempt stamp — a NULL
    // here makes a title fetched seconds ago immediately due for re-fetching.
    expect(row?.last_refresh_attempt_at).toBe(row?.last_refreshed_at);
  });

  it("PUT leaves the refresh token usable while a slow save is still running", async () => {
    // A rotated cookie travels only in the response, so rotating here would leave
    // the browser holding a spent token for as long as TMDB takes to answer.
    vi.useFakeTimers();
    try {
      const db = createFakeD1(loadMigration());
      vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
      await seedUser(db, "u1", "Sam");
      await db
        .prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, 'u1', ?, ?)")
        .bind(await sha256("refresh"), new Date(Date.now() + 86400000).toISOString(), new Date().toISOString())
        .run();

      let answerTmdb = () => {};
      const tmdbAsked = new Promise<void>((asked) => {
        vi.stubGlobal(
          "fetch",
          vi.fn(() => {
            asked();
            return new Promise<Response>((resolve) => {
              answerTmdb = () => resolve(new Response(JSON.stringify(tmdbDetail(42, "Slow Movie"))));
            });
          })
        );
      });

      const { GET, PUT } = await import("./route");
      const saving = PUT(
        new NextRequest("https://example.com/api/user/profile", {
          method: "PUT",
          headers: { cookie: "mn-refresh=refresh", "content-type": "application/json" },
          body: JSON.stringify(validBody({ comfortTitles: [42] })),
        })
      );
      await tmdbAsked;
      vi.advanceTimersByTime(31_000);

      const meanwhile = await GET(
        new NextRequest("https://example.com/api/user/profile", { headers: { cookie: "mn-refresh=refresh" } })
      );
      expect(meanwhile.status).toBe(200);

      answerTmdb();
      const saved = await saving;
      expect(saved.status).toBe(200);
      expect(saved.headers.getSetCookie()).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("PUT enriches a whole list's worth of unknown ids in one save", async () => {
    // Search merges TMDB hits into the local catalog, so a first save routinely
    // carries titles the catalog has never seen. The enrichment ceiling has to
    // clear a full list of them, or an ordinary editing pass dead-ends.
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(db, "u1", "Sam");

    const fetchStub = vi.fn(async (input: RequestInfo | URL) => {
      const id = Number(String(input).match(/\/movie\/(\d+)/)![1]);
      return new Response(JSON.stringify(tmdbDetail(id, `Movie ${id}`)), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchStub);

    const unknown = Array.from({ length: 50 }, (_, i) => 9000 + i);
    const { PUT } = await import("./route");
    const response = await PUT(
      await authedPut(
        "u1",
        validBody({ comfortTitles: unknown.slice(0, 25), watchlist: unknown.slice(25) })
      )
    );

    expect(response.status).toBe(200);
    expect(fetchStub).toHaveBeenCalledTimes(50);

    const { results } = await db
      .prepare("SELECT tmdb_id FROM titles WHERE content_type = 'movie'")
      .all<{ tmdb_id: number }>();
    expect(results.map((r) => r.tmdb_id).sort((a, b) => a - b)).toEqual(unknown);

    const row = await db.prepare("SELECT * FROM profiles WHERE user_id = 'u1'").first();
    expect(row).not.toBeNull();
  });

  it("PUT names the enrichment ceiling in the error it returns above it", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(db, "u1", "Sam");

    const fetchStub = vi.fn();
    vi.stubGlobal("fetch", fetchStub);

    const unknown = Array.from({ length: 51 }, (_, i) => 9000 + i);
    const { PUT } = await import("./route");
    const response = await PUT(
      await authedPut(
        "u1",
        validBody({ comfortTitles: unknown.slice(0, 50), watchlist: unknown.slice(50) })
      )
    );

    expect(response.status).toBe(400);
    const body = await response.json<Record<string, unknown>>();
    expect(body.error).toBe(
      "A save can add at most 50 titles that aren't in our catalog yet — save some, then add the rest"
    );
    expect(body.unknownIds).toEqual(unknown);
    expect(fetchStub).not.toHaveBeenCalled();

    const row = await db.prepare("SELECT * FROM profiles WHERE user_id = 'u1'").first();
    expect(row).toBeNull();
  });

  it("PUT reports unknown ids in the order they were referenced", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(db, "u1", "Sam");
    for (const id of [300, 100, 500]) await seedTitle(db, id, `Known ${id}`);

    const fetchStub = vi.fn();
    vi.stubGlobal("fetch", fetchStub);

    // Unknown ids descend and the known ids sit between them — an ascending
    // fixture makes "the referenced order survived" look self-evidently true,
    // and D1 hands index-ordered results back ascending.
    const descending = Array.from({ length: 97 }, (_, i) => 9096 - i);
    const referenced = [...descending];
    referenced.splice(77, 0, 500);
    referenced.splice(40, 0, 100);
    referenced.splice(5, 0, 300);

    const { PUT } = await import("./route");
    const response = await PUT(
      await authedPut(
        "u1",
        validBody({ comfortTitles: referenced.slice(0, 50), watchlist: referenced.slice(50) })
      )
    );

    expect(response.status).toBe(400);
    const body = await response.json<Record<string, unknown>>();
    expect(body.unknownIds).toEqual(descending);
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it("PUT checks more referenced ids than a single D1 statement can bind", async () => {
    // One statement per referenced id would put up to 100 D1 round-trips inside
    // the request that blocks the ritual's "Continue" button, so the check is
    // chunked. The statement count is what holds it there.
    const base = createFakeD1(loadMigration());
    const { db, statements } = recordStatements(base);
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(base, "u1", "Sam");
    for (let i = 1; i <= 100; i++) await seedTitle(base, i, `Title ${i}`);

    const fetchStub = vi.fn();
    vi.stubGlobal("fetch", fetchStub);

    const comfortTitles = Array.from({ length: 50 }, (_, i) => i + 1);
    const watchlist = Array.from({ length: 50 }, (_, i) => i + 51);
    const { PUT } = await import("./route");
    const response = await PUT(await authedPut("u1", validBody({ comfortTitles, watchlist })));

    expect(response.status).toBe(200);
    expect(fetchStub).not.toHaveBeenCalled();

    const reads = statements.filter((s) => /SELECT[\s\S]*FROM titles/.test(s.sql));
    // Guards the two assertions below against passing vacuously: with an empty
    // filter, Math.max returns -Infinity and a zero count clears any ceiling.
    expect(reads.length).toBeGreaterThan(0);
    expect(reads.length).toBeLessThanOrEqual(Math.ceil(100 / D1_IN_CHUNK_SIZE));
    expect(Math.max(...reads.map((s) => s.boundParams))).toBeLessThanOrEqual(D1_IN_CHUNK_SIZE);
  });

  it("PUT keeps the titles that enriched when one of them is a dud", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(db, "u1", "Sam");

    const fetchStub = vi.fn(async (input: RequestInfo | URL) => {
      const id = Number(String(input).match(/\/movie\/(\d+)/)![1]);
      if (id === 202) return new Response("not found", { status: 404 });
      return new Response(JSON.stringify(tmdbDetail(id, `Movie ${id}`)), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchStub);

    const { PUT } = await import("./route");
    const response = await PUT(
      await authedPut(
        "u1",
        validBody({ comfortTitles: [201, 202], watchlist: [203], vibes: ["Cozy"] })
      )
    );

    expect(response.status).toBe(200);
    const body = await response.json<Record<string, unknown>>();
    // The saved profile must not reference an id `titles` has no row for —
    // candidates and posters both resolve out of D1.
    expect(body.profile).toEqual({
      comfortTitles: [201],
      watchlist: [203],
      vibes: ["Cozy"],
      dealbreakers: [],
      streamingServices: [],
    });
    expect(body.skippedTitles).toEqual([{ tmdbId: 202, reason: "not-found" }]);

    const { results } = await db
      .prepare("SELECT tmdb_id FROM titles WHERE content_type = 'movie'")
      .all<{ tmdb_id: number }>();
    expect(results.map((r) => r.tmdb_id).sort((a, b) => a - b)).toEqual([201, 203]);

    const row = await db
      .prepare("SELECT * FROM profiles WHERE user_id = 'u1'")
      .first<Record<string, unknown>>();
    expect(row?.comfort_titles).toBe("[201]");
    expect(row?.watchlist).toBe("[203]");
    // The tag half of the edit has nothing to do with TMDB and must survive.
    expect(row?.vibes).toBe('["Cozy"]');
  });

  it("PUT tells a deleted id apart from a TMDB that is merely down", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(db, "u1", "Sam");

    const fetchStub = vi.fn(async (input: RequestInfo | URL) => {
      const id = Number(String(input).match(/\/movie\/(\d+)/)![1]);
      if (id === 301) return new Response("not found", { status: 404 });
      if (id === 302) return new Response("upstream broke", { status: 503 });
      return new Response(JSON.stringify(tmdbDetail(id, `Movie ${id}`)), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchStub);
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    const { PUT } = await import("./route");
    const response = await PUT(
      await authedPut("u1", validBody({ comfortTitles: [301, 302, 303] }))
    );

    // Only the outage is an operator's business: a deleted title is not a fault.
    expect(logged.mock.calls.map(([line]) => JSON.parse(line))).toEqual([
      { event: "profile_titles_unavailable", skipped: 1, statuses: [503] },
    ]);
    logged.mockRestore();

    expect(response.status).toBe(200);
    const body = await response.json<Record<string, unknown>>();
    // The two need different remedies — one is "pick something else", the other
    // is "try again later" — so the reason has to travel with the id.
    expect(body.skippedTitles).toEqual([
      { tmdbId: 301, reason: "not-found" },
      { tmdbId: 302, reason: "unavailable" },
    ]);
    expect(body.profile).toMatchObject({ comfortTitles: [303] });
  });

  it("PUT leaves one line, with every distinct cause, when TMDB fails a whole save", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(db, "u1", "Sam");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const id = Number(String(input).match(/\/movie\/(\d+)/)![1]);
        if (id === 403) throw new TypeError("connection reset");
        return new Response("bad key", { status: 401 });
      })
    );
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    const { PUT } = await import("./route");
    const response = await PUT(await authedPut("u1", validBody({ comfortTitles: [401, 402, 403] })));

    expect(response.status).toBe(200);
    expect(logged.mock.calls.map(([line]) => JSON.parse(line))).toEqual([
      {
        event: "profile_titles_unavailable",
        skipped: 3,
        statuses: [401],
        message: "connection reset",
      },
    ]);
    logged.mockRestore();
  });

  it("PUT still saves the rest of the profile when every unknown id fails", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(db, "u1", "Sam");

    const fetchStub = vi.fn(async () => new Response("not found", { status: 404 }));
    vi.stubGlobal("fetch", fetchStub);

    const { PUT } = await import("./route");
    const response = await PUT(
      await authedPut(
        "u1",
        validBody({ watchlist: [777], vibes: ["Cozy"], dealbreakers: ["Gore"] })
      )
    );

    // Refusing the save here would throw away the tag edits over a title the
    // user can no longer add at all — and "every unknown id failed" is the
    // one-dud case whenever there is exactly one unknown id.
    expect(response.status).toBe(200);
    const body = await response.json<Record<string, unknown>>();
    expect(body.skippedTitles).toEqual([{ tmdbId: 777, reason: "not-found" }]);

    const row = await db
      .prepare("SELECT * FROM profiles WHERE user_id = 'u1'")
      .first<Record<string, unknown>>();
    expect(row?.watchlist).toBe("[]");
    expect(row?.vibes).toBe('["Cozy"]');
    expect(row?.dealbreakers).toBe('["Gore"]');
  });

  describe("per-user save rate limit", () => {
    function seedSaves(db: D1Database, key: string, count: number, at: string) {
      const rows = [];
      for (let i = 0; i < count; i++) {
        rows.push(
          db
            .prepare("INSERT INTO rate_limit_log (scope, key, at) VALUES ('profile_save', ?, ?)")
            .bind(key, at)
            .run()
        );
      }
      return Promise.all(rows);
    }

    it("returns 429 without enriching once the caller has saved 20 times in the last 10 minutes", async () => {
      const db = createFakeD1(loadMigration());
      vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
      await seedUser(db, "u1", "Sam");
      await seedSaves(db, "u1", 20, new Date(Date.now() - 60 * 1000).toISOString());
      const fetchStub = vi.fn();
      vi.stubGlobal("fetch", fetchStub);

      const { PUT } = await import("./route");
      const response = await PUT(await authedPut("u1", validBody({ comfortTitles: [27205] })));

      expect(response.status).toBe(429);
      expect(fetchStub).not.toHaveBeenCalled();
      const saved = await db.prepare("SELECT * FROM profiles WHERE user_id = 'u1'").first();
      expect(saved).toBeNull();
    });

    it("spends one slot per accepted save, so the 21st in a row is refused", async () => {
      const db = createFakeD1(loadMigration());
      vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
      await seedUser(db, "u1", "Sam");

      const { PUT } = await import("./route");
      const statuses: number[] = [];
      for (let i = 0; i < 21; i++) {
        statuses.push((await PUT(await authedPut("u1", validBody({ vibes: ["Cozy"] })))).status);
      }

      expect(statuses).toEqual([...Array(20).fill(200), 429]);
    });

    it("does not count another user's saves, or this user's from outside the window", async () => {
      const db = createFakeD1(loadMigration());
      vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
      await seedUser(db, "u1", "Sam");
      await seedSaves(db, "u2", 20, new Date(Date.now() - 60 * 1000).toISOString());
      await seedSaves(db, "u1", 20, new Date(Date.now() - 15 * 60 * 1000).toISOString());

      const { PUT } = await import("./route");
      const response = await PUT(await authedPut("u1", validBody({ vibes: ["Cozy"] })));

      expect(response.status).toBe(200);
    });

    it("does not spend a save slot on a request it rejects as invalid", async () => {
      const db = createFakeD1(loadMigration());
      vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
      await seedUser(db, "u1", "Sam");

      const { PUT } = await import("./route");
      const response = await PUT(await authedPut("u1", validBody({ vibes: [1, 2, 3] })));

      expect(response.status).toBe(400);
      const row = await db
        .prepare("SELECT COUNT(*) as count FROM rate_limit_log WHERE scope = 'profile_save'")
        .first<{ count: number }>();
      expect(row?.count).toBe(0);
    });
  });

  it("PUT fetches a film whose id the catalog holds only as a TV row", async () => {
    // titles is keyed by (tmdb_id, content_type), so the show is not the film.
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(db, "u1", "Sam");
    await db
      .prepare(
        `INSERT INTO titles (tmdb_id, content_type, title, year, genres, synopsis, popularity, created_at)
         VALUES (42, 'tv', 'Show With The Film''s Id', 2020, '["Drama"]', 'Synopsis.', 50, '2026-01-01T00:00:00.000Z')`
      )
      .run();
    const fetchStub = vi.fn(async () => new Response(JSON.stringify(tmdbDetail(42, "Film")), { status: 200 }));
    vi.stubGlobal("fetch", fetchStub);

    const { PUT } = await import("./route");
    const response = await PUT(await authedPut("u1", validBody({ comfortTitles: [42] })));

    expect(response.status).toBe(200);
    expect(fetchStub).toHaveBeenCalledTimes(1);
    const { results } = await db
      .prepare("SELECT content_type, title FROM titles WHERE tmdb_id = 42 ORDER BY content_type")
      .all();
    expect(results).toEqual([
      { content_type: "movie", title: "Film" },
      { content_type: "tv", title: "Show With The Film's Id" },
    ]);
  });

  it("PUT leaves the response untouched when nothing needed enriching", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(db, "u1", "Sam");
    await seedTitle(db, 27205, "Inception");

    const fetchStub = vi.fn();
    vi.stubGlobal("fetch", fetchStub);

    const { PUT } = await import("./route");
    const sent = validBody({ comfortTitles: [27205], vibes: ["Cozy"] });
    const response = await PUT(await authedPut("u1", sent));

    expect(response.status).toBe(200);
    // No `skippedTitles` key at all, so a save with nothing to report reads
    // exactly as it did before partial tolerance existed.
    expect(await response.json()).toEqual({ profile: sent });
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it("PUT refuses an oversized body with a 413 and stores nothing", async () => {
    const db = createFakeD1(loadMigration());
    vi.mocked(getCloudflareContext).mockResolvedValue({ env: fakeEnv(db), ctx: {} } as never);
    await seedUser(db, "u1", "Sam");

    const { PUT } = await import("./route");
    const response = await PUT(await authedPut("u1", validBody({ padding: "x".repeat(70_000) })));

    expect(response.status).toBe(413);
    expect((await db.prepare("SELECT user_id FROM profiles").all()).results).toEqual([]);
  });
});
