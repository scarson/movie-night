// ABOUTME: Names the one question on which two people's tastes differ most, or "close", and the
// ABOUTME: sentence for it. Says too little for either person to be sure what the other answered.

import { FAMILIARITIES, LENGTHS, MOODS, type EveningAnswers, type TasteGap } from "@/types/evening";

const GAP_QUESTIONS = ["length", "mood", "familiarity"] as const;

/** Two steps and three count the same, so mood does not win more often for having a fourth answer. */
const FAR_APART = 2;

/** The answers in each list run from one end to the other, so places apart are steps in taste. */
function places(answers: EveningAnswers): Record<(typeof GAP_QUESTIONS)[number], number> {
  return {
    length: LENGTHS.indexOf(answers.length),
    mood: MOODS.indexOf(answers.mood),
    familiarity: FAMILIARITIES.indexOf(answers.familiarity),
  };
}

/**
 * The rule:
 * - on each question, count the steps between the two answers, up to two;
 * - with at most one step in total, the two are "close";
 * - otherwise name the question with the most steps. When several share the most,
 *   the shorter length and the further-out familiarity decide which is named.
 *
 * "Close" covers more than identical answers, and that tie rule was chosen because
 * it leaves two or more possible answers on every question for every viewer.
 * Naming tied questions in a fixed order does not: it would let a viewer who chose
 * a middle answer work out the others. What either person ruled out takes no part.
 */
export function tasteGap(first: EveningAnswers, second: EveningAnswers): TasteGap {
  const a = places(first);
  const b = places(second);
  const steps = GAP_QUESTIONS.map((question) => Math.min(FAR_APART, Math.abs(a[question] - b[question])));
  if (steps.reduce((sum, step) => sum + step, 0) <= 1) return "close";

  const most = Math.max(...steps);
  const tied = GAP_QUESTIONS.filter((_, index) => steps[index] === most);
  const turn = Math.min(a.length, b.length) + Math.max(a.familiarity, b.familiarity);
  return tied[turn % tied.length];
}

const SENTENCES: Record<TasteGap, string> = {
  length: "Furthest apart on how long a film should be.",
  mood: "Furthest apart on the mood of the evening.",
  familiarity: "Furthest apart on how far to stray from the usual.",
  close: "Nothing much to argue about tonight.",
};

/** Names nobody, so it reads right on both phones and on a card sent to other people. */
export function gapSentence(gap: TasteGap): string {
  return SENTENCES[gap];
}
