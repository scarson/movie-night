// ABOUTME: Turns the page's accessibility tree into one of the screens an evening can show.
// ABOUTME: Every word the harness expects from the app is in WORDS; adjust only this file when wording changes.
import { parse } from "yaml";

/** What a screen reader would meet, in reading order. */
export interface TreeNode {
  role: string;
  name: string;
  text: string;
  level: number | null;
  states: string[];
  url: string | null;
  /** Roles and names of the containers around it, outermost first. */
  within: string[];
}

/** The app's wording. Each pattern is matched against roles and accessible names only. */
export const WORDS = {
  start: /\b(start|begin|find (a|our|tonight)|pick (a|our|tonight)|no sign.?up|without (an account|signing))/i,
  signIn: /sign.?in|google|log.?in/i,
  codeField: /code/i,
  submitCode: /\b(join|go|enter|continue|next)\b/i,
  qr: /\b(qr|scan)\b/i,
  copyLink: /copy.*link|copy/i,
  share: /share|send/i,
  /** Moves on from a screen that has nothing to answer, for example the one showing the code. */
  carryOn: /\b(next|done|continue|carry on|go on|ready|answer|see (the|our|your) film|i'm in|let's)\b/i,
  leave: /\b(leave|never mind|stop|end (this|the)|quit|cancel)\b/i,
  confirmLeave: /\b(leave|yes|end)\b/i,
  startOver: /\b(start (again|over|your own|a new|another|another evening)|new evening|try again|your own)\b/i,
  waiting: /\b(waiting|still (answering|choosing|deciding|going)|sending your answers|on its way|other person|hang on|nearly)\b/i,
  alternatives: /\b(or|instead|also|alternatives?|seen it|backup)\b/i,
  keep: /\b(keep|save)\b/i,
  card: /\bcard\b|another couple/i,
  roughDay: /\b(rough|hard|tough|long|bad) day\b|go easy|be gentle/i,
  full: /\b(full|two people|already (has|have|got) two|both (seats|places))\b/i,
  expired: /\b(expired|too old|run out|no longer|has ended|is over|finished)\b/i,
  unknownCode: /\b(not (a|find|found|recogni[sz]ed)|don'?t (know|recogni[sz]e)|no evening|isn'?t|doesn'?t|check the code|wrong)\b/i,
  gone: /\b(has left|have left|left the|ended|is over|called it)\b/i,
  offline: /\b(offline|no connection|connection|reconnect|can't reach)/i,
} as const;

/** Buttons that can sit beside a question without being one of its answers. */
const NOT_AN_OPTION = /\b(back|skip|leave|start (over|again)|copy|share|menu|sign.?in|next|done|continue|cancel|undo|help|stop|quit|main content)\b/i;

const OPTION_ROLES = new Set(["radio", "button", "checkbox", "option"]);

export type Screen =
  | { kind: "start"; startName: string; startRole: "button" | "link"; hasCodeField: boolean }
  | { kind: "invite"; code: string | null; link: string | null; hasQr: boolean; carryOn: Control | null }
  | { kind: "question"; question: string; options: Control[]; submit: Control | null; roughDay: Control | null }
  | { kind: "waiting"; message: string; leave: Control | null }
  | { kind: "film"; title: string; reason: string; alternatives: string[]; keep: Control | null; hasCard: boolean }
  | { kind: "closed"; why: "full" | "expired" | "unknown-code" | "gone"; message: string; wayOn: Control | null }
  | { kind: "enter-code"; error: string | null; wayOn: Control | null }
  | { kind: "other"; heading: string; text: string };

export interface Control {
  role: "button" | "link" | "radio" | "checkbox" | "option" | "switch" | "textbox";
  name: string;
  states: string[];
  url: string | null;
}

/** Reads Playwright's ariaSnapshot YAML into a flat list in reading order. */
export function parseTree(snapshot: string): TreeNode[] {
  const nodes: TreeNode[] = [];
  const visit = (value: unknown, within: string[]): void => {
    if (value === null || value === undefined) return;
    if (Array.isArray(value)) {
      for (const child of value) visit(child, within);
      return;
    }
    if (typeof value === "object") {
      for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
        if (key === "/url") {
          const owner = nodes.at(-1);
          if (owner && !owner.url) owner.url = String(child);
          continue;
        }
        if (key.startsWith("/")) continue;
        const node = readKey(key, within);
        nodes.push(node);
        if (typeof child === "object" && child !== null) visit(child, [...within, `${node.role} ${node.name}`.trim()]);
        else if (child !== null && child !== undefined) node.text = String(child);
      }
      return;
    }
    nodes.push(readKey(String(value), within));
  };
  visit(parse(snapshot), []);
  return nodes;
}

function readKey(key: string, within: string[]): TreeNode {
  const match = /^([a-z]+)(?: "((?:[^"\\]|\\.)*)")?((?: \[[^\]]*\])*)$/i.exec(key.trim());
  if (!match) return { role: "text", name: "", text: key, level: null, states: [], url: null, within };
  const states = [...match[3].matchAll(/\[([^\]]*)\]/g)].map((m) => m[1]);
  const level = states.find((s) => s.startsWith("level="));
  return {
    role: match[1],
    name: (match[2] ?? "").replace(/\\(.)/g, "$1"),
    text: "",
    level: level ? Number(level.slice(6)) : null,
    states: states.filter((s) => !s.startsWith("level=")),
    url: null,
    within,
  };
}

