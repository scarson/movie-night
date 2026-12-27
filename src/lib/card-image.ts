// ABOUTME: The shared card's words, title sizing and light, and the card drawn as a PNG for sending.
// ABOUTME: evening-card.tsx sets the same words and light in HTML, from the same values.

import { gapSentence } from "@/lib/taste-gap";
import type { FilmView, TasteGap } from "@/types/evening";

export type CardFilm = Pick<FilmView, "title" | "year" | "minutes" | "genres" | "directors">;

/** The picture's size, and the units every measurement below is in. */
export const CARD_WIDTH = 1080;
export const CARD_HEIGHT = 1350;

/**
 * The top of the optional "how far apart" scale: 1 is close, 2 is not. Beside the
 * gap line, any finer scale lets one person work out an answer the other gave. See
 * dev/research/2026-12-27-guest-picker.md (section 'A number for "how far apart"':
 * every split that was tested, and what each gave away).
 */
export const FURTHEST_APART = 2;

/** Amber at the strength each beam has where it is brightest. */
export const BEAM_PEAK = "#e8a8494c";

/** Each beam's source, and the two corners of the far edge it widens to. */
const BEAMS = [
  ["-60,-60", "1240,760", "760,1180"],
  ["1140,-60", "-160,760", "320,1180"],
];

/** Dust caught in the light: x, y and radius. */
const DUST = [
  [212, 262, 2.5], [334, 226, 1.6], [448, 402, 2.2], [596, 318, 1.6], [702, 262, 2.6], [812, 214, 1.8],
  [934, 172, 2.2], [156, 170, 1.8], [522, 236, 1.4], [884, 340, 1.5], [268, 356, 1.4], [640, 186, 1.4],
];

/**
 * Two beams of projector light, one from each upper corner, crossing behind the
 * title, for two people and one film. An SVG in a data address, because that one
 * drawing works both as a CSS background and on a canvas, with nothing to fetch.
 */
