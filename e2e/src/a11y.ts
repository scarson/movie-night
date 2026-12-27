// ABOUTME: Visits every screen of an evening and checks it for people who use a keyboard, a screen reader or large text.
// ABOUTME: Usage: npm run a11y -- --base URL --repo PATH. It reads roles, focus and announcements; no real screen reader is used.
import axe from "axe-core";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import type { Browser } from "playwright";
import { launchBrowser } from "./browser.ts";
import { Expected, type Phone } from "./phone.ts";
import { overflowing, smallTargets } from "./page-checks.ts";
import { Evening } from "./evening.ts";
import { seeded } from "./random.ts";
import { WORDS } from "./screen.ts";
import { sleep, until } from "./types.ts";
import { LocalWorld, type World } from "./world.ts";

const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
/** DESIGN.md asks for 44; WCAG 2.2 AA (2.5.8) requires 24. */
const DESIGN_TARGET = 44;
const WCAG_TARGET = 24;

interface Finding {
  screen: string;
  width: number;
  severity: "fails WCAG 2.2 AA" | "misses DESIGN.md" | "check by hand";
  what: string;
}

interface Announcement {
  at: number;
  text: string;
  /** A region that arrives together with its words is often not read out. */
  regionWasThere: boolean;
}

/** Runs in the page: notes every change of a live region's words. */
function listenToLiveRegions(name: string): void {
  const known = new Map<Element, string>();
  const report = (window as unknown as Record<string, (a: Announcement) => void>)[name];
  const look = () => {
    for (const region of document.querySelectorAll("[role=status], [role=alert], [aria-live]:not([aria-live=off])")) {
      const text = (region.textContent ?? "").trim();
      const before = known.get(region);
      if (before === text) continue;
      known.set(region, text);
      if (text) report({ at: Date.now(), text, regionWasThere: before !== undefined });
    }
  };
  new MutationObserver(look).observe(document, { childList: true, subtree: true, characterData: true });
}

class Audit {
  readonly findings: Finding[] = [];
  readonly notes: string[] = [];
  readonly visited: string[] = [];

  add(screen: string, width: number, severity: Finding["severity"], what: string): void {
    if (!this.findings.some((f) => f.screen === screen && f.width === width && f.what === what)) this.findings.push({ screen, width, severity, what });
  }

  async check(phone: Phone, screen: string, width: number): Promise<void> {
    // Entrances fade in; contrast measured half way through a fade is not what people see.
    await sleep(1_200);
    this.visited.push(`${screen} at ${width}px`);
    await phone.page.evaluate(axe.source);
    const result = (await phone.page.evaluate((tags) => (window as unknown as { axe: typeof axe }).axe.run(document, { runOnly: tags }), AXE_TAGS)) as axe.AxeResults;
    for (const v of result.violations) this.add(screen, width, "fails WCAG 2.2 AA", `${v.id}: ${v.help} (${v.nodes.length}, for example ${v.nodes[0].html.slice(0, 120)})`);
    for (const v of result.incomplete) this.add(screen, width, "check by hand", `${v.id}: ${v.help} (${v.nodes.length})`);
    for (const t of await smallTargets(phone.page, WCAG_TARGET)) this.add(screen, width, "fails WCAG 2.2 AA", `target too small: ${t}`);
    for (const t of await smallTargets(phone.page, DESIGN_TARGET)) this.add(screen, width, "misses DESIGN.md", `target under ${DESIGN_TARGET} px: ${t}`);
    for (const t of await overflowing(phone.page)) this.add(screen, width, "fails WCAG 2.2 AA", `cut off: ${t}`);
  }

  /** After the screen changes, focus must be somewhere that says what changed, not lost at the top of the page. */
  async focusMoved(phone: Phone, screen: string, width: number): Promise<void> {
    const focus = await phone.page.evaluate(() => ({ tag: document.activeElement?.tagName ?? "none", text: (document.activeElement?.textContent ?? "").trim().slice(0, 60) }));
    if (focus.tag === "BODY" || focus.tag === "none") this.add(screen, width, "fails WCAG 2.2 AA", "focus is lost when this screen appears (2.4.3)");
    else this.notes.push(`${screen}: focus lands on ${focus.tag.toLowerCase()} "${focus.text}"`);
  }
}

