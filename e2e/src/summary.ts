// ABOUTME: Turns the results file into the numbers the owner asked for, and the verdict of the run.
// ABOUTME: Medians and extremes come with how many evenings they rest on.
import { beyondTheFilm, differenceLines, inferenceAudit, settlePossible, whatTheLineTells } from "./leaks.ts";
import { TAP_BUDGET } from "./judge.ts";
import type { EveningRecord } from "./types.ts";

/** The app says how two people differ in one of this many fixed sentences. */
const FIXED_LINES = 4;

export interface Summary {
  passed: boolean;
  text: string;
}

export function quantile(values: number[], q: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const at = (sorted.length - 1) * q;
  const low = Math.floor(at);
  return sorted[low] + (sorted[Math.min(low + 1, sorted.length - 1)] - sorted[low]) * (at - low);
}

/**
 * How often shuffling the labels gives medians at least as far apart as these. A small value means the two
 * groups really differ, so a person timing their partner's phone could tell them apart.
 */
export function shuffledMedianTest(one: number[], two: number[], rounds = 2_000): number {
  const gap = (a: number[], b: number[]) => Math.abs(quantile(a, 0.5)! - quantile(b, 0.5)!);
  const seen = gap(one, two);
  const all = [...one, ...two];
  let atLeast = 0;
  for (let r = 0; r < rounds; r++) {
    for (let i = all.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [all[i], all[j]] = [all[j], all[i]];
    }
    if (gap(all.slice(0, one.length), all.slice(one.length)) >= seen) atLeast++;
  }
  return (atLeast + 1) / (rounds + 1);
}

const present = (values: (number | null)[]) => values.filter((v): v is number => v !== null);
const show = (value: number | null, digits = 0) => (value === null ? "-" : value.toFixed(digits));

