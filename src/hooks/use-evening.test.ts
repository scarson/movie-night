// @vitest-environment jsdom
// ABOUTME: Tests for useEvening — polling pace, sleep and wake, sending the answers, and the
// ABOUTME: shared reveal. Runs on fake timers against a stand-in for the server.
import { act, renderHook } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useEvening } from "@/hooks/use-evening";
import { answering, FakeEvening, inviting, INVITING, revealed } from "@/test/fake-evening";
import type { EveningReply } from "@/lib/evening-client";
import type { EveningView } from "@/types/evening";

let hidden = false;

beforeEach(() => {
  hidden = false;
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

function setHidden(value: boolean) {
  hidden = value;
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
}

/** Mounts the hook and lets the first reply arrive. */
async function open(server: FakeEvening, initial?: EveningView) {
  const hook = renderHook(() => useEvening(server, initial));
  await advance(server.roundTripMs);
  return hook.result;
}

type Evening = Awaited<ReturnType<typeof open>>;

function answerAll(evening: Evening) {
  act(() => evening.current.answer("mood", "laugh"));
  act(() => evening.current.answer("length", "short"));
  act(() => evening.current.answer("familiarity", "familiar"));
  act(() => evening.current.answer("veto", "none"));
}

describe("how often it asks", () => {
  it.each([
    ["waiting for someone to join", INVITING, 1000],
    ["while this person is answering", answering(), 3000],
    ["waiting for the other person", answering(true), 800],
  ])("%s", async (_name, view, everyMs) => {
    const server = new FakeEvening(view);
    await open(server);
    expect(server.count("view")).toBe(1);
    await advance(everyMs - 1);
    expect(server.count("view")).toBe(1);
    await advance(1);
    expect(server.count("view")).toBe(2);
    await advance(everyMs);
    expect(server.count("view")).toBe(3);
  });

  it.each([
    ["the film is showing", revealed()],
    ["the evening ended", { stage: "ended", id: "e1", because: "left" }],
    ["there is no evening", { stage: "none" }],
  ] as [string, EveningView][])("stops once %s", async (_name, view) => {
    const server = new FakeEvening(view);
    await open(server);
    await advance(60_000);
    setHidden(true);
    setHidden(false);
    act(() => void window.dispatchEvent(new Event("online")));
    await advance(60_000);
    expect(server.calls).toEqual(["view"]);
  });

  it("does not ask at once for what the last page already knows", async () => {
    const server = new FakeEvening(INVITING);
    const evening = await open(server, INVITING);
    expect(evening.current.view).toEqual(INVITING);
    expect(server.calls).toEqual([]);
    await advance(1000);
    expect(server.calls).toEqual(["view"]);
  });

  it("asks once when React mounts it twice", async () => {
    const server = new FakeEvening(INVITING);
    server.roundTripMs = 50;
    renderHook(() => useEvening(server), { wrapper: StrictMode });
    await advance(500);
    expect(server.mostOpen).toBe(1);
    await advance(551);
    // The abandoned first mount's request, the real one, and one poll.
    expect(server.count("view")).toBe(3);
  });

  it("never has two requests open, however slow the replies", async () => {
    const server = new FakeEvening(INVITING);
    server.roundTripMs = 7000;
    const { result } = renderHook(() => useEvening(server));
    await advance(30_000);
    server.now = answering();
    await advance(10_000);
    answerAll(result);
    await advance(30_000);
    expect(server.mostOpen).toBe(1);
  });

  it("stops when the screen goes away", async () => {
    const server = new FakeEvening(INVITING);
    const { unmount } = renderHook(() => useEvening(server));
    await advance(0);
    unmount();
    await advance(60_000);
    expect(server.calls).toEqual(["view"]);
  });
});

describe("a sleeping phone", () => {
  it("is quiet while hidden and asks at once when it wakes", async () => {
    const server = new FakeEvening(INVITING);
    await open(server);
    setHidden(true);
    await advance(60_000);
    expect(server.count("view")).toBe(1);
    setHidden(false);
    await advance(0);
    expect(server.count("view")).toBe(2);
  });

  it.each(["pageshow", "online"])("asks at once on %s", async (event) => {
    const server = new FakeEvening(INVITING);
    await open(server);
    await advance(100);
    act(() => void window.dispatchEvent(new Event(event)));
    await advance(0);
    expect(server.count("view")).toBe(2);
  });

  it("asks once when waking fires several events together", async () => {
    const server = new FakeEvening(INVITING);
    await open(server);
    server.roundTripMs = 100;
    setHidden(true);
    setHidden(false);
    act(() => void window.dispatchEvent(new Event("pageshow")));
    await advance(100);
    expect(server.count("view")).toBe(2);
  });

  it("does not wait for a request that was cut off by sleep", async () => {
    const server = new FakeEvening(INVITING);
    await open(server);
    server.roundTripMs = 100_000;
    await advance(1000);
    setHidden(true);
    server.roundTripMs = 0;
    server.now = answering();
    const wokeAt = server.count("view");
    setHidden(false);
    await advance(0);
    expect(server.count("view")).toBe(wokeAt + 1);
    expect(server.mostOpen).toBe(1);
  });
});

describe("late replies", () => {
  /** A client whose view replies are released by hand, in any order. */
  function byHand() {
    const server = new FakeEvening(INVITING);
    const release: ((reply: EveningReply) => void)[] = [];
    server.view = () => new Promise((resolve) => void release.push(resolve));
    return { server, release };
  }
  const say = (view: EveningView): EveningReply => ({ ok: true, view });

  it("never move the screen backwards", async () => {
    const { server, release } = byHand();
    const { result } = renderHook(() => useEvening(server));
    setHidden(true);
    setHidden(false); // abandons the first request and sends a second
    expect(release).toHaveLength(2);
    await act(async () => release[1](say(answering())));
    expect(result.current.view).toEqual(answering());
    await act(async () => release[0](say(INVITING)));
    expect(result.current.view).toEqual(answering());
  });

  it("cannot undo the answers once the server has them", async () => {
    const { server, release } = byHand();
    const { result } = renderHook(() => useEvening(server, answering()));
    await advance(3000); // a poll leaves, and its reply is slow
    answerAll(result);
    await advance(0);
    expect(result.current.view).toEqual(answering(true));
    await act(async () => release[0](say(answering(false))));
    expect(result.current.view).toEqual(answering(true));
    await advance(800);
    await act(async () => release[1](say(answering(false)))); // a stale copy of the row
    expect(result.current.view).toEqual(answering(true));
  });
});

describe("when the server cannot be reached", () => {
  it("says so only after two failures, backs off to five seconds, and recovers", async () => {
    const server = new FakeEvening(INVITING);
    const evening = await open(server);
    server.now = "unreachable";
    await advance(1000);
    expect(evening.current.reconnecting).toBe(false);
    await advance(2000);
    expect(evening.current.reconnecting).toBe(true);
    expect(evening.current.view).toEqual(INVITING);
    await advance(4000 + 5000);
    const asked = server.count("view");
    await advance(50_000);
    expect(server.count("view")).toBe(asked + 10);
    server.now = answering();
    await advance(5000);
    expect(evening.current.reconnecting).toBe(false);
    expect(evening.current.view).toEqual(answering());
  });

  it("slows down when told to", async () => {
    const server = new FakeEvening(answering(true));
    await open(server);
    server.now = "slow_down";
    await advance(800);
    expect(server.count("view")).toBe(2);
    await advance(1599);
    expect(server.count("view")).toBe(2);
    await advance(1);
    expect(server.count("view")).toBe(3);
  });

  it("keeps trying for the first view", async () => {
    const server = new FakeEvening("failed");
    const evening = await open(server);
    expect(evening.current.view).toBeNull();
    server.now = INVITING;
    await advance(2000);
    expect(evening.current.view).toEqual(INVITING);
  });
});

describe("answering", () => {
  it("steps through the questions and sends all four with the last", async () => {
    const server = new FakeEvening(answering());
    const evening = await open(server);
    expect(evening.current.step).toBe(0);
    answerAll(evening);
    expect(evening.current.step).toBe(4);
    await advance(0);
    expect(server.sent).toEqual([{ mood: "laugh", length: "short", familiarity: "familiar", veto: "none" }]);
    expect(evening.current.view).toEqual(answering(true));
    expect(server.stored.size).toBe(0);
  });

  it("ignores an answer to a question that is not on the screen", async () => {
    const evening = await open(new FakeEvening(answering()));
    act(() => evening.current.answer("mood", "laugh"));
    act(() => evening.current.answer("mood", "shake"));
    expect(evening.current.step).toBe(1);
    expect(evening.current.draft).toEqual({ mood: "laugh" });
  });

  it("goes back, keeps what was answered, and takes a changed answer", async () => {
    const server = new FakeEvening(answering());
    const evening = await open(server);
    act(() => evening.current.back());
    expect(evening.current.step).toBe(0);
    act(() => evening.current.answer("mood", "laugh"));
    act(() => evening.current.back());
    expect(evening.current.step).toBe(0);
    expect(evening.current.draft).toEqual({ mood: "laugh" });
    act(() => evening.current.answer("mood", "shake"));
    expect(server.stored.get("e1")).toEqual({ mood: "shake" });
  });

  it("resumes a refreshed page at the first question without an answer", async () => {
    const server = new FakeEvening(answering());
    server.stored.set("e1", { mood: "laugh", length: "short" });
    const evening = await open(server);
    expect(evening.current.step).toBe(2);
    expect(evening.current.draft).toEqual({ mood: "laugh", length: "short" });
  });

  it("sends a complete draft left by a page that closed before it could", async () => {
    const server = new FakeEvening(answering());
    server.stored.set("e1", { mood: "laugh", length: "short", familiarity: "familiar", veto: "sad" });
    const evening = await open(server);
    await advance(0);
    expect(server.sent).toHaveLength(1);
    expect(evening.current.view).toEqual(answering(true));
  });

  it("does not carry one evening's answers into the next", async () => {
    const server = new FakeEvening(answering());
    const evening = await open(server);
    act(() => evening.current.answer("mood", "laugh"));
    server.now = answering(false, false, "e2");
    await advance(3000);
    expect(evening.current.step).toBe(0);
    expect(evening.current.draft).toEqual({});
  });

  it("keeps the answers offline, retries with backoff, and sends at once when back", async () => {
    const server = new FakeEvening(answering());
    const evening = await open(server);
    server.now = "unreachable";
    answerAll(evening);
    await advance(0);
    expect(evening.current.unsent).toBe(true);
    expect(server.stored.get("e1")).toEqual({ mood: "laugh", length: "short", familiarity: "familiar", veto: "none" });
    await advance(1000 + 2000 + 4000 + 5000);
    expect(server.count("answer")).toBe(5);
    expect(evening.current.view).toEqual(answering());

    server.now = answering();
    act(() => void window.dispatchEvent(new Event("online")));
    await advance(0);
    expect(server.count("answer")).toBe(6);
    expect(evening.current.unsent).toBe(false);
    expect(evening.current.view).toEqual(answering(true));
    expect(server.stored.size).toBe(0);
  });

  it("does not flood a server that takes the answers and then denies having them", async () => {
    const server = new FakeEvening(answering());
    server.on.answer = () => {};
    const evening = await open(server);
    answerAll(evening);
    await advance(10_000);
    expect(server.count("answer")).toBeLessThan(15);
    expect(evening.current.step).toBe(4);
  });

  it("asks the questions again if the server cannot read the answers", async () => {
    const server = new FakeEvening(answering());
    const evening = await open(server);
    server.now = "bad_request";
    answerAll(evening);
    await advance(0);
    expect(evening.current.step).toBe(0);
    expect(evening.current.draft).toEqual({});
    expect(server.stored.size).toBe(0);
  });

  it("notes that the other phone has just joined, until the first answer", async () => {
    const server = new FakeEvening(INVITING);
    const evening = await open(server);
    server.now = answering();
    await advance(1000);
    expect(evening.current.justJoined).toBe(true);
    act(() => evening.current.answer("mood", "laugh"));
    expect(evening.current.justJoined).toBe(false);
  });
});

describe("the reveal", () => {
  it("shows the film on both phones at the same moment, whatever their connections", async () => {
    const quick = new FakeEvening(answering(true));
    quick.roundTripMs = 40;
    const slow = new FakeEvening(answering(true));
    slow.roundTripMs = 600;
    const one = renderHook(() => useEvening(quick, answering(true)));
    await advance(300); // the two phones poll out of step
    const two = renderHook(() => useEvening(slow, answering(true)));

    const revealAt = performance.now() + 1500;
    const film = revealed();
    for (const server of [quick, slow]) {
      Object.defineProperty(server, "now", {
        get: () => ({ ...film, revealInMs: Math.max(0, revealAt - performance.now()) }),
      });
    }
    await advance(1499);
    expect([one.result.current.filmShown, two.result.current.filmShown]).toEqual([false, false]);
    expect([one.result.current.view?.stage, two.result.current.view?.stage]).toEqual(["revealed", "revealed"]);
    await advance(1);
    expect([one.result.current.filmShown, two.result.current.filmShown]).toEqual([true, true]);
  });

  it("shows at once when the moment has passed", async () => {
    const evening = await open(new FakeEvening(revealed(0)));
    expect(evening.current.filmShown).toBe(true);
  });

  it("survives React mounting it twice", async () => {
    const server = new FakeEvening(revealed(1000));
    const { result } = renderHook(() => useEvening(server), { wrapper: StrictMode });
    await advance(999);
    expect(result.current.filmShown).toBe(false);
    await advance(1);
    expect(result.current.filmShown).toBe(true);
  });

  it("asks again when the phone wakes during the countdown, because its clock may have stopped", async () => {
    const server = new FakeEvening(revealed(1400));
    const evening = await open(server);
    setHidden(true);
    server.now = revealed(0);
    setHidden(false);
    await advance(0);
    expect(evening.current.filmShown).toBe(true);
  });
});

describe("start, leave and keep", () => {
  it("starts another evening from the film", async () => {
    const server = new FakeEvening(revealed());
    const evening = await open(server);
    server.on.start = () => (server.now = inviting("e2"));
    await act(async () => {
      const reply = evening.current.start();
      await vi.advanceTimersByTimeAsync(0);
      expect((await reply)?.ok).toBe(true);
    });
    expect(evening.current.view).toEqual(inviting("e2"));
    expect(evening.current.filmShown).toBe(false);
    await advance(1000);
    expect(server.count("view")).toBe(2);
  });

  it("reports a refused start and leaves the screen alone", async () => {
    const server = new FakeEvening(revealed());
    const evening = await open(server);
    server.now = "busy";
    await act(async () => {
      const reply = evening.current.start();
      await vi.advanceTimersByTimeAsync(0);
      expect(await reply).toEqual({ ok: false, refusal: "busy" });
    });
    expect(evening.current.view?.stage).toBe("revealed");
    expect(evening.current.filmShown).toBe(true);
  });

  it("stops asking once it has left, and carries on if leaving failed", async () => {
    const server = new FakeEvening(INVITING);
    const evening = await open(server);
    server.now = "unreachable";
    await act(async () => {
      void evening.current.leave();
      await vi.advanceTimersByTimeAsync(0);
    });
    await advance(1000);
    expect(server.calls).toEqual(["view", "leave", "view"]);

    server.now = INVITING;
    await act(async () => {
      void evening.current.leave();
      await vi.advanceTimersByTimeAsync(0);
    });
    await advance(60_000);
    expect(server.calls).toEqual(["view", "leave", "view", "leave"]);
    // The caller moves on; the screen does not flash "no evening" first.
    expect(evening.current.view).toEqual(INVITING);
  });

  it("lets a second request wait for the first instead of reporting that the screen has gone", async () => {
    const server = new FakeEvening(revealed());
    server.on.start = () => (server.now = inviting("e2"));
    const evening = await open(server);
    server.roundTripMs = 1000;
    let started: EveningReply | null | undefined;
    act(() => {
      void evening.current.keep();
      void evening.current.start().then((reply) => (started = reply));
    });
    await advance(1000);
    expect(server.calls).toEqual(["view", "keep", "start"]);
    expect(started).toBeUndefined();
    await advance(1000);
    expect(started).toEqual({ ok: true, view: inviting("e2") });
    expect(server.mostOpen).toBe(1);
  });

  it("answers null, and sends nothing more, once the screen has gone", async () => {
    const server = new FakeEvening(revealed());
    const { result, unmount } = renderHook(() => useEvening(server));
    await advance(0);
    server.roundTripMs = 1000;
    const replies = [result.current.keep(), result.current.start()];
    await advance(10);
    unmount();
    await advance(5000);
    expect(await Promise.all(replies)).toEqual([null, null]);
    expect(server.calls).toEqual(["view", "keep"]);
  });

  it("marks the evening kept", async () => {
    const server = new FakeEvening(revealed());
    const evening = await open(server);
    await act(async () => {
      void evening.current.keep();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(evening.current.view).toEqual(revealed(0, true));
    expect(evening.current.filmShown).toBe(true);
  });
});
