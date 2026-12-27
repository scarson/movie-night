// ABOUTME: Summarises results files again, alone or several runs together, without playing anything.
// ABOUTME: Usage: npx tsx src/report.ts runs/one [runs/two ...]
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { makePlan } from "./plan.ts";
import { SCENARIOS } from "./scenarios.ts";
import { summarise } from "./summary.ts";
import type { EveningRecord } from "./types.ts";

const records: EveningRecord[] = [];
let planned = 0;
for (const run of process.argv.slice(2)) {
  const plan = JSON.parse(readFileSync(join(run, "plan.json"), "utf8")) as { evenings: number; only: string[]; seed: number };
  planned += makePlan(SCENARIOS, plan.evenings, plan.seed, plan.only).length;
  for (const line of readFileSync(join(run, "evenings.jsonl"), "utf8").split("\n").filter(Boolean)) {
    const record = JSON.parse(line) as EveningRecord;
    records.push({ ...record, id: `${basename(run)}/${record.id}` });
  }
}
console.log(summarise(records, planned, new Map(SCENARIOS.map((s) => [s.name, s.expected]))).text);
