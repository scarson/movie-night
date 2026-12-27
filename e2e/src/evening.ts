// ABOUTME: Plays one evening on two phones the way two people would, reading each question from the page.
// ABOUTME: Scenarios interrupt it through moments; the driver itself knows nothing about them.
import type { Browser } from "playwright";
import { Expected, describe, Phone, type PhoneOptions, type TapStyle } from "./phone.ts";
import { scanFrom } from "./qr.ts";
import type { Random } from "./random.ts";
import { readInvite, readScreen, WORDS, type Control, type Screen } from "./screen.ts";
import { sleep, until, type Answer } from "./types.ts";
import type { World } from "./world.ts";

/** No film, no way on and no change for this long after the other side did its part. */
export const STUCK_AFTER_MS = 60_000;
const NEVER_LONGER_THAN_MS = 240_000;
/** How long a person looks at an unchanged question before tapping again. */
const TAP_AGAIN_AFTER_MS = 8_000;

export type Seat = "A" | "B";
export type JoinRoute = "scan" | "link" | "typed";

export type Moment =
  /** A question is on screen and unanswered. */
  | { at: "question"; index: number }
  /** An answer has just been tapped. */
  | { at: "answered"; index: number }
  | { at: "waiting" };

export interface Play {
  choose?: (question: string, options: Control[], index: number) => Control;
  tapStyle?: TapStyle;
  roughDay?: boolean;
  /** Pause before each answer. Nobody reads a question in under half a second, and apps may ignore taps that fast. */
  think?: [number, number];
  during?: (moment: Moment, phone: Phone) => Promise<void>;
  /** Held just before the finger lands on this question, so two phones can tap together. */
  releaseBefore?: { index: number; gate: () => Promise<void> };
  keyboard?: boolean;
}

export interface EveningSetup {
  browser: Browser;
  base: string;
  world: World;
  random: Random;
  /** Two people on one sofa share an address. */
  address: string;
  /** How many questions each person is asked, learned from the first evening of the run. */
  questionCount: number | null;
}

export class Evening {
  readonly setup: EveningSetup;
  readonly phones: Phone[] = [];
  readonly answers: Record<Seat, Answer[]> = { A: [], B: [] };
  readonly finishedAt: Record<Seat, number | null> = { A: null, B: null };
  readonly notes: string[] = [];
  readonly problems: string[] = [];
  code: string | null = null;
  link: string | null = null;
  linkOpenedAt: number | null = null;
  readonly films: Partial<Record<Seat, Extract<Screen, { kind: "film" }>>> = {};
  /** Set when one side has failed, so the other does not wait minutes for it. */
  abandoned = false;
  roughDayOffered = false;
  roughDayUsed: Record<Seat, boolean> = { A: false, B: false };

  constructor(setup: EveningSetup) {
    this.setup = setup;
  }

  async phone(name: string, options: Partial<PhoneOptions> = {}): Promise<Phone> {
    const phone = await Phone.open(this.setup.browser, name, {
      base: this.setup.base,
      address: this.setup.address,
      hasShareSheet: this.setup.random.chance(0.5),
      ...options,
    });
    this.phones.push(phone);
    return phone;
  }

  /** From the landing page to a code another phone can use. */
  async start(host: Phone, startStyle: TapStyle = "once"): Promise<void> {
    await host.goto("/");
    const landing = await host.waitForScreen(["start"]);
    const isOpen = async () => {
      const { qr, code } = readInvite(await host.tree());
      return !!qr || !!code;
    };
    // A person takes a moment to read the page, and by then its buttons work.
    await sleep(this.setup.random.between(700, 1_300));
    for (let attempt = 1; ; attempt++) {
      await host.tap({ role: landing.startRole, name: landing.startName }, { style: startStyle });
      if (await until(isOpen, 8_000)) break;
      if (attempt === 2) break;
      this.notes.push(`The first tap on "${landing.startName}" did nothing for 8 s`);
    }
    await this.readInvite(host);
  }