async function openPhone(evening: Evening, name: string, width: number): Promise<{ phone: Phone; heard: Announcement[] }> {
  const phone = await evening.phone(name, { width, height: 700, reducedMotion: false });
  const heard: Announcement[] = [];
  await phone.context.exposeBinding("__blindTestsHeard", (_s, a: Announcement) => void heard.push(a));
  await phone.context.addInitScript({ content: `globalThis.__name ??= (f) => f;(${listenToLiveRegions})("__blindTestsHeard");` });
  return { phone, heard };
}

/** A keyboard focus style that can be seen: an outline or a ring. */
async function focusIsVisible(phone: Phone): Promise<boolean> {
  return phone.page.evaluate(() => {
    const e = document.activeElement;
    if (!e || e === document.body) return false;
    const s = getComputedStyle(e);
    return (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 1) || s.boxShadow !== "none";
  });
}

async function pressByKeyboard(audit: Audit, phone: Phone, screen: string, width: number, control: { role: "button" | "link"; name: string }): Promise<void> {
  if (!(await phone.tabTo(control))) throw new Expected(`${screen}: "${control.name}" cannot be reached with Tab`);
  if (!(await focusIsVisible(phone))) audit.add(screen, width, "fails WCAG 2.2 AA", `no visible focus on "${control.name}" (2.4.7)`);
  await phone.press("Enter");
}

/** A whole evening at one width, both phones by keyboard alone, checking each screen as it comes. */
async function evening(audit: Audit, browser: Browser, base: string, world: World, width: number, address: string): Promise<void> {
  const played = new Evening({ browser, base, world, random: seeded(width), address, questionCount: null });
  try {
    const { phone: a, heard: heardA } = await openPhone(played, "phone A", width);
    const { phone: b, heard: heardB } = await openPhone(played, "phone B", width);
    await a.goto("/");
    const landing = await a.waitForScreen(["start"]);
    await audit.check(a, "landing", width);
    await pressByKeyboard(audit, a, "landing", width, { role: landing.startRole, name: landing.startName });
    await played.readInvite(a);
    await audit.focusMoved(a, "code", width);
    await audit.check(a, "code", width);
    const qr = (await a.tree()).find((n) => n.role === "img" && WORDS.qr.test(n.name));
    if (!qr) audit.add("code", width, "fails WCAG 2.2 AA", "the QR code has no text alternative (1.1.1)");
    else audit.notes.push(`code: the QR code is described as "${qr.name}"`);

    await b.goto("/");
    const opener = (await b.tree()).find((n) => (n.role === "link" || n.role === "button") && WORDS.codeField.test(n.name));
    if (!opener) throw new Expected("The landing page offers no way to type a code");
    await sleep(1_000);
    await pressByKeyboard(audit, b, "landing", width, { role: opener.role as "link" | "button", name: opener.name });
    const field = await until(async () => (await b.tree()).find((n) => n.role === "textbox"), 10_000);
    if (!field) throw new Expected("No field to type a code into");
    await audit.focusMoved(b, "typing a code", width);
    await audit.check(b, "typing a code", width);
    if (!(await b.tabTo({ role: "textbox", name: field.name }))) throw new Expected("The code field cannot be reached with Tab");
    await b.page.keyboard.type(played.code === "222222" ? "333333" : "222222", { delay: 30 });
    if (!(await until(async () => b.sentSince(0), 1_500))) await b.press("Enter");
    if (!(await until(async () => heardB.some((h) => /code/i.test(h.text)), 10_000))) audit.add("refused code", width, "fails WCAG 2.2 AA", "a refused code is not announced (4.1.3)");
    await audit.check(b, "refused code", width);
    if (!(await b.tabTo({ role: "textbox", name: field.name }))) throw new Expected("The code field cannot be reached again after a refusal");
    await b.press("Control+A");
    const before = b.recorder.sent.length;
    await b.page.keyboard.type(played.code!, { delay: 30 });
    if (!(await until(async () => b.sentSince(before), 1_500))) await b.press("Enter");

    for (const [phone, name] of [[b, "joining phone"], [a, "starting phone"]] as const) {
      await phone.waitForScreen(["question"]);
      await audit.focusMoved(phone, `first question, ${name}`, width);
    }
    await audit.check(b, "question", width);

    let waitedAt = 0;
    const checkWaiting = async (phone: Phone) => {
      waitedAt = Date.now();
      await audit.focusMoved(phone, "waiting", width);
      await audit.check(phone, "waiting", width);
      const heard = heardB.filter((h) => WORDS.waiting.test(h.text) && !/sending/i.test(h.text));
      if (heard.length === 0) audit.add("waiting", width, "fails WCAG 2.2 AA", "waiting for the other person is not announced (4.1.3)");
      else audit.notes.push(`waiting: announced "${heard[0].text}"${heard[0].regionWasThere ? "" : " in a region that arrived with it"}`);
    };
    await played.play("B", b, { keyboard: true, during: async (m, p) => {
      if (m.at === "question" && m.index === 2) await audit.focusMoved(p, "a later question", width);
      if (m.at !== "waiting") return;
      await checkWaiting(p);
      void played.play("A", a, { keyboard: true }).catch((e) => audit.add("evening", width, "check by hand", `starting phone: ${e.message}`));
    } });
    await until(async () => played.films.A, 30_000);
    const film = played.films.B!.title;
    for (const [phone, heard, name] of [[b, heardB, "joining phone"], [a, heardA, "starting phone"]] as const) {
      await sleep(1_500);
      const onTitle = await phone.page.evaluate((t) => (document.activeElement?.textContent ?? "").includes(t) && document.activeElement !== document.body, film);
      const spoken = heard.some((h) => h.at > waitedAt && h.text.includes(film));
      if (!onTitle && !spoken) audit.add("film", width, "fails WCAG 2.2 AA", `the film is neither announced nor given focus on the ${name} (4.1.3)`);
      else audit.notes.push(`film, ${name}: ${onTitle ? "focus moves to its title" : ""}${onTitle && spoken ? " and " : ""}${spoken ? "announced" : ""}`);
    }
    await audit.check(b, "film", width);
  } finally {
    await played.close();
  }
}

