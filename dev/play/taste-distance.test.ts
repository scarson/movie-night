// ABOUTME: Tests for the "how far apart" number shown beside the gap, and that no finer scale of
// ABOUTME: steps apart is safe there. Run: npx vitest run --config dev/play/vitest.config.mts

import { describe, expect, it } from "vitest";
import { tasteGap } from "@/lib/taste-gap";
import { ALL_ANSWERS, certainAnswers } from "@/test/possible-answers";
import { FAMILIARITIES, LENGTHS, MOODS, type EveningAnswers } from "@/types/evening";
import { tasteDistance } from "./taste-distance";

const TASTE_QUESTIONS = ["length", "mood", "familiarity"] as const;
/** The 36 sets of answers that differ in taste; a veto never affects the number. */
const TASTES = ALL_ANSWERS.filter(({ veto }) => veto === "none");
const name = (answers: EveningAnswers) => TASTE_QUESTIONS.map((question) => answers[question]).join("/");

/** Steps apart on each question, added up with a weight for each. Mood has a third step that may count. */
function weightedSteps(weights: readonly number[], mostSteps: number) {
  return (first: EveningAnswers, second: EveningAnswers) =>
    [LENGTHS, MOODS, FAMILIARITIES].reduce((sum, scale, index) => {
      const place = (answers: EveningAnswers) =>
        (scale as readonly string[]).indexOf(answers[TASTE_QUESTIONS[index]]);
      return sum + weights[index] * Math.min(mostSteps, Math.abs(place(first) - place(second)));
    }, 0);
}

describe("tasteDistance", () => {
  it("is 1 for two people who are close and 2 for everyone else", () => {
    for (const first of TASTES) {
      for (const second of TASTES) {
        expect(tasteDistance(first, second)).toBe(tasteGap(first, second) === "close" ? 1 : 2);
      }
    }
  });

  it("is the same whichever person comes first", () => {
    const lopsided = TASTES.flatMap((first) =>
      TASTES.filter((second) => tasteDistance(first, second) !== tasteDistance(second, first)).map(name)
    );
    expect(lopsided).toEqual([]);
  });

  it("leaves at least two answers open on every question when shown with the gap", () => {
    expect(certainAnswers((viewer, other) => `${tasteGap(viewer, other)} ${tasteDistance(viewer, other)}`)).toEqual([]);
  });
});

describe("why the number is not finer", () => {
  // A scale with many levels is safe only if it stays safe with levels merged, because
  // merging leaves more answers possible. So one cut, into nearer and further, is enough to test.
  const weightings = [1, 2, 3].flatMap((length) =>
    [1, 2, 3].flatMap((mood) => [1, 2, 3].map((familiarity) => [length, mood, familiarity]))
  );

  // Several hundred cuts, each over every pair of answers, take a few seconds.
  it.each([2, 3])("every cut of the steps apart, counting up to %i each, gives an answer away", { timeout: 30_000 }, (mostSteps) => {
    const safe: string[] = [];
    let tried = 0;
    for (const weights of weightings) {
      const steps = weightedSteps(weights, mostSteps);
      const apart = TASTES.flatMap((first) =>
        TASTES.filter((second) => tasteGap(first, second) !== "close").map((second) => steps(first, second))
      );
      // The lowest total cannot be cut off from below, so it is left out.
      for (const cut of [...new Set(apart)].sort((a, b) => a - b).slice(1)) {
        tried++;
        const leaks = certainAnswers((viewer, other) => {
          const gap = tasteGap(viewer, other);
          return gap === "close" ? gap : `${gap} ${steps(viewer, other) < cut ? "nearer" : "further"}`;
        });
        if (leaks.length === 0) safe.push(`weights ${weights}, cut at ${cut}`);
      }
    }
    expect(tried).toBeGreaterThan(100);
    expect(safe).toEqual([]);
  });
});
