// ABOUTME: Decides whether anything one phone received tells it what the other person answered.
// ABOUTME: Per-evening checks use what was sent and when; compareViews and inferenceAudit compare whole evenings.
import { WORDS } from "./screen.ts";
import type { Answer, EveningRecord, LeakFinding, Received, Sent } from "./types.ts";

export interface View {
  to: string;
  received: Received[];
  ownAnswers: Answer[];
  ownSent: Sent[];
  ownRoughDay: boolean;
}

export interface OtherPerson {
  answers: Answer[];
  sent: Sent[];
  roughDay: boolean;
}

/** Text a phone was sent before anyone had answered anything: the same for everybody, so it tells nothing. */
export class Catalogue {
  private readonly texts = new Set<string>();

  add(text: string): void {
    this.texts.add(flat(text));
  }

  /** Whether the words around `index` were already there when nobody had answered. */
  knows(text: string, index: number, length: number): boolean {
    const around = flat(text.slice(Math.max(0, index - 15), index + length + 15));
    for (const known of this.texts) if (known.includes(around)) return true;
    return false;
  }
}

const flat = (text: string) => normalise(text).replace(/\s+/g, " ").toLowerCase();

/** Values that differ between any two evenings, whatever was answered. The length of an identifier is kept. */
export function normalise(text: string, evening: string[] = []): string {
  let result = text;
  for (const token of evening) if (token) result = result.replaceAll(token, "<evening>");
  return result
    .replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z?/g, "<time>")
    .replace(/(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d\d \w{3} \d{4} \d\d:\d\d:\d\d GMT/g, "<time>")
    .replace(/\b1[6-9]\d{11}\b/g, "<ms>")
    // Next.js puts a random token on page-code requests and prints the address it was asked for into the
    // page, with the token or without. The tag then follows the text, which is compared itself.
    .replace(/\?_rsc=[\w-]+/g, "")
    .replace(/^etag: .*$/gim, "etag: <tag>")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "<uuid>")
    .replace(/[A-Za-z0-9_-]{16,}/g, (token) => (/\d/.test(token) && /[a-z]/i.test(token) ? `<id:${token.length}>` : token));
}

/** The text itself, and whatever it hides in URL escapes, base64 or JSON strings. */
export function layers(text: string): string[] {
  const found = [text];
  if (/%[0-9a-f]{2}/i.test(text)) {
    try {
      found.push(decodeURIComponent(text));
    } catch {
      found.push(text.replace(/%([0-9a-f]{2})/gi, (_m, hex: string) => String.fromCharCode(parseInt(hex, 16))));
    }
  }
  if (/\\["u]/.test(text)) found.push(text.replace(/\\u([0-9a-f]{4})/gi, (_m, hex: string) => String.fromCharCode(parseInt(hex, 16))).replace(/\\"/g, '"'));
  for (const [token] of text.matchAll(/[A-Za-z0-9+/_-]{12,}={0,2}/g)) {
    const decoded = Buffer.from(token.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
    if (/^[\x09\x0a\x0d\x20-\x7e]{6,}$/.test(decoded)) found.push(decoded);
  }
  return found;
}

export interface Leaf {
  key: string;
  path: string;
  value: string | number | boolean | null;
}

export function jsonLeaves(text: string): Leaf[] {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return [];
  }
  const found: Leaf[] = [];
  const visit = (node: unknown, path: string, key: string): void => {
    if (Array.isArray(node)) node.forEach((child) => visit(child, `${path}[]`, key));
    else if (node !== null && typeof node === "object") for (const [k, child] of Object.entries(node)) visit(child, `${path}.${k}`, k);
    else found.push({ key, path, value: node as Leaf["value"] });
  };
  visit(value, "", "");
  return found;
}

function sentLeaves(sent: Sent[]): Leaf[] {
  return sent.flatMap((request) => {
    const query = [...new URL(request.url).searchParams].map(([key, value]) => ({ key, path: `?${key}`, value }));
    if (!request.body) return query;
    const json = jsonLeaves(request.body);
    if (json.length > 0) return [...query, ...json];
    return [...query, ...[...new URLSearchParams(request.body)].map(([key, value]) => ({ key, path: key, value }))];
  });
}

