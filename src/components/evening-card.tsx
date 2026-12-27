// ABOUTME: The card one couple sends another — a film frame with the title set as its title card,
// ABOUTME: and the one line about where two tastes differ below the picture, where subtitles go.

import { CARD_LIGHT, FURTHEST_APART, cardCopy, titleScale, type CardFilm } from "@/lib/card-image";
import type { TasteGap } from "@/types/evening";

/**
 * Sizes are shares of the card's own width (`cqw`), so the card keeps its
 * proportions from a phone preview to a desktop, with 14px as the floor for text.
 * The 4:5 shape is a minimum: a card too narrow for its words grows taller.
 */
export function EveningCard({ film, gap, apart }: { film: CardFilm; gap: TasteGap; apart?: number }) {
  const copy = cardCopy(film, gap);
  return (
    <div className="@container w-full">
      <div className="flex aspect-[4/5] flex-col overflow-clip rounded-tag bg-midnight text-cream">
        <div
          className="flex flex-1 flex-col bg-charcoal bg-[length:100%_auto] bg-top bg-no-repeat px-[7.4cqw] pb-[5cqw] pt-[6.4cqw]"
          style={{ backgroundImage: `url("${CARD_LIGHT}")` }}
        >
          <div className="flex items-start justify-between gap-md">
            <p className="text-[max(0.875rem,4.1cqw)]/snug font-medium">{copy.lead}</p>
            {apart !== undefined && (
              <p className="text-center text-[max(0.875rem,3.4cqw)]/snug">
                <span className="block font-display text-[14cqw]/none font-extrabold italic text-warm-white">
                  {apart}
                </span>{" "}
                of {FURTHEST_APART} apart
              </p>
            )}
          </div>
          <p
            className="mt-auto break-words pt-md font-display font-extrabold italic text-balance text-warm-white"
            style={{
              fontSize: `${(titleScale(copy.title) * 100).toFixed(2)}cqw`,
              lineHeight: 1.02,
              // The display cut at every size, as the picture has it.
              fontVariationSettings: '"opsz" 144',
            }}
          >
            {copy.title}
          </p>
          <div className="mt-[3.4cqw] text-[max(0.875rem,3.7cqw)]/snug font-medium">
            {copy.facts.map((fact) => (
              <p key={fact}>{fact}</p>
            ))}
          </div>
        </div>
        <div className="px-[7.4cqw] pb-[5.4cqw] pt-[4.4cqw]">
          <p className="text-balance text-[max(1rem,4.4cqw)]/snug font-medium">{copy.gap}</p>
          <div className="mt-[4.4cqw] flex items-baseline justify-between gap-md">
            <p className="font-display text-[max(1.25rem,5.6cqw)]/tight font-extrabold italic text-amber">
              {copy.sendOff}
            </p>
            <p className="text-[max(0.875rem,3.3cqw)] text-ash">Movie Night</p>
          </div>
        </div>
      </div>
    </div>
  );
}
