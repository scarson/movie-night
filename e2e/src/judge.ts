// ABOUTME: Applies the owner's rules to an evening that has been played and writes its record.
// ABOUTME: Rules every evening must meet live here; what only one scenario expects lives with that scenario.
import type { Card } from "./card.ts";
import type { Evening, Seat } from "./evening.ts";
import { Catalogue, findLeaks, revealFields, type OtherPerson } from "./leaks.ts";
import { Expected, type Phone } from "./phone.ts";
import { until, type Answer, type EveningRecord, type LeakFinding } from "./types.ts";

export const TAP_BUDGET = 6;
/** My reading of "at the same moment": people side by side do not notice less than this. */
export const SAME_MOMENT_MS = 500;

export interface Judgement {
  /** A disturbed phone may show the film late, and a repeated tap is then the person's own choice. */
  disturbed?: Seat[];
  cards?: Card[];
}

export interface RunFacts {
  questionCount: number | null;
  catalogue: Catalogue;
}

/** Checks both phones after the film, and stays a moment to see that the film does not change. */
export async function judge(evening: Evening, a: Phone, b: Phone, facts: RunFacts, judgement: Judgement = {}): Promise<void> {
  const { films, problems } = evening;
  if (!films.A || !films.B) throw new Expected("Both phones should have shown a film");
  if (films.A.title !== films.B.title) problems.push(`Different films: "${films.A.title}" and "${films.B.title}"`);
  if (films.A.alternatives.join("|") !== films.B.alternatives.join("|")) problems.push("The phones offered different alternatives");
  if (films.A.alternatives.length < 1 || films.A.alternatives.length > 2) problems.push(`${films.A.alternatives.length} alternatives shown; one or two are expected`);
  if (!films.A.reason || !films.B.reason) problems.push("The film came without a reason");

  // The film fades in: it is in the page a moment before anyone can see it.
  await until(async () => filmSkew(evening, a, b) !== null, 5_000);
  const skew = filmSkew(evening, a, b);
  if (skew === null) problems.push("The film title was never seen as a visible heading on both phones");
  else if (skew > SAME_MOMENT_MS && !judgement.disturbed?.length) problems.push(`The film appeared ${skew} ms apart`);

  for (const [seat, phone] of [["A", a], ["B", b]] as const) {
    if (phone.taps > TAP_BUDGET && !judgement.disturbed?.includes(seat)) problems.push(`${phone.name} needed ${phone.taps} taps; the budget is ${TAP_BUDGET}`);
    const asked = evening.answers[seat].length;
    if (facts.questionCount !== null && asked !== facts.questionCount) problems.push(`${phone.name} answered ${asked} of ${facts.questionCount} questions`);
    const again = await until(async () => {
      const screen = await phone.screen();
      return screen.kind === "film" ? screen : null;
    }, 5_000);
    if (!again) problems.push(`${phone.name} lost the film after showing it`);
    else if (again.title !== films[seat]!.title) problems.push(`${phone.name} changed film from "${films[seat]!.title}" to "${again.title}"`);
    const foreign = phone.recorder.foreignRequests.filter((url) => !/^https:\/\/(accounts|oauth2)\.google/.test(url));
    if (foreign.length > 0) problems.push(`${phone.name} contacted another site: ${[...new Set(foreign.map((u) => new URL(u).host))].join(", ")}`);
  }
}

export function filmSkew(evening: Evening, a: Phone, b: Phone): number | null {
  const times = filmTimes(evening, a, b);
  return times ? Math.abs(times.A - times.B) : null;
}

function filmTimes(evening: Evening, a: Phone, b: Phone): Record<Seat, number> | null {
  const at = (seat: Seat, phone: Phone) => {
    const film = evening.films[seat];
    return film ? phone.seenAt(film.title, evening.answers[seat].at(-1)?.tappedAt ?? 0) : null;
  };
  const [A, B] = [at("A", a), at("B", b)];
  return A && B ? { A, B } : null;
}

