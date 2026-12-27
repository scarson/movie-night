// ABOUTME: Tests for the sentence shown under a film: true to its facts, grammatical for every film
// ABOUTME: on the list, varied, and with no opinion of the film or hint at anyone's answers.

import { describe, expect, it } from "vitest";
import { filmReason } from "@/lib/film-reason";
import { GUEST_FILMS } from "@/lib/guest-films";
import type { GuestFilm } from "@/types/evening";

const film = (changes: Partial<GuestFilm> = {}): GuestFilm => ({
  id: "Q1",
  title: "A Film",
  year: 1994,
  minutes: 110,
  genres: ["drama"],
  countries: ["France"],
  language: "English",
  directors: ["Agnès Varda"],
  sitelinks: 50,
  ...changes,
});

const kindOf = (...genres: string[]) => filmReason(film({ genres }));

describe("filmReason", () => {
  it("names the kind of film from its genres", () => {
    expect(kindOf("comedy", "animation", "musical")).toContain("animated musical");
    expect(kindOf("comedy", "romance")).toContain("romantic comedy");
    expect(kindOf("drama", "war", "history")).toContain("war drama");
    expect(kindOf("drama", "crime")).toContain("crime drama");
    expect(kindOf("science fiction", "adventure")).toContain("science fiction adventure");
    expect(kindOf("western", "action")).toContain("western");
  });

  it("does not call a war film a musical because music is one of its genres", () => {
    expect(kindOf("drama", "musical", "war", "history")).toContain("war drama");
  });

  it("says when a film is not in English, and in which language", () => {
    expect(filmReason(film({ language: "French" }))).toContain("in French");
    expect(filmReason(film())).not.toContain("English");
  });

  it.each([
    [1948, "the forties"],
    [1973, "the seventies"],
    [1999, "the nineties"],
    [2004, "the 2000s"],
    [2019, "the 2010s"],
    [2023, "the 2020s"],
  ])("dates a film of %i to %s", (year, era) => {
    expect(filmReason(film({ year }))).toContain(era);
  });

  it.each([
    [75, "under an hour and a half"],
    [89, "under an hour and a half"],
    [90, "about an hour and a half"],
    [99, "about an hour and a half"],
    [100, "under two hours"],
    [115, "under two hours"],
    [116, "about two hours"],
    [124, "about two hours"],
    [125, "over two hours"],
    [139, "over two hours"],
    [140, "about two and a half hours"],
    [159, "about two and a half hours"],
    [160, "over two and a half hours"],
    [171, "over two and a half hours"],
    [172, "about three hours"],
    [189, "about three hours"],
    [190, "over three hours"],
  ])("describes %i minutes as %s", (minutes, length) => {
    expect(filmReason(film({ minutes })).toLowerCase()).toContain(length);
  });

  it("gives the same film the same sentence every time", () => {
    expect(filmReason(film())).toBe(filmReason(film()));
  });

  it("still makes a sentence for a film with no known genre or director", () => {
    for (let n = 0; n < 12; n++) {
      expect(filmReason(film({ id: `Q${n}`, genres: [], directors: [] }))).toMatch(/\ba film\b/i);
    }
  });
});

describe("filmReason over the whole list", () => {
  const sentences = GUEST_FILMS.map((entry) => ({ entry, text: filmReason(entry) }));

  it("is one clean sentence under 110 characters for every film", () => {
    const wrong = sentences.filter(
      ({ text }) =>
        text.length >= 110 ||
        !/^[A-Z].*[^.\s]\.$/.test(text) ||
        /undefined|null|NaN|\s\s|\s[,.:]|[!?]/.test(text)
    );
    expect(wrong).toEqual([]);
  });

  it("uses a and an correctly", () => {
    const wrong = sentences.filter(({ text }) => /\ba [aeiou]|\ban [^aeiouh]/i.test(text));
    expect(wrong).toEqual([]);
  });

  it("passes no judgement and speaks of nobody's wishes", () => {
    const banned =
      /\b(best|great|classic|perfect|beloved|masterpiece|must|good|loved|famous|match|score|for you|you|your|both|wanted|asked|picked|chosen|because)\b|%/i;
    expect(sentences.filter(({ text }) => banned.test(text))).toEqual([]);
  });

  it("does not read as one template", () => {
    const openings = new Map<string, number>();
    for (const { text } of sentences) {
      const opening = text.split(" ").slice(0, 2).join(" ");
      openings.set(opening, (openings.get(opening) ?? 0) + 1);
    }
    expect(Math.max(...openings.values()) / sentences.length).toBeLessThan(0.3);
    expect(new Set(sentences.map(({ text }) => text)).size / sentences.length).toBeGreaterThan(0.8);
  });
});
