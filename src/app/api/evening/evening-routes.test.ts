// ABOUTME: Tests for the guest evening API as two phones use it — cookies, refusals, what crosses
// ABOUTME: to the other phone, and keeping an evening after signing in.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import * as evening from "@/app/api/evening/route";
import * as joining from "@/app/api/evening/join/route";
import * as answering from "@/app/api/evening/answers/route";
import * as keeping from "@/app/api/evening/keep/route";
import * as kept from "@/app/api/evenings/route";
import { createJWT } from "@/lib/auth";
import { createFakeD1, loadMigration, withFailingStatement } from "@/test/fake-d1";
import type { EveningAnswers, EveningView } from "@/types/evening";

vi.mock("@opennextjs/cloudflare", () => ({ getCloudflareContext: vi.fn() }));

const SECRET = "test-jwt-secret";
const ANSWERS_A: EveningAnswers = { length: "short", mood: "laugh", familiarity: "familiar", veto: "scary" };
const ANSWERS_B: EveningAnswers = { length: "long", mood: "shake", familiarity: "surprise", veto: "sad" };

let db: D1Database;

function useEnv(overrides: Record<string, unknown> = {}) {
  vi.mocked(getCloudflareContext).mockResolvedValue({
    env: { DB: db, JWT_SECRET: SECRET, ...overrides },
    ctx: {},
  } as never);
}

beforeEach(() => {
  db = createFakeD1(loadMigration());
  useEnv();
});
afterEach(() => {
  vi.restoreAllMocks();
});

/** A phone: keeps its cookies between requests and records every body it is sent. */
class Phone {
  cookies = new Map<string, string>();
  received: string[] = [];

  async send(handler: (request: NextRequest) => Promise<Response>, method: string, body?: unknown) {
    const response = await handler(
      new NextRequest("https://example.com/api/x", {
        method,
        headers: { cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ") },
        ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
      })
    );
    for (const line of response.headers.getSetCookie()) {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(line)!;
      if (value === "") this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    const text = await response.text();
    this.received.push(text);
    return { status: response.status, headers: response.headers, json: JSON.parse(text) };
  }

  start = (key: string = crypto.randomUUID()) => this.send(evening.POST, "POST", { key });
  view = () => this.send(evening.GET, "GET");
  leave = () => this.send(evening.DELETE, "DELETE");
  join = (code: string, key: string = crypto.randomUUID()) => this.send(joining.POST, "POST", { code, key });
  answer = (answers: unknown) => this.send(answering.POST, "POST", { answers });
  keep = () => this.send(keeping.POST, "POST");
}

async function twoPhones(): Promise<[Phone, Phone]> {
  const a = new Phone();
  const b = new Phone();
  const { json } = await a.start();
  await b.join(json.code);
  return [a, b];
}

describe("the guest evening API", () => {
  it("takes two phones from a start to the same film with no account", async () => {
    const [a, b] = await twoPhones();
    expect((await a.answer(ANSWERS_A)).json).toMatchObject({ stage: "answering", youAnswered: true });
    const last = (await b.answer(ANSWERS_B)).json as EveningView;
    const other = (await a.view()).json as EveningView;
    if (last.stage !== "revealed" || other.stage !== "revealed") throw new Error("no film");
    expect(other.result).toEqual(last.result);
    expect(other.result.film.title).toBeTruthy();
  });

  it("holds the key in a cookie scripts cannot read, for a day", async () => {
    const a = new Phone();
    const { headers } = await a.start();
    const [cookie] = headers.getSetCookie();
    expect(cookie).toMatch(/^mn-guest=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Secure/i);
    expect(cookie).toMatch(/SameSite=lax/i);
    expect(cookie).toMatch(/Max-Age=86400/i);
  });

  it("never sends one phone the other's answers, key or code-holder details", async () => {
    const [a, b] = await twoPhones();
    await a.answer(ANSWERS_A);
    await b.view();
    await b.answer(ANSWERS_B);
    await a.view();
    const toB = b.received.join("\n");
    expect(toB).not.toContain(a.cookies.get("mn-guest"));
    for (const name of ["answers", "veto", "familiarity\":\"", "rough", "seat", "key_hash"]) {
      expect(toB).not.toContain(name);
      expect(a.received.join("\n")).not.toContain(name);
    }
  });

  it("is never cached", async () => {
    const a = new Phone();
    for (const { headers } of [await a.start(), await a.view(), await a.join("ZZZZZZ"), await a.leave()]) {
      expect(headers.get("cache-control")).toBe("no-store");
    }
  });

  it("answers wrong, timed-out and full codes identically", async () => {
    const a = new Phone();
    const { json } = await a.start();
    await new Phone().join(json.code);
    const full = await new Phone().join(json.code);
    const wrong = await new Phone().join("ZZZZZZ");
    await db.prepare("UPDATE guest_evenings SET code_expires_at = '2020-01-01T00:00:00.000Z'").run();
    const late = await new Phone().join(json.code);
    for (const refused of [full, wrong, late]) {
      expect([refused.status, refused.json]).toEqual([404, { refusal: "code_not_open" }]);
      expect(refused.headers.getSetCookie()).toEqual([]);
    }
  });

  it("refuses with busy past the hour's allowance, and says so in the log without an address", async () => {
    useEnv({ GUEST_EVENINGS_PER_HOUR: "1" });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await new Phone().start();
    const refused = await new Phone().start();
    expect([refused.status, refused.json]).toEqual([503, { refusal: "busy" }]);
    expect(log).toHaveBeenCalledWith('{"event":"guest_evenings_full","per_hour":1}');
  });

  it("can be switched off with an allowance of 0", async () => {
    useEnv({ GUEST_EVENINGS_PER_HOUR: "0" });
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await new Phone().start()).json).toEqual({ refusal: "busy" });
  });

  it.each([
    ["no key", {}],
    ["a guessable key", { key: "1" }],
    ["a key that is not text", { key: 7 }],
    ["not JSON", "{"],
  ])("refuses to start with %s", async (_label, body) => {
    const phone = new Phone();
    const refused = await phone.send(evening.POST, "POST", body);
    expect([refused.status, refused.json]).toEqual([400, { refusal: "bad_request" }]);
  });

  it.each([
    ["a missing answer", { ...ANSWERS_A, veto: undefined }],
    ["an answer the app does not offer", { ...ANSWERS_A, mood: "<script>" }],
    ["an object's own property name", { ...ANSWERS_A, mood: "constructor" }],
    ["nothing", null],
  ])("refuses %s and leaves the phone able to answer", async (_label, answers) => {
    const [a] = await twoPhones();
    expect((await a.answer(answers)).json).toEqual({ refusal: "bad_request" });
    expect((await a.view()).json).toMatchObject({ youAnswered: false });
  });

  it("costs the database nothing when a phone has no evening", async () => {
    vi.mocked(getCloudflareContext).mockRejectedValue(new Error("the database was touched"));
    expect((await new Phone().view()).json).toEqual({ stage: "none" });
  });

  it("lets a phone leave, and tells the other", async () => {
    const [a, b] = await twoPhones();
    await a.leave();
    expect(a.cookies.has("mn-guest")).toBe(false);
    expect((await b.view()).json).toMatchObject({ stage: "ended", because: "left" });
  });

  it("logs a failure without a key, code or answer in it", async () => {
    const [a] = await twoPhones();
    db = withFailingStatement(db, { match: "UPDATE guest_seats SET answers" });
    useEnv();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const failed = await a.answer(ANSWERS_A);
    expect([failed.status, failed.json]).toEqual([500, { refusal: "failed" }]);
    expect(log.mock.calls).toEqual([["POST /api/evening/answers:", "D1_ERROR: injected failure"]]);
  });
});

