// ABOUTME: Tests for the line on where two tastes differ most: what it names, how it reads, and that
// ABOUTME: nobody can work out one of the other person's answers from it, over every pair of answers.

import { describe, expect, it } from "vitest";
import { gapSentence, tasteGap } from "@/lib/taste-gap";
import { ALL_ANSWERS, certainAnswers, surestGuess } from "@/test/possible-answers";
import { TASTE_GAPS, type EveningAnswers, type TasteGap } from "@/types/evening";

const base: EveningAnswers = { length: "short", mood: "laugh", familiarity: "familiar", veto: "none" };
const answers = (changes: Partial<EveningAnswers>): EveningAnswers => ({ ...base, ...changes });

/** Lists the pairs of answers, out of all 144 x 144, for which something is wrong. */
function pairsWhere(wrong: (first: EveningAnswers, second: EveningAnswers) => boolean) {
  return ALL_ANSWERS.flatMap((first) =>
    ALL_ANSWERS.filter((second) => wrong(first, second)).map((second) => [first, second])
  );
}

describe("tasteGap", () => {
  it("names the one question two people are far apart on", () => {
    expect(tasteGap(base, answers({ length: "long" }))).toBe("length");
    expect(tasteGap(base, answers({ mood: "shake" }))).toBe("mood");
    expect(tasteGap(base, answers({ familiarity: "surprise" }))).toBe("familiarity");
  });

  it("names the largest difference when there are several", () => {
    expect(tasteGap(base, answers({ length: "medium", mood: "shake", familiarity: "different" }))).toBe("mood");
    expect(tasteGap(base, answers({ length: "long", mood: "warm", familiarity: "different" }))).toBe("length");
  });

  it("calls people close when they are at most one small step apart", () => {
    expect(tasteGap(base, base)).toBe("close");
    expect(tasteGap(base, answers({ length: "medium" }))).toBe("close");
    expect(tasteGap(base, answers({ mood: "warm" }))).toBe("close");
    expect(tasteGap(base, answers({ familiarity: "different" }))).toBe("close");
  });

  it("never calls people close when they are at opposite ends of something", () => {
    const opposite = (a: string, b: string, ends: string) => [a, b].sort().join() === ends;
    expect(
      pairsWhere(
        (first, second) =>
          tasteGap(first, second) === "close" &&
          (opposite(first.length, second.length, "long,short") ||
            opposite(first.mood, second.mood, "laugh,shake") ||
            opposite(first.familiarity, second.familiarity, "familiar,surprise"))
      )
    ).toEqual([]);
  });

  it("never names a question both people answered alike", () => {
    expect(
      pairsWhere((first, second) => {
        const gap = tasteGap(first, second);
        return gap !== "close" && first[gap] === second[gap];
      })
    ).toEqual([]);
  });

  it("gives the same answer whichever phone comes first", () => {
    expect(pairsWhere((first, second) => tasteGap(first, second) !== tasteGap(second, first))).toEqual([]);
  });

  it("takes no notice of what either person ruled out", () => {
    expect(
      pairsWhere(
        (first, second) =>
          tasteGap(first, second) !== tasteGap({ ...first, veto: "none" }, { ...second, veto: "none" })
      )
    ).toEqual([]);
  });
});

describe("what the gap gives away", () => {
  it("leaves at least two answers open on every question, for every viewer and every gap", () => {
    expect(certainAnswers(tasteGap)).toEqual([]);
  });

  it("never makes a single answer more than ten in eleven likely", () => {
    expect(surestGuess(tasteGap)).toBeLessThanOrEqual(10 / 11);
  });

  it("is checked by something that catches a line giving an answer away", () => {
    const sameLength = (viewer: EveningAnswers, other: EveningAnswers) =>
      viewer.length === other.length ? "same" : "not the same";
    expect(certainAnswers(sameLength)).toContain("short/laugh/familiar/none shown same: length is short");
    expect(surestGuess(sameLength)).toBe(1);
  });

  it("uses all four values, none of them rarely and none nearly always", () => {
    const counts = new Map<TasteGap, number>();
    for (const first of ALL_ANSWERS) {
      for (const second of ALL_ANSWERS) {
        const gap = tasteGap(first, second);
        counts.set(gap, (counts.get(gap) ?? 0) + 1);
      }
    }
    for (const gap of TASTE_GAPS) {
      const share = (counts.get(gap) ?? 0) / ALL_ANSWERS.length ** 2;
      expect(share, gap).toBeGreaterThan(0.1);
      expect(share, gap).toBeLessThan(0.45);
    }
  });
});

describe("gapSentence", () => {
  it("has one short sentence for each value, all different", () => {
    const sentences = TASTE_GAPS.map(gapSentence);
    expect(new Set(sentences).size).toBe(TASTE_GAPS.length);
    for (const sentence of sentences) {
      expect(sentence).toMatch(/^[A-Z][^.!?]*\.$/);
      expect(sentence.length).toBeLessThanOrEqual(60);
    }
  });

  it("reads right on the reveal and on a card sent to other people, so it names nobody", () => {
    for (const gap of TASTE_GAPS) {
      expect(gapSentence(gap)).not.toMatch(/\b(you|your|we|us|our|they|them|their|one of|partner)\b/i);
    }
  });

  it("never quotes an answer or mentions a veto", () => {
    const answerWords =
      /short|medium|normal|laugh|warm|guess|shake|well known|familiar|different|surprise|scary|sad|subtitle/i;
    for (const gap of TASTE_GAPS) expect(gapSentence(gap)).not.toMatch(answerWords);
  });
});
