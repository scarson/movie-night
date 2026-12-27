// ABOUTME: A "how far apart" number for a card variant, shown together with the taste gap.
// ABOUTME: It has two values because any finer number would give one of the answers away.

import { tasteGap } from "@/lib/taste-gap";
import type { EveningAnswers } from "@/types/evening";

/** 1 when two people are close, 2 when they are not. */
export function tasteDistance(first: EveningAnswers, second: EveningAnswers): 1 | 2 {
  return tasteGap(first, second) === "close" ? 1 : 2;
}
