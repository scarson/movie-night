// ABOUTME: One question of the evening — a tap answers it and moves on.
// ABOUTME: Taps in the first moments are ignored, so a double tap cannot answer the next question.
"use client";

import { useEffect, useId, useRef } from "react";
import { outlinedControlClasses } from "@/components/control-classes";
import { ScreenHeading, screenClasses } from "@/components/evening/screen";

/** Longer than a double tap, shorter than reading the shortest answer. */
const SETTLE_MS = 350;

const CHOSEN_CLASSES =
  "rounded-control border border-amber bg-amber-glow text-cream transition-colors duration-100 hover:border-cream";

export interface QuestionScreenProps {
  number: number;
  of: number;
  prompt: string;
  options: readonly { value: string; label: string }[];
  /** The answer already given, when the person came back to change it. */
  chosen?: string;
  onAnswer: (value: string) => void;
  onBack?: () => void;
}

export function QuestionScreen({ number, of, prompt, options, chosen, onAnswer, onBack }: QuestionScreenProps) {
  const progressId = useId();
  // Not yet on the screen, so nothing is old enough to press.
  const shownAt = useRef(Infinity);
  useEffect(() => {
    shownAt.current = performance.now();
  }, []);

  const settled = (action: () => void) => () => {
    if (performance.now() - shownAt.current >= SETTLE_MS) action();
  };

  return (
    <div className={screenClasses}>
      <p id={progressId} className="text-base tabular-nums text-ash">
        {number} of {of}
      </p>
      <div className="mt-sm min-h-[2.4em] text-[1.75rem]/[1.2] sm:min-h-0">
        <ScreenHeading describedBy={progressId}>{prompt}</ScreenHeading>
      </div>
      <ul className="mt-lg space-y-md">
        {options.map(({ value, label }) => (
          <li key={value}>
            <button
              type="button"
              onClick={settled(() => onAnswer(value))}
              className={`flex min-h-14 w-full touch-manipulation items-center justify-between gap-md px-lg py-sm text-left text-xl ${
                value === chosen ? CHOSEN_CLASSES : outlinedControlClasses
              }`}
            >
              {label}
              {value === chosen && (
                <>
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    className="size-5 shrink-0 text-amber"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                  <span className="sr-only">(your answer)</span>
                </>
              )}
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-lg flex min-h-11 items-center justify-between gap-md">
        <p className="text-sm text-ash">Only you see your answers.</p>
        {onBack && (
          <button
            type="button"
            onClick={settled(onBack)}
            className="inline-flex min-h-11 min-w-11 touch-manipulation items-center justify-center text-base font-medium text-amber hover:text-warm-white"
          >
            Back
          </button>
        )}
      </div>
    </div>
  );
}
