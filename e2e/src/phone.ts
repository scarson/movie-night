// ABOUTME: One phone: an isolated touch browser that taps by role and name, counts taps, and records its traffic.
// ABOUTME: Interruptions a real phone meets (lost signal, a locked screen, a refresh) are methods here.
import type { Browser, BrowserContext, CDPSession, Locator, Page } from "playwright";
import { Recorder } from "./recorder.ts";
import { parseTree, readScreen, type Control, type Screen, type TreeNode } from "./screen.ts";
import { firstSighting, REPORT, screensMet, watchVisibleText, type Sighting } from "./timeline.ts";
import { sleep, until } from "./types.ts";

export interface PhoneOptions {
  base: string;
  /** Sent as cf-connecting-ip, which Cloudflare sets in production. */
  address: string;
  width?: number;
  height?: number;
  reducedMotion?: boolean;
  /** Real phones have a share sheet; without one the app must fall back to copying. */
  hasShareSheet?: boolean;
}

export type TapStyle = "once" | "twice-fast" | "twice-slow";

export class Phone {
  readonly name: string;
  readonly context: BrowserContext;
  page: Page;
  readonly recorder: Recorder;
  readonly sightings: Sighting[];
  /** What the app handed to the phone's share sheet, as JSON. */
  readonly shared: string[];
  private readonly copied: string[];
  taps = 0;
  extraTaps = 0;
  keyPresses = 0;
  closed = false;
  private cdp: CDPSession;
  private countingStopped = false;

  private constructor(name: string, context: BrowserContext, page: Page, cdp: CDPSession, recorder: Recorder, sightings: Sighting[], shared: string[], copied: string[]) {
    this.name = name;
    this.context = context;
    this.page = page;
    this.cdp = cdp;
    this.recorder = recorder;
    this.sightings = sightings;
    this.shared = shared;
    this.copied = copied;
  }

  static async open(browser: Browser, name: string, options: PhoneOptions): Promise<Phone> {
    const context = await browser.newContext({
      viewport: { width: options.width ?? 390, height: options.height ?? 844 },
      deviceScaleFactor: 2,
      hasTouch: true,
      isMobile: true,
      reducedMotion: options.reducedMotion ? "reduce" : "no-preference",
      extraHTTPHeaders: { "cf-connecting-ip": options.address },
      baseURL: options.base,
    });
    context.setDefaultTimeout(10_000);
    context.setDefaultNavigationTimeout(30_000);
    const recorder = new Recorder(options.base);
    recorder.watchContext(context);
    const sightings: Sighting[] = [];
    const shared: string[] = [];
    const copied: string[] = [];
    await context.exposeBinding(REPORT, (_source, entry: Sighting) => void sightings.push(entry));
    // tsx wraps nested functions in a __name helper that only exists in Node; give the page one that does nothing.
    const helper = "globalThis.__name ??= (f) => f;";
    await context.addInitScript({ content: `${helper}(${watchVisibleText})(${JSON.stringify(REPORT)});` });
    await context.exposeBinding(SHARE, (_source, payload: string) => void shared.push(payload));
    await context.addInitScript({ content: `${helper}(${fakeShareSheet})(${JSON.stringify({ name: SHARE, present: options.hasShareSheet ?? true })});` });
    // Contexts of one browser share a clipboard, so without this one couple can paste another couple's link.
    await context.exposeBinding(COPIED, (_source, text: string) => void copied.push(text));
    await context.addInitScript({ content: `${helper}(${ownClipboard})(${JSON.stringify(COPIED)});` });
    await context.addInitScript(() => {
      // Lets lock() say the screen is off: Playwright pages otherwise always count as visible.
      const flag = window as unknown as { __screenOff?: boolean };
      Object.defineProperty(Document.prototype, "visibilityState", { configurable: true, get: () => (flag.__screenOff ? "hidden" : "visible") });
      Object.defineProperty(Document.prototype, "hidden", { configurable: true, get: () => !!flag.__screenOff });
    });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await recorder.watchPage(page, cdp);
    return new Phone(name, context, page, cdp, recorder, sightings, shared, copied);
  }

