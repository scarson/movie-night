// ABOUTME: Shared shapes for a guest evening — the four answers, the pick, and what one phone
// ABOUTME: is told about its own evening. Used by the server, the screens and the play page.

export const LENGTHS = ["short", "medium", "long"] as const;
export const MOODS = ["laugh", "warm", "guess", "shake"] as const;
export const FAMILIARITIES = ["familiar", "different", "surprise"] as const;
export const VETOES = ["scary", "sad", "subtitles", "none"] as const;

/** One person's private answers. Never sent to the other phone. */
export interface EveningAnswers {
  length: (typeof LENGTHS)[number];
  mood: (typeof MOODS)[number];
  familiarity: (typeof FAMILIARITIES)[number];
  veto: (typeof VETOES)[number];
}

/** Where two people's tastes differ most, or "close" when nothing stands out. */
export const TASTE_GAPS = ["length", "mood", "familiarity", "close"] as const;
export type TasteGap = (typeof TASTE_GAPS)[number];

/** A film as Wikidata describes it. */
export interface GuestFilm {
  /** Wikidata item id, e.g. "Q184843". */
  id: string;
  title: string;
  year: number;
  minutes: number;
  genres: string[];
  countries: string[];
  language: string;
  directors: string[];
  /** How many Wikipedia and sister projects cover it; the only fame signal used. */
  sitelinks: number;
}

/** What a screen shows of one film. */
export interface FilmView {
  id: string;
  title: string;
  year: number;
  minutes: number;
  genres: string[];
  directors: string[];
  /** One sentence made from facts about the film alone. */
  reason: string;
}

/** The outcome both phones show. Stored whole, so a kept evening outlives edits to the film list. */
export interface EveningResult {
  film: FilmView;
  alternatives: FilmView[];
  gap: TasteGap;
}

/** What one phone is told. Nothing here says what the other person answered. */
export type EveningView =
  /** This phone has no evening, or its evening is over 24 hours old. */
  | { stage: "none" }
  /** Waiting for a second phone. */
  | { stage: "inviting"; id: string; code: string; codeExpiresInMs: number }
  /** The code timed out before anyone joined, or the other person left before the pick. */
  | { stage: "ended"; id: string; because: "code_expired" | "left" }
  /** Both phones are in. */
  | { stage: "answering"; id: string; youAnswered: boolean; theyAnswered: boolean }
  /** The film is chosen. Show it once `revealInMs` has passed. */
  | { stage: "revealed"; id: string; revealInMs: number; result: EveningResult; kept: boolean };

/** Why a request was refused. */
export type EveningRefusal =
  /** Wrong, expired and full codes are deliberately one answer. */
  | "code_not_open"
  /** The hourly allowance for the whole app is used up. */
  | "busy"
  /** This address asked too often. */
  | "slow_down"
  | "no_evening"
  | "bad_request"
  | "sign_in"
  | "failed";

export interface KeptEvening {
  id: string;
  /** ISO timestamp of the reveal. */
  at: string;
  result: EveningResult;
}
