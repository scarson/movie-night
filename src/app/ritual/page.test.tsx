// @vitest-environment jsdom
// ABOUTME: Tests for the full ritual — stepper order for N members, the profile PUT
// ABOUTME: payload, the session-then-match submit order, and the load-failure guard.
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { AuthProvider } from "@/components/auth-provider";

const push = vi.fn();
const replace = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace, prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
}));

import Ritual from "@/app/ritual/page";

const ALICE = { userId: "u1", email: "alice@example.com", name: "Alice Chen", avatarUrl: null };
const BOB = { userId: "u2", name: "Bob Reyes", avatarUrl: null };

const SAVED_PROFILE = {
  comfortTitles: [1],
  watchlist: [],
  vibes: ["Cozy"],
  dealbreakers: [],
  streamingServices: ["Netflix"],
};

const ARRIVAL = { tmdbId: 1, title: "Arrival", year: 2016, posterPath: "/a.jpg" };

interface StubOptions {
  /** Holds each PUT open until it resolves, so a test can act mid-save. */
  putGate?: Promise<void>;
  profile?: { status: number; body: unknown };
  put?: { status: number; body: unknown };
  group?: { status: number; body: unknown };
  session?: { status: number; body: unknown };
  match?: { status: number; body: unknown };
}

/** Records every non-GET call so submit ordering can be asserted. */
function stubApi(options: StubOptions = {}) {
  const calls: { url: string; method: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      if (method !== "GET") calls.push({ url, method, body });

      if (url === "/api/auth/me") return new Response(JSON.stringify(ALICE), { status: 200 });
      if (url === "/api/user/profile" && method === "GET") {
        const p = options.profile ?? { status: 200, body: { profile: SAVED_PROFILE } };
        return new Response(JSON.stringify(p.body), { status: p.status });
      }
      if (url === "/api/user/profile" && method === "PUT") {
        await options.putGate;
        const p = options.put ?? { status: 200, body: { profile: SAVED_PROFILE } };
        return new Response(JSON.stringify(p.body), { status: p.status });
      }
      if (url.startsWith("/api/titles/search?ids=")) {
        return new Response(JSON.stringify({ results: [ARRIVAL] }), { status: 200 });
      }
      if (url.startsWith("/api/titles/search?popular=")) {
        return new Response(JSON.stringify({ results: [] }), { status: 200 });
      }
      if (url.startsWith("/api/groups/")) {
        const g = options.group ?? {
          status: 200,
          body: { group: { id: "g1", name: "Sunday Nights", members: [ALICE, BOB] } },
        };
        return new Response(JSON.stringify(g.body), { status: g.status });
      }
      if (url === "/api/movie-sessions") {
        const s = options.session ?? { status: 200, body: { sessionId: "s1" } };
        return new Response(JSON.stringify(s.body), { status: s.status });
      }
      if (url.endsWith("/match")) {
        const m = options.match ?? { status: 200, body: { round: 1 } };
        return new Response(JSON.stringify(m.body), { status: m.status });
      }
      throw new Error(`unexpected fetch: ${method} ${url}`);
    })
  );
  return calls;
}

async function renderRitual() {
  const result = render(
    <AuthProvider>
      <Ritual />
    </AuthProvider>
  );
  await screen.findByRole("navigation", { name: /progress/i });
  return result;
}

/**
 * Drives PhasedLoading's narrative to its end. Each phase's timer is scheduled by
 * the effect that runs after the previous phase renders, so the advances have to
 * be flushed one at a time — a single large advance only ever fires phase one.
 */
async function settleNarrative() {
  for (let i = 0; i < 8; i++) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
  }
}

function stepLabels(): string[] {
  return Array.from(
    document.querySelectorAll('nav[aria-label="Ritual progress"] ol > li')
  ).map((li) => li.textContent?.replace(/^[✓\d]/, "").trim() ?? "");
}

