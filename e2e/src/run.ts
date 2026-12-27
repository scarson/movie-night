// ABOUTME: Plays many evenings against a running app and writes one JSON line for each, then a summary.
// ABOUTME: Usage: npm run evenings -- --base URL --repo PATH [--evenings N] [--concurrency C] [--only a,b] [--seed S] [--out DIR]
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import type { Browser } from "playwright";
import { launchBrowser } from "./browser.ts";
import { Catalogue } from "./leaks.ts";
import { makePlan, type Slot } from "./plan.ts";
import { calibrate, SCENARIOS, type Context } from "./scenarios.ts";
import { summarise } from "./summary.ts";
import type { EveningRecord } from "./types.ts";
import { LocalWorld, type World } from "./world.ts";

export interface RunOptions {
  base: string;
  world: World;
  evenings: number;
  concurrency: number;
  only: string[];
  seed: number;
  out: string;
  log?: (line: string) => void;
}

/** A browser that has played many evenings grows; each is replaced after this many. */
const EVENINGS_PER_BROWSER = 60;

export async function runEvenings(options: RunOptions): Promise<{ passed: boolean; text: string; records: EveningRecord[] }> {
  const { base, world, seed } = options;
  const log = options.log ?? console.log;
  const resultsFile = join(options.out, "evenings.jsonl");
  const startedFile = join(options.out, "started.txt");
  const planFile = join(options.out, "plan.json");
  const screenshotFolder = join(options.out, "screenshots");
  mkdirSync(screenshotFolder, { recursive: true });

  const settings = JSON.stringify({ base, evenings: options.evenings, only: options.only, seed });
  if (existsSync(planFile) && readFileSync(planFile, "utf8") !== settings) throw new Error(`${options.out} holds a run with other settings; choose another --out`);
  writeFileSync(planFile, settings);

  // A failed evening counts as played: resuming continues a run, it does not retry one.
  const lines = (file: string) => (existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean) : []);
  const records = lines(resultsFile).map((l) => JSON.parse(l) as EveningRecord);
  const done = new Set(records.map((r) => r.id.replace(/[a-z]$/, "")));
  const interrupted = new Set(lines(startedFile).filter((id) => !done.has(id)));
  const plan = makePlan(SCENARIOS, options.evenings, seed, options.only);
  const waiting = plan.filter((slot) => !done.has(slot.id));
  log(`${plan.length} places planned, ${done.size} already played${interrupted.size ? `, ${interrupted.size} were cut short and are played again` : ""}`);

  const save = (record: EveningRecord) => {
    records.push(record);
    appendFileSync(resultsFile, `${JSON.stringify(record)}\n`);
  };
  const browsers = new BrowserPool(base);
  // One /64 for each couple, which is what one home has; each run gets its own block.
  const block = (Date.now() >>> 8) & 0xffff;
  const addressOf = (n: number) => `2001:db8:${block.toString(16)}:${(n & 0xffff).toString(16)}::1`;

  try {
    const facts = { questionCount: null as number | null, roughDayOffered: false, catalogue: new Catalogue() };
    const first = await browsers.take();
    const calibration = await calibrate({ id: "calibration", seed, browser: first, base, world, address: addressOf(0), facts, screenshotFolder });
    browsers.giveBack(first);
    log(`Calibration: ${calibration.record.outcome}, ${calibration.questionCount} questions, rough-day choice ${calibration.roughDayOffered ? "offered" : "not offered"}`);
    if (calibration.record.outcome !== "pass") {
      log(calibration.record.failures.concat(calibration.record.leaks.map((l) => `${l.check}: ${l.detail}`)).join("\n"));
      if (calibration.questionCount === 0) return { passed: false, text: "The first evening asked no question, so there is nothing to test yet", records: [calibration.record] };
    }
    facts.questionCount = calibration.questionCount;
    facts.roughDayOffered = calibration.roughDayOffered;

    let stop = false;
    process.once("SIGINT", () => {
      stop = true;
      log("Finishing the evenings under way; run the same command to go on");
    });
    const worker = async () => {
      for (;;) {
        const slot = waiting.shift();
        if (!slot || stop) return;
        appendFileSync(startedFile, `${slot.id}\n`);
        const browser = await browsers.take();
        const played = await playSlot(slot, { id: slot.id, seed: slot.seed, browser, base, world, address: addressOf(Number(slot.id)), facts, screenshotFolder });
        browsers.giveBack(browser);
        for (const record of played) {
          if (interrupted.has(slot.id)) record.resumedAfterInterruption = true;
          save(record);
          if (record.outcome === "fail" || record.outcome === "harness-error") {
            log(`${record.id} ${record.scenario} (${record.variant}): ${record.outcome}: ${(record.failures[0] ?? record.leaks[0]?.detail ?? "").split("\n")[0].slice(0, 220)}`);
          }
        }
        if (done.add(slot.id).size % 100 === 0) log(`${done.size} of ${plan.length} played`);
      }
    };
    await Promise.all(Array.from({ length: options.concurrency }, worker));
    if (calibration.record.outcome !== "pass") records.push(calibration.record);
  } finally {
    await browsers.close();
  }
  const summary = summarise(records, plan.length, new Map(SCENARIOS.map((s) => [s.name, s.expected])));
  writeFileSync(join(options.out, "summary.txt"), summary.text);
  return { ...summary, records };
}

