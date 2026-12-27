// ABOUTME: What the evening screens ask of the outside world, and the browser's answer to it —
// ABOUTME: the guest evening API over fetch, drafts in sessionStorage, and a hint in localStorage.

import {
  FAMILIARITIES,
  LENGTHS,
  MOODS,
  VETOES,
  type EveningAnswers,
  type EveningRefusal,
  type EveningView,
} from "@/types/evening";

/** A refusal the server gave, or "unreachable" when no answer came back at all. */
export type ClientRefusal = EveningRefusal | "unreachable";

export type EveningReply = { ok: true; view: EveningView } | { ok: false; refusal: ClientRefusal };

export type AnswerDraft = Partial<EveningAnswers>;

/** Answers given so far, kept on this phone until the server has all four. */
export interface DraftStore {
  load(eveningId: string): AnswerDraft;
  save(eveningId: string, draft: AnswerDraft): void;
  clear(eveningId: string): void;
}

/**
 * Everything the evening screens need from outside React. The calls never
 * reject: a failure is a reply. An aborted call may settle with anything.
 */
export interface EveningClient {
  start(signal?: AbortSignal): Promise<EveningReply>;
  join(code: string, signal?: AbortSignal): Promise<EveningReply>;
  view(signal?: AbortSignal): Promise<EveningReply>;
  answer(answers: EveningAnswers, signal?: AbortSignal): Promise<EveningReply>;
  leave(signal?: AbortSignal): Promise<EveningReply>;
  keep(signal?: AbortSignal): Promise<EveningReply>;
  drafts: DraftStore;
  /** The full link the other phone opens. */
  invite(code: string): string;
}

export interface BrowserEveningClient extends EveningClient {
  /** A code whose join has not been answered yet, such as before a reload. */
  pendingJoin(): string | null;
  /** What start or join returned a moment ago, so the next page need not ask again. */
  recentView(): EveningView | null;
}

const REQUEST_TIMEOUT_MS = 8_000;
const RECENT_VIEW_MS = 5_000;
/** How long the server remembers an evening nobody kept. */
const EVENING_LIFETIME_MS = 24 * 60 * 60 * 1000;

const HINT_KEY = "mn-evening";
const JOIN_KEY = "mn-evening-join";
const DRAFT_PREFIX = "mn-evening-draft:";

const REFUSALS: readonly EveningRefusal[] = [
  "code_not_open",
  "busy",
  "slow_down",
  "no_evening",
  "bad_request",
  "sign_in",
  "failed",
];
const STAGES: readonly EveningView["stage"][] = ["none", "inviting", "ended", "answering", "revealed"];

/** A version 4 UUID. crypto.randomUUID is missing on plain-HTTP pages; this is not. */
function makeKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

/** A typed or pasted code as the server spells it. A pasted link counts by its last part. */
export function tidyCode(typed: string): string {
  return typed
    .slice(typed.lastIndexOf("#") + 1)
    .replace(/[^a-z0-9]/gi, "")
    .toUpperCase();
}

/**
 * Browser storage that falls back to memory, because private windows and
 * blocked cookies make every call throw.
 */
function safeStorage(area: () => Storage) {
  const memory = new Map<string, string>();
  return {
    get(name: string): string | null {
      // Memory only holds what the browser refused to store, so it is the later of the two.
      try {
        return memory.get(name) ?? area().getItem(name);
      } catch {
        return null;
      }
    },
    set(name: string, value: string): void {
      try {
        area().setItem(name, value);
        memory.delete(name);
      } catch {
        memory.set(name, value);
      }
    },
    remove(name: string): void {
      memory.delete(name);
      try {
        area().removeItem(name);
      } catch {
        // Nothing was stored there.
      }
    },
  };
}

const hintStorage = safeStorage(() => window.localStorage);

/** Whether this browser probably has an evening to go back to. Asks no server. */
export function hasEveningHint(): boolean {
  return Number(hintStorage.get(HINT_KEY) ?? 0) > Date.now();
}

function parseJson(text: string | null): unknown {
  try {
    return text === null ? null : JSON.parse(text);
  } catch {
    return null;
  }
}

function field(value: unknown, name: string): unknown {
  return value !== null && typeof value === "object" ? (value as Record<string, unknown>)[name] : undefined;
}