beforeEach(() => {
  search = "";
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("ritual stepper", () => {
  it("shows one step per member then Mood, with the signed-in user first", async () => {
    search = "group=g1";
    stubApi();
    await renderRitual();

    await waitFor(() => expect(stepLabels()).toEqual(["Alice Chen", "Bob Reyes", "Mood"]));
  });

  it("runs solo with no group step when no group is given", async () => {
    stubApi();
    await renderRitual();

    await waitFor(() => expect(stepLabels()).toEqual(["Alice Chen", "Mood"]));
  });

  it("pre-fills the editor from the saved profile, resolving title ids to names", async () => {
    stubApi();
    await renderRitual();

    expect(await screen.findByRole("checkbox", { name: /Arrival/ })).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Netflix" }).getAttribute("aria-checked")).toBe("true");
  });

  it("saves the profile as tmdb ids when advancing off the profile step", async () => {
    const calls = stubApi();
    await renderRitual();
    await screen.findByRole("checkbox", { name: /Arrival/ });

    fireEvent.click(screen.getByRole("button", { name: /continue/i }));

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toEqual({
      url: "/api/user/profile",
      method: "PUT",
      body: {
        comfortTitles: [1],
        watchlist: [],
        vibes: ["Cozy"],
        dealbreakers: [],
        streamingServices: ["Netflix"],
      },
    });
  });

  it("saves an edit made while the first save was still running before moving on", async () => {
    // The match reads the stored profile, so advancing with a late edit only in
    // memory would show vibes on the mood step that the match never sees.
    let finishSave = () => {};
    const calls = stubApi({ putGate: new Promise<void>((resolve) => (finishSave = resolve)) });
    await renderRitual();
    await screen.findByRole("checkbox", { name: /Arrival/ });

    fireEvent.click(screen.getByRole("button", { name: /continue/i }));
    fireEvent.click(screen.getByRole("checkbox", { name: "MUBI" }));
    await act(async () => finishSave());

    expect(
      calls.map((c) => (c.body as { streamingServices: string[] }).streamingServices)
    ).toEqual([["Netflix"], ["Netflix", "MUBI"]]);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("feeling tonight");
  });

  it("moves focus to the new step's heading so the change is announced", async () => {
    search = "group=g1";
    const calls = stubApi();
    await renderRitual();
    await screen.findByRole("checkbox", { name: /Arrival/ });

    fireEvent.click(screen.getByRole("button", { name: /continue/i }));
    await waitFor(() => expect(calls).toHaveLength(1));

    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }))
    );
    expect(document.activeElement?.textContent).toContain("Bob Reyes");
  });

  it("moves on from a save that dropped a title, naming it in a live region", async () => {
    search = "group=g1";
    const calls = stubApi({
      put: {
        status: 200,
        body: {
          profile: { ...SAVED_PROFILE, comfortTitles: [] },
          skippedTitles: [{ tmdbId: 1, reason: "unavailable" }],
        },
      },
    });
    await renderRitual();
    await screen.findByRole("checkbox", { name: /Arrival/ });

    fireEvent.click(screen.getByRole("button", { name: /continue/i }));
    await waitFor(() => expect(calls).toHaveLength(1));

    // The save landed, so the step advances — the dropped title is news, not a
    // dead end.
    await waitFor(() => expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("Bob Reyes"));
    const notice = await screen.findByText(/^Saved\./);
    expect(notice.getAttribute("aria-live")).toBe("polite");
    expect(notice.textContent).toContain("Arrival");
    // Below the next step's content it was a screen and a half down the page.
    const heading = screen.getByRole("heading", { level: 1 });
    expect(notice.compareDocumentPosition(heading)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(notice.textContent).toContain("try again in a little while");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("refuses to render the editor when the saved profile could not be loaded", async () => {
    stubApi({ profile: { status: 500, body: { error: "boom" } } });
    render(
      <AuthProvider>
        <Ritual />
      </AuthProvider>
    );

    expect(await screen.findByRole("alert")).toBeTruthy();
    // Rendering an empty editor would let "Continue" overwrite the saved profile.
    expect(screen.queryByRole("group", { name: /comfort/i })).toBeNull();
  });

  it("sends the signed-out visitor home", async () => {
    stubApi({ profile: { status: 401, body: { error: "Unauthorized" } } });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }))
    );
    render(
      <AuthProvider>
        <Ritual />
      </AuthProvider>
    );

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
  });
});

