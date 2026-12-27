// ABOUTME: Every kind of evening in the mixed run, each with the outcome expected of it written down first.
// ABOUTME: `expected` was written before the app could be run; expectedChanges lists what was altered since, and why.
import type { Browser } from "playwright";
import { deleteAccount, keepEvening } from "./accounts.ts";
import { openCard, type Card } from "./card.ts";
import { Evening, type EveningSetup, type JoinRoute, type Play, type Seat } from "./evening.ts";
import { emptyRecord, fillRecord, inspectOutsider, inspectTraffic, judge, type Judgement, type RunFacts } from "./judge.ts";
import { compareViews, viewValues } from "./leaks.ts";
import { describe, Expected, type Phone, type PhoneOptions } from "./phone.ts";
import { overflowing, runningAnimations } from "./page-checks.ts";
import { seeded, type Random } from "./random.ts";
import { WORDS, type Control, type Screen } from "./screen.ts";
import { sleep, until, type EveningRecord, type LeakFinding } from "./types.ts";
import type { World } from "./world.ts";

export interface Context {
  id: string;
  seed: number;
  browser: Browser;
  base: string;
  world: World;
  address: string;
  facts: RunFacts & { roughDayOffered: boolean };
  screenshotFolder: string;
}

export interface Scenario {
  name: string;
  expected: string;
  /** Share of a mixed run; whatever is left over is played plain. */
  share: number;
  play: (context: Context) => Promise<EveningRecord[]>;
}

/** What a scenario's script works with while its evening is open. */
interface Stage {
  evening: Evening;
  random: Random;
  world: World;
  facts: Context["facts"];
  cards: Card[];
  leaks: LeakFinding[];
  judgement: Judgement;
  context: Context;
}

type Script = (stage: Stage) => Promise<{ a?: Phone; b?: Phone }>;

/** Plays one evening and always returns a record: a thrown error becomes a failure with screenshots. */
async function record(context: Context, scenario: string, variant: string, script: Script, suffix = "", seed = context.seed): Promise<{ record: EveningRecord; evening: Evening; a?: Phone; b?: Phone }> {
  const startedAt = Date.now();
  const random = seeded(seed);
  const setup: EveningSetup = { browser: context.browser, base: context.base, world: context.world, random, address: context.address, questionCount: context.facts.questionCount };
  const evening = new Evening(setup);
  const stage: Stage = { evening, random, world: context.world, facts: context.facts, cards: [], leaks: [], judgement: {}, context };
  const result = emptyRecord(context.id + suffix, scenario, variant, seed, startedAt);
  let phones: { a?: Phone; b?: Phone } = {};
  try {
    phones = await script(stage);
  } catch (error) {
    phones = { a: evening.phones[0], b: evening.phones[1] };
    result.outcome = error instanceof Expected ? "fail" : "harness-error";
    result.failures.push(error instanceof Expected ? error.message : `${error instanceof Error ? (error.stack ?? error.message) : error}`.slice(0, 700));
  }
  if (phones.a && phones.b) {
    try {
      result.leaks.push(...stage.leaks, ...(await inspectTraffic(evening, phones.a, phones.b, context.facts, { cards: stage.cards })));
    } catch (error) {
      result.outcome = "harness-error";
      result.failures.push(`Traffic could not be inspected: ${error}`);
    }
  }
  fillRecord(result, evening, phones.a, phones.b, stage.cards);
  if (result.failures.length > 0 && result.outcome === "pass") result.outcome = "fail";
  if (result.leaks.some((l) => l.certainty === "leak") && result.outcome === "pass") result.outcome = "fail";
  if (result.outcome !== "pass") {
    for (const phone of evening.phones) {
      const shot = await phone.screenshot(`${context.screenshotFolder}/${result.id}-${phone.name.replace(/\W+/g, "-")}.png`);
      if (shot) result.screenshots.push(shot);
    }
  }
  await evening.close();
  result.durationMs = Date.now() - startedAt;
  return { record: result, evening, ...phones };
}

interface Pair {
  route?: JoinRoute;
  hostOptions?: Partial<PhoneOptions>;
  guestOptions?: Partial<PhoneOptions>;
  A?: Play;
  B?: Play;
}

/** Two phones from the landing page to the film. */
async function toFilm({ evening, random }: Stage, pair: Pair = {}): Promise<{ a: Phone; b: Phone }> {
  const a = await evening.phone("phone A", pair.hostOptions);
  await evening.start(a, pair.A?.tapStyle);
  const b = await evening.phone("phone B", pair.guestOptions);
  const route = pair.route ?? pickRoute(random);
  // The code is read before the host starts answering: a design may take it off the screen then.
  const address = route === "typed" ? null : await evening.inviteAddress(a, route);
  const guest = async () => {
    if (address) {
      evening.link = address;
      evening.linkOpenedAt = await b.goto(address);
    } else await evening.join(b, a, "typed");
    return evening.play("B", b, pair.B);
  };
  await together(evening, evening.play("A", a, pair.A), guest());
  return { a, b };
}