function readDraft(stored: unknown): AnswerDraft {
  const draft: AnswerDraft = {};
  const mood = MOODS.find((value) => value === field(stored, "mood"));
  const length = LENGTHS.find((value) => value === field(stored, "length"));
  const familiarity = FAMILIARITIES.find((value) => value === field(stored, "familiarity"));
  const veto = VETOES.find((value) => value === field(stored, "veto"));
  if (mood) draft.mood = mood;
  if (length) draft.length = length;
  if (familiarity) draft.familiarity = familiarity;
  if (veto) draft.veto = veto;
  return draft;
}

async function request(
  method: "GET" | "POST" | "DELETE",
  path: string,
  { body, signal }: { body?: unknown; signal?: AbortSignal } = {}
): Promise<EveningReply> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, REQUEST_TIMEOUT_MS);
  signal?.addEventListener("abort", abort);
  if (signal?.aborted) abort();
  try {
    const response = await fetch(path, {
      method,
      cache: "no-store",
      signal: controller.signal,
      ...(body === undefined
        ? {}
        : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    });
    const parsed = parseJson(await response.text());
    if (response.ok && STAGES.some((stage) => stage === field(parsed, "stage"))) {
      return { ok: true, view: parsed as EveningView };
    }
    return { ok: false, refusal: REFUSALS.find((known) => known === field(parsed, "refusal")) ?? "failed" };
  } catch {
    return { ok: false, refusal: "unreachable" };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

export function createBrowserEveningClient(): BrowserEveningClient {
  const session = safeStorage(() => window.sessionStorage);
  let startKey: string | null = null;
  let recent: { view: EveningView; at: number } | null = null;

  const noteOver = (reply: EveningReply): EveningReply => {
    if (reply.ok && (reply.view.stage === "none" || reply.view.stage === "ended")) {
      hintStorage.remove(HINT_KEY);
      recent = null;
    }
    return reply;
  };

  const noteSeated = (reply: EveningReply): EveningReply => {
    if (reply.ok) {
      hintStorage.set(HINT_KEY, String(Date.now() + EVENING_LIFETIME_MS));
      recent = { view: reply.view, at: performance.now() };
    }
    return noteOver(reply);
  };

  const storedJoin = (): { code: string; key: string } | null => {
    const stored = parseJson(session.get(JOIN_KEY));
    const code = field(stored, "code");
    const key = field(stored, "key");
    return typeof code === "string" && typeof key === "string" ? { code, key } : null;
  };

  return {
    async start(signal) {
      startKey ??= makeKey();
      const reply = await request("POST", "/api/evening", { body: { key: startKey }, signal });
      if (reply.ok) startKey = null;
      return noteSeated(reply);
    },

    async join(typed, signal) {
      const code = tidyCode(typed);
      // A key belongs to one code: a lost reply may already have seated it there.
      const stored = storedJoin();
      const key = stored?.code === code ? stored.key : makeKey();
      session.set(JOIN_KEY, JSON.stringify({ code, key }));
      const reply = await request("POST", "/api/evening/join", { body: { code, key }, signal });
      if (reply.ok || reply.refusal === "code_not_open" || reply.refusal === "bad_request") {
        session.remove(JOIN_KEY);
      }
      return noteSeated(reply);
    },

    view: async (signal) => noteOver(await request("GET", "/api/evening", { signal })),
    answer: async (answers, signal) =>
      noteOver(await request("POST", "/api/evening/answers", { body: { answers }, signal })),
    leave: async (signal) => noteOver(await request("DELETE", "/api/evening", { signal })),
    keep: async (signal) => noteOver(await request("POST", "/api/evening/keep", { signal })),

    drafts: {
      load: (id) => readDraft(parseJson(session.get(DRAFT_PREFIX + id))),
      save: (id, draft) => session.set(DRAFT_PREFIX + id, JSON.stringify(draft)),
      clear: (id) => session.remove(DRAFT_PREFIX + id),
    },

    invite: (code) => `${window.location.origin}/join#${code}`,
    pendingJoin: () => storedJoin()?.code ?? null,
    recentView() {
      if (recent === null || performance.now() - recent.at > RECENT_VIEW_MS) return null;
      const { stage } = recent.view;
      return stage === "inviting" || stage === "answering" ? recent.view : null;
    },
  };
}

/** The one client the app's pages share, so a view can pass from one page to the next. */
export const browserEveningClient = createBrowserEveningClient();
