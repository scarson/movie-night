// ABOUTME: The frame every evening screen shares — the 680px column, and a heading that takes
// ABOUTME: focus when its screen appears, so a screen reader starts at what just changed.
"use client";

import { createContext, useContext, useEffect, useRef, type RefObject } from "react";

/**
 * Set when several evenings share one page: the element that bounds this one.
 * Its headings then take focus only from inside it, or from nowhere.
 */
export const FocusBounds = createContext<RefObject<HTMLElement | null> | null>(null);

export const screenClasses = "mx-auto w-full max-w-[680px] px-md pb-2xl pt-xl";

export const screenHeadingClasses =
  "font-display text-[1.75rem]/[1.2] font-extrabold italic text-warm-white sm:text-[2.5rem]/[1.15]";

export function ScreenHeading({
  children,
  className = screenHeadingClasses,
  describedBy,
  stage,
}: {
  children: React.ReactNode;
  className?: string;
  describedBy?: string;
  /** Changes when the screen changes in place, which can remove the control that had focus. */
  stage?: string;
}) {
  const ref = useRef<HTMLHeadingElement>(null);
  const bounds = useContext(FocusBounds);

  useEffect(() => {
    const focused = document.activeElement;
    const inUseElsewhere =
      bounds !== null && focused !== null && focused !== document.body && !bounds.current?.contains(focused);
    if (!inUseElsewhere) ref.current?.focus({ preventScroll: bounds !== null });
  }, [bounds]);

  useEffect(() => {
    if (document.activeElement === document.body) ref.current?.focus({ preventScroll: bounds !== null });
  }, [bounds, stage]);

  // The heading is not a control, so the ring the browser may draw on it when a
  // page opens would only suggest that it is one. `!` because the global
  // :focus-visible rule sits outside Tailwind's layers.
  return (
    <h1 ref={ref} tabIndex={-1} aria-describedby={describedBy} className={`outline-none! ${className}`}>
      {children}
    </h1>
  );
}
