// ABOUTME: Plays real two-browser evenings against the stand-in app, sound and then broken in one way at a time.
// ABOUTME: The harness must pass the sound one and fail each broken one for the right reason.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { runEvenings } from "../src/run.ts";
import { startFakeApp, type Defect } from "./fake-app.ts";

async function play(defects: Defect[], only: string[], evenings: number) {
  const app = await startFakeApp(defects);
  const out = mkdtempSync(join(tmpdir(), "blind-selftest-"));
  try {
    return await runEvenings({ base: app.base, world: app.world, evenings, concurrency: 8, only, seed: 11, out, log: () => {} });
  } finally {
    await app.close();
    rmSync(out, { recursive: true, force: true });
  }
}

test("a sound app passes every scenario", async () => {
  const { passed, text } = await play([], [], 30);
  assert.ok(passed, text);
});

/** Enough that the two people almost surely differ in some: one evening with equal answers shows no leak. */
const EVENINGS = 12;

/** The defects, a scenario that should notice it, and words the report must contain. */
const CASES: [Defect[], string, RegExp][] = [
  [["partner-answers"], "plain", /x answer value/],
  [["progress"], "answers-differ", /x progress/],
  [["reason"], "plain", /Answer words in film prose never seen/],
  [["rough-field"], "rough-day", /x (rough day|evenings compared)/],
  [["disguised"], "answers-differ", /x evenings compared/],
  [["header"], "plain", /x answer words.* in headers/],
  [["partner-answers", "console"], "plain", /x answer value.* in console/],
  [["card-link"], "card-link", /to the card/],
  [["stuck"], "plain", /STUCK/],
  [["different-film"], "plain", /Different films/],
  [["late"], "plain", /ms apart/],
  [["three-seats"], "seat-race", /rivals got the one seat/],
  [["double-tap"], "double-tap", /answered \d of 4 questions|evening closed/],
  [["loses-answers"], "refresh-answering", /refresh|answer was lost/],
  [["sign-in-early"], "plain", /before the film/],
  [["poster"], "plain", /another site: image\.tmdb\.org/],
];

test("a number that comes with the film and depends on more than the film is pointed out", async () => {
  const { text } = await play(["derived"], ["plain"], 80);
  assert.match(text, /same film and alternatives[^]*film\.v/);
});

describe("a broken app fails", { concurrency: 3 }, () => {
  for (const [defects, scenario, reason] of CASES) {
    test(`${defects.join(" and ")}, noticed by ${scenario}`, async () => {
      const { passed, text } = await play(defects, [scenario], EVENINGS);
      assert.equal(passed, false, text);
      assert.match(text, reason);
    });
  }
});
