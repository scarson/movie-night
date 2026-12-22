// ABOUTME: Tests for the flows' shared data access — how a profile save is phrased back, a profile
// ABOUTME: that only half loads, and what session creation sends and reports.

import { describe, it, expect, afterEach, vi } from "vitest";
import { fetchProfileDraft, saveProfile, startSession } from "@/lib/session-flow";
import type { ProfileDraft } from "@/components/profile-editor";
import type { TitleRef } from "@/components/title-search";

function title(tmdbId: number, name: string): TitleRef {
  return { tmdbId, title: name, year: null, posterPath: null };
}

function draftOf(comfortTitles: TitleRef[], watchlist: TitleRef[] = []): ProfileDraft {
  return { comfortTitles, watchlist, vibes: [], dealbreakers: [], streamingServices: [] };
}

function stubPut(body: unknown, status = 200) {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("saveProfile", () => {
  it("says nothing extra when the whole edit landed", async () => {
    stubPut({ profile: {} });
    const result = await saveProfile(draftOf([title(1, "Arrival")]));
    expect(result).toEqual({ error: null, notice: null });
  });

  it("names a deleted title and points at the only remedy it has", async () => {
    stubPut({ profile: {}, skippedTitles: [{ tmdbId: 1, reason: "not-found" }] });
    const result = await saveProfile(draftOf([title(1, "Arrival")]));
    expect(result.error).toBeNull();
    expect(result.notice).toBe(
      "Saved. Arrival isn't in TMDB anymore, so it wasn't added — pick something else instead."
    );
  });

  it("tells the user to come back later when TMDB was merely unreachable", async () => {
    stubPut({ profile: {}, skippedTitles: [{ tmdbId: 2, reason: "unavailable" }] });
    const result = await saveProfile(draftOf([], [title(2, "Heat")]));
    expect(result.notice).toBe(
      "Saved. We couldn't reach TMDB for Heat, so it wasn't added — try again in a little while."
    );
  });

  it("keeps the two reasons apart when a save hits both", async () => {
    stubPut({
      profile: {},
      skippedTitles: [
        { tmdbId: 1, reason: "not-found" },
        { tmdbId: 2, reason: "unavailable" },
      ],
    });
    const result = await saveProfile(draftOf([title(1, "Arrival"), title(2, "Heat")]));
    expect(result.notice).toBe(
      "Saved. Arrival isn't in TMDB anymore, so it wasn't added — pick something else instead. " +
        "We couldn't reach TMDB for Heat, so it wasn't added — try again in a little while."
    );
  });

  it("names the first three skipped titles and counts the rest", async () => {
    // Names are deliberately not in alphabetical order: the three that survive
    // are the three the server reported first, which is the order the user's
    // own lists referenced them in — not whichever three sort earliest.
    const titles = [
      title(1, "Whiplash"),
      title(2, "Amelie"),
      title(3, "Moonlight"),
      title(4, "Brazil"),
      title(5, "Solaris"),
    ];
    stubPut({
      profile: {},
      skippedTitles: titles.map((t) => ({ tmdbId: t.tmdbId, reason: "not-found" })),
    });
    const result = await saveProfile(draftOf(titles));
    expect(result.notice).toBe(
      "Saved. Whiplash, Amelie, Moonlight and 2 more aren't in TMDB anymore, so they weren't added — pick something else instead."
    );
  });

  it("passes a refused save through as an error with nothing to add", async () => {
    stubPut({ error: "Failed to save profile" }, 500);
    const result = await saveProfile(draftOf([title(1, "Arrival")]));
    expect(result).toEqual({ error: "Failed to save profile", notice: null });
  });
});

describe("fetchProfileDraft", () => {
  it("fails the whole load when the saved titles cannot be resolved", async () => {
    // A draft with empty lists would open an editor whose next save erases them.
    const requested: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        requested.push(url);
        return url === "/api/user/profile"
          ? new Response(
              JSON.stringify({
                profile: { comfortTitles: [1], watchlist: [2], vibes: [], dealbreakers: [], streamingServices: [] },
              })
            )
          : new Response(JSON.stringify({ error: "Lookup failed" }), { status: 500 });
      })
    );

    expect(await fetchProfileDraft()).toBeNull();
    expect(requested).toEqual(["/api/user/profile", "/api/titles/search?ids=1,2"]);
  });
});

describe("startSession", () => {
  const EVENING = {
    groupId: "g1",
    moodVibes: [],
    moodText: "",
    discoverNew: false,
    isQuickMatch: false,
    roughDay: false,
  };

  it("sends only the member flags that are switched on", async () => {
    const fetchStub = vi.fn(
      async (_url: string, _init: RequestInit) => new Response(JSON.stringify({ sessionId: "s1" }))
    );
    vi.stubGlobal("fetch", fetchStub);

    await startSession({ ...EVENING, memberFlags: { u2: false, u3: true } });

    const body = JSON.parse(String(fetchStub.mock.calls[0][1].body));
    expect(body.memberFlags).toEqual({ u3: { roughDay: true } });
  });

  it("reports a 200 that carries no session id as a failure", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}")));

    const result = await startSession({ ...EVENING, memberFlags: {} });

    expect(result.sessionId).toBeNull();
    expect(result.error).toBe("Something went wrong. Check your connection and try again.");
  });
});
