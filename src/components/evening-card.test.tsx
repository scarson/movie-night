// @vitest-environment jsdom
// ABOUTME: Tests for the shared card on the page — its words, that a long title is never cut, that
// ABOUTME: it shows no number by default, and its text contrast over the light behind it.
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { EveningCard } from "@/components/evening-card";
import { BEAM_PEAK, CARD_LIGHT, type CardFilm } from "@/lib/card-image";
import { TASTE_GAPS } from "@/types/evening";
import { gapSentence } from "@/lib/taste-gap";
import { composite, contrastRatio, TOKENS } from "@/test/contrast";

const PIRATES: CardFilm = {
  title: "Pirates of the Caribbean: The Curse of the Black Pearl",
  year: 2003,
  minutes: 143,
  genres: ["adventure", "fantasy"],
  directors: ["Gore Verbinski"],
};

describe("EveningCard", () => {
  it.each(TASTE_GAPS)("shows the film and the one line for gap %s", (gap) => {
    render(<EveningCard film={PIRATES} gap={gap} />);
    expect(screen.getByText(PIRATES.title)).toBeTruthy();
    expect(screen.getByText("Adventure and fantasy, 2003, 143 minutes")).toBeTruthy();
    expect(screen.getByText("Directed by Gore Verbinski")).toBeTruthy();
    expect(screen.getByText(gapSentence(gap))).toBeTruthy();
    expect(screen.getByText("Your turn.")).toBeTruthy();
  });

  it("never cuts a title: the card may grow, and nothing truncates or hides", () => {
    // jsdom has no layout. These classes are what lets the card grow; the measurements
    // at 320px and 375px are taken in a real browser.
    const { container } = render(<EveningCard film={PIRATES} gap="mood" />);
    const classes = [...container.querySelectorAll("*")].map((el) => el.getAttribute("class") ?? "").join(" ");
    expect(classes).not.toMatch(/truncate|line-clamp|overflow-hidden|text-ellipsis|whitespace-nowrap/);
    expect(classes).toContain("aspect-[4/5]");
    expect(screen.getByText(PIRATES.title).className).toContain("break-words");
  });

  it("shows no number unless it is given one", () => {
    const { container, rerender } = render(<EveningCard film={PIRATES} gap="mood" />);
    expect(container.textContent).not.toMatch(/of [0-9]/);
    rerender(<EveningCard film={PIRATES} gap="mood" apart={2} />);
    expect(container.textContent).toContain("2 of 2 apart");
  });

  it("asks for no picture from anywhere", () => {
    const { container } = render(<EveningCard film={PIRATES} gap="mood" />);
    expect(container.querySelector("img")).toBeNull();
    for (const [, address] of container.innerHTML.matchAll(/url\((?:&quot;|")([^&"]+)/g)) {
      expect(address).toMatch(/^data:/);
    }
  });

});

describe("EveningCard contrast", () => {
  it("lights the picture with the design system's own amber and cream", () => {
    expect(BEAM_PEAK.slice(0, 7)).toBe(TOKENS.amber);
    const colors = decodeURIComponent(CARD_LIGHT).match(/#[0-9a-f]{6}/g);
    expect(new Set(colors)).toEqual(new Set([TOKENS.amber, TOKENS.cream]));
  });

  /** The brightest the picture gets: both beams at full strength on top of each other. */
  const brightest = composite(BEAM_PEAK, composite(BEAM_PEAK, TOKENS.charcoal));

  it.each([
    ["the title", "warm-white", brightest],
    ["the lead and the facts", "cream", brightest],
    ["the taste line", "cream", TOKENS.midnight],
    ["the send-off", "amber", TOKENS.midnight],
    ["the app's name", "ash", TOKENS.midnight],
  ])("%s clears 4.5:1 where it is hardest to read", (_what, token, backdrop) => {
    expect(contrastRatio(TOKENS[token], backdrop)).toBeGreaterThanOrEqual(4.5);
  });
});