async function together(evening: Evening, ...plays: Promise<Extract<Screen, { kind: "film" | "closed" }>>[]): Promise<void> {
  const errors: unknown[] = [];
  await Promise.all(
    plays.map((play) =>
      play.then(
        (end) => {
          if (end.kind === "closed") errors.push(new Expected(`The evening closed instead of showing a film: ${describe(end)}`));
        },
        (error: unknown) => void errors.push(error),
      ).finally(() => {
        if (errors.length > 0) evening.abandoned = true;
      }),
    ),
  );
  if (errors.length > 0) throw errors[0];
}

function pickRoute(random: Random): JoinRoute {
  const roll = random.next();
  return roll < 0.3 ? "scan" : roll < 0.85 ? "link" : "typed";
}

async function finish(stage: Stage, a: Phone, b: Phone, judgement: Judgement = {}): Promise<{ a: Phone; b: Phone }> {
  await judge(stage.evening, a, b, stage.facts, judgement);
  return { a, b };
}

async function addCard(stage: Stage, seat: Seat, phone: Phone): Promise<Card> {
  const card = await openCard(stage.evening, seat, phone);
  stage.cards.push(card);
  return card;
}

function gate(timeoutMs = 90_000): { open: () => void; wait: () => Promise<void> } {
  let open = () => {};
  const opened = new Promise<void>((resolve) => (open = resolve));
  return { open, wait: () => Promise.race([opened, sleep(timeoutMs)]) };
}

/** Lets both sides through together once both have arrived. */
function barrier(timeoutMs = 60_000): () => Promise<void> {
  const both = gate(timeoutMs);
  let arrived = 0;
  return async () => {
    if (++arrived === 2) both.open();
    await both.wait();
  };
}

const lastIndex = (stage: Stage) => (stage.facts.questionCount ?? 1) - 1;
const other = (seat: Seat): Seat => (seat === "A" ? "B" : "A");
const seatName = (seat: Seat) => (seat === "A" ? "starting phone" : "joining phone");

function simple(name: string, share: number, expected: string, script: (stage: Stage, setVariant: (v: string) => void) => Promise<{ a?: Phone; b?: Phone }>): Scenario {
  return {
    name, share, expected,
    play: async (context) => {
      let variant = "";
      const { record: result } = await record(context, name, "", (stage) => script(stage, (v) => (variant = v)));
      result.variant = variant;
      return [result];
    },
  };
}

/** What was altered in `expected` after seeing the app. */
export const expectedChanges = [
  "Full, old and wrong codes: I had expected a message naming which. The app gives one message for all three (a code works for one other phone and for ten minutes) with a way to start. The goal asks only that the code be useless, and one message tells a guesser less, so any refusal in words with a way on is accepted.",
  "Leaving: the question screens have no way to leave. The person who leaves is therefore the one who has finished and is offered \"Start over\", which must appear within 60 s.",
];

/** Turned away in words, beside the code field or on a page of its own, with something to do next. */
async function expectRefusal(phone: Phone, what: string): Promise<Extract<Screen, { kind: "closed" | "enter-code" }>> {
  const refused = await until(async () => {
    const screen = await phone.screen();
    return screen.kind === "closed" || (screen.kind === "enter-code" && screen.error) ? (screen as Extract<Screen, { kind: "closed" | "enter-code" }>) : null;
  }, 20_000);
  if (!refused) throw new Expected(`${phone.name}: ${what} was not refused in words, saw ${describe(await phone.screen())}`);
  if (!refused.wayOn) throw new Expected(`${phone.name}: ${what} was refused with nothing to do next`);
  return refused;
}

/** A phone that was turned away stays turned away after a refresh, whatever page it lands on. */
async function staysOut(phone: Phone): Promise<void> {
  await phone.refresh();
  await sleep(2_000);
  const screen = await phone.screen();
  if (!["closed", "enter-code", "start"].includes(screen.kind)) throw new Expected(`${phone.name} was refused, but after a refresh it shows ${describe(screen)}`);
}

/** The offer to stop waiting comes after a while; it must come within a minute. */
async function offerToStop(phone: Phone): Promise<Control> {
  const began = Date.now();
  const offer = await until(async () => {
    const screen = await phone.screen();
    return screen.kind === "waiting" ? screen.leave : screen.kind === "closed" ? screen.wayOn : null;
  }, 60_000, 500);
  if (!offer) throw new Expected(`STUCK: ${phone.name} waited ${Math.round((Date.now() - began) / 1000)} s for someone who is gone with nothing to tap: ${describe(await phone.screen())}`);
  // Nobody reads an offer and takes it in the same instant.
  await sleep(700);
  return offer;
}

// ---------------------------------------------------------------------------