describe("keeping an evening", () => {
  async function signIn(phone: Phone, id: string) {
    await db
      .prepare("INSERT OR IGNORE INTO users (id, google_id, email, name, created_at) VALUES (?, ?, ?, ?, ?)")
      .bind(id, `g-${id}`, `${id}@example.com`, id, "2026-01-01T00:00:00.000Z")
      .run();
    phone.cookies.set("mn-session", await createJWT({ userId: id, email: `${id}@example.com` }, SECRET));
  }

  async function finished(): Promise<[Phone, Phone]> {
    const phones = await twoPhones();
    await phones[0].answer(ANSWERS_A);
    await phones[1].answer(ANSWERS_B);
    return phones;
  }

  it("asks a guest to sign in", async () => {
    const [, b] = await finished();
    const refused = await b.keep();
    expect([refused.status, refused.json]).toEqual([401, { refusal: "sign_in" }]);
  });

  it("puts the evening in the account that signed in, and in no other", async () => {
    const [a, b] = await finished();
    await signIn(b, "u1");
    await signIn(a, "u2");
    expect((await b.keep()).json).toMatchObject({ stage: "revealed", kept: true });
    const mine = await b.send(kept.GET, "GET");
    expect(mine.json.evenings).toHaveLength(1);
    expect((await a.send(kept.GET, "GET")).json.evenings).toEqual([]);
  });

  it("has nothing to keep before the film, or with no evening", async () => {
    const [a] = await twoPhones();
    await signIn(a, "u1");
    expect((await a.keep()).json).toEqual({ refusal: "no_evening" });
    const stranger = new Phone();
    await signIn(stranger, "u1");
    expect((await stranger.keep()).status).toBe(404);
  });
});