/** Looks for each person's answers on the other's phone, and for both people's on every card. */
export async function inspectTraffic(evening: Evening, a: Phone, b: Phone, facts: RunFacts, judgement: Judgement = {}): Promise<LeakFinding[]> {
  for (const phone of [a, b]) {
    if (phone.closed) continue;
    await phone.recorder.settle();
    await phone.recorder.addPageState(phone.page, phone.context).catch(() => undefined);
  }
  const film = evening.films.A?.title ?? evening.films.B?.title ?? null;
  const person = (seat: Seat, phone: Phone): OtherPerson => ({ answers: evening.answers[seat], sent: phone.recorder.sent, roughDay: evening.roughDayUsed[seat] });
  const people = { A: person("A", a), B: person("B", b) };
  const phoneView = (to: Seat, phone: Phone) => ({
    to: `phone ${to}`,
    received: phone.recorder.received,
    ownAnswers: evening.answers[to],
    ownSent: phone.recorder.sent,
    ownRoughDay: evening.roughDayUsed[to],
  });
  const cardView = (card: Card) => ({ to: "the card", received: card.exposed, ownAnswers: [], ownSent: [], ownRoughDay: false });
  return [
    ...findLeaks(phoneView("B", b), people.A, film, facts.catalogue),
    ...findLeaks(phoneView("A", a), people.B, film, facts.catalogue),
    ...(judgement.cards ?? []).flatMap((card) => [people.A, people.B].flatMap((p) => findLeaks(cardView(card), p, film, facts.catalogue))),
  ];
}

/** What a phone that should have been turned away must not have received. */
export function inspectOutsider(evening: Evening, outsider: Phone, facts: RunFacts): LeakFinding[] {
  const film = evening.films.A?.title ?? null;
  const view = { to: outsider.name, received: outsider.recorder.received, ownAnswers: [], ownSent: [], ownRoughDay: false };
  const found = (["A", "B"] as const).flatMap((seat) => findLeaks(view, { answers: evening.answers[seat], sent: [], roughDay: evening.roughDayUsed[seat] }, null, facts.catalogue));
  const seenFilm = film ? outsider.recorder.received.find((m) => !m.shared && m.text.includes(film)) : undefined;
  if (seenFilm) found.push({ certainty: "leak", check: "outsider", to: outsider.name, source: `${seenFilm.kind} ${seenFilm.source}`, detail: `The film "${film}" reached a phone that was not part of the evening` });
  return found;
}

export function emptyRecord(id: string, scenario: string, variant: string, seed: number, startedAt: number): EveningRecord {
  return {
    id, scenario, variant, seed,
    startedAt: new Date(startedAt).toISOString(),
    durationMs: Date.now() - startedAt,
    outcome: "pass",
    tapsA: null, tapsB: null, extraTapsA: 0, extraTapsB: 0,
    screensA: [], screensB: [],
    addedSeconds: null, skewMs: null, filmA: null, filmB: null, lastTapToFilmMs: null,
    roughDay: "absent", answersA: [], answersB: [],
    leaks: [], failures: [], notes: [], screenshots: [], unreadBodies: 0, revealTextA: [], revealTextB: [], revealFieldsA: {}, revealFieldsB: {},
  };
}

export function fillRecord(record: EveningRecord, evening: Evening, a: Phone | undefined, b: Phone | undefined, cards: Card[]): void {
  const { films, answers } = evening;
  const written = (list: Answer[]) => list.map((answer) => `${answer.question} = ${answer.option}`);
  record.answersA = written(answers.A);
  record.answersB = written(answers.B);
  record.filmA = films.A?.title ?? null;
  record.filmB = films.B?.title ?? null;
  record.notes.push(...evening.notes);
  record.failures.push(...evening.problems);
  record.unreadBodies = evening.phones.reduce((sum, p) => sum + p.recorder.unreadBodies, 0);
  const { A: roughA, B: roughB } = evening.roughDayUsed;
  record.roughDay = !evening.roughDayOffered ? "absent" : roughA && roughB ? "both" : roughA ? "A" : roughB ? "B" : "neither";
  if (a) [record.tapsA, record.extraTapsA] = [a.taps, a.extraTaps];
  if (b) [record.tapsB, record.extraTapsB] = [b.taps, b.extraTaps];
  if (!a || !b) return;

  const times = filmTimes(evening, a, b);
  record.screensA = a.screens(times?.A);
  record.screensB = b.screens(times?.B);
  if (!times) return;
  const both = Math.max(times.A, times.B);
  record.skewMs = Math.abs(times.A - times.B);
  record.addedSeconds = evening.addedSeconds(both);
  const lastTap = Math.max(answers.A.at(-1)?.tappedAt ?? 0, answers.B.at(-1)?.tappedAt ?? 0);
  record.lastTapToFilmMs = both - lastTap;
  const cardText = cards.map((c) => c.text);
  record.revealFieldsA = revealFields(a.recorder.received, films.A!.title, evening.code);
  record.revealFieldsB = revealFields(b.recorder.received, films.B!.title, evening.code);
  record.revealTextA = [[films.A!.title, ...films.A!.alternatives].join(" | "), films.A!.reason, ...cardText];
  record.revealTextB = [[films.B!.title, ...films.B!.alternatives].join(" | "), films.B!.reason, ...cardText];
}
