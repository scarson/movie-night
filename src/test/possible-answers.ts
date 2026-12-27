// ABOUTME: Every set of answers a person can give, and what a viewer could still believe about the
// ABOUTME: other person's answers after being shown something computed from both.

import { FAMILIARITIES, LENGTHS, MOODS, VETOES, type EveningAnswers } from "@/types/evening";

export const QUESTIONS = ["length", "mood", "familiarity", "veto"] as const;

export const ALL_ANSWERS: readonly EveningAnswers[] = LENGTHS.flatMap((length) =>
  MOODS.flatMap((mood) =>
    FAMILIARITIES.flatMap((familiarity) =>
      VETOES.map((veto) => ({ length, mood, familiarity, veto }))
    )
  )
);

/** What both people are shown, computed from both sets of answers. */
export type Shown = (viewer: EveningAnswers, other: EveningAnswers) => string | number;

/** The other person's possible answers, grouped by what the viewer is shown. */
export function possibleOthers(
  viewer: EveningAnswers,
  shown: Shown
): Map<string | number, EveningAnswers[]> {
  const groups = new Map<string | number, EveningAnswers[]>();
  for (const other of ALL_ANSWERS) {
    const seen = shown(viewer, other);
    const group = groups.get(seen);
    if (group) group.push(other);
    else groups.set(seen, [other]);
  }
  return groups;
}

/**
 * Every case in which a viewer who knows their own answers could name one of the
 * other person's answers for certain. Empty means the privacy property holds.
 */
export function certainAnswers(shown: Shown): string[] {
  const certain: string[] = [];
  for (const viewer of ALL_ANSWERS) {
    for (const [seen, others] of possibleOthers(viewer, shown)) {
      for (const question of QUESTIONS) {
        const left = new Set(others.map((other) => other[question]));
        if (left.size < 2) {
          certain.push(`${Object.values(viewer).join("/")} shown ${seen}: ${question} is ${[...left]}`);
        }
      }
    }
  }
  return certain;
}

/**
 * The best a viewer can ever do at guessing one answer: the highest share a single
 * answer holds among the possibilities, over every viewer and everything shown.
 */
export function surestGuess(shown: Shown): number {
  let surest = 0;
  for (const viewer of ALL_ANSWERS) {
    for (const others of possibleOthers(viewer, shown).values()) {
      for (const question of QUESTIONS) {
        const counts = new Map<string, number>();
        for (const other of others) {
          counts.set(other[question], (counts.get(other[question]) ?? 0) + 1);
        }
        surest = Math.max(surest, Math.max(...counts.values()) / others.length);
      }
    }
  }
  return surest;
}
