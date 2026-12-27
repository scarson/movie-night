// ABOUTME: Tests for the shared card's address — what it carries, what it leaves out, and that
// ABOUTME: nothing but a film id and one of the app's own gaps is ever read back from it.
import { describe, it, expect } from "vitest";
import { cardMessage, cardPath, readCard } from "@/lib/card-link";
import { TASTE_GAPS, type EveningResult } from "@/types/evening";

const RESULT: EveningResult = {
  film: {
    id: "Q3521099",
    title: "The Grand Budapest Hotel",
    year: 2014,
    minutes: 100,
    genres: ["comedy", "drama"],
    directors: ["Wes Anderson"],
    reason: "A comedy that is over in 100 minutes.",
  },
  alternatives: [
    { id: "Q595", title: "The Intouchables", year: 2011, minutes: 112, genres: ["comedy"], directors: [], reason: "" },
  ],
  gap: "mood",
};

function paramsOf(path: string): Record<string, string> {
  return Object.fromEntries(new URL(path, "https://example.test").searchParams);
}

describe("cardPath", () => {
  it("carries the film id and the gap, and nothing else", () => {
    expect(cardPath(RESULT)).toBe("/card?film=Q3521099&gap=mood");
  });

  it.each(TASTE_GAPS)("survives the round trip with gap %s", (gap) => {
    expect(readCard(paramsOf(cardPath({ ...RESULT, gap })))).toEqual({ filmId: "Q3521099", gap });
  });
});

describe("cardMessage", () => {
  it("names the film and hands the evening on", () => {
    expect(cardMessage("Arrival")).toBe("We're watching Arrival tonight. Your turn.");
  });
});

describe("readCard", () => {
  it.each([
    ["no parameters", {}],
    ["no gap", { film: "Q1" }],
    ["no film", { gap: "mood" }],
    ["an empty film", { film: "", gap: "mood" }],
    ["an id with no digits", { film: "Q", gap: "mood" }],
    ["a lower-case id", { film: "q12", gap: "mood" }],
    ["an id with markup after it", { film: "Q12<script>", gap: "mood" }],
    ["an id with a line break after it", { film: "Q12\n", gap: "mood" }],
    ["text before the id", { film: "xQ12", gap: "mood" }],
    ["digits from another script", { film: "Q١٢", gap: "mood" }],
    ["a gap the app does not have", { film: "Q12", gap: "veto" }],
    ["a gap named after an object method", { film: "Q12", gap: "toString" }],
    ["a repeated film", { film: ["Q12", "Q13"], gap: "mood" }],
    ["a repeated gap", { film: "Q12", gap: ["mood", "length"] }],
  ])("refuses %s", (_what, params) => {
    expect(readCard(params)).toBeNull();
  });

  it("ignores parameters a messaging app added", () => {
    expect(readCard({ film: "Q12", gap: "close", fbclid: "abc" })).toEqual({ filmId: "Q12", gap: "close" });
  });
});
