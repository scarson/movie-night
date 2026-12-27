// ABOUTME: Shapes shared by the driver, the leak checks, the runner and the summary.
// ABOUTME: An EveningRecord is one line of the results file.

/** One answer a robot gave: what the page asked, what was picked, and when. */
export interface Answer {
  question: string;
  options: string[];
  option: string;
  /** When the question was first on screen, on this machine's clock. */
  shownAt: number;
  /** When the robot tapped its choice. */
  tappedAt: number;
}

export type ReceivedKind = "body" | "headers" | "url" | "console" | "websocket" | "event-stream" | "storage" | "screen";

/** One thing a phone received, or could show or store. */
export interface Received {
  at: number;
  kind: ReceivedKind;
  /** The address it came from, or the page it was seen on. */
  source: string;
  text: string;
  /** Part of the app's own bundle: the same bytes for every visitor. */
  shared: boolean;
}

/** One request a phone sent, kept so its values can be looked for on the other phone. */
export interface Sent {
  at: number;
  method: string;
  url: string;
  headers: Record<string, string>;
  body: string | null;
}

export type Certainty =
  /** Breaks the owner's rule as it stands. */
  | "leak"
  /** Words that match an answer inside film prose; settled by comparing evenings. */
  | "possible";

export interface LeakFinding {
  certainty: Certainty;
  check: string;
  to: string;
  source: string;
  detail: string;
  /** What "possible" findings are settled by: the sentence, and the answer it matches. */
  sentence?: string;
  option?: string;
}

export type Outcome =
  | "pass"
  | "fail"
  /** The robot broke, not the app. Counts against the run until explained. */
  | "harness-error"
  /** The app has no such feature, for example no rough-day choice. */
  | "not-applicable";

export interface EveningRecord {
  /** Position in the plan, plus a letter when one plan entry plays several evenings. */
  id: string;
  scenario: string;
  variant: string;
  seed: number;
  startedAt: string;
  durationMs: number;
  outcome: Outcome;
  tapsA: number | null;
  tapsB: number | null;
  extraTapsA: number;
  extraTapsB: number;
  screensA: string[];
  screensB: string[];
  addedSeconds: number | null;
  skewMs: number | null;
  filmA: string | null;
  filmB: string | null;
  /** From the last tap on the first phone to the film on the second: the only timing B can see. */
  lastTapToFilmMs: number | null;
  roughDay: "A" | "B" | "both" | "neither" | "absent";
  answersA: string[];
  answersB: string[];
  leaks: LeakFinding[];
  failures: string[];
  notes: string[];
  screenshots: string[];
  /** Bodies the browser could not hand over, so nobody checked them. */
  unreadBodies: number;
  /** Everything each phone was sent about this film, for comparing evenings. */
  revealTextA: string[];
  revealTextB: string[];
  /** Every field that came with the film, by place, for finding what depends on more than the film. */
  revealFieldsA: Record<string, string>;
  revealFieldsB: Record<string, string>;
  resumedAfterInterruption?: boolean;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Resolves with the first truthy value `probe` returns, or null when time runs out. */
export async function until<T>(probe: () => Promise<T | null | undefined | false>, timeoutMs: number, everyMs = 60): Promise<T | null> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await probe();
    if (value) return value;
    if (Date.now() >= deadline) return null;
    await sleep(everyMs);
  }
}