  async goto(address: string): Promise<number> {
    const at = Date.now();
    await this.page.goto(address, { waitUntil: "domcontentloaded" });
    return at;
  }

  async tree(): Promise<TreeNode[]> {
    try {
      return parseTree(await this.page.locator("body").ariaSnapshot({ timeout: 5_000 }));
    } catch (error) {
      if (this.closed || this.page.isClosed()) throw error;
      // The document was being replaced; the next look will see the page that replaced it.
      return [];
    }
  }

  async screen(): Promise<Screen> {
    return readScreen(await this.tree());
  }

  /** Waits for a screen, and says what was there instead when it never comes. */
  async waitForScreen<K extends Screen["kind"]>(kinds: K[], timeoutMs = 20_000): Promise<Extract<Screen, { kind: K }>> {
    let last: Screen | null = null;
    const found = await until(async () => {
      last = await this.screen();
      return kinds.includes(last.kind as K) ? last : null;
    }, timeoutMs);
    if (!found) throw new Expected(`${this.name}: expected ${kinds.join(" or ")} within ${timeoutMs / 1000}s, saw ${describe(last)}`);
    return found as Extract<Screen, { kind: K }>;
  }

  locate(control: Pick<Control, "role" | "name">): Locator {
    return this.page.getByRole(control.role, { name: control.name, exact: true }).first();
  }

  /** Taps like a finger, at the middle of the control, and returns the moment the finger landed. */
  async tap(control: Pick<Control, "role" | "name">, options: { style?: TapStyle; optional?: boolean; release?: () => Promise<void>; timeout?: number } = {}): Promise<number> {
    const target = this.locate(control);
    const { timeout } = options;
    await target.scrollIntoViewIfNeeded({ timeout });
    // A trial tap waits until the control is visible, still, enabled and not covered.
    await target.tap({ trial: true, timeout });
    // Something loading above it can still push the control away from where it was measured.
    let box = await target.boundingBox();
    for (let moved = true, tries = 0; moved && tries < 10; tries++) {
      await sleep(60);
      const now = await target.boundingBox();
      moved = !box || !now || Math.abs(now.x - box.x) > 0.5 || Math.abs(now.y - box.y) > 0.5;
      box = now;
    }
    if (!box) throw new Expected(`${this.name}: "${control.name}" has no place on screen to tap`);
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    if (options.release) await options.release();
    const at = Date.now();
    this.count(options.optional ?? false);
    if (options.style === "twice-fast" || options.style === "twice-slow") {
      const first = this.page.touchscreen.tap(x, y);
      await sleep(options.style === "twice-fast" ? 50 : 250);
      await Promise.all([first, this.page.touchscreen.tap(x, y)]);
    } else {
      await this.page.touchscreen.tap(x, y);
    }
    return at;
  }

  async press(key: string, times = 1): Promise<void> {
    for (let i = 0; i < times; i++) await this.page.keyboard.press(key);
    this.keyPresses += times;
  }

  /** Moves focus with Tab only, the way someone without a pointer does, and says whether it got there. */
  async tabTo(control: Pick<Control, "role" | "name">, limit = 60): Promise<boolean> {
    const target = this.locate(control);
    for (let i = 0; i < limit; i++) {
      if (await target.evaluate((e) => e === document.activeElement).catch(() => false)) return true;
      await this.press("Tab");
    }
    return false;
  }

  /** The budget runs from the landing page to the film; later taps are extras. */
  stopCounting(): void {
    this.countingStopped = true;
  }

  async refresh(): Promise<void> {
    await this.page.reload({ waitUntil: "domcontentloaded" });
  }

  /** Closes the tab for good: anything kept only in the tab is gone. */
  async closeTab(): Promise<void> {
    const blank = await this.context.newPage();
    await this.page.close();
    this.page = blank;
    this.cdp = await this.context.newCDPSession(blank);
    await this.recorder.watchPage(blank, this.cdp);
  }

  async loseSignal(): Promise<void> {
    await this.context.setOffline(true);
  }

