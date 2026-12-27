// ABOUTME: A stand-in for the app, used only to test the harness: a small two-phone game held in memory.
// ABOUTME: Each named defect breaks one of the owner's rules, so the tests can prove the harness notices it.
import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import encodeQR from "qr";
import type { BrowserContext } from "playwright";
import type { Person, World } from "../src/world.ts";
import { CLIENT } from "./fake-client.ts";

export type Defect =
  | "partner-answers" | "progress" | "reason" | "rough-field" | "card-link" | "console" | "header" | "disguised"
  | "derived" | "stuck" | "different-film" | "three-seats" | "double-tap" | "loses-answers" | "late" | "sign-in-early" | "poster" | "extra-taps";

export const QUESTIONS: { id: string; text: string; options: Record<string, string> }[] = [
  { id: "mood", text: "What are you in the mood for?", options: { funny: "Something funny", tense: "Something tense", tender: "Something tender" } },
  { id: "length", text: "How long can you stay awake?", options: { short: "Under ninety minutes", usual: "About two hours", epic: "As long as it takes" } },
  { id: "era", text: "Old or recent?", options: { classic: "A classic", recent: "Recent years" } },
  { id: "place", text: "Where should it take you?", options: { home: "Close to home", away: "Somewhere far away", unreal: "A world that isn't real" } },
];
const FILMS = ["Paddington 2", "The Third Man", "Spirited Away", "Rear Window", "Moonstruck", "Arrival", "Some Like It Hot", "The Fugitive", "Before Sunrise", "Local Hero", "Playtime", "Alien"];
const ALPHABET = "BCDFGHJKLMNPQRSTVWXZ23456789";

interface FakeSeat {
  key: string;
  answers: Record<string, string>;
  rough: boolean;
  userId: string | null;
}

interface FakeEvening {
  id: string;
  code: string;
  codeExpiresAt: number;
  expiresAt: number;
  seats: FakeSeat[];
  ended: boolean;
  film: number | null;
  revealAt: number;
}

export interface FakeApp {
  base: string;
  world: World;
  evenings: FakeEvening[];
  close(): Promise<void>;
}