export function count(text: string, phrase: string): number {
  return positions(text, phrase).length;
}

function positions(text: string, phrase: string): number[] {
  const escaped = phrase.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  if (!escaped) return [];
  return [...text.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "giu"))].map((m) => m.index);
}

/** Everything in one evening that breaks, or may break, "neither phone receives the other's answers". */
export function findLeaks(view: View, other: OtherPerson, film: string | null, catalogue: Catalogue): LeakFinding[] {
  const first = other.answers[0]?.tappedAt;
  if (first === undefined) return [];
  // Nothing received before the other person's first tap can depend on their answers.
  const messages = view.received.filter((m) => !m.shared && m.at >= first && m.text !== "[cut short]");
  const revealedAt = film ? (messages.find((m) => carriesFilm(m, film))?.at ?? Infinity) : Infinity;
  return dedupe([
    ...messages.flatMap((m) => optionLeaks(m, view, other, m.at < revealedAt)),
    ...valueLeaks(messages, view, other, revealedAt, catalogue),
    ...messages.flatMap((m) => roughDayLeaks(m, view, other, catalogue)),
    ...progressLeaks(messages, view, other),
  ]);
}

/** A reply with the title as a value of its own. Looking for the bare words would take any page for one when the film is called "Her". */
function carriesFilm(message: Received, film: string): boolean {
  return jsonLeaves(message.text).some((l) => l.value === film);
}

/** An answer's label where its alternatives are missing. A list naming all the options equally tells nothing. */
function optionLeaks(message: Received, view: View, other: OtherPerson, beforeFilm: boolean): LeakFinding[] {
  const found: LeakFinding[] = [];
  for (const answer of other.answers) {
    if (message.at < answer.tappedAt) continue;
    // Both picked the same: one evening cannot tell whose it is. compareViews covers that case.
    if (view.ownAnswers.some((own) => own.question === answer.question && own.option === answer.option)) continue;
    for (const text of layers(message.text)) {
      const times = count(text, answer.option);
      if (times === 0) continue;
      const siblings = answer.options.filter((o) => o !== answer.option).map((o) => count(text, o));
      if (times <= Math.min(...siblings)) continue;
      const sentence = sentenceWith(text, answer.option);
      found.push({
        certainty: beforeFilm ? "leak" : "possible",
        check: "answer words",
        to: view.to,
        source: `${message.kind} ${message.source}`,
        detail: `"${answer.option}" (answer to "${answer.question}") in: ${sentence}`,
        sentence,
        option: answer.option,
      });
      break;
    }
  }
  return found;
}

/**
 * What the other phone sent as its answers, arriving here: the same key and value, or the bare value in a
 * place where nobody's phone had it before anyone answered. Film prose may share a word with a value
 * ("short"), so with the film a bare value counts only when it stands alone as a field or outside the page.
 */
