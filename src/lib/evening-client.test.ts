// @vitest-environment jsdom
// ABOUTME: Tests for the browser's evening client — keys that survive a retry, replies and refusals,
// ABOUTME: timeouts, drafts, and the hint that this browser has an evening. fetch is the only stub.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createBrowserEveningClient,
  hasEveningHint,
  type BrowserEveningClient,
} from "@/lib/evening-client";
import type { EveningAnswers, EveningView } from "@/types/evening";

const INVITING: EveningView = { stage: "inviting", id: "e1", code: "K7M4PQ", codeExpiresInMs: 600_000 };
const ANSWERING: EveningView = { stage: "answering", id: "e1", youAnswered: false, theyAnswered: false };
const ANSWERS: EveningAnswers = { mood: "laugh", length: "short", familiarity: "familiar", veto: "none" };
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

let client: BrowserEveningClient;
let fetchStub: ReturnType<typeof vi.fn<typeof fetch>>;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const bodyOf = (call: number) => JSON.parse(String(fetchStub.mock.calls[call][1]?.body));

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  fetchStub = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetchStub);
  client = createBrowserEveningClient();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("start", () => {
  it("posts a version 4 key made without crypto.randomUUID, which plain HTTP pages lack", async () => {
    vi.spyOn(crypto, "randomUUID").mockImplementation(() => {
      throw new Error("not available on this page");
    });
    fetchStub.mockResolvedValue(json(INVITING));
    expect(await client.start()).toEqual({ ok: true, view: INVITING });
    expect(fetchStub.mock.calls[0][0]).toBe("/api/evening");
    expect(fetchStub.mock.calls[0][1]?.method).toBe("POST");
    expect(bodyOf(0).key).toMatch(UUID_V4);
  });

  it("repeats the key after a lost reply, and makes a fresh one after a success", async () => {
    fetchStub.mockRejectedValueOnce(new TypeError("network"));
    fetchStub.mockImplementation(async () => json(INVITING));
    expect(await client.start()).toEqual({ ok: false, refusal: "unreachable" });
    await client.start();
    await client.start();
    expect(bodyOf(1).key).toBe(bodyOf(0).key);
    expect(bodyOf(2).key).not.toBe(bodyOf(1).key);
  });
});

describe("join", () => {
  it("sends the code as the server spells it, however it was typed", async () => {
    fetchStub.mockImplementation(async () => json(ANSWERING));
    for (const typed of ["k7m 4pq", "K7M-4PQ", " k7m4pq ", "https://example.test/join#K7M4PQ"]) {
      await client.join(typed);
    }
    expect(fetchStub.mock.calls.map((_, i) => bodyOf(i).code)).toEqual(Array(4).fill("K7M4PQ"));
  });

  it("keeps the code and its key through a reload until the join succeeds", async () => {
    fetchStub.mockRejectedValueOnce(new TypeError("network"));
    await client.join("K7M4PQ");

    const reloaded = createBrowserEveningClient();
    expect(reloaded.pendingJoin()).toBe("K7M4PQ");
    fetchStub.mockResolvedValue(json(ANSWERING));
    await reloaded.join("K7M4PQ");
    expect(bodyOf(1).key).toBe(bodyOf(0).key);
    expect(reloaded.pendingJoin()).toBeNull();
  });

  it("does not reuse a key for a different code, which the first may already have seated", async () => {
    fetchStub.mockRejectedValueOnce(new TypeError("network"));
    fetchStub.mockResolvedValue(json(ANSWERING));
    await client.join("K7M4PQ");
    await client.join("B2B2B2");
    expect(bodyOf(1).key).not.toBe(bodyOf(0).key);
  });

  it("forgets a code that is not open, so a reload does not ask for it again", async () => {
    fetchStub.mockResolvedValue(json({ refusal: "code_not_open" }, 404));
    expect(await client.join("K7M4PQ")).toEqual({ ok: false, refusal: "code_not_open" });
    expect(client.pendingJoin()).toBeNull();
  });
});

