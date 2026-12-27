// ABOUTME: A stand-in for the evening server as one phone sees it, for tests under fake timers.
// ABOUTME: Holds what the server would say now, a round trip time, and a log of what was asked.
import type { AnswerDraft, ClientRefusal, EveningClient, EveningReply } from "@/lib/evening-client";
import type { EveningAnswers, EveningResult, EveningView } from "@/types/evening";

export const inviting = (id = "e1"): EveningView => ({
  stage: "inviting",
  id,
  code: "K7M4PQ",
  codeExpiresInMs: 600_000,
});

export const INVITING = inviting();

export const answering = (youAnswered = false, theyAnswered = false, id = "e1"): EveningView => ({
  stage: "answering",
  id,
  youAnswered,
  theyAnswered,
});

export const RESULT: EveningResult = {
  film: {
    id: "Q1",
    title: "The Long Quiet Harbour",
    year: 1994,
    minutes: 103,
    genres: ["comedy", "drama"],
    directors: ["Ines Example"],
    reason: "A comedy from 1994 that runs under two hours.",
  },
  alternatives: [
    { id: "Q2", title: "Second Film", year: 2001, minutes: 95, genres: ["mystery"], directors: [], reason: "A mystery." },
    { id: "Q3", title: "Third Film", year: 1960, minutes: 121, genres: [], directors: ["Bo Sample"], reason: "From 1960." },
  ],
  gap: "length",
};

export const revealed = (revealInMs = 0, kept = false): EveningView => ({
  stage: "revealed",
  id: "e1",
  revealInMs,
  result: RESULT,
  kept,
});

export class FakeEvening implements EveningClient {
  /** What the server would answer right now; a refusal name when it would refuse. */
  now: EveningView | ClientRefusal;
  /** Whole round trip. The server is read halfway through it. */
  roundTripMs = 0;
  /** Every call, by name, in order. */
  calls: string[] = [];
  /** Requests still waiting for their reply. */
  open = 0;
  mostOpen = 0;
  sent: EveningAnswers[] = [];
  stored = new Map<string, AnswerDraft>();
  /** What a call does to the server before it replies. */
  on: Partial<Record<"start" | "join" | "answer" | "leave" | "keep", () => void>> = {};

  constructor(now: EveningView | ClientRefusal) {
    this.now = now;
  }

  count(name: string): number {
    return this.calls.filter((call) => call === name).length;
  }

  private async reply(name: string, signal?: AbortSignal, effect?: () => void): Promise<EveningReply> {
    this.calls.push(name);
    this.open++;
    this.mostOpen = Math.max(this.mostOpen, this.open);
    let closed = false;
    const close = () => {
      if (!closed) this.open--;
      closed = true;
    };
    signal?.addEventListener("abort", close);
    // Fake timers push a zero delay set during a tick to the next millisecond,
    // so an instant reply must not use one.
    const half = this.roundTripMs / 2;
    const travel = async () => void (half > 0 && (await new Promise((resolve) => setTimeout(resolve, half))));
    await travel();
    if (typeof this.now !== "string") effect?.();
    const said = this.now;
    await travel();
    close();
    return typeof said === "string" ? { ok: false, refusal: said } : { ok: true, view: said };
  }

  start = (signal?: AbortSignal) => this.reply("start", signal, this.on.start);
  join = (_code: string, signal?: AbortSignal) => this.reply("join", signal, this.on.join);
  view = (signal?: AbortSignal) => this.reply("view", signal);
  answer = (answers: EveningAnswers, signal?: AbortSignal) => {
    this.sent.push(answers);
    return this.reply("answer", signal, this.on.answer ?? (() => (this.now = answering(true))));
  };
  leave = (signal?: AbortSignal) => this.reply("leave", signal, this.on.leave ?? (() => (this.now = { stage: "none" })));
  keep = (signal?: AbortSignal) => this.reply("keep", signal, this.on.keep ?? (() => (this.now = revealed(0, true))));

  drafts = {
    load: (id: string) => this.stored.get(id) ?? {},
    save: (id: string, draft: AnswerDraft) => void this.stored.set(id, draft),
    clear: (id: string) => void this.stored.delete(id),
  };

  invite = (code: string) => `https://movies.example/join#${code}`;
}
