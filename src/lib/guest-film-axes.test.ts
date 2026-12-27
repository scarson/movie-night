// ABOUTME: Tests for the rule that turns a film's genres, running time and fame into picker axes.
// ABOUTME: Covers the ends of each axis, averaging across genres, length adjustment and bucket edges.
import { describe, expect, it } from "vitest";
import { GUEST_FILM_GENRES, filmAxes } from "./guest-film-axes";

const film = (genres: string[], minutes = 115, sitelinks = 50) => ({ genres, minutes, sitelinks });

describe("filmAxes tone", () => {
  it("puts a pure comedy at the light end and a pure horror film at the dark end", () => {
    expect(filmAxes(film(["comedy"])).tone).toBe(-2);
    expect(filmAxes(film(["horror"])).tone).toBe(2);
  });

  it("averages the genres, so a comedy drama sits between a comedy and a drama", () => {
    const { tone } = filmAxes(film(["comedy", "drama"]));
    expect(tone).toBe(-0.5);
    expect(tone).toBeGreaterThan(filmAxes(film(["comedy"])).tone);
    expect(tone).toBeLessThan(filmAxes(film(["drama"])).tone);
  });

  it("rounds to one decimal", () => {
    expect(filmAxes(film(["horror", "thriller", "mystery"])).tone).toBe(1.3);
  });

  it("does not depend on the running time or the order of the genres", () => {
    expect(filmAxes(film(["drama", "comedy"], 180)).tone).toBe(filmAxes(film(["comedy", "drama"], 90)).tone);
  });
});

describe("filmAxes pace", () => {
  it("puts action at the intense end and romance on the gentle side", () => {
    expect(filmAxes(film(["action"])).pace).toBe(2);
    expect(filmAxes(film(["romance"])).pace).toBe(-1);
  });

  it("makes a film of 95 minutes or less half a step more intense", () => {
    expect(filmAxes(film(["comedy"], 95)).pace).toBe(0.5);
    expect(filmAxes(film(["comedy"], 96)).pace).toBe(0);
  });

  it("makes a film of 150 minutes or more half a step gentler", () => {
    expect(filmAxes(film(["drama"], 150)).pace).toBe(-1.5);
    expect(filmAxes(film(["drama"], 149)).pace).toBe(-1);
  });

  it("stays within the axis when the length adjustment would pass the end", () => {
    expect(filmAxes(film(["action"], 80)).pace).toBe(2);
  });
});

describe("filmAxes familiarity", () => {
  it("buckets the sitelink count at 60 and 80", () => {
    const familiarity = (sitelinks: number) => filmAxes(film(["drama"], 115, sitelinks)).familiarity;
    expect([40, 59, 60, 79, 80, 135].map(familiarity)).toEqual([0, 0, 1, 1, 2, 2]);
  });
});

describe("filmAxes over the whole vocabulary", () => {
  it("keeps every single genre inside the axes, at every length", () => {
    for (const genre of GUEST_FILM_GENRES) {
      for (const minutes of [70, 115, 200]) {
        const { tone, pace } = filmAxes(film([genre], minutes));
        expect(Math.abs(tone), genre).toBeLessThanOrEqual(2);
        expect(Math.abs(pace), genre).toBeLessThanOrEqual(2);
      }
    }
  });

  it("places a film with no known genre in the middle rather than at NaN", () => {
    expect(filmAxes(film([]))).toEqual({ tone: 0, pace: 0, familiarity: 0 });
    expect(filmAxes(film(["telenovela"]))).toEqual({ tone: 0, pace: 0, familiarity: 0 });
  });
});