export function summarise(records: EveningRecord[], planned: number, expected: Map<string, string> = new Map()): Summary {
  const lines: string[] = [];
  const by = (outcome: string) => records.filter((r) => r.outcome === outcome);
  const { cleared, standing } = settlePossible(records);
  const unread = records.reduce((sum, r) => sum + r.unreadBodies, 0);
  const missing = planned - new Set(records.filter((r) => r.scenario !== "calibration").map((r) => r.id.replace(/[a-z]$/, ""))).size;

  lines.push(`Evenings played: ${records.length - by("not-applicable").length} (${planned} planned places, ${Math.max(0, missing)} not played)`);
  lines.push(`Passed ${by("pass").length}, failed ${by("fail").length}, robot broke ${by("harness-error").length}, not applicable ${by("not-applicable").length}`);
  const bothFilms = records.filter((r) => r.filmA && r.filmB);
  lines.push(`Both phones showed a film: ${bothFilms.length}; the same film: ${bothFilms.filter((r) => r.filmA === r.filmB).length}`);
  lines.push(`Stuck: ${records.filter((r) => r.failures.some((f) => f.includes("STUCK"))).length}`);
  const leaks = records.flatMap((r) => r.leaks.filter((l) => l.certainty === "leak").map((l) => ({ id: r.id, l })));
  lines.push(`Leaks: ${leaks.length} in ${new Set(leaks.map((x) => x.id)).size} evenings; answer words in film prose: ${standing.length} unexplained, ${cleared} shown to be plain film description`);
  lines.push(`Bodies the browser could not hand over, so not checked: ${unread}`);

  const undisturbed = records.filter((r) => ["plain", "calibration", "same-guest", "same-instant", "reduced-motion", "narrow"].includes(r.scenario) && r.outcome === "pass");
  const numbers = (label: string, values: number[], digits = 0) =>
    lines.push(`${label}: median ${show(quantile(values, 0.5), digits)}, 95% within ${show(quantile(values, 0.95), digits)}, most ${show(values.length ? Math.max(...values) : null, digits)} (${values.length} evenings)`);
  lines.push("", "Undisturbed evenings:");
  numbers(`  Taps, starting phone (budget ${TAP_BUDGET})`, present(undisturbed.map((r) => r.tapsA)));
  numbers(`  Taps, joining phone (budget ${TAP_BUDGET})`, present(undisturbed.map((r) => r.tapsB)));
  numbers("  Different screens, starting phone", undisturbed.map((r) => r.screensA.length));
  numbers("  Different screens, joining phone", undisturbed.map((r) => r.screensB.length));
  numbers("  Seconds the app adds, link to film on both", present(undisturbed.map((r) => r.addedSeconds)), 2);
  numbers("  Gap between the phones, ms", present(undisturbed.map((r) => r.skewMs)));

  const rough = records.filter((r) => r.scenario === "rough-day" && r.lastTapToFilmMs !== null);
  const [used, unused] = [rough.filter((r) => r.id.endsWith("c")), rough.filter((r) => !r.id.endsWith("c"))].map((g) => present(g.map((r) => r.lastTapToFilmMs)));
  if (used.length >= 10 && unused.length >= 10) {
    const p = shuffledMedianTest(used, unused);
    lines.push("", `Rough day and time to the film: median ${show(quantile(used, 0.5))} ms with, ${show(quantile(unused, 0.5))} ms without; a gap this size arises by luck ${(p * 100).toFixed(1)}% of the time`);
    if (p < 0.001) lines.push("  THE TIMING DIFFERS: treat as a leak until explained");
  }

  lines.push("", "Scenario                 played  passed  failed  broke");
  for (const [name, group] of [...Map.groupBy(records, (r) => r.scenario)].sort(([a], [b]) => a.localeCompare(b))) {
    const n = (o: string) => String(group.filter((r) => r.outcome === o).length).padStart(8);
    lines.push(`${name.padEnd(22)}${String(group.length).padStart(8)}${n("pass")}${n("fail")}${n("harness-error").slice(1)}`);
  }

  const reasons = Map.groupBy(records.flatMap((r) => r.failures.map((f) => ({ id: r.id, scenario: r.scenario, f: f.replace(/\d+/g, "#").replace(/"[^"]*"/g, '"…"').slice(0, 160), full: f }))), (x) => `${x.scenario}: ${x.f}`);
  if (reasons.size > 0) {
    lines.push("", "Failures, most frequent first:");
    for (const [, group] of [...reasons].sort((a, b) => b[1].length - a[1].length).slice(0, 40)) {
      lines.push(`  ${group.length} x ${group[0].scenario} (${group.slice(0, 3).map((x) => x.id).join(", ")}): ${group[0].full.split("\n")[0].slice(0, 260)}`);
      const wanted = expected.get(group[0].scenario);
      if (wanted) lines.push(`      expected: ${wanted}`);
    }
  }
  if (leaks.length > 0) {
    lines.push("", "Leaks:");
    for (const [, group] of [...Map.groupBy(leaks, (x) => `${x.l.check} ${x.l.to} ${x.l.source.split("?")[0]}`)].slice(0, 40)) {
      lines.push(`  ${group.length} x ${group[0].l.check}, to ${group[0].l.to}, in ${group[0].l.source} (${group.slice(0, 3).map((x) => x.id).join(", ")}): ${group[0].l.detail.slice(0, 260)}`);
    }
  }
  if (standing.length > 0) {
    lines.push("", "Answer words in film prose never seen without that answer (a person must read these):");
    for (const { id, finding } of standing.slice(0, 20)) lines.push(`  ${id} to ${finding.to}: ${finding.detail.slice(0, 220)}`);
  }
  const differences = differenceLines(records);
  if (differences.size > 0) {
    lines.push("", `Sentences shown about how the two differ: ${differences.size} (at most ${FIXED_LINES} allowed)`);
    for (const [line, times] of [...differences].slice(0, 12)) lines.push(`  ${times} x ${line}`);
  }
  const telling = whatTheLineTells(records).filter((t) => t.withLine >= t.without + 0.15);
  if (telling.length > 0) {
    lines.push("  What such a sentence adds to a guess at the other person's answer (for judgement; 100% would give it away):");
    for (const t of telling.slice(0, 16)) lines.push(`    "${t.line}" to someone who chose "${t.own}": they chose "${t.guess}" ${Math.round(t.withLine * 100)}% of the time, ${Math.round(t.without * 100)}% without the sentence (${t.evenings} seen)`);
  }
  const beyond = beyondTheFilm(records);
  if (beyond.length > 0) {
    lines.push("", "Fields that differed between evenings with the same film and alternatives (for judgement):");
    for (const b of beyond.slice(0, 20)) lines.push(`  ${b.place}, for ${b.films} films: ${b.example}`);
  }
  const inferred = inferenceAudit(records);
  if (inferred.length > 0) {
    lines.push("", "Answers a reader could work out from what their own phone shows (for judgement: the film must depend on both people):");
    for (const i of inferred.slice(0, 20)) lines.push(`  phone ${i.viewer}, from ${i.from}: "${i.question}" was always "${i.option}" in ${i.evenings} evenings showing: ${i.shown}`);
  }

  const passed = by("fail").length === 0 && by("harness-error").length === 0 && leaks.length === 0 && standing.length === 0 && missing <= 0 && unread === 0 && differences.size <= FIXED_LINES;
  lines.push("", passed ? "PASS" : "FAIL");
  return { passed, text: lines.join("\n") };
}