/** Screens met only when something goes wrong. */
async function endings(audit: Audit, browser: Browser, base: string, world: World, width: number, address: string): Promise<void> {
  const played = new Evening({ browser, base, world, random: seeded(width), address, questionCount: null });
  try {
    const { phone: a } = await openPhone(played, "phone A", width);
    await played.start(a);
    await world.expireCode(played.code!);
    await a.waitForScreen(["closed"], 20_000);
    await audit.focusMoved(a, "code ran out", width);
    await audit.check(a, "code ran out", width);
  } finally {
    await played.close();
  }
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { base: { type: "string" }, repo: { type: "string" }, out: { type: "string", default: "runs/a11y" } } });
  if (!values.base || !values.repo) throw new Error("Give --base URL and --repo PATH");
  const world = new LocalWorld(resolve(values.repo), values.base);
  const browser = await launchBrowser(values.base);
  const audit = new Audit();
  const broke: string[] = [];
  const block = (Date.now() & 0xffff).toString(16);
  for (const [i, width] of [375, 320].entries()) {
    for (const [j, part] of [evening, endings].entries()) {
      await part(audit, browser, values.base, world, width, `2001:db8:${block}:${i}${j}::1`).catch((e: unknown) => broke.push(`${part.name} at ${width}px: ${e instanceof Error ? e.message : e}`));
    }
  }
  await browser.close();
  world.close();
  mkdirSync(values.out, { recursive: true });
  writeFileSync(join(values.out, "a11y.json"), JSON.stringify({ ...audit, broke }, null, 2));
  console.log(`Checked: ${audit.visited.join(", ")}\n`);
  for (const severity of ["fails WCAG 2.2 AA", "misses DESIGN.md", "check by hand"] as const) {
    const group = audit.findings.filter((f) => f.severity === severity);
    console.log(`${severity}: ${group.length}`);
    for (const f of group) console.log(`  ${f.screen} (${f.width}px): ${f.what}`);
  }
  console.log(`\nObserved:\n${[...new Set(audit.notes)].map((n) => `  ${n}`).join("\n")}`);
  if (broke.length > 0) console.log(`\nCould not finish:\n${broke.map((b) => `  ${b}`).join("\n")}`);
  process.exitCode = broke.length > 0 || audit.findings.some((f) => f.severity === "fails WCAG 2.2 AA") ? 1 : 0;
}

await main();
