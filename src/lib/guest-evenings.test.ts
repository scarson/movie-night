// ABOUTME: Tests for the life of a guest evening — starting, joining, answering, the shared reveal,
// ABOUTME: keeping and expiry — over real SQL, including requests that repeat or land together.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CODE_LIFETIME_MS,
  JOIN_LANDING_MS,
  EVENING_LIFETIME_MS,
  REVEAL_LEAD_MS,
  joinEvening,
  keepEvening,
  leaveEvening,
  listKeptEvenings,
  startEvening,
  submitAnswers,
  sweepExpiredEvenings,
  viewEvening,
} from "@/lib/guest-evenings";
import { createFakeD1, injectedFailureCount, loadMigration, withFailingStatement } from "@/test/fake-d1";
import { recordStatements } from "@/test/statement-recorder";
import type { EveningAnswers, EveningResult, EveningView } from "@/types/evening";

const NOW = new Date("2026-12-27T19:30:00.000Z");
const HOST: EveningAnswers = { length: "short", mood: "laugh", familiarity: "familiar", veto: "scary" };
const GUEST: EveningAnswers = { length: "long", mood: "shake", familiarity: "surprise", veto: "sad" };

const RESULT: EveningResult = {
  film: {
    id: "Q1",
    title: "The Middle Film",
    year: 1999,
    minutes: 101,
    genres: ["comedy"],
    directors: ["Someone"],
    reason: "A light one.",
  },
  alternatives: [],
  gap: "mood",
};
const pick = vi.fn(() => RESULT);

let db: D1Database;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  pick.mockClear();
  pick.mockImplementation(() => RESULT);
  db = createFakeD1(loadMigration());
});
afterEach(() => {
  vi.useRealTimers();
});

const wait = (ms: number) => vi.setSystemTime(Date.now() + ms);
const start = (key: string, currentKey: string | null = null, perHour = 100) =>
  startEvening(db, { key, currentKey, perHour });
const join = (code: string, key: string, currentKey: string | null = null) =>
  joinEvening(db, { code, key, currentKey });

async function codeOf(key: string): Promise<string> {
  const view = await viewEvening(db, key);
  if (view.stage !== "inviting") throw new Error(`expected inviting, got ${view.stage}`);
  return view.code;
}

/** Two phones in one evening, held by the keys "host" and "guest". */
async function pair(): Promise<string> {
  await start("host");
  const code = await codeOf("host");
  expect(await join(code, "guest")).toBe("guest");
  return code;
}

async function reveal(): Promise<void> {
  await pair();
  await submitAnswers(db, "host", HOST, pick);
  await submitAnswers(db, "guest", GUEST, pick);
}

async function count(table: string): Promise<number> {
  const row = await db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>();
  return row!.n;
}

async function addUser(id: string): Promise<void> {
  await db
    .prepare("INSERT INTO users (id, google_id, email, name, created_at) VALUES (?, ?, ?, ?, ?)")
    .bind(id, `g-${id}`, `${id}@example.com`, id, NOW.toISOString())
    .run();
}

describe("starting", () => {
  it("gives the phone a short code that lasts ten minutes", async () => {
    expect(await start("host")).toBe("host");
    const view = await viewEvening(db, "host");
    expect(view).toMatchObject({ stage: "inviting", codeExpiresInMs: CODE_LIFETIME_MS });
    expect(view.stage === "inviting" && view.code).toMatch(/^[23456789BCDFGHJKMNPQRSTVWXZ]{6}$/);
  });

  it("gives one evening to a double tap", async () => {
    await Promise.all([start("host"), start("host")]);
    expect(await count("guest_evenings")).toBe(1);
    expect(await count("guest_seats")).toBe(1);
    expect(await db.prepare("SELECT started FROM guest_usage").first("started")).toBe(1);
  });

  it("goes back to an evening that is still waiting for someone", async () => {
    await start("host");
    const code = await codeOf("host");
    expect(await start("fresh", "host")).toBe("host");
    expect(await codeOf("host")).toBe(code);
    expect(await count("guest_evenings")).toBe(1);
  });

  it("starts over when the phone's code has timed out", async () => {
    await start("host");
    wait(CODE_LIFETIME_MS + 1);
    expect(await start("fresh", "host")).toBe("fresh");
    expect((await viewEvening(db, "fresh")).stage).toBe("inviting");
  });

  it("tells the other phone when someone starts over before there is a film", async () => {
    await pair();
    await start("fresh", "host");
    expect(await viewEvening(db, "guest")).toMatchObject({ stage: "ended", because: "left" });
  });

  it("stops at the hour's allowance however many arrive together, and writes nothing past it", async () => {
    const outcomes = await Promise.all(Array.from({ length: 40 }, (_, i) => start(`k${i}`, null, 5)));
    expect(outcomes.filter((key) => key !== null)).toHaveLength(5);
    expect(await count("guest_evenings")).toBe(5);
    expect(await count("guest_seats")).toBe(5);
    expect(await count("guest_usage")).toBe(1);
  });

  it("opens again in the next hour", async () => {
    expect(await start("a", null, 1)).toBe("a");
    expect(await start("b", null, 1)).toBeNull();
    wait(3_600_000);
    expect(await start("b", null, 1)).toBe("b");
  });

  it("is switched off by an allowance of zero", async () => {
    expect(await start("a", null, 0)).toBeNull();
    expect(await count("guest_evenings")).toBe(0);
  });

  it("stores no key in the clear", async () => {
    await start("host-secret-key");
    const { results } = await db.prepare("SELECT * FROM guest_seats").all();
    expect(JSON.stringify(results)).not.toContain("host-secret-key");
  });
});

