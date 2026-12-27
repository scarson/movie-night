// ABOUTME: Tries to flood the app with fake evenings, guesses and junk, and records what stopped each attempt.
// ABOUTME: Usage: npm run flood -- --base URL --repo PATH [--starts 5000]. Local servers only: it is meant to hurt.
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import type { Browser } from "playwright";
import { launchBrowser } from "./browser.ts";
import { Catalogue } from "./leaks.ts";
import { calibrate, SCENARIOS, type Context } from "./scenarios.ts";
import { Evening } from "./evening.ts";
import { scanFrom } from "./qr.ts";
import { seeded, type Random } from "./random.ts";
import { sleep, type Sent } from "./types.ts";
import { LocalWorld, type World } from "./world.ts";

/** Requests as the app's own pages sent them, so that junk differs from the real thing only where intended. */
interface Learned {
  start: Sent;
  join: Sent;
  answers: Sent;
  read: string;
  code: string;
  cookies: string;
}

export interface Attack {
  name: string;
  tried: number;
  /** Replies by status code; 0 is a refused or broken connection. */
  replies: Record<string, number>;
  /** Attempts that got what they were after. */
  succeeded: number;
  rowsAdded: Record<string, number>;
  seconds: number;
  stoppedBy: string;
  verdict: "stopped" | "NOT STOPPED" | "for judgement";
}

interface Reply {
  status: number;
  text: string;
  cookies: string[];
}

export interface FloodOptions {
  base: string;
  world: World;
  starts: number;
  out: string;
  log?: (line: string) => void;
}

