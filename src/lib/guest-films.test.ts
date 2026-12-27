// ABOUTME: Tests for the guest film list: what a screen is given for a film id, and that the list
// ABOUTME: itself never ends up in the code sent to a browser.

import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { filmReason } from "@/lib/film-reason";
import { GUEST_FILMS, guestFilmView } from "@/lib/guest-films";

const SRC = path.resolve(__dirname, "..");

describe("GUEST_FILMS", () => {
  it("holds a list with no id twice and nothing missing from any film", () => {
    expect(GUEST_FILMS.length).toBeGreaterThanOrEqual(100);
    expect(new Set(GUEST_FILMS.map((film) => film.id)).size).toBe(GUEST_FILMS.length);
    const incomplete = GUEST_FILMS.filter(
      (film) => !/^Q\d+$/.test(film.id) || !film.title || !film.language || film.genres.length === 0
    );
    expect(incomplete).toEqual([]);
  });
});

describe("guestFilmView", () => {
  it("gives what a screen shows and nothing else", () => {
    const film = GUEST_FILMS[0];
    expect(guestFilmView(film.id)).toEqual({
      id: film.id,
      title: film.title,
      year: film.year,
      minutes: film.minutes,
      genres: film.genres,
      directors: film.directors,
      reason: filmReason(film),
    });
  });

  it("knows every film on the list", () => {
    expect(GUEST_FILMS.filter((film) => guestFilmView(film.id)?.title !== film.title)).toEqual([]);
  });

  it.each(["", "Q0", "q595", "595", "__proto__", "constructor"])("gives null for %j", (id) => {
    expect(guestFilmView(id)).toBeNull();
  });
});

describe("the film list stays on the server", () => {
  /** The files a source file pulls into its bundle. Type-only imports are erased. */
  function importsOf(file: string): string[] {
    const source = readFileSync(file, "utf8");
    return [...source.matchAll(/^(?:import|export)\s+(?!type\b)[^;]*?from\s+"([^"]+)"/gm)]
      .map(([, target]) =>
        target.startsWith("@/")
          ? path.join(SRC, target.slice(2))
          : target.startsWith(".")
            ? path.resolve(path.dirname(file), target)
            : null
      )
      .flatMap((base) => {
        if (base === null) return [];
        const found = [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")].find(
          (candidate) => /\.\w+$/.test(candidate) && existsSync(candidate)
        );
        return found ? [found] : [];
      });
  }

  function reaches(start: string, target: string): boolean {
    const seen = new Set<string>();
    const queue = [start];
    for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
      if (file === target) return true;
      if (seen.has(file) || !/\.tsx?$/.test(file)) continue;
      seen.add(file);
      queue.push(...importsOf(file));
    }
    return false;
  }

  const list = path.join(SRC, "config", "guest-films.json");

  it("is not reachable from any client component", () => {
    const clientFiles = readdirSync(SRC, { recursive: true, encoding: "utf8" })
      .filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name))
      .map((name) => path.join(SRC, name))
      .filter((file) => /^\s*(?:\/\/.*\s+)*["']use client["']/.test(readFileSync(file, "utf8")));
    expect(clientFiles.length).toBeGreaterThan(10);
    expect(clientFiles.filter((file) => reaches(file, list))).toEqual([]);
  });

  it("is checked by a walk that does find it from the server side", () => {
    expect(reaches(path.join(SRC, "lib", "guest-evenings.ts"), list)).toBe(true);
  });
});