describe("joining", () => {
  it("moves both phones on", async () => {
    await pair();
    for (const key of ["host", "guest"]) {
      expect(await viewEvening(db, key)).toMatchObject({
        stage: "answering",
        youAnswered: false,
        theyAnswered: false,
      });
    }
  });

  it("accepts a typed code in lower case with spaces", async () => {
    await start("host");
    const code = await codeOf("host");
    expect(await join(` ${code.slice(0, 3).toLowerCase()} ${code.slice(3)} `, "guest")).toBe("guest");
  });

  it("refuses a third phone and changes nothing", async () => {
    const code = await pair();
    expect(await join(code, "third")).toBeNull();
    expect(await count("guest_seats")).toBe(2);
    expect(await viewEvening(db, "third")).toEqual({ stage: "none" });
  });

  it("lets exactly one of several phones in when they scan together", async () => {
    await start("host");
    const code = await codeOf("host");
    const joined = await Promise.all(["a", "b", "c", "d"].map((key) => join(code, key)));
    expect(joined.filter((key) => key !== null)).toHaveLength(1);
    expect(await count("guest_seats")).toBe(2);
  });

  it("lets the same phone repeat a join whose answer was lost", async () => {
    const code = await pair();
    expect(await join(code, "guest")).toBe("guest");
    expect(await count("guest_seats")).toBe(2);
  });

  it("takes a phone that scans its own evening's code back to its own seat", async () => {
    await start("host");
    const code = await codeOf("host");
    expect(await join(code, "fresh", "host")).toBe("host");
    expect(await count("guest_seats")).toBe(1);
    await join(code, "guest");
    expect(await join(code, "fresh", "guest")).toBe("guest");
    expect(await count("guest_seats")).toBe(2);
  });

  it.each([
    ["wrong", async () => "ZZZZZZ"],
    ["malformed", async () => "'; DROP TABLE users; --"],
    ["empty", async () => ""],
    [
      "timed out",
      async () => {
        await start("host");
        const code = await codeOf("host");
        wait(CODE_LIFETIME_MS + 1);
        return code;
      },
    ],
    [
      "abandoned",
      async () => {
        await start("host");
        const code = await codeOf("host");
        await leaveEvening(db, "host");
        return code;
      },
    ],
  ])("refuses a %s code", async (_label, prepare) => {
    const code = await prepare();
    expect(await join(code, "guest")).toBeNull();
    expect(await viewEvening(db, "guest")).toEqual({ stage: "none" });
  });

  it("gives up the phone's own waiting evening only once it is in the other one", async () => {
    await start("host");
    await start("mine");
    const code = await codeOf("host");
    const mine = await codeOf("mine");
    expect(await join("ZZZZZZ", "new", "mine")).toBeNull();
    expect(await codeOf("mine")).toBe(mine);
    expect(await join(code, "new", "mine")).toBe("new");
    expect(await viewEvening(db, "mine")).toMatchObject({ stage: "ended" });
  });

  it("does not call time on a code while a join sent in time could still be landing", async () => {
    await start("host");
    const code = await codeOf("host");
    wait(CODE_LIFETIME_MS + 1);
    expect(await viewEvening(db, "host")).toMatchObject({ stage: "inviting", codeExpiresInMs: 0 });
    expect(await join(code, "guest")).toBeNull();
    expect(await start("again", "host")).toBe("again");
    expect(await codeOf("again")).not.toBe(code);
  });

  it("tells the host when the code timed out with nobody in", async () => {
    await start("host");
    wait(CODE_LIFETIME_MS + JOIN_LANDING_MS + 1);
    expect(await viewEvening(db, "host")).toMatchObject({ stage: "ended", because: "code_expired" });
  });
});