export async function flood(options: FloodOptions): Promise<{ attacks: Attack[]; couples: string[]; passed: boolean }> {
  const { base, world } = options;
  const log = options.log ?? console.log;
  if (!["127.0.0.1", "localhost"].includes(new URL(base).hostname)) throw new Error("The flood test only runs against a server on this machine");
  mkdirSync(join(options.out, "screenshots"), { recursive: true });
  const browser = await launchBrowser(base);
  const random = seeded(Date.now());
  const attacks: Attack[] = [];
  const couples: string[] = [];
  let failed = false;
  const block = () => Math.floor(random.between(0x1000, 0xffff)).toString(16);
  const run = block();
  /** One address per home: a /64 of its own. */
  const home = (n: number) => `2001:db8:${run}:${n.toString(16)}::1`;
  let nextHome = 60_000;

  const send = async (request: Pick<Sent, "method" | "url" | "body">, address: string, headers: Record<string, string> = {}): Promise<Reply> => {
    try {
      const reply = await fetch(request.url, {
        method: request.method,
        body: request.body ?? undefined,
        headers: { ...(request.body ? { "content-type": "application/json" } : {}), origin: base, "sec-fetch-site": "same-origin", ...headers, "cf-connecting-ip": address },
        redirect: "manual",
        signal: AbortSignal.timeout(60_000),
      });
      return { status: reply.status, text: await reply.text(), cookies: reply.headers.getSetCookie() };
    } catch {
      return { status: 0, text: "", cookies: [] };
    }
  };

  const attack = async (name: string, tried: number, concurrency: number, one: (n: number) => Promise<Reply>, won: (r: Reply) => boolean, judge: (a: Attack, replies: Reply[]) => Pick<Attack, "stoppedBy" | "verdict">): Promise<Reply[]> => {
    const before = await world.countRows();
    const began = Date.now();
    const replies: Reply[] = [];
    let next = 0;
    await Promise.all(Array.from({ length: concurrency }, async () => {
      while (next < tried) replies.push(await one(next++));
    }));
    const after = await world.countRows();
    const rowsAdded = Object.fromEntries(Object.entries(after).map(([t, n]) => [t, n - (before[t] ?? 0)]).filter(([, n]) => n !== 0));
    const counts: Record<string, number> = {};
    for (const r of replies) counts[r.status] = (counts[r.status] ?? 0) + 1;
    const result: Attack = { name, tried, replies: counts, succeeded: replies.filter(won).length, rowsAdded: rowsAdded as Record<string, number>, seconds: (Date.now() - began) / 1000, stoppedBy: "", verdict: "stopped" };
    Object.assign(result, judge(result, replies));
    if (Object.keys(counts).some((s) => s === "0" || Number(s) >= 500)) {
      result.verdict = "NOT STOPPED";
      result.stoppedBy += "; the server broke on some requests";
    }
    attacks.push(result);
    if (result.verdict === "NOT STOPPED") failed = true;
    log(`${result.verdict.padEnd(14)} ${name}: ${tried} tried in ${result.seconds.toFixed(0)} s, ${result.succeeded} succeeded, replies ${JSON.stringify(counts)}, rows added ${JSON.stringify(rowsAdded)}. ${result.stoppedBy}`);
    return replies;
  };

  try {
    const facts = { questionCount: null as number | null, roughDayOffered: false, catalogue: new Catalogue() };
    const context = (id: string): Context => ({ id, seed: Math.floor(random.next() * 2 ** 31), browser, base, world, address: home(nextHome++), facts, screenshotFolder: join(options.out, "screenshots") });
    const first = await calibrate(context("calibration"));
    if (first.record.outcome !== "pass") throw new Error(`An ordinary evening fails before any flood: ${first.record.failures[0]}`);
    facts.questionCount = first.questionCount;
    const couple = async (when: string): Promise<boolean> => {
      const [record] = await SCENARIOS.find((s) => s.name === "plain")!.play(context(`couple-${couples.length + 1}`));
      const words = `${when}: ${record.outcome === "pass" ? `finished, ${record.addedSeconds?.toFixed(1)} s added by the app` : `FAILED: ${record.failures[0] ?? record.leaks[0]?.detail}`}`;
      couples.push(words);
      log(`  A real couple ${words}`);
      return record.outcome === "pass";
    };
    const learned = await learn(browser, base, world, random, home(nextHome++));
    const fresh = (request: Sent, code = learned.code) => ({ method: request.method, url: request.url.replaceAll(learned.code, code), body: request.body?.replaceAll(learned.code, code).replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, () => randomUUID()) ?? null });
    const ok = (r: Reply) => r.status >= 200 && r.status < 300;
    const refusals = (replies: Reply[]) => [...new Set(replies.filter((r) => !ok(r)).map((r) => `${r.status} ${r.text.slice(0, 90)}`))].slice(0, 3).join(" | ") || "nothing";

    // Junk that must never create anything
    const alphabet = await codeLetters(world, learned, async () => send(fresh(learned.start), home(nextHome++)));
    const guess = () => Array.from({ length: learned.code.length }, () => random.pick(alphabet)).join("");
    const judgeGuesses = (a: Attack, replies: Reply[]) => ({ verdict: a.succeeded === 0 ? "stopped" as const : "NOT STOPPED" as const, stoppedBy: `${refusals(replies)} (codes: ${learned.code.length} characters out of at least ${alphabet.length})` });
    await attack("Guessing codes from one address", 600, 20, () => send(fresh(learned.join, guess()), home(1)), ok, judgeGuesses);
    await attack("Guessing codes from 3,000 addresses", 3_000, 40, (n) => send(fresh(learned.join, guess()), home(100 + n)), ok, judgeGuesses);
    const junkCookie = () => ({ cookie: learned.cookies.replace(/=[^;]+/g, () => `=${randomUUID()}`) });
    const seesEvening = (r: Reply) => ok(r) && /answering|revealed|film/.test(r.text);
    const judgeReads = (a: Attack, replies: Reply[]) => ({ verdict: a.succeeded === 0 && Object.keys(a.rowsAdded).length === 0 ? "stopped" as const : "NOT STOPPED" as const, stoppedBy: `Replies: ${[...new Set(replies.map((r) => `${r.status} ${r.text.slice(0, 60)}`))].slice(0, 3).join(" | ")}` });
    await attack("Reading with invented cookies", 1_000, 40, (n) => send({ method: "GET", url: learned.read, body: null }, home(4_000 + n), junkCookie()), seesEvening, judgeReads);
    await attack("Reading with an 8 KB cookie", 50, 10, (n) => send({ method: "GET", url: learned.read, body: null }, home(5_100 + n), { cookie: `${learned.cookies.split("=")[0]}=${"x".repeat(8_000)}` }), seesEvening, judgeReads);
    await attack("Answering with invented cookies", 300, 20, (n) => send(fresh(learned.answers), home(5_200 + n), junkCookie()), ok, judgeReads);
    const bodies = junkBodies(learned);
    await attack("Malformed and giant bodies", bodies.length, 4, (n) => send(bodies[n], home(5_600 + n)), ok, (a, replies) => ({ verdict: a.succeeded === 0 && Object.keys(a.rowsAdded).length === 0 ? "stopped" : "NOT STOPPED", stoppedBy: refusals(replies) }));
    await attack("Starting evenings from another website", 40, 10, (n) => send(fresh(learned.start), home(5_800 + n), { origin: "https://elsewhere.example", "sec-fetch-site": "cross-site" }), ok, (a, replies) => ({ verdict: a.succeeded === 0 ? "stopped" : "for judgement", stoppedBy: a.succeeded === 0 ? refusals(replies) : "Accepted: another site could make visitors start evenings, within their own limits" }));
    await couple("after the junk");

    // Fake evenings
    const judgeOneHome = (a: Attack, replies: Reply[]) => ({ verdict: a.succeeded <= a.tried / 10 ? "stopped" as const : "NOT STOPPED" as const, stoppedBy: refusals(replies) });
    const during = couple("during the flood from one address");
    await attack("Starting evenings from one address", 600, 20, () => send(fresh(learned.start), home(2)), ok, judgeOneHome);
    await during;
    await attack("Starting evenings from 600 addresses in one home network (/64)", 600, 20, (n) => send(fresh(learned.start), home(3).replace("::1", `::${(n + 2).toString(16)}`)), ok, judgeOneHome);
    let couldDuring = Promise.resolve(true);
    let firstRefusal: number | null = null;
    await attack(`Starting evenings from ${options.starts} addresses`, options.starts, 40, async (n) => {
      if (n === Math.floor(options.starts / 20)) couldDuring = couple("early in the flood from many addresses");
      const reply = await send(fresh(learned.start), home(6_000 + n));
      if (!ok(reply)) firstRefusal ??= n;
      return reply;
    }, ok, (a, replies) => ({ verdict: a.succeeded < a.tried ? "stopped" : "NOT STOPPED", stoppedBy: firstRefusal === null ? "Nothing stopped it" : `First refused at attempt ${firstRefusal}: ${refusals(replies)}` }));
    if (!(await couldDuring)) failed = true;
    // Once a shared ceiling is reached, real couples meet it too: how that reads to them matters.
    const [afterwards] = await SCENARIOS.find((s) => s.name === "plain")!.play(context("couple-at-the-ceiling"));
    couples.push(`just after the flood from many addresses: ${afterwards.outcome === "pass" ? "finished" : `could not play: ${afterwards.failures[0]}`}`);
    log(`  A real couple ${couples.at(-1)}`);
    if (afterwards.outcome !== "pass") log(`  What they saw: ${afterwards.screenshots.join(", ")}`);
    await sleep(65_000);
    const [later] = await SCENARIOS.find((s) => s.name === "plain")!.play(context("couple-a-minute-later"));
    couples.push(`a minute later: ${later.outcome === "pass" ? "finished" : `could not play: ${later.failures[0]}`}`);
    log(`  A real couple ${couples.at(-1)}`);
  } finally {
    await browser.close();
    writeFileSync(join(options.out, "flood.json"), JSON.stringify({ attacks, couples }, null, 2));
  }
  return { attacks, couples, passed: !failed };
}

