// @vitest-environment jsdom
// ABOUTME: Tests for the shared card as a picture — the words on it, how a long title is set, and
// ABOUTME: what happens on a phone whose browser cannot draw it.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  balancedLines,
  cardCopy,
  cardImage,
  titleScale,
  type CardFilm,
} from "@/lib/card-image";
import films from "@/config/guest-films.json";
import { gapSentence } from "@/lib/taste-gap";

const HOTEL: CardFilm = {
  title: "The Grand Budapest Hotel",
  year: 2014,
  minutes: 100,
  genres: ["comedy", "drama", "crime"],
  directors: ["Wes Anderson"],
};
const LONGEST = "Pirates of the Caribbean: The Curse of the Black Pearl";

/** Every character half an em wide, so widths in these tests can be worked out by hand. */
const halfEm = (text: string) => text.length * 0.5;

describe("cardCopy", () => {
  it("says what is on, the facts, the gap and whose turn it is", () => {
    expect(cardCopy(HOTEL, "mood")).toEqual({
      lead: "We're watching",
      title: "The Grand Budapest Hotel",
      facts: ["Comedy and drama, 2014, 100 minutes", "Directed by Wes Anderson"],
      gap: gapSentence("mood"),
      sendOff: "Your turn.",
    });
  });

  it("names two directors, and counts the rest", () => {
    const by = (directors: string[]) => cardCopy({ ...HOTEL, directors }, "close").facts[1];
    expect(by(["Olivier Nakache", "Éric Toledano"])).toBe("Directed by Olivier Nakache and Éric Toledano");
    expect(by(["John Musker", "Ron Clements", "Don Hall"])).toBe("Directed by John Musker and 2 others");
  });

  it("leaves out what the film list does not know", () => {
    expect(cardCopy({ ...HOTEL, genres: [], directors: [] }, "close").facts).toEqual(["2014, 100 minutes"]);
    expect(cardCopy({ ...HOTEL, genres: ["science fiction"] }, "close").facts[0]).toBe(
      "Science fiction, 2014, 100 minutes"
    );
  });
});

describe("balancedLines", () => {
  it("keeps a title that fits on one line", () => {
    expect(balancedLines("Arrival", halfEm, 10)).toEqual(["Arrival"]);
  });

  it("evens the lines out instead of leaving one word alone", () => {
    expect(balancedLines("One Flew Over the Cuckoo's Nest", halfEm, 13)).toEqual([
      "One Flew Over the",
      "Cuckoo's Nest",
    ]);
  });

  it("breaks after a hyphen, as the page does", () => {
    expect(balancedLines("E.T. the Extra-Terrestrial", halfEm, 7.5)).toEqual(["E.T. the Extra-", "Terrestrial"]);
  });

  it("loses no word of any film in the list, and no line is too wide", () => {
    for (const { title } of films) {
      const lines = balancedLines(title, halfEm, 7);
      expect(lines.join("").replaceAll(" ", "")).toBe(title.replaceAll(" ", ""));
      for (const line of lines) expect(halfEm(line)).toBeLessThanOrEqual(7);
    }
  });

  it("gives a word wider than the line a line of its own", () => {
    expect(balancedLines("An Unbreakablyenormousword Here", halfEm, 5)).toEqual([
      "An",
      "Unbreakablyenormousword",
      "Here",
    ]);
  });
});

describe("titleScale", () => {
  it("sets a short title larger than a long one", () => {
    expect(titleScale("Arrival")).toBeGreaterThan(titleScale("The Grand Budapest Hotel"));
    expect(titleScale("The Grand Budapest Hotel")).toBeGreaterThan(titleScale(LONGEST));
  });

  it("sets every title in the list at least twice the size of the running text", () => {
    // 0.037 of the width is the size of the card's running text.
    for (const { title } of films) expect(titleScale(title)).toBeGreaterThan(0.037 * 2);
  });

  it("answers for a title with no spaces and for an empty one", () => {
    expect(titleScale("W".repeat(80))).toBeGreaterThan(0);
    expect(titleScale("")).toBeGreaterThan(0);
  });
});