function control(node: TreeNode): Control {
  return { role: node.role as Control["role"], name: node.name, states: node.states, url: node.url };
}

const words = (node: TreeNode) => `${node.name} ${node.text}`.trim();
const isPressable = (node: TreeNode) => node.role === "button" || node.role === "link";

/** The part of the page a person is meant to read: `main` when there is one. */
function mainPart(nodes: TreeNode[]): TreeNode[] {
  const inMain = nodes.filter((n) => n.within.some((w) => w === "main" || w.startsWith("main ")));
  return inMain.length > 0 ? inMain : nodes;
}

export function allText(nodes: TreeNode[]): string {
  return nodes.map(words).filter(Boolean).join("\n");
}

/** A code is short, mixed letters and digits or all capitals, sometimes split by a space or a dash. */
export function findCode(nodes: TreeNode[]): string | null {
  const shaped = /^[A-Z0-9]{2,5}(?:[ -]?[A-Z0-9]{2,5})?$/;
  // Spelled out so that a screen reader says it one character at a time.
  const spelled = /^(?:[A-Z0-9],? ){3,7}[A-Z0-9]$/;
  for (const node of nodes) {
    for (const piece of [node.text, node.name, ...words(node).split(/[:,.]\s*|\bcode\b(?: is)?\s*/i)]) {
      const candidate = piece.trim();
      // A film's year is shaped like a code.
      if (/^(?:19|20)\d\d$/.test(candidate)) continue;
      if (candidate.length >= 4 && (shaped.test(candidate) || spelled.test(candidate))) return candidate.replace(/[ ,-]/g, "");
    }
  }
  return null;
}