export async function startFakeApp(defects: Defect[] = [], port = 0): Promise<FakeApp> {
  const has = (d: Defect) => defects.includes(d);
  const evenings: FakeEvening[] = [];
  const people = new Map<string, Person & { session: string }>();
  let base = "";

  const byCode = (code: string) => evenings.find((e) => e.code === code.toUpperCase());
  const cookies = (req: IncomingMessage) => Object.fromEntries((req.headers.cookie ?? "").split("; ").filter(Boolean).map((c) => [c.slice(0, c.indexOf("=")), c.slice(c.indexOf("=") + 1)]));
  const seatOf = (evening: FakeEvening, req: IncomingMessage) => evening.seats.findIndex((s) => s.key === cookies(req).seat);
  const done = (seat: FakeSeat | undefined) => !!seat && Object.keys(seat.answers).length === QUESTIONS.length;

  const send = (res: ServerResponse, status: number, body: unknown, headers: Record<string, string | string[]> = {}) => {
    const html = typeof body === "string";
    res.writeHead(status, { "content-type": html ? "text/html; charset=utf-8" : "application/json", ...headers });
    res.end(html ? body : JSON.stringify(body));
  };

  function chooseFilm(evening: FakeEvening): void {
    const ids = QUESTIONS.flatMap((q) => evening.seats.map((s) => Object.keys(q.options).indexOf(s.answers[q.id]) + 1));
    const lean = evening.seats.some((s) => s.rough) ? 5 : 0;
    evening.film = (ids.reduce((sum, v, i) => sum + v * (i + 1), 0) + lean) % FILMS.length;
    evening.revealAt = Date.now() + 700;
  }

  function stateFor(evening: FakeEvening, seat: number): Record<string, unknown> {
    const mine = evening.seats[seat];
    const other = evening.seats[1 - seat];
    const label = (s: FakeSeat | undefined, q: (typeof QUESTIONS)[number]) => (s ? q.options[s.answers[q.id]] : undefined);
    const state: Record<string, unknown> = {
      code: evening.code,
      questions: QUESTIONS,
      mine: Object.keys(mine.answers).length,
      otherIsHere: !!other,
      otherIsDone: done(other),
      ended: evening.ended,
      ranOut: !other && evening.codeExpiresAt < Date.now(),
      now: Date.now(),
    };
    if (has("partner-answers")) state.partner = other?.answers;
    if (has("progress")) state.otherAnswered = other ? Object.keys(other.answers).length : 0;
    if (has("rough-field") && other) state.lean = other.rough ? "generous" : "even";
    // Nothing in the value or its name says "answer"; only comparing evenings can show that it depends on one.
    if (has("disguised") && other) state.v = Object.values(other.answers).join("").length * 7919;
    if (evening.film !== null && !(has("stuck") && seat === 1)) {
      const film = has("different-film") && seat === 1 ? (evening.film + 1) % FILMS.length : evening.film;
      const wish = label(other, QUESTIONS[0]);
      state.film = {
        title: FILMS[film],
        reason: has("reason") ? `One of you asked for ${wish?.toLowerCase()}.` : `${FILMS[film]} keeps two different people on one sofa.`,
        ...(has("derived") ? { v: Object.keys(QUESTIONS[0].options).indexOf(other.answers.mood) + 1 } : {}),
        alternatives: [FILMS[(film + 3) % FILMS.length], FILMS[(film + 7) % FILMS.length]],
        revealAt: evening.revealAt + (has("late") && seat === 1 ? 1_500 : 0),
        card: `/card/${evening.id}${has("card-link") ? `?t=${Buffer.from(JSON.stringify(evening.seats[0].answers)).toString("base64url")}` : ""}`,
      };
    }
    return state;
  }

  const page = (title: string, body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title>
<style>body{font:16px sans-serif;margin:16px}button,a.b{display:block;min-height:48px;min-width:48px;margin:8px 0;font-size:16px}input{height:44px;font-size:16px}svg{width:220px;height:220px;background:#fff}
@media (prefers-reduced-motion:no-preference){.dots{animation:p 1s infinite}}@keyframes p{50%{opacity:.4}}</style></head><body><main id="main" tabindex="-1">${body}</main><script src="/_next/static/app.js"></script></body></html>`;

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url!, base);
    const path = url.pathname;
    if (path === "/_next/static/app.js") return void send(res, 200, CLIENT.replaceAll("__DEFECTS__", JSON.stringify(defects)), { "content-type": "text/javascript" });
    if (path === "/") {
      return send(res, 200, page("Fake", `<h1>One film you both want</h1><button data-do="start">Start an evening</button><form data-do="type"><label>Evening code <input name="code" autocomplete="off"></label><button>Join</button><p role="alert"></p></form><a class="b" href="/api/auth/google?returnTo=/">Sign in with Google</a>`));
    }
    if (path.startsWith("/e/")) return send(res, 200, page("Evening", `<p data-evening="${path.slice(3).replace(/\W/g, "")}">Loading</p>`));
    if (path === "/profile") return send(res, 200, page("Profile", `<h1>Profile</h1><button data-do="ask-delete">Delete account</button>`));
    if (path.startsWith("/card/")) {
      const evening = evenings.find((e) => e.id === path.slice(6));
      if (!evening || evening.film === null) return send(res, 404, page("Gone", "<h1>This card is no longer here</h1>"));
      return send(res, 200, page(`We're watching ${FILMS[evening.film]}`, `<h1>We're watching ${FILMS[evening.film]}</h1><p>Two tastes, one sofa.</p><button data-do="copy">Copy link</button><button data-do="share">Send to a couple</button><button data-do="start">Start your own evening</button>`));
    }
    if (path === "/api/auth/google") {
      return void send(res, 302, "", { location: `https://accounts.google.com/o/oauth2/v2/auth?client_id=local`, "set-cookie": `mn-oauth-state=x; path=/` });
    }

    let body = "";
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 10_000) return send(res, 413, { error: "too large" });
    }
    const input = body ? (JSON.parse(body) as Record<string, string | boolean>) : {};
    const user = [...people.values()].find((p) => p.session === cookies(req)["mn-session"]);
    if (path === "/api/delete" && user) {
      people.delete(user.id);
      for (const e of evenings) for (const s of e.seats) if (s.userId === user.id) s.userId = null;
      return send(res, 200, {});
    }
    if (path === "/api/start") {
      const key = randomUUID();
      const evening: FakeEvening = { id: randomUUID(), code: Array.from({ length: 6 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join(""), codeExpiresAt: Date.now() + 1_800_000, expiresAt: Date.now() + 43_200_000, seats: [{ key, answers: {}, rough: false, userId: null }], ended: false, film: null, revealAt: 0 };
      evenings.push(evening);
      return send(res, 200, { code: evening.code }, { "set-cookie": `seat=${key}; path=/; HttpOnly` });
    }

    const evening = byCode(url.searchParams.get("code") ?? "");
    if (!evening || evening.expiresAt < Date.now()) return send(res, 404, { why: "unknown" });
    let seat = seatOf(evening, req);
    const headers: Record<string, string> = {};
    if (path === "/api/join" && seat < 0) {
      if (evening.codeExpiresAt < Date.now()) return send(res, 410, { why: "expired" });
      if (evening.ended) return send(res, 410, { why: "expired" });
      if (evening.seats.length >= 2 && !(has("three-seats") && evening.seats.length < 3)) return send(res, 409, { why: "full" });
      const key = randomUUID();
      evening.seats.push({ key, answers: {}, rough: false, userId: null });
      seat = evening.seats.length - 1;
      headers["set-cookie"] = `seat=${key}; path=/; HttpOnly`;
    }
    if (seat < 0) return send(res, 403, { why: "unknown" });
    if (path === "/api/qr") return void send(res, 200, encodeQR(`${base}/e/${evening.code}`, "svg"), { "content-type": "image/svg+xml" });
    if (path === "/api/leave") evening.ended = evening.film === null;
    if (path === "/api/keep" && user) evening.seats[seat].userId = user.id;
    if (path === "/api/answer" && evening.film === null) {
      evening.seats[seat].answers[String(input.question)] = String(input.choice);
      if (input.rough) evening.seats[seat].rough = true;
      if (evening.seats.slice(0, 2).every(done) && evening.seats.length >= 2) chooseFilm(evening);
    }
    const other = evening.seats[1 - seat];
    if (has("header") && other?.answers.mood) headers["x-debug"] = `mood=${QUESTIONS[0].options[other.answers.mood]}`;
    send(res, 200, stateFor(evening, Math.min(seat, 1)), headers);
  }

  const server: Server = createServer((req, res) => void handle(req, res).catch(() => send(res, 400, { error: "bad request" })));
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const find = (code: string) => {
    const evening = byCode(code);
    if (!evening) throw new Error(`No evening ${code}`);
    return evening;
  };
  const world: World = {
    expireCode: async (code) => void (find(code).codeExpiresAt = 0),
    ageEvening: async (code, hours) => {
      const evening = find(code);
      evening.codeExpiresAt -= hours * 3_600_000;
      evening.expiresAt -= hours * 3_600_000;
    },
    createPerson: async () => {
      const id = randomUUID();
      const person = { id, name: `Person ${id.slice(0, 8)}`, email: `${id}@example.test`, session: randomUUID() };
      people.set(id, person);
      return person;
    },
    signIn: async (context: BrowserContext, person) => void (await context.addCookies([{ name: "mn-session", value: people.get(person.id)!.session, url: base }])),
    keptEvenings: async (person) => evenings.filter((e) => e.seats.some((s) => s.userId === person.id)).length,
    tracesOf: async (person) => (people.has(person.id) || evenings.some((e) => e.seats.some((s) => s.userId === person.id)) ? ["users.id"] : []),
    countRows: async () => ({ evenings: evenings.length, seats: evenings.reduce((n, e) => n + e.seats.length, 0) }),
    close: () => {},
  };
  return {
    base, world, evenings,
    close: () => new Promise((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    }),
  };
}

if (import.meta.filename === process.argv[1]) {
  const app = await startFakeApp(process.argv.slice(2) as Defect[], 4173);
  console.log(app.base);
}