export const SCENARIOS: Scenario[] = [
  simple("plain", 0, "Same film on both phones within 500 ms, at most 6 taps each, every question asked once, one or two alternatives, a reason, no sign-in before the film, no other site contacted. One in three also opens the card, which holds no private answer.", async (stage) => {
    const { a, b } = await toFilm(stage);
    await finish(stage, a, b);
    if (stage.random.chance(1 / 3)) {
      const seat = stage.random.pick(["A", "B"] as const);
      await addCard(stage, seat, seat === "A" ? a : b);
    }
    return { a, b };
  }),

  simple("refresh-answering", 0.035, "After a refresh the same question is back, earlier answers are not asked for again, and the evening ends as a plain one.", async (stage, variant) => {
    const { random } = stage;
    const seat = random.pick(["A", "B"] as const);
    const at = Math.floor(random.between(0, lastIndex(stage) + 1));
    variant(`${seatName(seat)}, question ${at + 1}`);
    const how: Play = {
      during: async (moment, phone) => {
        if (moment.at !== "question" || moment.index !== at) return;
        const before = await phone.waitForScreen(["question"]);
        await phone.refresh();
        const after = await phone.waitForScreen(["question"]);
        if (after.question !== before.question) throw new Expected(`A refresh on "${before.question}" came back to "${after.question}"`);
      },
    };
    const { a, b } = await toFilm(stage, { [seat]: how });
    return finish(stage, a, b, { disturbed: [seat] });
  }),

  simple("refresh-reveal", 0.035, "The same film, reason and alternatives are back within 10 s, on whichever phone was refreshed.", async (stage, variant) => {
    const { a, b } = await toFilm(stage);
    const which = stage.random.pick([[a], [b], [a, b]]);
    variant(which.map((p) => p.name).join(" and "));
    await Promise.all(which.map((p) => p.refresh()));
    for (const phone of which) {
      const film = await phone.waitForScreen(["film"], 10_000);
      const before = stage.evening.films[phone === a ? "A" : "B"]!;
      if (film.title !== before.title || film.reason !== before.reason) throw new Expected(`After a refresh ${phone.name} shows "${film.title}", not "${before.title}" with the same reason`);
    }
    return finish(stage, a, b);
  }),

  simple("double-tap", 0.04, "Two taps in one place count as one answer: no question is skipped or answered unseen, and starting twice makes one evening.", async (stage, variant) => {
    const style = stage.random.chance(0.6) ? "twice-fast" : "twice-slow";
    variant(style === "twice-fast" ? "50 ms apart" : "250 ms apart");
    const { a, b } = await toFilm(stage, { A: { tapStyle: style }, B: { tapStyle: style } });
    return finish(stage, a, b);
  }),

  simple("same-instant", 0.04, "Both last answers land together; both are kept, one film is chosen, and it is the same on both.", async (stage) => {
    const meet = barrier();
    const releaseBefore = { index: lastIndex(stage), gate: meet };
    const { a, b } = await toFilm(stage, { A: { releaseBefore }, B: { releaseBefore } });
    const [tapA, tapB] = [stage.evening.answers.A.at(-1)!.tappedAt, stage.evening.answers.B.at(-1)!.tappedAt];
    stage.evening.notes.push(`Last taps ${Math.abs(tapA - tapB)} ms apart`);
    return finish(stage, a, b);
  }),

  simple("offline-answering", 0.035, "Ten seconds without signal in the middle of answering: nothing already answered is lost, and the evening goes on by itself once the signal is back.", async (stage, variant) => {
    const seat = stage.random.pick(["A", "B"] as const);
    const at = Math.floor(stage.random.between(0, Math.max(1, lastIndex(stage))));
    variant(`${seatName(seat)}, question ${at + 1}`);
    let back: Promise<void> = Promise.resolve();
    const how: Play = {
      during: async (moment, phone) => {
        if (moment.at !== "question" || moment.index !== at) return;
        await phone.loseSignal();
        back = sleep(10_000).then(() => phone.regainSignal());
      },
    };
    const { a, b } = await toFilm(stage, { [seat]: how });
    await back;
    return finish(stage, a, b, { disturbed: [seat] });
  }),

  simple("offline-waiting", 0.035, "The other person finishes while this phone has no signal; the film shows within seconds of the signal returning, with no tap.", async (stage, variant) => {
    const seat = stage.random.pick(["A", "B"] as const);
    variant(seatName(seat));
    const dark = gate();
    let backAt = 0;
    const { a, b } = await toFilm(stage, {
      [seat]: {
        during: async (moment, phone) => {
          if (moment.at !== "waiting") return;
          await phone.loseSignal();
          await sleep(2_000);
          dark.open();
          await sleep(8_000);
          await phone.regainSignal();
          backAt = Date.now();
        },
      } satisfies Play,
      [other(seat)]: { releaseBefore: { index: lastIndex(stage), gate: dark.wait } } satisfies Play,
    });
    const phone = seat === "A" ? a : b;
    const shown = phone.seenAt(stage.evening.films[seat]!.title);
    if (shown && shown - backAt > 10_000) stage.evening.problems.push(`The film took ${Math.round((shown - backAt) / 1000)} s to show after the signal came back`);
    return finish(stage, a, b, { disturbed: [seat] });
  }),

  simple("offline-submitting", 0.035, "The last answer is tapped with no signal: the phone keeps it, says so or waits, and sends it when the signal returns.", async (stage, variant) => {
    const seat = stage.random.pick(["A", "B"] as const);
    variant(seatName(seat));
    let back: Promise<void> = Promise.resolve();
    const how: Play = {
      during: async (moment, phone) => {
        if (moment.at !== "question" || moment.index !== lastIndex(stage)) return;
        await phone.loseSignal();
        back = sleep(10_000).then(() => phone.regainSignal());
      },
    };
    const { a, b } = await toFilm(stage, { [seat]: how });
    await back;
    return finish(stage, a, b, { disturbed: [seat] });
  }),

  simple("locked-answering", 0.035, "The screen locks for 12 s in the middle of answering; the same question is waiting afterwards.", async (stage, variant) => {
    const seat = stage.random.pick(["A", "B"] as const);
    const noSignal = stage.random.chance(0.5);
    const at = Math.floor(stage.random.between(0, lastIndex(stage) + 1));
    variant(`${seatName(seat)}, question ${at + 1}${noSignal ? ", network asleep too" : ""}`);
    const how: Play = { during: async (moment, phone) => void (moment.at === "question" && moment.index === at && (await phone.lock(12_000, noSignal))) };
    const { a, b } = await toFilm(stage, { [seat]: how });
    return finish(stage, a, b, { disturbed: [seat] });
  }),

  simple("locked-waiting", 0.035, "The other person finishes while this phone is locked; on unlocking, the film shows within 10 s with no tap.", async (stage, variant) => {
    const seat = stage.random.pick(["A", "B"] as const);
    const noSignal = stage.random.chance(0.5);
    variant(`${seatName(seat)}${noSignal ? ", network asleep too" : ""}`);
    const locked = gate();
    let unlockedAt = 0;
    const { a, b } = await toFilm(stage, {
      [seat]: {
        during: async (moment, phone) => {
          if (moment.at !== "waiting") return;
          void sleep(2_000).then(locked.open);
          await phone.lock(12_000, noSignal);
          unlockedAt = Date.now();
        },
      } satisfies Play,
      [other(seat)]: { releaseBefore: { index: lastIndex(stage), gate: locked.wait } } satisfies Play,
    });
    const shown = (seat === "A" ? a : b).seenAt(stage.evening.films[seat]!.title);
    if (shown && shown - unlockedAt > 10_000) stage.evening.problems.push(`The film took ${Math.round((shown - unlockedAt) / 1000)} s to show after unlocking`);
    return finish(stage, a, b, { disturbed: [seat] });
  }),

  simple("leave-by-button", 0.035, "The person who leaves gets a way to start again. Within 60 s the other phone says the evening is over, without blame or detail, and offers a way on.", async (stage, variant) => {
    const { evening, random } = stage;
    const a = await evening.phone("phone A");
    await evening.start(a);
    const address = await evening.inviteAddress(a, "link");
    if (random.chance(0.25)) {
      variant("starting phone, before anyone joined");
      const offer = (await a.tree()).find((n) => n.role === "button" && WORDS.leave.test(n.name));
      if (!offer) throw new Expected("No way to call the evening off while the code is showing");
      await a.tap({ role: "button", name: offer.name });
      await a.waitForScreen(["start", "closed"], 15_000);
      const late = await evening.phone("phone B");
      await late.goto(address);
      await expectRefusal(late, "the code of an evening that was called off");
      return { a, b: late };
    }
    const leaver = random.pick(["A", "B"] as const);
    variant(`${seatName(leaver)}, after answering`);
    const b = await evening.phone("phone B");
    evening.linkOpenedAt = await b.goto(address);
    const [going, staying] = leaver === "A" ? [a, b] : [b, a];
    await staying.waitForScreen(["question"]);
    const goingPlay = evening.play(leaver, going);
    goingPlay.catch(() => undefined);
    await until(async () => evening.finishedAt[leaver], 60_000);
    const offer = await offerToStop(going);
    evening.abandoned = true;
    await goingPlay.catch(() => undefined);
    await going.tap(offer);
    const leftAt = Date.now();
    await going.waitForScreen(["start", "closed", "invite"], 15_000);
    const told = await until(async () => {
      const screen = await staying.screen();
      return screen.kind === "closed" ? screen : null;
    }, 60_000, 250);
    if (!told) throw new Expected(`STUCK: ${staying.name} was told nothing for 60 s after the other person left, still ${describe(await staying.screen())}`);
    if (!told.wayOn) throw new Expected(`${staying.name} was told "${told.message}" with nothing to do next`);
    evening.notes.push(`The other phone was told after ${((Date.now() - leftAt) / 1000).toFixed(1)} s: ${told.message}`);
    return { a, b };
  }),

  simple("close-tab", 0.045, "The other phone is not left without a choice: while it waits it offers a way to stop or start again, and that works. If the closed phone opens the link again it takes its own seat back and both see one film.", async (stage, variant) => {
    const { evening, random } = stage;
    const comesBack = random.chance(0.5);
    variant(comesBack ? "opens the link again" : "gone for good");
    const a = await evening.phone("phone A");
    await evening.start(a);
    const b = await evening.phone("phone B");
    const address = await evening.inviteAddress(a, "link");
    evening.linkOpenedAt = await b.goto(address);
    await b.waitForScreen(["question"]);
    const waiting = gate();
    const hostPlay = evening.play("A", a, { during: async (moment) => void (moment.at === "waiting" && waiting.open()) });
    hostPlay.catch(() => undefined);
    await sleep(random.between(200, 1_500));
    await b.closeTab();
    await Promise.race([waiting.wait(), hostPlay]);
    if (comesBack) {
      await sleep(random.between(1_000, 8_000));
      await b.goto(address);
      await together(evening, hostPlay, evening.play("B", b));
      return finish(stage, a, b, { disturbed: ["B"] });
    }
    evening.abandoned = true;
    await a.tap(await offerToStop(a));
    await a.waitForScreen(["start", "closed", "invite"], 15_000);
    return { a, b };
  }),

  simple("third-phone", 0.035, "The third phone is told the evening already has two people and is offered its own; it never receives the film or an answer. The pair notice nothing.", async (stage, variant) => {
    const { evening, random } = stage;
    const late = random.chance(0.5);
    variant(late ? "after the film" : "while they answer");
    let third: Promise<Phone> | null = null;
    const comeAlong = async () => {
      const phone = await evening.phone("third phone");
      if (random.chance(0.3) || !evening.link) {
        await phone.goto("/");
        await evening.typeCode(phone, evening.code!);
      } else await phone.goto(evening.link);
      await expectRefusal(phone, "the code of a full evening");
      await staysOut(phone);
      return phone;
    };
    const { a, b } = await toFilm(stage, {
      B: { during: async (moment) => void (!late && moment.at === "question" && moment.index === 1 && (third = comeAlong(), third.catch(() => undefined))) },
    });
    const phone = await (third ?? comeAlong());
    stage.leaks.push(...inspectOutsider(evening, phone, stage.facts));
    return finish(stage, a, b);
  }),

  simple("seat-race", 0.035, "Two phones open the link together: exactly one gets the seat, the other is told it is full, and the evening ends as a plain one.", async (stage) => {
    const { evening } = stage;
    const a = await evening.phone("phone A");
    await evening.start(a);
    const address = await evening.inviteAddress(a, "scan");
    const rivals = [await evening.phone("phone B"), await evening.phone("rival phone")];
    evening.linkOpenedAt = Date.now();
    await Promise.all(rivals.map((p) => p.goto(address)));
    const ends = await Promise.all(rivals.map((p) => p.waitForScreen(["question", "closed", "waiting"].concat("enter-code") as ("question" | "closed" | "waiting" | "enter-code")[])));
    const inside = rivals.filter((_, i) => ends[i].kind === "question" || ends[i].kind === "waiting");
    if (inside.length !== 1) throw new Expected(`${inside.length} of the two rivals got the one seat`);
    const [b, outside] = [inside[0], rivals.find((p) => p !== inside[0])!];
    await expectRefusal(outside, "the code of a full evening");
    await together(evening, evening.play("A", a), evening.play("B", b));
    stage.leaks.push(...inspectOutsider(evening, outside, stage.facts));
    return finish(stage, a, b);
  }),

  simple("wrong-code", 0.035, "A mistyped code is refused in words, near the field, without losing the page; the right code then works.", async (stage, variant) => {
    const { evening, random } = stage;
    const a = await evening.phone("phone A");
    await evening.start(a);
    if (!evening.code) throw new Expected("No short code to mistype");
    const b = await evening.phone("phone B");
    evening.linkOpenedAt = await b.goto("/");
    const at = Math.floor(random.between(0, evening.code.length));
    const wrong = evening.code.slice(0, at) + (evening.code[at] === "7" ? "4" : "7") + evening.code.slice(at + 1);
    variant(`character ${at + 1} wrong`);
    await evening.typeCode(b, wrong);
    const refused = await expectRefusal(b, "a wrong code");
    if (refused.kind === "closed") await b.goto("/");
    await evening.typeCode(b, evening.code);
    await together(evening, evening.play("A", a), evening.play("B", b));
    return finish(stage, a, b, { disturbed: ["B"] });
  }),

  simple("expired-code", 0.035, "An old code is refused in words that say so, with a way to start a new evening; no seat is given.", async (stage, variant) => {
    const { evening, random, world } = stage;
    const a = await evening.phone("phone A");
    await evening.start(a);
    if (!evening.code) throw new Expected("No short code shown");
    const address = await evening.inviteAddress(a, "scan");
    await world.expireCode(evening.code);
    const b = await evening.phone("phone B");
    const typed = random.chance(0.5);
    variant(typed ? "typed" : "link");
    if (typed) {
      await b.goto("/");
      await evening.typeCode(b, evening.code);
    } else await b.goto(address);
    const refused = await expectRefusal(b, "an expired code");
    await b.tap(refused.wayOn!);
    await b.waitForScreen(["start", "invite"], 15_000);
    const host = await until(async () => {
      const screen = await a.screen();
      return screen.kind === "closed" && screen.wayOn;
    }, 15_000);
    if (!host) throw new Expected(`The starting phone still shows a code that no longer works: ${describe(await a.screen())}`);
    return { a, b };
  }),

  simple("reused-code", 0.035, "The next evening the old link and code are useless to a new phone: no seat, no old film, a way to start afresh.", async (stage) => {
    const { evening, world } = stage;
    const { a, b } = await toFilm(stage);
    await finish(stage, a, b);
    await world.ageEvening(evening.code!, 24);
    const stranger = await evening.phone("next evening's phone");
    if (evening.link) await stranger.goto(evening.link);
    else {
      await stranger.goto("/");
      await evening.typeCode(stranger, evening.code!);
    }
    await expectRefusal(stranger, "yesterday's code");
    await staysOut(stranger);
    stage.leaks.push(...inspectOutsider(evening, stranger, stage.facts));
    return { a, b };
  }),

  simple("keep", 0.04, "Sign-in is offered only with the film. Coming back signed in puts the evening in the account and shows it; the other phone keeps the film and is told nothing about the account.", async (stage, variant) => {
    const seat = stage.random.pick(["A", "B"] as const);
    variant(seatName(seat));
    const { a, b } = await toFilm(stage);
    await finish(stage, a, b);
    const [keeper, partner] = seat === "A" ? [a, b] : [b, a];
    const person = await keepEvening(keeper, stage.world);
    if (!(await keeper.page.locator("body").innerText()).includes(stage.evening.films[seat]!.title)) stage.evening.problems.push("After coming back signed in, the film is not on the page");
    await partner.refresh();
    const still = await partner.waitForScreen(["film"], 10_000);
    if (still.title !== stage.evening.films[other(seat)]!.title) throw new Expected("The partner's film changed when the other person signed in");
    const named = partner.recorder.received.find((m) => m.text.includes(person.name) || m.text.includes(person.email) || m.text.includes(person.id));
    if (named) stage.leaks.push({ certainty: "leak", check: "account", to: partner.name, source: `${named.kind} ${named.source}`, detail: "The partner's phone was told who signed in" });
    return { a, b };
  }),

  simple("keep-then-delete", 0.035, "Deleting the account removes every trace of the person; the other phone still shows the film, before and after a refresh.", async (stage, variant) => {
    const seat = stage.random.pick(["A", "B"] as const);
    variant(seatName(seat));
    const { a, b } = await toFilm(stage);
    await finish(stage, a, b);
    const [keeper, partner] = seat === "A" ? [a, b] : [b, a];
    const person = await keepEvening(keeper, stage.world);
    await deleteAccount(keeper, stage.world, person);
    for (const refresh of [false, true]) {
      if (refresh) await partner.refresh();
      const still = await partner.waitForScreen(["film"], 10_000);
      if (still.title !== stage.evening.films[other(seat)]!.title) throw new Expected("The partner's film changed when the account was deleted");
    }
    return { a, b };
  }),

  {
    name: "card-link",
    share: 0.035,
    expected: "Another couple opens the card's link with fresh phones, is offered the same game, and finishes an evening of their own. The card and its link carry no private answer.",
    play: async (context) => {
      let link = "";
      const first = await record(context, "card-link", "the couple who send it", async (stage) => {
        const { a, b } = await toFilm(stage);
        await finish(stage, a, b);
        const seat = stage.random.pick(["A", "B"] as const);
        link = (await addCard(stage, seat, seat === "A" ? a : b)).link;
        return { a, b };
      }, "a");
      if (!link) return [first.record];
      const second = await record(context, "card-link", "the couple who receive it", async (stage) => {
        const { evening } = stage;
        const a = await evening.phone("phone A");
        await a.goto(link);
        const start = await until(async () => (await a.tree()).find((n) => (n.role === "button" || n.role === "link") && (WORDS.start.test(n.name) || WORDS.startOver.test(n.name)) && !WORDS.signIn.test(n.name)), 15_000);
        if (!start) throw new Expected(`The card offers no way to start: ${describe(await a.screen())}`);
        // As on the landing page: time to read, by when the buttons work.
        await sleep(1_300);
        await a.tap({ role: start.role as "button" | "link", name: start.name });
        await until(async () => (await a.screen()).kind === "invite", 8_000);
        // The link may lead to the landing page or straight into a new evening.
        if ((await a.waitForScreen(["start", "invite", "question"])).kind === "start") {
          const landing = await a.waitForScreen(["start"]);
          await a.tap({ role: landing.startRole, name: landing.startName });
        }
        await evening.readInvite(a);
        const b = await evening.phone("phone B");
        await evening.join(b, a, "scan");
        await together(evening, evening.play("A", a), evening.play("B", b));
        return finish(stage, a, b);
      }, "b", context.seed + 1);
      return [first.record, second.record];
    },
  },

  simple("keyboard", 0.035, "The joining person types the code and answers with a keyboard alone: every control is reachable by Tab or arrows and works with Enter or Space.", async (stage) => {
    const { evening } = stage;
    const a = await evening.phone("phone A");
    await evening.start(a);
    if (!evening.code) throw new Expected("No short code to type");
    const b = await evening.phone("phone B");
    evening.linkOpenedAt = await b.goto("/");
    await typeCodeByKeyboard(b, evening.code);
    await together(evening, evening.play("A", a), evening.play("B", b, { keyboard: true }));
    return finish(stage, a, b);
  }),

  simple("reduced-motion", 0.035, "With reduced motion asked for, the wait and the film show in full and nothing on screen keeps moving.", async (stage) => {
    const moving: string[] = [];
    const watch: Play = { during: async (moment, phone) => void (moment.at === "waiting" && moving.push(...(await runningAnimations(phone.page)))) };
    const { a, b } = await toFilm(stage, { hostOptions: { reducedMotion: true }, guestOptions: { reducedMotion: true }, A: watch, B: watch });
    for (const phone of [a, b]) moving.push(...(await runningAnimations(phone.page)));
    if (moving.length > 0) stage.evening.problems.push(`Still moving with reduced motion: ${[...new Set(moving)].join(", ")}`);
    return finish(stage, a, b);
  }),

  simple("narrow", 0.035, "At 320 px nothing is cut off or scrolls sideways on any screen, and the evening ends as a plain one.", async (stage) => {
    const cut: string[] = [];
    const look = async (where: string, phone: Phone) => void cut.push(...(await overflowing(phone.page)).map((c) => `${where}: ${c}`));
    const watch: Play = {
      during: async (moment, phone) => {
        if (moment.at === "question") await look(`question ${moment.index + 1}`, phone);
        if (moment.at === "waiting") await look("waiting", phone);
      },
    };
    const size = { width: 320, height: 568 };
    const { a, b } = await toFilm(stage, { hostOptions: size, guestOptions: size, A: watch, B: watch });
    await look("film", a);
    await look("film", b);
    if (cut.length > 0) stage.evening.problems.push(`Cut off at 320 px: ${[...new Set(cut)].slice(0, 6).join("; ")}`);
    return finish(stage, a, b);
  }),

  {
    name: "answers-differ",
    share: 0.02,
    expected: "Three evenings alike except that in the third the other person answers differently. Until the film, the watching phone receives the same things in all three; with the film, it receives nothing in new places.",
    play: (context) => threeAlike(context, "answers-differ", false),
  },
  {
    name: "rough-day",
    share: 0.02,
    expected: "Three evenings alike except that in the third the other person marks a rough day. Neither traffic, wording nor new fields differ, before or with the film, beyond the film itself. Not applicable if the app has no such choice.",
    play: async (context) => {
      if (!context.facts.roughDayOffered) {
        const none = emptyRecord(context.id, "rough-day", "no such choice in the app", context.seed, Date.now());
        none.outcome = "not-applicable";
        return [none];
      }
      return threeAlike(context, "rough-day", true);
    },
  },

  simple("same-guest", 0.03, "The joining person always gives the first answer, so many evenings can be compared: what their phone shows does not let a reader work out the other's answers.", async (stage) => {
    const { a, b } = await toFilm(stage, { B: { choose: (_q, options) => options[0] } });
    return finish(stage, a, b);
  }),
];

