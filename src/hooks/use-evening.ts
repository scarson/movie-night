// ABOUTME: Keeps one phone's evening in step with the server — polling, sleep and wake, the four
// ABOUTME: answers until they are stored, and the moment both phones may show the film.
"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { EVENING_QUESTIONS } from "@/config/evening-questions";
import type { AnswerDraft, EveningClient, EveningReply } from "@/lib/evening-client";
import type { EveningAnswers, EveningView } from "@/types/evening";

const INVITING_POLL_MS = 1000;
const ANSWERING_POLL_MS = 3000;
const WAITING_POLL_MS = 800;
const FIRST_RESEND_MS = 500;
const LONGEST_WAIT_MS = 5000;
/** One lost request is ordinary on a phone and not worth mentioning. */
const FAILURES_BEFORE_SAYING_SO = 2;

export interface EveningState {
  /** Null until the first reply. */
  view: EveningView | null;
  draft: AnswerDraft;
  /** Which question is on the screen; the number of questions once all are answered. */
  step: number;
  /** The other phone joined while this one was showing the code. */
  justJoined: boolean;
  /** All four answers are given and at least one attempt to send them has failed. */
  unsent: boolean;
  reconnecting: boolean;
  /** A start, leave or keep is open. Nothing may interrupt it. */
  acting: boolean;
  /** The film is known and its moment has come. */
  filmShown: boolean;
}

export interface Evening extends EveningState {
  answer<K extends keyof EveningAnswers>(question: K, value: EveningAnswers[K]): void;
  back(): void;
  /** Sends or asks now instead of waiting out the backoff. */
  tryNow(): void;
  /**
   * One at a time: a second waits for the first. Each resolves to null only when
   * the screen went away before its reply.
   */
  start(): Promise<EveningReply | null>;
  leave(): Promise<EveningReply | null>;
  keep(): Promise<EveningReply | null>;
}

function firstUnanswered(draft: AnswerDraft): number {
  const index = EVENING_QUESTIONS.findIndex(({ id }) => draft[id] === undefined);
  return index === -1 ? EVENING_QUESTIONS.length : index;
}

const eveningId = (view: EveningView | null): string | null =>
  view === null || view.stage === "none" ? null : view.id;

/** How far along one evening a view is. Within an evening this never goes down. */
function progress(view: EveningView): number {
  switch (view.stage) {
    case "none":
    case "inviting":
      return 0;
    case "answering":
      return view.youAnswered ? 2 : 1;
    case "ended":
      return 3;
    case "revealed":
      return 4;
  }
}

class EveningSession {
  private state: EveningState;
  private readonly listeners = new Set<() => void>();
  private running = false;
  private left = false;
  private failures = 0;
  private pollTimer: ReturnType<typeof setTimeout> | undefined;
  private filmTimer: ReturnType<typeof setTimeout> | undefined;
  /** On this phone's performance.now() clock. */
  private filmAt: number | null = null;
  private request: AbortController | null = null;
  /** When the open request left, on this phone's performance.now() clock. */
  private sentAt = 0;
  private lastAct: Promise<unknown> = Promise.resolve();
  /** The open request may have died while the phone slept or was offline. */
  private suspect = false;

  constructor(
    private readonly client: EveningClient,
    initialView: EveningView | null
  ) {
    const id = eveningId(initialView);
    const draft = id === null ? {} : client.drafts.load(id);
    this.state = {
      view: initialView,
      draft,
      step: firstUnanswered(draft),
      justJoined: false,
      unsent: false,
      reconnecting: false,
      acting: false,
      filmShown: false,
    };
  }

  getState = (): EveningState => this.state;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  private set(change: Partial<EveningState>): void {
    this.state = { ...this.state, ...change };
    this.listeners.forEach((listener) => listener());
  }

  run = () => {
    this.running = true;
    document.addEventListener("visibilitychange", this.onVisibility);
    window.addEventListener("pageshow", this.wake);
    window.addEventListener("online", this.onOnline);
    this.awaitFilm();
    if (this.state.view === null) this.ask();
    else this.schedule();
    return () => {
      this.running = false;
      document.removeEventListener("visibilitychange", this.onVisibility);
      window.removeEventListener("pageshow", this.wake);
      window.removeEventListener("online", this.onOnline);
      clearTimeout(this.pollTimer);
      clearTimeout(this.filmTimer);
      this.request?.abort();
      this.request = null;
      this.set({ acting: false });
    };
  };

  private onVisibility = () => {
    if (document.hidden) {
      this.suspect = true;
      clearTimeout(this.pollTimer);
    } else {
      this.wake();
    }
  };

  private onOnline = () => {
    this.suspect = true;
    this.wake();
  };

  private wake = () => {
    if (this.request !== null && !this.suspect) return;
    this.ask();
  };

  /** All four answers, while the server does not have them. */
  private answersToSend(): EveningAnswers | null {
    const { view, draft, step } = this.state;
    if (view?.stage !== "answering" || view.youAnswered || step < EVENING_QUESTIONS.length) return null;
    const { mood, length, familiarity, veto } = draft;
    return mood && length && familiarity && veto ? { mood, length, familiarity, veto } : null;
  }

  private isOver(): boolean {
    const { view, filmShown } = this.state;
    return this.left || view?.stage === "none" || view?.stage === "ended" || filmShown;
  }