async function advanceToMood(calls: { url: string; method: string }[], steps: number) {
  await screen.findByRole("checkbox", { name: /Arrival/ });
  for (let i = 0; i < steps; i++) {
    fireEvent.click(screen.getByRole("button", { name: /continue/i }));
    // The profile PUT gates the first advance.
    if (i === 0) await waitFor(() => expect(calls).toHaveLength(1));
  }
  await screen.findByRole("group", { name: /session summary/i });
}

describe("ritual submit", () => {
  it("creates the session then requests the match, then lands on results", async () => {
    search = "group=g1";
    const calls = stubApi();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await renderRitual();
    await advanceToMood(calls, 2);

    fireEvent.click(screen.getByRole("button", { name: /find our match/i }));

    await waitFor(() => expect(calls).toHaveLength(3));
    expect(calls[1].url).toBe("/api/movie-sessions");
    expect(calls[1].method).toBe("POST");
    expect(calls[1].body).toMatchObject({
      groupId: "g1",
      moodVibes: [],
      moodText: "",
      discoverNew: false,
      isQuickMatch: false,
      roughDay: false,
    });
    expect(calls[2].url).toBe("/api/movie-sessions/s1/match");
    expect(calls[2].method).toBe("POST");

    // The narrative has to land before the hand-off, per DESIGN.md's loading sequence.
    expect(push).not.toHaveBeenCalled();
    await settleNarrative();
    expect(push).toHaveBeenCalledWith("/results/s1");
  });

  it("carries a member's rough-day flag as memberFlags without a top-level leak", async () => {
    search = "group=g1";
    const calls = stubApi();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await renderRitual();
    await screen.findByRole("checkbox", { name: /Arrival/ });
    fireEvent.click(screen.getByRole("button", { name: /continue/i }));
    await waitFor(() => expect(calls).toHaveLength(1));

    // Bob's own step: the toggle is named for the person it benefits.
    fireEvent.click(await screen.findByRole("switch", { name: "Alice Chen had a rough day" }));
    fireEvent.click(screen.getByRole("button", { name: /continue/i }));
    await screen.findByRole("group", { name: /session summary/i });

    fireEvent.click(screen.getByRole("button", { name: /find our match/i }));
    await waitFor(() => expect(calls).toHaveLength(3));
    expect(calls[1].body).toMatchObject({
      roughDay: false,
      memberFlags: { u2: { roughDay: true } },
    });
  });

  it("surfaces a failed match without creating a second session", async () => {
    const calls = stubApi({
      match: { status: 503, body: { error: "The projectionist is having a nap.", kind: "timeout" } },
    });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await renderRitual();
    await advanceToMood(calls, 1);

    fireEvent.click(screen.getByRole("button", { name: /find our match/i }));
    await waitFor(() => expect(calls).toHaveLength(3));

    await settleNarrative();
    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      expect.stringContaining("projectionist")
    );
    expect(push).not.toHaveBeenCalled();

    // Focus must land somewhere real — the CTA it was on has unmounted.
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));

    // Retry re-runs the match against the session already created.
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    await waitFor(() => expect(calls).toHaveLength(4));
    expect(calls[3].url).toBe("/api/movie-sessions/s1/match");
    expect(calls.filter((c) => c.url === "/api/movie-sessions")).toHaveLength(1);
  });
});

