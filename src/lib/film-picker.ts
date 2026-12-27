// ABOUTME: Chooses one film and two alternatives from two people's answers, by hand-written rules
// ABOUTME: over Wikidata facts. The one function a better matcher would replace.

import type { EveningAnswers, EveningResult } from "@/types/evening";

export function pickEvening(first: EveningAnswers, second: EveningAnswers): EveningResult {
  throw new Error(`no picker yet for ${first.mood} and ${second.mood}`);
}
