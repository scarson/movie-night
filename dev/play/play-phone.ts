// ABOUTME: One phone on the play page. It answers the evening screens by calling the app's own evening
// ABOUTME: code on a database in the page, and records its taps, its times and every reply it is given.

import type { AuthUser } from "@/components/auth-provider";
import type { ClientRefusal, EveningClient, EveningReply } from "@/lib/evening-client";
import {
  joinEvening,
  keepEvening,
  leaveEvening,
  startEvening,
  submitAnswers,
  viewEvening,
} from "@/lib/guest-evenings";
import type { EveningAnswers, EveningView } from "@/types/evening";

const ORIGIN = "https://movienight.scarson.io";
const EVENINGS_PER_HOUR = 300;
/** Roughly one round trip on a phone, so the screens show the waits a person would see. */
const ROUND_TRIP_MS = 120;

export interface PhoneState {
  url: URL;
  user: AuthUser | null;
  offline: boolean;
  /** Changes when the phone is reloaded, so its screens start again from nothing. */
  loads: number;
  /** Taps on buttons and links before the film appears. */
  taps: number;
  /** When the film was due on this phone, by performance.now(). */
  filmAt: number | null;
  replies: string[];
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export class PlayPhone {
  state: PhoneState = {
    url: new URL("/", ORIGIN),
    user: null,
    offline: false,
    loads: 0,
    taps: 0,
    filmAt: null,
    replies: [],
  };
  private key: string | null = null;
  private readonly drafts = new Map<string, string>();
  private readonly listeners = new Set<() => void>();

  constructor(
    readonly name: "A" | "B",
    private readonly db: D1Database
  ) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  getState = () => this.state;

  private set(change: Partial<PhoneState>): void {
    this.state = { ...this.state, ...change };
    this.listeners.forEach((listener) => listener());
  }

  visit = (path: string): void => this.set({ url: new URL(path, this.state.url) });
  reload = (): void => this.set({ loads: this.state.loads + 1 });
  countTap = (): void => {
    if (this.state.filmAt === null) this.set({ taps: this.state.taps + 1 });
  };
  setOffline = (offline: boolean): void => {
    this.set({ offline });
    if (!offline) window.dispatchEvent(new Event("online"));
  };

  /** Pretends the person went to Google and came back. No account is involved. */
  signIn = async (returnTo: string): Promise<void> => {
    const userId = `play-${this.name}`;
    await this.db
      .prepare("INSERT OR IGNORE INTO users (id, google_id, email, name, created_at) VALUES (?, ?, ?, ?, ?)")
      .bind(userId, userId, `${userId}@example.com`, `Phone ${this.name}`, new Date().toISOString())
      .run();
    this.set({ user: { userId, email: `${userId}@example.com`, name: `Phone ${this.name}`, avatarUrl: null } });
    this.visit(returnTo);
  };

  private async call(action: () => Promise<EveningView | ClientRefusal>): Promise<EveningReply> {
    await wait(ROUND_TRIP_MS / 2);
    if (this.state.offline) return { ok: false, refusal: "unreachable" };
    const answer = await action();
    const text = JSON.stringify(typeof answer === "string" ? { refusal: answer } : answer);
    if (this.state.replies.at(-1) !== text) this.set({ replies: [...this.state.replies, text] });
    if (typeof answer !== "string" && answer.stage === "revealed" && this.state.filmAt === null) {
      this.set({ filmAt: performance.now() + answer.revealInMs });
    }
    await wait(ROUND_TRIP_MS / 2);
    // Parsed again, so a screen can hold only what the text above contains.
    return typeof answer === "string"
      ? { ok: false, refusal: answer }
      : { ok: true, view: JSON.parse(text) as EveningView };
  }

  private seated(key: string | null, otherwise: ClientRefusal): Promise<EveningView> | ClientRefusal {
    if (key === null) return otherwise;
    this.key = key;
    return viewEvening(this.db, key);
  }

  readonly client: EveningClient = {
    start: () =>
      this.call(async () => {
        const wanted = { key: crypto.randomUUID(), currentKey: this.key, perHour: EVENINGS_PER_HOUR };
        return this.seated(await startEvening(this.db, wanted), "busy");
      }),
    join: (code) =>
      this.call(async () => {
        const wanted = { code, key: crypto.randomUUID(), currentKey: this.key };
        return this.seated(await joinEvening(this.db, wanted), "code_not_open");
      }),
    view: () => this.call(async () => (this.key === null ? { stage: "none" } : viewEvening(this.db, this.key))),
    answer: (answers: EveningAnswers) =>
      this.call(async () => (this.key === null ? { stage: "none" } : submitAnswers(this.db, this.key, answers))),
    leave: () =>
      this.call(async () => {
        if (this.key !== null) await leaveEvening(this.db, this.key);
        this.key = null;
        return { stage: "none" };
      }),
    keep: () =>
      this.call(async () => {
        if (this.state.user === null) return "sign_in";
        if (this.key === null || !(await keepEvening(this.db, this.key, this.state.user.userId))) return "no_evening";
        return viewEvening(this.db, this.key);
      }),
    drafts: {
      load: (id) => JSON.parse(this.drafts.get(id) ?? "{}"),
      save: (id, draft) => void this.drafts.set(id, JSON.stringify(draft)),
      clear: (id) => void this.drafts.delete(id),
    },
    invite: (code) => `${ORIGIN}/join#${code}`,
  };
}