/**
 * The first evening of a run. The joining phone meets every question before the starting phone answers any,
 * so what both were sent by then is known to be the same for everybody.
 */
export async function calibrate(context: Context): Promise<{ record: EveningRecord; questionCount: number; roughDayOffered: boolean }> {
  const unknown = { ...context, facts: { ...context.facts, questionCount: null } };
  const played = await record(unknown, "calibration", "", async (stage) => {
    const guestDone = gate();
    const { a, b } = await toFilm(stage, {
      route: "link",
      A: { releaseBefore: { index: 0, gate: guestDone.wait } },
      B: {
        during: async (moment, phone) => {
          // The drawn questions join the catalogue too, so their wording is not taken for a sign later.
          if (moment.at === "question") await phone.recorder.addPageState(phone.page, phone.context);
          if (moment.at === "waiting") guestDone.open();
        },
      },
    });
    const beforeHost = stage.evening.answers.A[0].tappedAt;
    for (const m of b.recorder.received) if (m.at < beforeHost) context.facts.catalogue.add(m.text);
    const beforeGuest = stage.evening.answers.B[0].tappedAt;
    for (const m of a.recorder.received) if (m.at < beforeGuest) context.facts.catalogue.add(m.text);
    return finish(stage, a, b);
  });
  return { record: played.record, questionCount: played.evening.answers.B.length, roughDayOffered: played.evening.roughDayOffered };
}