describe("the other calls", () => {
  it.each([
    ["view", "GET", "/api/evening", undefined, (c: BrowserEveningClient) => c.view()],
    ["answer", "POST", "/api/evening/answers", { answers: ANSWERS }, (c: BrowserEveningClient) => c.answer(ANSWERS)],
    ["leave", "DELETE", "/api/evening", undefined, (c: BrowserEveningClient) => c.leave()],
    ["keep", "POST", "/api/evening/keep", undefined, (c: BrowserEveningClient) => c.keep()],
  ] as const)("%s is a %s to %s", async (_name, method, url, body, call) => {
    fetchStub.mockResolvedValue(json(ANSWERING));
    expect(await call(client)).toEqual({ ok: true, view: ANSWERING });
    const [calledUrl, init] = fetchStub.mock.calls[0];
    expect(calledUrl).toBe(url);
    expect(init?.method).toBe(method);
    expect(init?.cache).toBe("no-store");
    expect(init?.body === undefined ? undefined : JSON.parse(String(init.body))).toEqual(body);
  });

  it.each([
    ["the app's own refusal", () => json({ refusal: "slow_down" }, 429), "slow_down"],
    ["an error page that is not JSON", () => new Response("<html>", { status: 502 }), "failed"],
    ["a refusal it does not know", () => json({ refusal: "constructor" }, 418), "failed"],
    ["a success that is not JSON", () => new Response("<html>login to wifi</html>"), "failed"],
    ["a success that is not a view", () => json({ hello: 1 }), "failed"],
  ])("reads %s", async (_name, response, refusal) => {
    fetchStub.mockResolvedValue(response());
    expect(await client.view()).toEqual({ ok: false, refusal });
  });

  /** A request nobody answers, which ends only when it is aborted. */
  const hang: typeof fetch = (_input, init) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    });

  it("gives up on a request after eight seconds", async () => {
    vi.useFakeTimers();
    fetchStub.mockImplementation(hang);
    const settled = vi.fn();
    void client.view().then(settled);
    await vi.advanceTimersByTimeAsync(7_999);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toHaveBeenCalledWith({ ok: false, refusal: "unreachable" });
  });

  it("lets the caller abandon a request", async () => {
    fetchStub.mockImplementation(hang);
    const controller = new AbortController();
    const reply = client.view(controller.signal);
    controller.abort();
    expect(await reply).toEqual({ ok: false, refusal: "unreachable" });
  });

  it("builds the link from this page's own address, with the code where no server sees it", () => {
    expect(client.invite("K7M4PQ")).toBe(`${window.location.origin}/join#K7M4PQ`);
  });
});

describe("drafts", () => {
  it("are kept per evening and survive a reload", () => {
    client.drafts.save("e1", { mood: "warm" });
    client.drafts.save("e2", { mood: "shake" });
    expect(createBrowserEveningClient().drafts.load("e1")).toEqual({ mood: "warm" });
    client.drafts.clear("e1");
    expect(client.drafts.load("e1")).toEqual({});
    expect(client.drafts.load("e2")).toEqual({ mood: "shake" });
  });

  it.each(["not json", "null", "[]", '"laugh"', '{"mood":"constructor","length":7}'])(
    "drop what is not one of the app's own answers: %s",
    (stored) => {
      client.drafts.save("e1", { mood: "warm" });
      sessionStorage.setItem(sessionStorage.key(0)!, stored);
      expect(client.drafts.load("e1")).toEqual({});
    }
  );

  it("fall back to memory where the browser refuses storage", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    client.drafts.save("e1", { mood: "warm" });
    expect(client.drafts.load("e1")).toEqual({ mood: "warm" });
  });
});

describe("the hint that this browser has an evening", () => {
  it("is set by joining, and cleared when the evening is over", async () => {
    expect(hasEveningHint()).toBe(false);
    fetchStub.mockResolvedValueOnce(json(ANSWERING));
    await client.join("K7M4PQ");
    expect(hasEveningHint()).toBe(true);
    fetchStub.mockResolvedValueOnce(json({ stage: "none" }));
    await client.view();
    expect(hasEveningHint()).toBe(false);
  });

  it("is set by starting and cleared by leaving, but not by a leave that failed", async () => {
    fetchStub.mockResolvedValueOnce(json(INVITING));
    await client.start();
    fetchStub.mockRejectedValueOnce(new TypeError("network"));
    await client.leave();
    expect(hasEveningHint()).toBe(true);
    fetchStub.mockResolvedValueOnce(json({ stage: "none" }));
    await client.leave();
    expect(hasEveningHint()).toBe(false);
  });

  it("lapses after a day, when the server has forgotten the evening too", async () => {
    fetchStub.mockResolvedValue(json(INVITING));
    await client.start();
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now + 24 * 60 * 60 * 1000 + 1);
    expect(hasEveningHint()).toBe(false);
  });
});

describe("the view handed from one page to the next", () => {
  it("is the one that start or join just returned, while it is fresh", async () => {
    expect(client.recentView()).toBeNull();
    fetchStub.mockResolvedValue(json(ANSWERING));
    await client.join("K7M4PQ");
    expect(client.recentView()).toEqual(ANSWERING);
    // Read twice: React may run a state initializer twice.
    expect(client.recentView()).toEqual(ANSWERING);
    const now = performance.now();
    vi.spyOn(performance, "now").mockReturnValue(now + 5_001);
    expect(client.recentView()).toBeNull();
  });

  it("is never a film, whose countdown would be out of date", async () => {
    const result = { film: {}, alternatives: [], gap: "close" };
    fetchStub.mockResolvedValue(json({ stage: "revealed", id: "e1", revealInMs: 900, result, kept: false }));
    await client.join("K7M4PQ");
    expect(client.recentView()).toBeNull();
  });
});