  async regainSignal(): Promise<void> {
    await this.context.setOffline(false);
  }

  /**
   * Locks the screen: the page is told it is hidden, then all its scripts stop.
   * Pausing the debugger does that; Page.setWebLifecycleState "frozen" was tried
   * and leaves timers running in a page Playwright controls.
   */
  async lock(lockedMs: number, losesSignal: boolean): Promise<void> {
    await this.page.evaluate(() => {
      (window as unknown as { __screenOff?: boolean }).__screenOff = true;
      document.dispatchEvent(new Event("visibilitychange"));
      document.dispatchEvent(new Event("freeze"));
    });
    if (losesSignal) await this.loseSignal();
    await this.cdp.send("Debugger.enable");
    await this.cdp.send("Debugger.pause");
    await sleep(lockedMs);
    await this.cdp.send("Debugger.resume").catch(() => undefined);
    await this.cdp.send("Debugger.disable");
    if (losesSignal) await this.regainSignal();
    await this.page.evaluate(() => {
      (window as unknown as { __screenOff?: boolean }).__screenOff = false;
      document.dispatchEvent(new Event("resume"));
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("focus"));
    });
  }

  /** Whether the page has asked the server to do something since `sent` held this many requests. */
  sentSince(count: number): boolean {
    return this.recorder.sent.slice(count).some((request) => request.method !== "GET");
  }

  async clipboard(): Promise<string> {
    return this.copied.at(-1) ?? "";
  }

  seenAt(heading: string, after = 0): number | null {
    return firstSighting(this.sightings, heading, after);
  }

  screens(untilTime = Infinity): string[] {
    return screensMet(this.sightings.filter((s) => s.at <= untilTime));
  }

  async screenshot(path: string): Promise<string | null> {
    if (this.closed) return null;
    try {
      await this.page.screenshot({ path, timeout: 5_000 });
      return path;
    } catch {
      return null;
    }
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    await this.context.close().catch(() => undefined);
  }

  private count(optional: boolean): void {
    if (optional || this.countingStopped) this.extraTaps++;
    else this.taps++;
  }
}

const SHARE = "__blindTestsShared";

const COPIED = "__blindTestsCopied";

/** Runs in the page: a clipboard belonging to this phone alone. */
function ownClipboard(name: string): void {
  const report = (text: string) => (window as unknown as Record<string, (text: string) => void>)[name](text);
  const clipboard = {
    writeText: async (text: string) => report(String(text)),
    write: async (items: ClipboardItem[]) => {
      for (const item of items) for (const type of item.types) report(type.startsWith("text/") ? await (await item.getType(type)).text() : `[${type}]`);
    },
  };
  Object.defineProperty(Navigator.prototype, "clipboard", { configurable: true, get: () => clipboard });
}

/** Runs in the page: records what would have opened the share sheet, or removes the sheet altogether. */
function fakeShareSheet({ name, present }: { name: string; present: boolean }): void {
  const share = async (data: ShareData = {}) => {
    const report = (window as unknown as Record<string, (payload: string) => void>)[name];
    report(JSON.stringify({ title: data.title, text: data.text, url: data.url, files: data.files?.map((f) => `${f.name} ${f.type} ${f.size}`) }));
  };
  Object.defineProperty(Navigator.prototype, "share", { configurable: true, value: present ? share : undefined });
  Object.defineProperty(Navigator.prototype, "canShare", { configurable: true, value: present ? () => true : undefined });
}

/** The app did something other than what was written down for the scenario. */
export class Expected extends Error {
  override name = "Expected";
}

export function describe(screen: Screen | null): string {
  if (!screen) return "nothing";
  if (screen.kind === "other") return `a screen the harness does not know: "${screen.heading}" / ${screen.text.slice(0, 160).replace(/\n/g, " | ")}`;
  if (screen.kind === "closed") return `closed (${screen.why}): ${screen.message.slice(0, 160)}`;
  if (screen.kind === "question") return `question "${screen.question}"`;
  if (screen.kind === "film") return `film "${screen.title}"`;
  return screen.kind;
}