describe("3.3.7 Redundant Entry — nothing is asked for twice", () => {
  it("keeps every answer when the stepper moves backwards and forwards again", async () => {
    const calls = stubApi();
    await renderRitual();
    await advanceToMood(calls, 1);

    fireEvent.click(screen.getByRole("checkbox", { name: "Slow-Burn" }));
    fireEvent.change(screen.getByLabelText(/anything else/i), {
      target: { value: "Long week — something light." },
    });

    fireEvent.click(screen.getByRole("button", { name: /back/i }));
    // The profile step is repopulated from the draft, not refetched blank.
    expect(await screen.findByRole("checkbox", { name: /Arrival/ })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /continue/i }));
    await screen.findByRole("group", { name: /session summary/i });

    expect(
      screen.getByRole("checkbox", { name: "Slow-Burn" }).getAttribute("aria-checked")
    ).toBe("true");
    expect(screen.getByLabelText(/anything else/i)).toHaveProperty(
      "value",
      "Long week — something light."
    );
  });

  it("keeps the mood through a failed match, so the retry re-asks nothing", async () => {
    const calls = stubApi({
      match: { status: 503, body: { error: "The projectionist is having a nap.", kind: "timeout" } },
    });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await renderRitual();
    await advanceToMood(calls, 1);

    fireEvent.click(screen.getByRole("checkbox", { name: "Quirky" }));
    fireEvent.change(screen.getByLabelText(/anything else/i), {
      target: { value: "Nothing sad." },
    });

    fireEvent.click(screen.getByRole("button", { name: /find our match/i }));
    await waitFor(() => expect(calls).toHaveLength(3));
    await settleNarrative();
    await screen.findByRole("alert");

    fireEvent.click(screen.getByRole("button", { name: /back to the mood/i }));

    expect(
      (await screen.findByRole("checkbox", { name: "Quirky" })).getAttribute("aria-checked")
    ).toBe("true");
    expect(screen.getByLabelText(/anything else/i)).toHaveProperty("value", "Nothing sad.");
  });
});