describe("answering", () => {
  it("shows that the other person has finished, and nothing about what they said", async () => {
    await pair();
    await submitAnswers(db, "host", HOST, pick);
    expect(await viewEvening(db, "host")).toMatchObject({ youAnswered: true, theyAnswered: false });
    const theirs = await viewEvening(db, "guest");
    expect(theirs).toEqual({
      stage: "answering",
      id: expect.any(String),
      youAnswered: false,
      theyAnswered: true,
    });
    expect(pick).not.toHaveBeenCalled();
  });

  it("never reads answers in order to tell a phone where it stands", async () => {
    await pair();
    await submitAnswers(db, "host", HOST, pick);
    const recorded = recordStatements(db);
    await viewEvening(recorded.db, "guest");
    expect(recorded.roundTrips).toHaveLength(1);
    expect(recorded.statements.map((s) => s.sql).join()).not.toMatch(/\banswers\b/);
  });

  it("keeps the first answers when a phone sends twice", async () => {
    await pair();
    await submitAnswers(db, "host", HOST, pick);
    await submitAnswers(db, "host", GUEST, pick);
    await submitAnswers(db, "guest", GUEST, pick);
    expect(pick).toHaveBeenCalledWith(HOST, GUEST);
  });

  it("does not take answers before anyone has joined", async () => {
    await start("host");
    await submitAnswers(db, "host", HOST, pick);
    expect((await viewEvening(db, "host")).stage).toBe("inviting");
  });

  it("does nothing for a phone with no evening", async () => {
    expect(await submitAnswers(db, "nobody", HOST, pick)).toEqual({ stage: "none" });
  });
});

describe("the reveal", () => {
  const revealed = (view: EveningView) => {
    if (view.stage !== "revealed") throw new Error(`expected revealed, got ${view.stage}`);
    return view;
  };

  it("gives both phones the same film and the same moment", async () => {
    await reveal();
    wait(400);
    const host = revealed(await viewEvening(db, "host"));
    const guest = revealed(await viewEvening(db, "guest"));
    expect(host).toEqual(guest);
    expect(host.result).toEqual(RESULT);
    expect(host.revealInMs).toBe(REVEAL_LEAD_MS - 400);
  });

  it("never counts below zero", async () => {
    await reveal();
    wait(60_000);
    expect(revealed(await viewEvening(db, "host")).revealInMs).toBe(0);
  });

  it("agrees on one film when both finish at the same instant", async () => {
    let n = 0;
    pick.mockImplementation(() => ({ ...RESULT, film: { ...RESULT.film, id: `Q${++n}` } }));
    await pair();
    const [a, b] = await Promise.all([
      submitAnswers(db, "host", HOST, pick),
      submitAnswers(db, "guest", GUEST, pick),
    ]);
    const host = revealed(await viewEvening(db, "host"));
    expect(revealed(await viewEvening(db, "guest"))).toEqual(host);
    for (const reply of [a, b]) {
      if (reply.stage === "revealed") expect(reply.result).toEqual(host.result);
    }
  });

  it("erases both sets of answers with the write that stores the film", async () => {
    await reveal();
    const { results } = await db.prepare("SELECT answers, answered_at FROM guest_seats").all();
    expect(results).toHaveLength(2);
    for (const row of results) expect(row).toMatchObject({ answers: null, answered_at: expect.any(String) });
  });

  it("recovers when the film could not be stored the first time", async () => {
    await pair();
    await submitAnswers(db, "host", HOST, pick);
    const broken = withFailingStatement(db, { match: "SET result", onCall: 1 });
    await expect(submitAnswers(broken, "guest", GUEST, pick)).rejects.toThrow(/injected/);
    expect(injectedFailureCount(broken)).toBe(1);

    const again = await submitAnswers(db, "guest", GUEST, pick);
    expect(again.stage).toBe("revealed");
    expect((await viewEvening(db, "host")).stage).toBe("revealed");
  });

  it("is reached by a phone that only asks, when nobody is left to send answers", async () => {
    await pair();
    await submitAnswers(db, "host", HOST, pick);
    const broken = withFailingStatement(db, { match: "SET result" });
    await expect(submitAnswers(broken, "guest", GUEST, pick)).rejects.toThrow(/injected/);
    expect((await viewEvening(db, "host", pick)).stage).toBe("revealed");
  });

  it("stays put when someone leaves afterwards", async () => {
    await reveal();
    await leaveEvening(db, "host");
    expect((await viewEvening(db, "guest")).stage).toBe("revealed");
  });
});

describe("leaving", () => {
  it("ends the evening for the other phone and erases the answers", async () => {
    await pair();
    await submitAnswers(db, "host", HOST, pick);
    await leaveEvening(db, "host");
    expect(await viewEvening(db, "guest")).toMatchObject({ stage: "ended", because: "left" });
    expect(await db.prepare("SELECT COUNT(answers) AS n FROM guest_seats").first("n")).toBe(0);
    await submitAnswers(db, "guest", GUEST, pick);
    expect(await viewEvening(db, "guest")).toMatchObject({ stage: "ended" });
    expect(pick).not.toHaveBeenCalled();
  });
});