  private ask(): void {
    if (!this.running || this.state.acting || this.isOver() || document.hidden) return;
    const answers = this.answersToSend();
    void this.send((signal) => (answers ? this.client.answer(answers, signal) : this.client.view(signal))).then(
      (reply) => {
        if (reply === null) return;
        if (reply.ok) this.receive(reply.view);
        else this.refused(reply.refusal === "bad_request", answers !== null);
        // Sent, answered, and still not stored: pause before sending them again.
        if (reply.ok && answers !== null && this.answersToSend() !== null) this.failures = 1;
        this.schedule();
      }
    );
  }

  /** Sends one request, abandoning any that is still open. Null when this one was abandoned. */
  private async send(call: (signal: AbortSignal) => Promise<EveningReply>): Promise<EveningReply | null> {
    clearTimeout(this.pollTimer);
    this.request?.abort();
    const request = new AbortController();
    this.request = request;
    this.suspect = false;
    this.sentAt = performance.now();
    const reply = await call(request.signal);
    if (this.request !== request) return null;
    this.request = null;
    return reply;
  }

  private schedule(): void {
    clearTimeout(this.pollTimer);
    const { view } = this.state;
    if (!this.running || this.isOver() || document.hidden || view?.stage === "revealed") return;
    if (this.failures === 0 && this.answersToSend() !== null) this.ask();
    else this.pollTimer = setTimeout(() => this.ask(), this.pause());
  }

  private pause(): number {
    const { view } = this.state;
    let base = INVITING_POLL_MS;
    if (this.answersToSend() !== null) {
      base = FIRST_RESEND_MS;
    } else if (view?.stage === "answering") {
      base = view.youAnswered ? WAITING_POLL_MS : ANSWERING_POLL_MS;
    }
    return Math.min(LONGEST_WAIT_MS, base * 2 ** this.failures);
  }

  private refused(unreadable: boolean, sendingAnswers: boolean): void {
    const id = eveningId(this.state.view);
    if (sendingAnswers && unreadable && id !== null) {
      // Sending the same thing again cannot help, so the questions come back.
      this.client.drafts.clear(id);
      this.set({ draft: {}, step: 0, unsent: false });
      return;
    }
    this.failures++;
    this.set({
      reconnecting: this.failures >= FAILURES_BEFORE_SAYING_SO,
      unsent: this.state.unsent || sendingAnswers,
    });
  }

  private receive(view: EveningView): void {
    this.failures = 0;
    const change: Partial<EveningState> = { reconnecting: false, unsent: false };
    const before = this.state.view;
    const id = eveningId(view);
    const sameEvening = id !== null && id === eveningId(before);

    if (sameEvening && before !== null && progress(view) < progress(before)) {
      this.set(change);
      return;
    }
    if (!sameEvening) {
      this.filmAt = null;
      clearTimeout(this.filmTimer);
      const draft = id === null ? {} : this.client.drafts.load(id);
      Object.assign(change, { draft, step: firstUnanswered(draft), justJoined: false, filmShown: false });
    } else if (before?.stage === "inviting" && view.stage === "answering") {
      change.justJoined = true;
    }
    if (id !== null && progress(view) >= 2) this.client.drafts.clear(id);

    if (view.stage === "revealed") {
      const now = performance.now();
      // The server read its clock about halfway through the round trip.
      const at = now - (now - this.sentAt) / 2 + view.revealInMs;
      this.filmAt = Math.min(this.filmAt ?? Infinity, at);
      if (this.filmAt <= now) change.filmShown = true;
    }
    this.set({ ...change, view });
    this.awaitFilm();
  }

  private awaitFilm(): void {
    clearTimeout(this.filmTimer);
    if (this.filmAt === null || this.state.filmShown) return;
    this.filmTimer = setTimeout(() => this.set({ filmShown: true }), Math.max(0, this.filmAt - performance.now()));
  }

  answer: Evening["answer"] = (question, value) => {
    const { view, step, draft } = this.state;
    const id = eveningId(view);
    if (id === null || view?.stage !== "answering" || view.youAnswered) return;
    if (EVENING_QUESTIONS[step]?.id !== question) return;
    const next = { ...draft, [question]: value };
    this.client.drafts.save(id, next);
    this.set({ draft: next, step: step + 1, justJoined: false });
    if (this.answersToSend() !== null) this.ask();
  };

  back = (): void => {
    this.set({ step: Math.max(0, this.state.step - 1), justJoined: false });
  };

  tryNow = (): void => this.ask();

  /** A request a person asked for. Polling, and any later request, waits until it is answered. */
  private act(
    call: (signal: AbortSignal) => Promise<EveningReply>,
    apply: (view: EveningView) => void
  ): Promise<EveningReply | null> {
    const result = this.lastAct.then(async () => {
      if (!this.running) return null;
      this.set({ acting: true });
      const reply = await this.send(call);
      if (reply === null) return null;
      this.set({ acting: false });
      if (reply.ok) apply(reply.view);
      this.schedule();
      return reply;
    });
    this.lastAct = result;
    return result;
  }

  start = () => this.act((signal) => this.client.start(signal), (view) => this.receive(view));
  keep = () => this.act((signal) => this.client.keep(signal), (view) => this.receive(view));
  /** The caller takes the person elsewhere, so the view stays as it was. */
  leave = () => this.act((signal) => this.client.leave(signal), () => void (this.left = true));
}

/**
 * One phone's evening. `initialView` is what the previous page learned a moment
 * ago; without it the first thing this does is ask.
 */
export function useEvening(client: EveningClient, initialView: EveningView | null = null): Evening {
  const [session] = useState(() => new EveningSession(client, initialView));
  const state = useSyncExternalStore(session.subscribe, session.getState, session.getState);
  useEffect(() => session.run(), [session]);
  const { answer, back, tryNow, start, leave, keep } = session;
  return { ...state, answer, back, tryNow, start, leave, keep };
}