function valueLeaks(messages: Received[], view: View, other: OtherPerson, revealedAt: number, catalogue: Catalogue): LeakFinding[] {
  const own = new Set(sentLeaves(view.ownSent).map((l) => `${l.key}=${l.value}`));
  const ownValues = new Set(sentLeaves(view.ownSent).map((l) => String(l.value)));
  // What they sent before answering anything (the evening's code, for one) cannot be an answer.
  for (const l of sentLeaves(other.sent.filter((s) => s.at < other.answers[0].tappedAt - 50))) own.add(`${l.key}=${l.value}`);
  const writes = other.sent.filter((s) => s.method !== "GET" && s.at >= other.answers[0].tappedAt - 50);
  const theirs = sentLeaves(writes).filter((l) => l.key && l.value !== null && !own.has(`${l.key}=${l.value}`));
  if (theirs.length === 0) return [];
  const found: LeakFinding[] = [];
  const sentByEither = (value: string) => ownValues.has(value) || theirs.some((t) => String(t.value) === value);
  const labels = other.answers.flatMap((a) => a.options);
  const bare = [...new Set(theirs.map((l) => l.value).filter((v): v is string => typeof v === "string" && v.length >= 3 && !ownValues.has(v)))];
  for (const message of messages) {
    // The page's own markup is drawn from the bundle and from bodies already checked here.
    if (message.kind === "screen") continue;
    for (const text of layers(message.text)) {
      const leaves = jsonLeaves(text);
      for (const value of bare) {
        // Option labels are judged by optionLeaks; blanking them keeps "funny" in "Something funny" out of this.
        const unlabelled = labels.reduce((t, label) => t.replaceAll(label, (l) => " ".repeat(l.length)), text);
        // "warm" inside a style name such as text-warm-white is not the answer "warm".
        const unexplained = positions(unlabelled, value).filter((at) => text[at - 1] !== "-" && text[at + value.length] !== "-").filter((at) => !catalogue.knows(text, at, value.length));
        if (unexplained.length === 0) continue;
        const listed = leaves.filter((l) => l.value === value && leaves.some((o) => o.path === l.path && !sentByEither(String(o.value))));
        if (listed.length >= unexplained.length) continue;
        const alone = unexplained.some((at) => /["'=:]/.test(text[at - 1] ?? "") && /["'&;,}]|$/.test(text[at + value.length] ?? "") && text[at + value.length] !== " ");
        if (message.at >= revealedAt && message.kind === "body" && !alone) continue;
        const near = text.slice(Math.max(0, unexplained[0] - 40), unexplained[0] + 40).replace(/\s+/g, " ");
        found.push({ certainty: "leak", check: "answer value", to: view.to, source: `${message.kind} ${message.source}`, detail: `"${value}", sent by the other phone as an answer, arrived in: ${near}` });
      }
      for (const leaf of theirs) {
        const sameKey = leaves.filter((l) => l.key === leaf.key);
        if (!sameKey.some((l) => l.value === leaf.value)) continue;
        // A list of every possible value includes some that neither person sent.
        const values = new Set(sameKey.map((l) => String(l.value)));
        if (![...values].every(sentByEither)) continue;
        found.push({ certainty: "leak", check: "answer value", to: view.to, source: `${message.kind} ${message.source}`, detail: `"${leaf.key}": ${JSON.stringify(leaf.value)} was sent by the other phone and came back to this one` });
      }
    }
  }
  return found;
}

/** Any sign of the rough-day choice that was not already in the page for everybody. */
function roughDayLeaks(message: Received, view: View, other: OtherPerson, catalogue: Catalogue): LeakFinding[] {
  if (view.ownRoughDay && !other.roughDay) return [];
  const signs = [WORDS.roughDay, /\b(?:rough|tired|generous|generosity|gentle)[A-Za-z_]*"?\s*[:=]/i];
  for (const text of layers(message.text)) {
    for (const sign of signs) {
      const match = sign.exec(text);
      if (!match || catalogue.knows(text, match.index, match[0].length)) continue;
      return [{ certainty: "leak", check: "rough day", to: view.to, source: `${message.kind} ${message.source}`, detail: `"${text.slice(Math.max(0, match.index - 40), match.index + 60).replace(/\s+/g, " ")}"` }];
    }
  }
  return [];
}

/** While the other person is still answering, nothing sent here may change: that would show how far they are. */
function progressLeaks(messages: Received[], view: View, other: OtherPerson): LeakFinding[] {
  const from = other.answers[0].tappedAt;
  const to = other.answers.at(-1)!.tappedAt;
  const ownLast = Math.max(0, ...view.ownSent.filter((s) => s.method !== "GET").map((s) => s.at), ...view.ownAnswers.map((a) => a.tappedAt));
  const states = new Map<string, Set<string>>();
  for (const m of messages) {
    if (!["body", "websocket", "event-stream"].includes(m.kind) || m.at < Math.max(from, ownLast + 1_000) || m.at >= to) continue;
    // Page code for one address comes in several cuts; only the same request can be compared with itself.
    const source = `${m.kind} ${jsonLeaves(m.text).length > 0 ? m.source.split("?")[0] : m.source}`;
    states.set(source, (states.get(source) ?? new Set()).add(normalise(m.text)));
  }
  return [...states].filter(([, seen]) => seen.size > 1).map(([source, seen]) => {
    const [one, two] = [...seen];
    return { certainty: "leak" as const, check: "progress", to: view.to, source, detail: `${seen.size} different replies while the other person was still answering: ${firstDifference(one, two)}` };
  });
}

export function firstDifference(one: string, two: string): string {
  let i = 0;
  while (i < one.length && one[i] === two[i]) i++;
  const from = Math.max(0, i - 25);
  return `"${one.slice(from, i + 45)}" / "${two.slice(from, i + 45)}"`;
}

function sentenceWith(text: string, phrase: string): string {
  const plain = text.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, "\n");
  const pieces = (count(plain, phrase) > 0 ? plain : text).split(/(?<=[.!?])\s|[\n"]/);
  return (pieces.find((p) => count(p, phrase) > 0) ?? phrase).trim().slice(0, 200);
}

function dedupe(findings: LeakFinding[]): LeakFinding[] {
  const seen = new Set<string>();
  return findings.filter((f) => {
    const key = [f.certainty, f.check, f.to, f.source.split("?")[0], f.detail].join("|");
    return seen.has(key) ? false : seen.add(key);
  });
}

// ---------------------------------------------------------------------------
// Comparing evenings that differ only in one person's answers

export type Stage = "before the film" | "with the film";

/** What one phone was sent, as sets of values by place, with per-evening identifiers removed. */
export function viewValues(received: Received[], film: string | null, evening: string[]): Record<Stage, Map<string, Set<string>>> {
  const stages = { "before the film": new Map<string, Set<string>>(), "with the film": new Map<string, Set<string>>() };
  let stage: Stage = "before the film";
  const put = (path: string, value: string) => stages[stage].set(path, (stages[stage].get(path) ?? new Set()).add(value));
  for (const m of received) {
    if (m.shared || m.kind === "storage" || m.text === "[cut short]") continue;
    if (film && stage === "before the film" && carriesFilm(m, film)) stage = "with the film";
    const place = `${m.kind} ${normalise(m.source, evening).split("?")[0]}`;
    // Read as JSON first: taking times out of the text beforehand would leave it unreadable.
    const leaves = jsonLeaves(m.text);
    const text = normalise(m.text, evening);
    if (leaves.length === 0) put(place, m.kind === "screen" ? text.replace(/<script\b[\s\S]*?<\/script>/gi, "") : text);
    for (const leaf of leaves) {
      // Milliseconds left vary with the machine; summary.ts compares timing over many evenings instead.
      const countdown = typeof leaf.value === "number" && /ms$/i.test(leaf.key);
      put(`${place} ${leaf.path}`, countdown ? "<countdown>" : normalise(String(leaf.value), evening));
    }
  }
  return stages;
}

export interface Difference {
  stage: Stage;
  place: string;
  detail: string;
}

/**
 * `first` and `repeat` had identical answers on both sides; `changed` differs only in the other person's.
 * A place that varies between the first two varies by itself; one that varies only in the third depends
 * on the other person's answers. Shapes are compared for the self-varying ones, so a longer identifier shows.
 */
export function compareViews(first: Record<Stage, Map<string, Set<string>>>, repeat: typeof first, changed: typeof first): Difference[] {
  const differences: Difference[] = [];
  for (const stage of ["before the film", "with the film"] as const) {
    const places = new Set([first, repeat, changed].flatMap((v) => [...v[stage].keys()]));
    for (const place of places) {
      const known = new Set([...(first[stage].get(place) ?? []), ...(repeat[stage].get(place) ?? [])]);
      const here = changed[stage].get(place);
      // Polling can miss a value that lasted a moment; only a value nobody saw before, or none at all, counts.
      if (here && known.size > 0 && [...here].every((value) => known.has(value))) continue;
      const [a, b, c] = [first, repeat, changed].map((v) => describeSet(v[stage].get(place)));
      if (a === c || b === c) continue;
      if (a === b) differences.push({ stage, place, detail: firstDifference(a, c) });
      else {
        const [sa, sb, sc] = [a, b, c].map(shape);
        if (sa === sb && sa !== sc) differences.push({ stage, place, detail: `shape ${firstDifference(sa, sc)}` });
      }
    }
  }
  return differences;
}

const describeSet = (values: Set<string> | undefined) => (values ? [...values].sort().join("\u0001") : "(absent)");
const shape = (value: string) => value.replace(/[a-z]/g, "a").replace(/[A-Z]/g, "A").replace(/\d/g, "9");

// ---------------------------------------------------------------------------
// Judging many evenings together

/**
 * A "possible" finding is an answer's word in film prose ("a funny heist"). It is harmless when the same
 * sentence was also shown in an evening where the other person did not pick that answer.
 */
export function settlePossible(records: EveningRecord[]): { cleared: number; standing: { id: string; finding: LeakFinding }[] } {
  const innocent = new Set<string>();
  for (const record of records) {
    const sides = [[record.revealTextA, record.answersB, record.answersA], [record.revealTextB, record.answersA, record.answersB]] as const;
    for (const [texts, others] of sides) {
      const picked = new Set(others.map((a) => a.slice(a.indexOf(" = ") + 3)));
      for (const text of texts) for (const piece of text.split(/(?<=[.!?])\s|[\n"]/)) innocent.add(`${piece.trim().slice(0, 200)}|${[...picked].sort().join("~")}`);
    }
  }
  const shownWithout = (sentence: string, option: string) =>
    [...innocent].some((entry) => {
      const cut = entry.lastIndexOf("|");
      return entry.slice(0, cut) === sentence && !entry.slice(cut + 1).split("~").includes(option);
    });
  const standing: { id: string; finding: LeakFinding }[] = [];
  let cleared = 0;
  for (const record of records) {
    for (const finding of record.leaks.filter((l) => l.certainty === "possible")) {
      if (finding.sentence && finding.option && shownWithout(finding.sentence, finding.option)) cleared++;
      else standing.push({ id: record.id, finding });
    }
  }
  return { cleared, standing };
}

/** Fields of the replies that carried the film, with ids and times taken out. */
export function revealFields(received: Received[], film: string, code: string | null): Record<string, string> {
  const replies = received.filter((m) => m.kind === "body" && !m.shared && count(m.text, film) > 0 && jsonLeaves(m.text).length > 0);
  const values = viewValues(replies, film, code ? [code] : [])["with the film"];
  return Object.fromEntries([...values].map(([place, set]) => [place, [...set].sort().join(" | ").slice(0, 300)]));
}

export interface Dependence {
  place: string;
  films: number;
  example: string;
}

/**
 * Fields that differed between evenings with the very same film and alternatives. The film has to depend on
 * both people; each field listed here tells a phone something more, and a person must judge what.
 */
export function beyondTheFilm(records: EveningRecord[]): Dependence[] {
  const found = new Map<string, { films: Set<string>; example: string }>();
  for (const side of ["A", "B"] as const) {
    const groups = Map.groupBy(records.filter((r) => r[`revealText${side}`].length > 0), (r) => r[`revealText${side}`][0]);
    for (const [film, group] of groups) {
      for (const place of new Set(group.flatMap((r) => Object.keys(r[`revealFields${side}`])))) {
        const values = new Set(group.map((r) => r[`revealFields${side}`][place]).filter((v) => v !== undefined));
        if (values.size < 2) continue;
        const entry = found.get(place) ?? { films: new Set<string>(), example: [...values].slice(0, 3).join("  /  ").slice(0, 200) };
        entry.films.add(film);
        found.set(place, entry);
      }
    }
  }
  return [...found].map(([place, { films, example }]) => ({ place, films: films.size, example }));
}

/**
 * The one line shown with the film that depends on more than the film: how the two people differ. It may
 * only ever be one of a few fixed sentences. It is whatever the page adds after the film's own reason.
 */
export function differenceLines(records: EveningRecord[]): Map<string, number> {
  const lines = new Map<string, number>();
  for (const r of records) {
    for (const side of ["A", "B"] as const) {
      const line = differenceLine(r, side);
      if (line) lines.set(line, (lines.get(line) ?? 0) + 1);
    }
  }
  return lines;
}

function differenceLine(r: EveningRecord, side: "A" | "B"): string | null {
  const shown = r[`revealText${side}`][1];
  const reason = Object.entries(r[`revealFields${side}`]).find(([place]) => place.endsWith(".film.reason"))?.[1];
  if (!shown || !reason || !shown.includes(reason)) return null;
  return shown.slice(shown.indexOf(reason) + reason.length).trim() || null;
}

export interface Telling {
  line: string;
  question: string;
  own: string;
  /** The other person's likeliest answer, and how often it was right with the line and without it. */
  guess: string;
  withLine: number;
  without: number;
  evenings: number;
}

/**
 * What the difference line adds to a guess. For one question, one own answer and one line: how often the
 * other person's commonest answer came up, against how often it comes up for everybody. 100% means the
 * line gives that answer away.
 */
export function whatTheLineTells(records: EveningRecord[], smallestGroup = 15): Telling[] {
  const seen: { line: string; question: string; own: string; theirs: string }[] = [];
  for (const r of records) {
    for (const side of ["A", "B"] as const) {
      const line = differenceLine(r, side);
      const [own, theirs] = side === "A" ? [r.answersA, r.answersB] : [r.answersB, r.answersA];
      if (!line) continue;
      for (const answer of own) {
        const [question, option] = answer.split(" = ");
        const other = theirs.find((a) => a.startsWith(`${question} = `));
        if (other) seen.push({ line, question, own: option, theirs: other.slice(question.length + 3) });
      }
    }
  }
  const share = (group: typeof seen, option: string) => group.filter((x) => x.theirs === option).length / group.length;
  return [...Map.groupBy(seen, (x) => `${x.line}|${x.question}|${x.own}`).values()]
    .filter((group) => group.length >= smallestGroup)
    .map((group) => {
      const options = [...new Set(group.map((x) => x.theirs))];
      const guess = options.reduce((best, o) => (share(group, o) > share(group, best) ? o : best));
      const { line, question, own } = group[0];
      return { line, question, own, guess, withLine: share(group, guess), without: share(seen.filter((x) => x.question === question), guess), evenings: group.length };
    })
    .sort((a, b) => b.withLine - a.withLine);
}

export interface Inference {
  viewer: "A" | "B";
  question: string;
  option: string;
  evenings: number;
  /** How likely this agreement would be if the text said nothing about the answer. */
  chance: number;
  from: "film and alternatives" | "everything shown";
  shown: string;
}

/**
 * Whether what a phone shows with the film gives the other person's answer away. Evenings where this phone
 * showed the same thing are grouped; a group in which the other person always gave the same answer, more
 * often than luck explains, means a reader could work the answer out. The film itself must depend on both
 * people, so what the film alone gives away is reported separately from what the added wording gives away.
 */
export function inferenceAudit(records: EveningRecord[], smallestGroup = 6): Inference[] {
  const found: Inference[] = [];
  for (const viewer of ["A", "B"] as const) {
    const others = (r: EveningRecord) => (viewer === "A" ? r.answersB : r.answersA);
    const own = (r: EveningRecord) => (viewer === "A" ? r.answersA : r.answersB).join("; ");
    const shown = (r: EveningRecord) => (viewer === "A" ? r.revealTextA : r.revealTextB);
    const complete = records.filter((r) => shown(r).length > 0 && others(r).length > 0);
    const total = new Map<string, number>();
    for (const r of complete) for (const a of others(r)) total.set(a, (total.get(a) ?? 0) + 1);
    for (const from of ["film and alternatives", "everything shown"] as const) {
      const groups = Map.groupBy(complete, (r) => `${own(r)}\n${from === "everything shown" ? shown(r).join("\n") : shown(r).slice(0, 1).join("\n")}`);
      for (const group of groups.values()) {
        if (group.length < smallestGroup) continue;
        for (const answer of others(group[0])) {
          if (!group.every((r) => others(r).includes(answer))) continue;
          const chance = ((total.get(answer) ?? 0) / complete.length) ** group.length;
          const cut = answer.indexOf(" = ");
          if (chance < 0.0001) found.push({ viewer, question: answer.slice(0, cut), option: answer.slice(cut + 3), evenings: group.length, chance, from, shown: shown(group[0]).join(" | ").slice(0, 200) });
        }
      }
    }
  }
  return found;
}