/** Plays one evening and keeps the requests that did the work. */
async function learn(browser: Browser, base: string, world: World, random: Random, address: string): Promise<Learned> {
  const evening = new Evening({ browser, base, world, random, address, questionCount: null });
  try {
    const a = await evening.phone("phone A");
    await evening.start(a);
    const b = await evening.phone("phone B");
    await b.goto((await scanFrom(a.page))!);
    await b.waitForScreen(["question"]);
    const cookies = (await b.context.cookies()).map((c) => `${c.name}=${c.value}`).join("; ");
    await Promise.all([evening.play("A", a), evening.play("B", b)]);
    const writes = (sent: Sent[]) => sent.filter((s) => s.method !== "GET");
    const reads = b.recorder.sent.filter((s) => s.method === "GET" && new URL(s.url).pathname.startsWith("/api/")).map((s) => s.url);
    const read = [...Map.groupBy(reads, (u) => u)].sort((x, y) => y[1].length - x[1].length)[0][0];
    return { start: writes(a.recorder.sent)[0], join: writes(b.recorder.sent)[0], answers: writes(b.recorder.sent).at(-1)!, read, code: evening.code!, cookies };
  } finally {
    await evening.close();
  }
}

/** The letters codes are made of, gathered from a few dozen real ones. */
async function codeLetters(_world: World, learned: Learned, start: () => Promise<Reply>): Promise<string[]> {
  const seen = new Set(learned.code);
  for (let i = 0; i < 25; i++) {
    const code = /"code"\s*:\s*"([A-Z0-9]+)"/.exec((await start()).text)?.[1];
    for (const letter of code ?? "") seen.add(letter);
  }
  return [...seen].sort();
}

function junkBodies(learned: Learned): Pick<Sent, "method" | "url" | "body">[] {
  const bodies = ["", "{", "null", "[]", "42", '"text"', "{}", '{"key":null}', '{"key":{"a":1}}', '{"key":"short"}', '{"code":["A"]}', '{"__proto__":{"key":"x"}}', '{"answers":{}}', '{"answers":{"mood":"nonsense"}}', `{"key":"${"x".repeat(1_000_000)}"}`, `{"key":"${"x".repeat(10_000_000)}"}`, "[".repeat(100_000), `{${Array.from({ length: 50_000 }, (_, i) => `"k${i}":1`).join(",")}}`];
  return [learned.start, learned.join, learned.answers].flatMap((request) => bodies.map((body) => ({ method: request.method, url: request.url, body })));
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { base: { type: "string" }, repo: { type: "string" }, starts: { type: "string", default: "5000" }, out: { type: "string", default: "runs/flood" } } });
  if (!values.base || !values.repo) throw new Error("Give --base URL and --repo PATH");
  const world = new LocalWorld(resolve(values.repo), values.base);
  const { couples, passed } = await flood({ base: values.base, world, starts: Number(values.starts), out: resolve(values.out) });
  world.close();
  console.log(`\nReal couples:\n${couples.map((c) => `  ${c}`).join("\n")}\n\n${passed ? "PASS" : "FAIL"}`);
  process.exitCode = passed ? 0 : 1;
}

if (import.meta.filename === process.argv[1]) await main();
