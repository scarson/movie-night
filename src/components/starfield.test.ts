// ABOUTME: Contrast of every text colour used over the starfield, taken where its amber glow is strongest.
// ABOUTME: Automated page checks cannot measure text over a gradient, so the worst case is computed here.
import { describe, expect, it } from "vitest";
import { composite, contrastRatio, TOKENS } from "@/test/contrast";

describe("text over the starfield", () => {
  const brightest = composite(TOKENS["amber-glow"], TOKENS.midnight);

  it.each(["warm-white", "cream", "ash", "amber"])("%s clears 4.5:1 at the brightest point", (token) => {
    expect(contrastRatio(TOKENS[token], brightest)).toBeGreaterThanOrEqual(4.5);
  });
});