describe("the mood back-edge", () => {
  // Holds on both sides of the sessionId fix, because submit() calls
  // startSession unconditionally. What it guards is the forbidden alternative:
  // making submit() reuse a non-null sessionId, which would match the abandoned
  // brief. The test that discriminates the shipped fix is the one below it.
  it("going back to the mood and resubmitting starts exactly one new session", async () => {
    const calls = stubApi({
      match: { status: 503, body: { error: "The projectionist is having a nap.", kind: "timeout" } },
    });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await renderRitual();
    await advanceToMood(calls, 1);

    fireEvent.click(screen.getByRole("checkbox", { name: "Quirky" }));
    fireEvent.click(screen.getByRole("button", { name: /find our match/i }));
    await waitFor(() => expect(calls).toHaveLength(3));
    await settleNarrative();
    await screen.findByRole("alert");

    fireEvent.click(screen.getByRole("button", { name: /back to the mood/i }));

    // A different mood: the second session must carry this one, not the first.
    fireEvent.click(await screen.findByRole("checkbox", { name: "Quirky" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Slow-Burn" }));
    fireEvent.click(screen.getByRole("button", { name: /find our match/i }));

    await waitFor(() => expect(calls).toHaveLength(5));
    const sessionPosts = calls.filter((c) => c.url === "/api/movie-sessions");
    expect(sessionPosts).toHaveLength(2);
    expect(sessionPosts[0].body).toMatchObject({ moodVibes: ["Quirky"] });
    expect(sessionPosts[1].body).toMatchObject({ moodVibes: ["Slow-Burn"] });
  });

  it("after going back to the mood, a failed session create leaves nothing to retry the old mood against", async () => {
    // The discriminating case for the back-edge. If the session id survives
    // "Back to the mood", the resubmit's create failure falls back on the first
    // session, and "Try again" re-runs the mood the user just abandoned — the
    // stored brief is written once at creation and never updated.
    const options: StubOptions = {
      match: { status: 503, body: { error: "The projectionist is having a nap.", kind: "timeout" } },
    };
    const calls = stubApi(options);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await renderRitual();
    await advanceToMood(calls, 1);

    fireEvent.click(screen.getByRole("checkbox", { name: "Quirky" }));
    fireEvent.click(screen.getByRole("button", { name: /find our match/i }));
    await waitFor(() => expect(calls).toHaveLength(3));
    await settleNarrative();
    await screen.findByRole("alert");

    fireEvent.click(screen.getByRole("button", { name: /back to the mood/i }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "Quirky" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Slow-Burn" }));

    options.session = { status: 500, body: { error: "Couldn't start that." } };
    fireEvent.click(screen.getByRole("button", { name: /find our match/i }));
    await waitFor(() => expect(calls).toHaveLength(4));
    await settleNarrative();
    await screen.findByRole("alert");

    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    await waitFor(() => expect(calls).toHaveLength(5));

    // Retrying must attempt a fresh session, never re-match the abandoned one.
    expect(calls[4].url).toBe("/api/movie-sessions");
    expect(calls[4].body).toMatchObject({ moodVibes: ["Slow-Burn"] });
    expect(calls.filter((c) => c.url === "/api/movie-sessions/s1/match")).toHaveLength(1);
  });

  it("withholds a retry from someone who is no longer in the group", async () => {
    search = "group=g1";
    const calls = stubApi({
      match: {
        status: 403,
        body: {
          error: "You've left this group — you can still read this evening, but not run it again",
          kind: "left_group",
        },
      },
    });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await renderRitual();
    await advanceToMood(calls, 2);

    fireEvent.click(screen.getByRole("button", { name: /find our match/i }));
    await waitFor(() => expect(calls).toHaveLength(3));
    await settleNarrative();
    await screen.findByRole("alert");

    // Membership is what failed, and no amount of retrying restores it.
    expect(screen.queryByRole("button", { name: /try again/i })).toBeNull();
    expect(screen.getByRole("button", { name: /back to the mood/i })).toBeTruthy();
  });

  it("says so, and points home, for a group the visitor is not in", async () => {
    search = "group=g1";
    stubApi({ group: { status: 404, body: { error: "Group not found" } } });
    render(
      <AuthProvider>
        <Ritual />
      </AuthProvider>
    );

    expect(await screen.findByRole("heading", { level: 1, name: /can't find that group/i })).toBeTruthy();
    expect(screen.getByRole("link", { name: /back to tonight/i }).getAttribute("href")).toBe("/tonight");
    // Neither a match nor a reload can work, so neither is offered.
    expect(screen.queryByRole("button", { name: /continue/i })).toBeNull();
    expect(screen.queryByText(/reload|still for the whole group/i)).toBeNull();
  });

  it("offers the hub, not a retry, when session creation says the group is gone", async () => {
    search = "group=g1";
    const calls = stubApi({
      session: { status: 403, body: { error: "You're not a member of this group", kind: "left_group" } },
    });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await renderRitual();
    await advanceToMood(calls, 2);

    fireEvent.click(screen.getByRole("button", { name: /find our match/i }));
    await waitFor(() => expect(calls).toHaveLength(2));
    await settleNarrative();

    expect((await screen.findByRole("alert")).textContent).toContain("not a member");
    expect(screen.queryByRole("button", { name: /try again/i })).toBeNull();
    expect(screen.getByRole("link", { name: /back to tonight/i }).getAttribute("href")).toBe("/tonight");
  });
});

describe("a ritual that must not go on", () => {
  it("stays on the profile step, with the reason, when the profile save fails", async () => {
    stubApi({ put: { status: 500, body: { error: "Failed to save profile" } } });
    await renderRitual();

    fireEvent.click(screen.getByRole("button", { name: /continue/i }));

    expect((await screen.findByRole("alert")).textContent).toContain("Failed to save profile");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("What do you love?");
  });

  it("does not start as a solo night when the group could not be loaded", async () => {
    search = "group=g1";
    stubApi({ group: { status: 500, body: { error: "Failed to load group" } } });
    render(
      <AuthProvider>
        <Ritual />
      </AuthProvider>
    );

    expect((await screen.findByRole("alert")).textContent).toContain("couldn't load that group");
    expect(screen.queryByRole("button", { name: /continue/i })).toBeNull();
  });
});