async function playSlot(slot: Slot, context: Context): Promise<EveningRecord[]> {
  return SCENARIOS.find((s) => s.name === slot.scenario)!.play(context);
}

/** Several evenings share a browser process; contexts keep their cookies and storage apart. */
class BrowserPool {
  private readonly base: string;
  private readonly open: { browser: Browser; active: number; played: number }[] = [];

  constructor(base: string) {
    this.base = base;
  }

  async take(): Promise<Browser> {
    let entry = this.open.find((e) => e.active < 6 && e.played < EVENINGS_PER_BROWSER);
    if (!entry) {
      entry = { browser: await launchBrowser(this.base), active: 0, played: 0 };
      this.open.push(entry);
    }
    entry.active++;
    entry.played++;
    return entry.browser;
  }

  giveBack(browser: Browser): void {
    const entry = this.open.find((e) => e.browser === browser)!;
    entry.active--;
    if (entry.active === 0 && entry.played >= EVENINGS_PER_BROWSER) {
      this.open.splice(this.open.indexOf(entry), 1);
      void browser.close();
    }
  }

  async close(): Promise<void> {
    await Promise.all(this.open.map((e) => e.browser.close()));
  }
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      base: { type: "string" },
      repo: { type: "string" },
      db: { type: "string" },
      evenings: { type: "string", default: "20" },
      concurrency: { type: "string", default: "6" },
      only: { type: "string", default: "" },
      seed: { type: "string", default: "1" },
      out: { type: "string" },
      expected: { type: "boolean", default: false },
    },
  });
  if (values.expected) {
    for (const s of SCENARIOS) console.log(`${s.name}\n  ${s.expected}\n`);
    return;
  }
  if (!values.base || !values.repo) throw new Error("Give --base URL and --repo PATH (the checkout whose local database the app uses)");
  const world = new LocalWorld(resolve(values.repo), values.base, values.db);
  const only = values.only.split(",").filter(Boolean);
  const out = resolve(values.out ?? join("runs", `${only.join("+") || "mixed"}-${values.evenings}-${values.seed}`));
  const result = await runEvenings({ base: values.base, world, evenings: Number(values.evenings), concurrency: Number(values.concurrency), only, seed: Number(values.seed), out });
  world.close();
  console.log(`\n${result.text}\n\nResults: ${out}`);
  process.exitCode = result.passed ? 0 : 1;
}

if (import.meta.filename === process.argv[1]) await main();