describe("expiry", () => {
  it("makes an unclaimed evening unreadable after 24 hours, before any cleanup runs", async () => {
    await reveal();
    wait(EVENING_LIFETIME_MS + 1);
    expect(await viewEvening(db, "host")).toEqual({ stage: "none" });
  });

  it("sweeps expired evenings with their seats and old hourly counts, and leaves live ones", async () => {
    await reveal();
    wait(EVENING_LIFETIME_MS + 3_600_000);
    await start("tonight");
    expect(await sweepExpiredEvenings(db)).toBe(1);
    expect(await count("guest_evenings")).toBe(1);
    expect(await count("guest_seats")).toBe(1);
    expect(await count("guest_usage")).toBe(1);
    expect((await viewEvening(db, "tonight")).stage).toBe("inviting");
  });
});

describe("keeping", () => {
  beforeEach(async () => {
    await addUser("u1");
    await addUser("u2");
  });

  it("moves the evening into the account, and only that person's", async () => {
    await reveal();
    expect(await keepEvening(db, "guest", "u1")).toBe(true);
    expect(await listKeptEvenings(db, "u1")).toEqual([
      { id: expect.any(String), at: expect.any(String), result: RESULT },
    ]);
    expect(await listKeptEvenings(db, "u2")).toEqual([]);
    expect(await viewEvening(db, "guest")).toMatchObject({ kept: true });
    expect(await viewEvening(db, "host")).toMatchObject({ kept: false });
  });

  it("survives the sweep, and is listed once even if one account kept both seats", async () => {
    await reveal();
    await keepEvening(db, "guest", "u1");
    await keepEvening(db, "host", "u1");
    wait(EVENING_LIFETIME_MS + 1);
    expect(await sweepExpiredEvenings(db)).toBe(0);
    expect(await listKeptEvenings(db, "u1")).toHaveLength(1);
  });

  it("can be repeated by the same person and not taken over by another", async () => {
    await reveal();
    expect(await keepEvening(db, "guest", "u1")).toBe(true);
    expect(await keepEvening(db, "guest", "u1")).toBe(true);
    expect(await keepEvening(db, "guest", "u2")).toBe(false);
    expect(await listKeptEvenings(db, "u2")).toEqual([]);
  });

  it("refuses before there is a film, after expiry, and for an account that is gone", async () => {
    await pair();
    expect(await keepEvening(db, "guest", "u1")).toBe(false);
    await submitAnswers(db, "host", HOST, pick);
    await submitAnswers(db, "guest", GUEST, pick);
    expect(await keepEvening(db, "guest", "deleted-user")).toBe(false);
    wait(EVENING_LIFETIME_MS + 1);
    expect(await keepEvening(db, "guest", "u1")).toBe(false);
  });
});

describe("repeating a request", () => {
  /** Rows changed while `body` runs. The hourly allowance bounds writes only if repeats are free. */
  async function rowsWritten(body: () => Promise<unknown>): Promise<number> {
    const total = () => db.prepare("SELECT total_changes() AS n").first<number>("n");
    const before = (await total())!;
    await body();
    return (await total())! - before;
  }

  it.each([
    ["leaving", () => leaveEvening(db, "host")],
    ["starting", () => start("host")],
    ["starting from a waiting evening", () => start("fresh", "host")],
    ["asking", () => viewEvening(db, "host")],
  ])("writes nothing the second time: %s", async (_label, call) => {
    await start("host");
    await call();
    expect(await rowsWritten(call)).toBe(0);
  });

  it("writes nothing the second time: leaving a pair, joining, answering, keeping", async () => {
    await addUser("u1");
    const code = await pair();
    expect(await rowsWritten(() => join(code, "guest"))).toBe(0);
    await submitAnswers(db, "host", HOST, pick);
    expect(await rowsWritten(() => submitAnswers(db, "host", GUEST, pick))).toBe(0);
    await submitAnswers(db, "guest", GUEST, pick);
    expect(await rowsWritten(() => submitAnswers(db, "guest", GUEST, pick))).toBe(0);
    await keepEvening(db, "guest", "u1");
    expect(await rowsWritten(() => keepEvening(db, "guest", "u1"))).toBe(0);

    await start("h2");
    const second = await codeOf("h2");
    await join(second, "g2");
    await submitAnswers(db, "h2", HOST, pick);
    await leaveEvening(db, "g2");
    expect(await rowsWritten(() => leaveEvening(db, "g2"))).toBe(0);
  });
});
