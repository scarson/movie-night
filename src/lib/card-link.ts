// ABOUTME: The address of a shared card. It holds a film id and which taste differed most, and
// ABOUTME: nothing about who played or what they answered, so it needs no stored evening.

import { TASTE_GAPS, type EveningResult, type TasteGap } from "@/types/evening";

const FILM_ID_SHAPE = /^Q[0-9]+$/;

export interface CardContents {
  filmId: string;
  gap: TasteGap;
}

export function cardPath(result: EveningResult): string {
  return `/card?${new URLSearchParams({ film: result.film.id, gap: result.gap })}`;
}

/** What a card address names, or null unless both parts are ones the app could have written. */
export function readCard(params: Record<string, string | string[] | undefined>): CardContents | null {
  const { film } = params;
  const gap = TASTE_GAPS.find((known) => known === params.gap);
  if (typeof film !== "string" || !FILM_ID_SHAPE.test(film) || gap === undefined) return null;
  return { filmId: film, gap };
}

/** The words a card travels with: the share text and the title of its link preview. */
export function cardMessage(title: string): string {
  return `We're watching ${title} tonight. Your turn.`;
}