async function typeCodeByKeyboard(phone: Phone, code: string): Promise<void> {
  await phone.waitForScreen(["start", "enter-code"]);
  const isField = async () => (await phone.tree()).find((n) => n.role === "textbox" && WORDS.codeField.test(n.name));
  if (!(await isField())) {
    const opener = (await phone.tree()).find((n) => (n.role === "button" || n.role === "link") && WORDS.codeField.test(n.name));
    if (!opener || !(await phone.tabTo({ role: opener.role as "button" | "link", name: opener.name }))) throw new Expected("The keyboard cannot reach a way to type a code");
    await phone.press("Enter");
  }
  const field = await until(isField, 10_000);
  if (!field || !(await phone.tabTo({ role: "textbox", name: field.name }))) throw new Expected("The keyboard cannot reach the code field");
  const before = phone.recorder.sent.length;
  await phone.page.keyboard.type(code, { delay: 20 });
  // The page may join by itself once the code is complete.
  if (!(await until(async () => phone.sentSince(before), 1_500))) await phone.press("Enter");
}

/** Plays three evenings with fixed answers; the watched person finishes last and slowly, so any sign of progress shows. */
async function threeAlike(context: Context, name: string, byRoughDay: boolean): Promise<EveningRecord[]> {
  const random = seeded(context.seed);
  const watcher = random.pick(["A", "B"] as const);
  const watched = other(watcher);
  const picks = Array.from({ length: 12 }, () => Math.floor(random.between(0, 1_000)));
  const shift = 1 + Math.floor(random.between(0, 2));
  const rounds = [
    { suffix: "a", variant: "first", changed: false },
    { suffix: "b", variant: "repeat", changed: false },
    { suffix: "c", variant: byRoughDay ? "rough day" : "other answers", changed: true },
  ];
  const played = [];
  for (const round of rounds) {
    const choose = (offset: number, moved: boolean) => (_q: string, options: Control[], index: number) => options[(picks[index + offset] + (moved ? shift : 0)) % options.length];
    const seen = await record(context, name, `${round.variant}, watching from the ${seatName(watcher)}`, async (stage) => {
      const finished = gate();
      const { a, b } = await toFilm(stage, {
        route: "link",
        [watcher]: { choose: choose(0, false), during: async (moment) => void (moment.at === "waiting" && finished.open()) } satisfies Play,
        [watched]: {
          choose: choose(6, round.changed && !byRoughDay),
          roughDay: round.changed && byRoughDay,
          think: [900, 1_500],
          releaseBefore: { index: 0, gate: finished.wait },
        } satisfies Play,
      });
      return finish(stage, a, b);
    }, round.suffix, context.seed + 1);
    played.push(seen);
    if (!seen.record.filmA || !seen.record.filmB) return played.map((p) => p.record);
  }
  const views = played.map(({ evening, a, b, record: result }) => {
    const phone = (watcher === "A" ? a : b)!;
    const inAddress = evening.link ? new URL(evening.link).pathname.split("/").filter((p) => p.length >= 4) : [];
    return viewValues(phone.recorder.received, result.filmA, [evening.code ?? "", ...inAddress]);
  });
  const [first, repeat, changed] = played.map((p) => p.record);
  const sameFilm = first.filmA === changed.filmA;
  for (const difference of compareViews(views[0], views[1], views[2])) {
    const words = `${difference.stage}, ${difference.place}: ${difference.detail}`;
    const newPlace = difference.detail.includes("(absent)");
    if (difference.stage === "before the film" || newPlace) {
      changed.leaks.push({ certainty: "leak", check: "evenings compared", to: `phone ${watcher}`, source: difference.place, detail: words });
      changed.outcome = "fail";
    } else if (sameFilm) changed.notes.push(`Same film, but ${words}`);
  }
  if (repeat.filmA !== first.filmA) repeat.notes.push("The same answers gave a different film");
  return played.map((p) => p.record);
}