  async readInvite(host: Phone): Promise<void> {
    const look = async () => readInvite(await host.tree());
    const either = await until(async () => {
      const found = await look();
      return found.qr || found.code ? found : null;
    }, 20_000);
    // The drawing may come a moment after the code. A person would not call it missing before two seconds.
    const invite = either && (!either.qr || !either.code) ? ((await until(async () => { const found = await look(); return found.qr && found.code ? found : null; }, 2_000)) ?? (await look())) : either;
    if (!invite) throw new Expected(`${host.name}: no code to share, saw ${describe(await host.screen())}`);
    if (!invite.qr) this.problems.push("No QR code with a text alternative on the starting phone");
    if (!invite.code) this.problems.push("No short code to type beside the QR code");
    this.code = invite.code;
    this.link = invite.link;
  }

  /** The address the other phone should open, obtained the way the route says. */
  async inviteAddress(host: Phone, route: Exclude<JoinRoute, "typed">): Promise<string> {
    if (route === "link") {
      const { copy } = readInvite(await host.tree());
      if (copy) {
        await host.tap(copy, { optional: true });
        const copied = await until(async () => /https?:\/\/\S+/.exec(`${await host.clipboard()} ${host.shared.at(-1) ?? ""}`)?.[0].replace(/["}].*$/, ""), 3_000);
        if (copied) return copied;
        this.problems.push("The copy-link control left no address on the clipboard or in the share sheet");
      } else if (this.link) return this.link;
      this.notes.push("No link to copy; scanned instead");
    }
    const scanned = await until(() => scanFrom(host.page), 5_000, 250);
    if (!scanned) throw new Expected("The QR code on screen could not be read by a camera");
    return scanned;
  }

  async join(guest: Phone, host: Phone, route: JoinRoute): Promise<void> {
    if (route === "typed") {
      this.linkOpenedAt = await guest.goto("/");
      if (!this.code) throw new Expected("No short code to type");
      await this.typeCode(guest, this.code);
      return;
    }
    const address = await this.inviteAddress(host, route);
    if (new URL(address).origin !== new URL(this.setup.base).origin) this.notes.push(`Invite points at ${new URL(address).origin}`);
    this.link = address;
    this.linkOpenedAt = await guest.goto(address);
  }

  /** From the landing page: open the code field if it is behind a control, type, submit. */
  async typeCode(guest: Phone, code: string): Promise<void> {
    const landing = await guest.waitForScreen(["start", "enter-code"]);
    await sleep(this.setup.random.between(700, 1_300));
    if (landing.kind === "start" && !landing.hasCodeField) {
      const toField = (await guest.tree()).find((n) => (n.role === "button" || n.role === "link") && WORDS.codeField.test(n.name));
      if (!toField) throw new Expected("The landing page offers no way to type a code");
      await guest.tap({ role: toField.role as "button" | "link", name: toField.name });
    }
    const field = await until(async () => (await guest.tree()).find((n) => n.role === "textbox" && WORDS.codeField.test(n.name)), 10_000);
    if (!field) throw new Expected("No labelled field to type a code into");
    // Counted even when the page has put the cursor there: a phone may need the tap to raise its keyboard.
    await guest.tap({ role: "textbox", name: field.name });
    await guest.page.keyboard.press("Control+A");
    const before = guest.recorder.sent.length;
    await guest.page.keyboard.type(code, { delay: 20 });
    if (await until(async () => guest.sentSince(before), 1_500)) return;
    const submit = (await guest.tree()).find((n) => n.role === "button" && WORDS.submitCode.test(n.name) && !WORDS.start.test(n.name) && !WORDS.startOver.test(n.name));
    if (submit) await guest.tap({ role: "button", name: submit.name });
    else await guest.press("Enter");
  }

  /** Answers whatever the page asks until there is a film, or the evening is over some other way. */
  async play(seat: Seat, phone: Phone, how: Play = {}): Promise<Extract<Screen, { kind: "film" | "closed" }>> {
    const { random } = this.setup;
    const began = Date.now();
    const answers = this.answers[seat];
    let answered = null as { question: string; at: number; submitted: boolean } | null;
    let waited = false;
    let lastKey = "";
    let lastChange = Date.now();
    for (;;) {
      const nodes = await phone.tree();
      const screen = readScreen(nodes);
      if (screen.kind === "film") {
        this.finishedAt[seat] ??= Date.now();
        this.films[seat] = screen;
        phone.stopCounting();
        return screen;
      }
      if (screen.kind === "closed") return screen;
      const signIn = nodes.find((n) => (n.role === "button" || n.role === "link") && WORDS.signIn.test(n.name));
      if (signIn && screen.kind !== "start") this.problemOnce(`Sign-in ("${signIn.name}") is offered before the film, on the ${screen.kind} screen`);

      const key = `${screen.kind} ${screen.kind === "question" ? screen.question : describe(screen)}`;
      if (key !== lastKey) {
        lastKey = key;
        lastChange = Date.now();
      }
      this.checkNotStuck(phone, screen, began, lastChange);

      if (screen.kind === "question") {
        if (answered?.question === screen.question) {
          if (screen.submit && !answered.submitted && Date.now() - answered.at > 150) {
            answered.submitted = true;
            await this.activate(phone, screen.submit, how.keyboard);
          } else if (Date.now() - answered.at > TAP_AGAIN_AFTER_MS) {
            this.notes.push(`${phone.name} had to answer "${screen.question}" again after ${TAP_AGAIN_AFTER_MS / 1000}s without a change`);
            answers.pop();
            answered = null;
          }
        } else {
          const before = answers.findIndex((a) => a.question === screen.question);
          if (before >= 0) {
            this.problemOnce(`${phone.name} was asked "${screen.question}" again: its answer was lost`);
            answers.splice(before);
          }
          const at = await this.answer(seat, phone, screen, how);
          answered = at === null ? null : { question: screen.question, at, submitted: false };
        }
      } else if (screen.kind === "invite" && screen.carryOn) {
        await this.activate(phone, screen.carryOn, how.keyboard);
      } else if (screen.kind === "waiting" && answers.length > 0) {
        this.finishedAt[seat] ??= Date.now();
        if (!waited) {
          waited = true;
          await how.during?.({ at: "waiting" }, phone);
        }
      }
      await sleep(random.between(30, 70));
    }
  }

  /** Returns when the answer was tapped, or null when the question went away before the finger landed. */
  private async answer(seat: Seat, phone: Phone, screen: Extract<Screen, { kind: "question" }>, how: Play): Promise<number | null> {
    const { random } = this.setup;
    const answers = this.answers[seat];
    const index = answers.length;
    const previous = answers.at(-1);
    const shownAt = phone.seenAt(screen.question, previous?.tappedAt ?? 0) ?? Date.now();
    if (screen.options.length < 2) throw new Expected(`"${screen.question}" has fewer than two answers`);
    await how.during?.({ at: "question", index }, phone);

    const roughOption = screen.options.find((o) => WORDS.roughDay.test(o.name));
    if (screen.roughDay || roughOption) this.roughDayOffered = true;
    if (how.roughDay && screen.roughDay && !this.roughDayUsed[seat]) {
      await phone.tap(screen.roughDay, { optional: true });
      this.roughDayUsed[seat] = true;
    }
    const usual = screen.options.filter((o) => o !== roughOption);
    const choice = how.roughDay && roughOption ? roughOption : (how.choose ?? ((_q, options) => random.pick(options)))(screen.question, usual, index);
    if (choice === roughOption) this.roughDayUsed[seat] = true;

    await sleep(random.between(...(how.think ?? [450, 1_100])));
    const gate = how.releaseBefore?.index === index ? how.releaseBefore.gate : undefined;
    let tappedAt: number;
    if (how.keyboard) {
      if (!(await phone.tabTo(choice))) {
        // Radio buttons share one Tab stop; arrows move between them.
        if (!(await this.arrowTo(phone, screen.options, choice))) throw new Expected(`"${choice.name}" cannot be reached with the keyboard`);
      }
      tappedAt = Date.now();
      await phone.press(choice.role === "link" ? "Enter" : "Space");
    } else {
      try {
        tappedAt = await phone.tap(choice, { style: how.tapStyle, release: gate, timeout: 4_000 });
      } catch (error) {
        const now = await phone.screen();
        if (now.kind === "question" && now.question === screen.question) throw error;
        return null;
      }
    }
    answers.push({ question: screen.question, options: screen.options.map((o) => o.name), option: choice.name, shownAt, tappedAt });
    await how.during?.({ at: "answered", index }, phone);
    return tappedAt;
  }

  private async activate(phone: Phone, control: Control, byKeyboard = false): Promise<void> {
    if (!byKeyboard) {
      await phone.tap(control);
      return;
    }
    if (!(await phone.tabTo(control))) throw new Expected(`"${control.name}" cannot be reached with the keyboard`);
    await phone.press("Enter");
  }

  private async arrowTo(phone: Phone, options: Control[], choice: Control): Promise<boolean> {
    for (const first of options) {
      if (!(await phone.tabTo(first, 25))) continue;
      const target = phone.locate(choice);
      for (let i = 0; i <= options.length; i++) {
        if (await target.evaluate((e) => e === document.activeElement)) return true;
        await phone.press("ArrowDown");
      }
    }
    return false;
  }

  private checkNotStuck(phone: Phone, screen: Screen, began: number, lastChange: number): void {
    if (this.abandoned) throw new Expected(`${phone.name} stopped because the other side failed`);
    const now = Date.now();
    const { A, B } = this.finishedAt;
    if (A && B && now - Math.max(A, B) > STUCK_AFTER_MS) throw new Expected(`STUCK: ${phone.name} has no film 60s after both people finished, saw ${describe(screen)}`);
    if ((screen.kind === "other" || screen.kind === "start" || screen.kind === "enter-code") && now - lastChange > STUCK_AFTER_MS / 2) {
      throw new Expected(`STUCK: ${phone.name} sat for 30s on ${describe(screen)}`);
    }
    if (now - began > NEVER_LONGER_THAN_MS) throw new Expected(`STUCK: ${phone.name} had no film after ${NEVER_LONGER_THAN_MS / 1000}s, saw ${describe(screen)}`);
  }

  private problemOnce(problem: string): void {
    if (!this.problems.includes(problem)) this.problems.push(problem);
  }

  /**
   * The seconds the app itself adds, between opening the link and the film on both phones:
   * the whole time, less the time whoever finished last spent with a question in front of them.
   */
  addedSeconds(filmOnBothAt: number): number | null {
    if (!this.linkOpenedAt) return null;
    const lastTap = (seat: Seat) => this.answers[seat].at(-1)?.tappedAt ?? 0;
    const last: Seat = lastTap("A") > lastTap("B") ? "A" : "B";
    return addedSeconds(this.linkOpenedAt, filmOnBothAt, this.answers[last]);
  }

  async close(): Promise<void> {
    await Promise.all(this.phones.map((phone) => phone.close()));
  }
}

export function addedSeconds(openedAt: number, filmAt: number, answersOfLastToFinish: Pick<Answer, "shownAt" | "tappedAt">[]): number {
  const thinking = answersOfLastToFinish.reduce((sum, a) => sum + Math.max(0, a.tappedAt - Math.max(a.shownAt, openedAt)), 0);
  return Math.max(0, filmAt - openedAt - thinking) / 1000;
}