/** An address inside the page that opens this evening on another phone. */
export function findInviteLink(nodes: TreeNode[]): string | null {
  for (const node of nodes) {
    const inText = /https?:\/\/[^\s"']+/.exec(words(node));
    if (inText && !WORDS.signIn.test(words(node))) return inText[0];
  }
  return null;
}

/** What another phone needs to join, wherever it is shown: some designs keep it beside the first question. */
export function readInvite(nodes: TreeNode[]): { code: string | null; link: string | null; qr: TreeNode | null; copy: Control | null } {
  const main = mainPart(nodes);
  const copy = main.find((n) => isPressable(n) && WORDS.copyLink.test(n.name));
  return {
    code: findCode(main),
    link: findInviteLink(main),
    qr: main.find((n) => n.role === "img" && WORDS.qr.test(n.name)) ?? null,
    copy: copy ? control(copy) : null,
  };
}

/** Which screen this is. Order matters: a film wins over leftover wording from the wait. */
export function readScreen(nodes: TreeNode[]): Screen {
  const main = mainPart(nodes);
  const text = allText(main);
  const headings = main.filter((n) => n.role === "heading");
  const heading = headings[0] ? words(headings[0]) : "";
  const pressable = main.filter(isPressable);
  const find = (pattern: RegExp) => pressable.find((n) => pattern.test(n.name));
  const field = main.find((n) => (n.role === "textbox" || n.role === "searchbox") && WORDS.codeField.test(n.name));

  const film = readFilm(main);
  if (film) return film;

  const question = readQuestion(main, heading);
  const qr = main.find((n) => n.role === "img" && WORDS.qr.test(n.name));
  if (qr && !question) {
    const go = find(WORDS.carryOn);
    return { kind: "invite", code: findCode(main), link: findInviteLink(main), hasQr: true, carryOn: go ? control(go) : null };
  }
  if (question) return question;

  const start = pressable.find((n) => WORDS.start.test(n.name) && !WORDS.signIn.test(n.name) && !WORDS.startOver.test(n.name));
  if (field && !start) {
    const alert = main.find((n) => n.role === "alert" && words(n));
    const onward = pressable.find((n) => WORDS.startOver.test(n.name));
    return { kind: "enter-code", error: alert ? words(alert) : null, wayOn: onward ? control(onward) : null };
  }

  const status = main.find((n) => n.role === "status" && (WORDS.waiting.test(words(n)) || WORDS.offline.test(words(n))));
  const closed = readClosed(main, !!status);
  if (closed) return closed;

  if (status || WORDS.waiting.test(heading)) {
    const leave = find(WORDS.leave) ?? find(WORDS.startOver);
    return { kind: "waiting", message: status ? words(status) : heading, leave: leave ? control(leave) : null };
  }
  if (start) return { kind: "start", startName: start.name, startRole: start.role as "button" | "link", hasCodeField: !!field };
  return { kind: "other", heading, text };
}

/** A title of its own, then a heading that introduces the alternatives, each with a heading below it. */
function readFilm(main: TreeNode[]): Extract<Screen, { kind: "film" }> | null {
  const title = main.findIndex((n) => n.role === "heading" && n.level === 1);
  const second = main.findIndex((n, i) => i > title && n.role === "heading" && n.level === 2);
  if (title < 0 || second < 0 || !WORDS.alternatives.test(words(main[second]))) return null;
  const next = main.findIndex((n, i) => i > second && n.role === "heading" && n.level === 2);
  const keep = main.find((n) => isPressable(n) && WORDS.keep.test(n.name));
  return {
    kind: "film",
    title: words(main[title]),
    reason: main.slice(title + 1, second).filter((n) => n.role === "paragraph" || n.role === "text").map(words).join(" ").trim(),
    alternatives: main.slice(second + 1, next < 0 ? undefined : next).filter((n) => n.role === "heading" && n.level === 3).map(words),
    keep: keep ? control(keep) : null,
    hasCard: main.some((n) => n.role === "region" && WORDS.card.test(n.name)),
  };
}

function readQuestion(main: TreeNode[], heading: string): Extract<Screen, { kind: "question" }> | null {
  const rough = main.find((n) => ["switch", "checkbox", "button"].includes(n.role) && WORDS.roughDay.test(n.name));
  const group = main.find((n) => (n.role === "radiogroup" || n.role === "group") && n.name);
  const scope = group ? main.filter((n) => n.within.some((w) => w === `${group.role} ${group.name}`)) : main;
  const options = scope.filter((n) => OPTION_ROLES.has(n.role) && n.name && n !== rough && !NOT_AN_OPTION.test(n.name) && !WORDS.leave.test(n.name));
  if (options.length < 2) return null;
  // Without a named group, a page that offers a way in is the landing page, not a question.
  if (!group && options.some((n) => WORDS.start.test(n.name) || WORDS.startOver.test(n.name) || WORDS.signIn.test(n.name))) return null;
  if (!group && main.some((n) => n.role === "textbox")) return null;
  if (!group && !options.every((n) => n.role === options[0].role)) return null;
  const submit = main.find((n) => n.role === "button" && WORDS.carryOn.test(n.name) && !options.includes(n) && !n.states.includes("disabled"));
  return {
    kind: "question",
    question: group?.name || heading,
    options: options.map(control),
    submit: submit ? control(submit) : null,
    roughDay: rough ? control(rough) : null,
  };
}

/** Judged by headings and announcements only: body copy on the landing page may use the same words. */
function readClosed(main: TreeNode[], isWaiting: boolean): Extract<Screen, { kind: "closed" }> | null {
  if (isWaiting) return null;
  const onward = main.find((n) => isPressable(n) && (WORDS.startOver.test(n.name) || WORDS.start.test(n.name)));
  const wayOn = onward ? control(onward) : null;
  const spoken = main.filter((n) => ["heading", "alert", "status"].includes(n.role)).map(words).filter(Boolean).join(" ");
  const message = main.filter((n) => !isPressable(n)).map(words).filter(Boolean).join(" ").slice(0, 300);
  if (WORDS.full.test(spoken)) return { kind: "closed", why: "full", message, wayOn };
  if (WORDS.gone.test(spoken)) return { kind: "closed", why: "gone", message, wayOn };
  if (WORDS.expired.test(spoken)) return { kind: "closed", why: "expired", message, wayOn };
  if (WORDS.unknownCode.test(spoken) && wayOn && !main.some((n) => n.role === "img")) {
    return { kind: "closed", why: "unknown-code", message, wayOn };
  }
  return null;
}