export const CARD_LIGHT = `data:image/svg+xml,${encodeURIComponent(
  [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_WIDTH}" height="${CARD_HEIGHT}" viewBox="0 0 ${CARD_WIDTH} ${CARD_HEIGHT}">`,
    '<filter id="soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="38"/></filter>',
    ...BEAMS.map((corners, i) => {
      const [x, y] = corners[0].split(",");
      return [
        `<radialGradient id="beam${i}" gradientUnits="userSpaceOnUse" cx="${x}" cy="${y}" r="1180">`,
        `<stop offset="0" stop-color="${BEAM_PEAK}"/><stop offset="1" stop-color="${BEAM_PEAK.slice(0, 7)}00"/>`,
        `</radialGradient><polygon points="${corners.join(" ")}" fill="url(#beam${i})" filter="url(#soft)"/>`,
      ].join("");
    }),
    ...DUST.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#f5f0e866"/>`),
    "</svg>",
  ].join("")
)}`;

export interface CardCopy {
  lead: string;
  title: string;
  facts: string[];
  gap: string;
  sendOff: string;
}

function directedBy(directors: string[]): string[] {
  if (directors.length === 0) return [];
  const [first, second] = directors;
  if (directors.length === 1) return [`Directed by ${first}`];
  return [`Directed by ${first} and ${directors.length === 2 ? second : `${directors.length - 1} others`}`];
}

export function cardCopy(film: CardFilm, gap: TasteGap): CardCopy {
  const genres = film.genres.slice(0, 2).join(" and ");
  const kind = genres && `${genres[0].toUpperCase()}${genres.slice(1)}, `;
  return {
    lead: "We're watching",
    title: film.title,
    facts: [`${kind}${film.year}, ${film.minutes} minutes`, ...directedBy(film.directors)],
    gap: gapSentence(gap),
    sendOff: "Your turn.",
  };
}

type Measure = (text: string) => number;

/** The pieces a line may end after: each word, and each part of a hyphenated one. */
const pieces = (text: string): string[] => text.match(/[^ -]+[ -]*|[ -]+/g) ?? [];

function wrap(text: string, measure: Measure, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const piece of pieces(text)) {
    const longer = (lines.at(-1) ?? "") + piece;
    if (lines.length > 0 && measure(longer.trimEnd()) <= maxWidth) lines[lines.length - 1] = longer;
    else lines.push(piece);
  }
  return lines.map((line) => line.trimEnd());
}

/**
 * Breaks a title into as few lines as fit the width, then evens those lines out,
 * as `text-wrap: balance` does for the HTML card.
 */
export function balancedLines(title: string, measure: Measure, maxWidth: number): string[] {
  let best = wrap(title, measure, maxWidth);
  for (let width = maxWidth * 0.96; width > maxWidth * 0.4; width -= maxWidth * 0.04) {
    const narrower = wrap(title, measure, width);
    if (narrower.length > best.length || narrower.some((line) => measure(line) > maxWidth)) break;
    best = narrower;
  }
  return best;
}

const MARGIN = 80;
const TEXT_WIDTH = CARD_WIDTH - 2 * MARGIN;
const TITLE_LINE_HEIGHT = 1.02;
const LARGEST_TITLE = 236;
const SMALLEST_TITLE = 88;
const TITLE_HEIGHT = 560;

/** How wide Fraunces 800 italic sets a character in its display cut, in ems, rounded up. */
function characterWidth(character: string): number {
  if (/[ '’]/.test(character)) return 0.26;
  if (/[fijlt.,:!-]/.test(character)) return 0.35;
  if (/[sIJ1]/.test(character)) return 0.45;
  if (/[mHwBDGKOQR0&]/.test(character)) return 0.78;
  if (/[MW]/.test(character)) return 0.95;
  return /[hknuA-Z2-9½]/.test(character) ? 0.64 : 0.55;
}

const estimatedWidth: Measure = (text) =>
  [...text].reduce((width, character) => width + characterWidth(character), 0);

function largestTitle(title: string, measureEm: Measure, from: number): number {
  for (let size = from; size > SMALLEST_TITLE; size -= 4) {
    const lines = wrap(title, measureEm, TEXT_WIDTH / size);
    const fits = lines.every((line) => measureEm(line) * size <= TEXT_WIDTH);
    if (fits && lines.length * size * TITLE_LINE_HEIGHT <= TITLE_HEIGHT) return size;
  }
  return SMALLEST_TITLE;
}

/** The title's size as a share of the card's width: as large as its length allows. */
export function titleScale(title: string): number {
  return largestTitle(title, estimatedWidth, LARGEST_TITLE) / CARD_WIDTH;
}

export interface CardImageContents {
  film: CardFilm;
  gap: TasteGap;
  /** Where the game is, printed on the picture because some apps drop the link sent with it. */
  address: string;
  apart?: number;
}

const token = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim();

/** The light as something a canvas can draw, or null if this browser will not decode it. */
async function loadLight(): Promise<HTMLImageElement | null> {
  const light = new Image();
  light.src = CARD_LIGHT;
  return light.decode().then(
    () => light,
    () => null
  );
}

/** The card as a 1080 by 1350 PNG, or null when this browser cannot make one. */
export async function cardImage({ film, gap, address, apart }: CardImageContents): Promise<Blob | null> {
  const canvas = document.createElement("canvas");
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const context = canvas.getContext("2d");
  if (!context || typeof canvas.toBlob !== "function") return null;

  const copy = cardCopy(film, gap);
  const display = (size: number) => `italic 800 ${size}px ${token("font-fraunces") || "Georgia"}, Georgia, serif`;
  const body = (size: number, weight = 500) =>
    `${weight} ${size}px ${token("font-satoshi") || "sans-serif"}, sans-serif`;

  // A face that cannot be loaded leaves the fallback in the same font list.
  await Promise.allSettled(
    [display(100), body(40), body(48)].map((font) => document.fonts.load(font, copy.title + copy.gap))
  );

  const light = await loadLight();

  const write = (text: string, x: number, y: number, font: string, color: string) => {
    context.font = font;
    context.fillStyle = token(color);
    context.fillText(text, x, y);
  };
  const widthIn = (font: string): Measure => (text) => {
    context.font = font;
    return context.measureText(text).width;
  };

  const barTop = 990;
  context.fillStyle = token("charcoal");
  context.fillRect(0, 0, CARD_WIDTH, barTop);
  if (light) context.drawImage(light, 0, 0);
  context.fillStyle = token("midnight");
  context.fillRect(0, barTop, CARD_WIDTH, CARD_HEIGHT - barTop);

  context.textAlign = "left";
  write(copy.lead, MARGIN, 124, body(44), "cream");

  const factLines = copy.facts.flatMap((fact) => balancedLines(fact, widthIn(body(40)), TEXT_WIDTH));
  const factsTop = barTop - 64 - (factLines.length - 1) * 56;
  factLines.forEach((line, i) => write(line, MARGIN, factsTop + i * 56, body(40), "cream"));

  const widthOfEm = widthIn(display(100));
  let size = largestTitle(copy.title, (text) => widthOfEm(text) / 100, titleScale(copy.title) * CARD_WIDTH);
  const widestWord = Math.max(...pieces(copy.title).map((piece) => widthOfEm(piece.trimEnd()) / 100));
  size = Math.min(size, TEXT_WIDTH / Math.max(widestWord, 0.1));
  const titleLines = balancedLines(copy.title, widthIn(display(size)), TEXT_WIDTH);
  titleLines.forEach((line, i) => {
    const y = factsTop - 46 - size * 0.3 - (titleLines.length - 1 - i) * size * TITLE_LINE_HEIGHT;
    write(line, MARGIN, y, display(size), "warm-white");
  });

  balancedLines(copy.gap, widthIn(body(48)), TEXT_WIDTH).forEach((line, i) =>
    write(line, MARGIN, barTop + 92 + i * 62, body(48), "cream")
  );
  write(copy.sendOff, MARGIN, CARD_HEIGHT - 72, display(60), "amber");
  context.textAlign = "right";
  write(address, CARD_WIDTH - MARGIN, CARD_HEIGHT - 72, body(38), "ash");

  if (apart !== undefined) {
    context.textAlign = "center";
    write(String(apart), CARD_WIDTH - MARGIN - 90, 180, display(150), "warm-white");
    write(`of ${FURTHEST_APART} apart`, CARD_WIDTH - MARGIN - 90, 240, body(38), "cream");
  }

  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}