describe("cardImage", () => {
  interface Drawn {
    text: string;
    x: number;
    y: number;
    width: number;
    size: number;
  }

  let drawn: Drawn[];
  let pictures: HTMLImageElement[];
  let decode: ReturnType<typeof vi.fn<() => Promise<void>>>;
  let png: Blob | null;
  let context: CanvasRenderingContext2D | null;

  /** A canvas context that measures by the font size it was given and remembers the words. */
  function recordingContext(): CanvasRenderingContext2D {
    const state: Record<string, unknown> = { font: "", fillStyle: "", textAlign: "left" };
    const fontSize = () => Number(/([\d.]+)px/.exec(String(state.font))?.[1] ?? 0);
    const measure = (text: string) => text.length * fontSize() * 0.45;
    return new Proxy(state, {
      get(target, name: string) {
        if (name in target) return target[name];
        if (name === "measureText") return (text: string) => ({ width: measure(text) });
        if (name === "drawImage") return (picture: HTMLImageElement) => pictures.push(picture);
        if (name === "fillText") {
          return (text: string, x: number, y: number) => {
            const width = measure(text);
            const before = { left: 0, center: width / 2, right: width }[String(target.textAlign)] ?? 0;
            drawn.push({ text, x: x - before, y, width, size: fontSize() });
          };
        }
        return () => {};
      },
      set(target, name: string, value) {
        target[name] = value;
        return true;
      },
    }) as unknown as CanvasRenderingContext2D;
  }

  beforeEach(() => {
    drawn = [];
    pictures = [];
    decode = vi.fn(async () => {});
    // jsdom loads no images, so it has no decode().
    HTMLImageElement.prototype.decode = decode;
    png = new Blob(["png"], { type: "image/png" });
    context = recordingContext();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => context) as never);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done) => done(png));
    Object.defineProperty(document, "fonts", {
      configurable: true,
      value: { load: vi.fn(async () => []) },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(document, "fonts");
    Reflect.deleteProperty(HTMLImageElement.prototype, "decode");
  });

  const words = () => drawn.map((line) => line.text).join(" ");

  it("draws every word of the card and returns the picture", async () => {
    expect(await cardImage({ film: HOTEL, gap: "mood", address: "movienight.example" })).toBe(png);
    const copy = cardCopy(HOTEL, "mood");
    for (const text of [copy.lead, copy.title, ...copy.facts, copy.gap, copy.sendOff, "movienight.example"]) {
      expect(words()).toContain(text);
    }
  });

  it.each(["Arrival", LONGEST, "8½", "W".repeat(60)])("keeps all of %s inside the picture", async (title) => {
    await cardImage({ film: { ...HOTEL, title }, gap: "familiarity", address: "movienight.example" });
    expect(words()).toContain(title);
    for (const line of drawn) {
      expect(line.x, line.text).toBeGreaterThanOrEqual(0);
      expect(line.x + line.width, line.text).toBeLessThanOrEqual(CARD_WIDTH);
      expect(line.y, line.text).toBeGreaterThan(0);
      expect(line.y, line.text).toBeLessThan(CARD_HEIGHT);
    }
  });

  it.each(["Psycho", "Ponyo", LONGEST])("leaves room under %s for its descenders", async (title) => {
    await cardImage({ film: { ...HOTEL, title }, gap: "mood", address: "x" });
    const facts = drawn.findIndex((line) => line.text.startsWith("Comedy"));
    const lastTitleLine = drawn.filter((line) => title.endsWith(line.text)).at(-1)!;
    // Fraunces hangs its descenders about a quarter of an em below the baseline.
    const room = drawn[facts].y - drawn[facts].size * 0.8 - (lastTitleLine.y + lastTitleLine.size * 0.26);
    expect(room).toBeGreaterThan(8);
  });

  it("asks for the faces it draws with before it draws", async () => {
    const drawnWhenAsked: number[] = [];
    vi.mocked(document.fonts.load).mockImplementation(async () => {
      drawnWhenAsked.push(drawn.length);
      return [];
    });
    await cardImage({ film: HOTEL, gap: "mood", address: "x" });
    expect(drawnWhenAsked.length).toBeGreaterThan(0);
    expect(new Set(drawnWhenAsked)).toEqual(new Set([0]));
    const faces = vi.mocked(document.fonts.load).mock.calls.map(([font]) => font);
    expect(faces.some((font) => font.startsWith("italic 800"))).toBe(true);
  });

  it("still draws when a font cannot be loaded", async () => {
    vi.mocked(document.fonts.load).mockRejectedValue(new Error("offline"));
    expect(await cardImage({ film: HOTEL, gap: "mood", address: "x" })).toBe(png);
  });

  it("draws only its own light, since a picture from elsewhere would lock the canvas", async () => {
    await cardImage({ film: HOTEL, gap: "mood", address: "x" });
    expect(pictures.map((picture) => picture.src.slice(0, 19))).toEqual(["data:image/svg+xml,"]);
  });

  it("draws the words without the light when the browser will not decode it", async () => {
    decode.mockRejectedValue(new Error("no SVG"));
    expect(await cardImage({ film: HOTEL, gap: "mood", address: "x" })).toBe(png);
    expect(pictures).toEqual([]);
    expect(words()).toContain(HOTEL.title);
  });

  it("puts no number on the card unless it is given one", async () => {
    await cardImage({ film: HOTEL, gap: "mood", address: "x" });
    expect(words()).not.toMatch(/of [0-9]/);
    drawn = [];
    await cardImage({ film: HOTEL, gap: "mood", address: "x", apart: 2 });
    expect(drawn.map((line) => line.text)).toEqual(expect.arrayContaining(["2", "of 2 apart"]));
  });

  it("returns nothing when the browser has no canvas", async () => {
    context = null;
    expect(await cardImage({ film: HOTEL, gap: "mood", address: "x" })).toBeNull();
  });

  it("returns nothing when the browser cannot make a file of it", async () => {
    Reflect.set(HTMLCanvasElement.prototype, "toBlob", undefined);
    expect(await cardImage({ film: HOTEL, gap: "mood", address: "x" })).toBeNull();
  });

  it("returns nothing when making the file fails", async () => {
    png = null;
    expect(await cardImage({ film: HOTEL, gap: "mood", address: "x" })).toBeNull();
  });
});
