// ABOUTME: Tests the parts of the harness that need no browser: reading screens, leak rules, plans, sums.
// ABOUTME: Every leak rule is tested both ways: it speaks up about a leak and stays quiet about an innocent reply.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import encodeQR from "qr";
import { PNG } from "pngjs";
import { addedSeconds } from "../src/evening.ts";
import { emptyRecord } from "../src/judge.ts";
import { Catalogue, compareViews, findLeaks, inferenceAudit, layers, settlePossible, viewValues, whatTheLineTells, type OtherPerson, type View } from "../src/leaks.ts";
import { makePlan } from "../src/plan.ts";
import { decodeQr } from "../src/qr.ts";
import { parseTree, readInvite, readScreen } from "../src/screen.ts";
import { shuffledMedianTest, summarise } from "../src/summary.ts";
import { firstSighting } from "../src/timeline.ts";
import type { Answer, EveningRecord, Received, ReceivedKind } from "../src/types.ts";

const answer = (question: string, option: string, options: string[], tappedAt: number): Answer => ({ question, option, options, shownAt: tappedAt - 500, tappedAt });
const MOODS = ["Something funny", "Something tense", "Something tender"];
const got = (text: string, at = 2_000, kind: ReceivedKind = "body", source = "http://app/api/state", shared = false): Received => ({ at, kind, source, text, shared });

const other: OtherPerson = {
  answers: [answer("Mood?", "Something funny", MOODS, 1_000), answer("Long?", "Short", ["Short", "Long"], 5_000)],
  sent: [{ at: 1_010, method: "POST", url: "http://app/api/answer?code=ABC234", headers: {}, body: '{"question":"mood","choice":"funny"}' }],
  roughDay: false,
};
const view = (received: Received[], change: Partial<View> = {}): View => ({ to: "phone B", received, ownAnswers: [answer("Mood?", "Something tense", MOODS, 900)], ownSent: [], ownRoughDay: false, ...change });
const leaks = (received: Received[], change: Partial<View> = {}, theirs = other, film: string | null = null) => findLeaks(view(received, change), theirs, film, new Catalogue());

describe("leaks within one evening", () => {
  const innocent: [string, Received[]][] = [
    ["whether the other has finished", [got('{"otherIsDone":true}')]],
    ["a list of every option", [got(JSON.stringify(MOODS))]],
    ["every option plus this phone's own answer", [got(JSON.stringify({ all: MOODS, mine: "Something tense" }))]],
    ["the app's own bundle", [got('if(x==="Something funny")', 2_000, "body", "http://app/_next/static/a.js", true)]],
    ["the same words before the other person answered", [got('{"x":"Something funny"}', 999)]],
    ["a list of every possible value", [got('[{"choice":"funny"},{"choice":"tense"},{"choice":"tender"}]')]],
  ];
  for (const [what, received] of innocent) test(`stays quiet about ${what}`, () => assert.deepEqual(leaks(received), []));

  const guilty: [string, string, Received[]][] = [
    ["the answer's words", "answer words", [got('{"partner":"Something funny"}')]],
    ["a list of options with the answer named again", "answer words", [got(JSON.stringify({ all: MOODS, theirs: "Something funny" }))]],
    ["the answer in base64", "answer words", [got(`{"t":"${Buffer.from("they said Something funny").toString("base64")}"}`)]],
    ["the answer in an address", "answer words", [got("http://app/card?m=Something%20funny", 2_000, "url")]],
    ["the answer in the console", "answer words", [got("debug: Something funny", 2_000, "console")]],
    ["the bare value under another name", "answer value", [got('{"partner":{"mood":"funny"}}')]],
    ["the value the other phone sent", "answer value", [got('{"seats":[{"choice":"funny"}]}')]],
    ["a rough-day field", "rough day", [got('{"generous":true}')]],
    ["replies that change while the other is answering", "progress", [got('{"n":1}', 2_500), got('{"n":2}', 3_500)]],
  ];
  for (const [what, check, received] of guilty) {
    test(`speaks up about ${what}`, () => {
      const found = leaks(received);
      assert.ok(found.some((f) => f.check === check && f.certainty === "leak"), JSON.stringify(found));
    });
  }

  test("an answer's word in film prose is only possible, until evenings are compared", () => {
    const [finding] = leaks([got('{"film":"Local Hero","reason":"Something funny by the sea."}')], {}, other, "Local Hero");
    assert.equal(finding.certainty, "possible");
  });

  test("identifiers sent before the first answer are not answers", () => {
    const theirs = { ...other, sent: [{ ...other.sent[0], at: 100, method: "GET", body: null }, ...other.sent] };
    assert.deepEqual(leaks([got('{"code":"ABC234"}')], {}, theirs), []);
  });

  test("finds what is hidden in escapes and base64", () => {
    assert.ok(layers("a%3Dfunny").includes("a=funny"));
    assert.ok(layers(`x.${Buffer.from('{"mood":"funny"}').toString("base64url")}.y`).includes('{"mood":"funny"}'));
  });
});

describe("evenings compared", () => {
  const values = (...bodies: string[]) => viewValues(bodies.map((b) => got(b)), "Alien", ["ABC234"]);
  test("identical evenings with their own ids and times do not differ", () => {
    const one = (id: string, at: string) => values(`{"id":"${id}","at":"${at}","code":"ABC234"}`);
    assert.deepEqual(compareViews(one("a1b2c3d4e5f6g7h8i9", "2026-12-27T10:00:00.000Z"), one("z9y8x7w6v5u4t3s2r1", "2026-12-27T10:01:00.000Z"), one("q1w2e3r4t5y6u7i8o9", "2026-12-27T10:02:00.000Z")), []);
  });
  test("fields beside a timestamp are still compared one by one", () => {
    const found = compareViews(values('{"now":1798379939680,"v":7}'), values('{"now":1798379939999,"v":7}'), values('{"now":1798379940111,"v":9}'));
    assert.deepEqual(found.map((d) => d.place), ["body http://app/api/state .v"]);
  });
  test("a countdown and a value that polling missed are not differences", () => {
    assert.deepEqual(compareViews(values('{"leftInMs":599995}'), values('{"leftInMs":599995}'), values('{"leftInMs":599994}')), []);
    assert.deepEqual(compareViews(values('{"done":false}', '{"done":true}'), values('{"done":false}', '{"done":true}'), values('{"done":true}')), []);
  });
  test("a film whose title is an everyday word is not taken to have arrived early", () => {
    const found = viewValues([got("Tell her about it"), got('{"n":1}'), got('{"film":"Her"}')], "Her", []);
    assert.ok(found["before the film"].has("body http://app/api/state .n"));
  });
  test("an unlabelled number that follows the other person's answers is found", () => {
    const found = compareViews(values('{"v":7}'), values('{"v":7}'), values('{"v":9}'));
    assert.equal(found.length, 1);
    assert.equal(found[0].stage, "before the film");
  });
  test("a field that varies by itself is ignored unless its shape follows the answers", () => {
    assert.deepEqual(compareViews(values('{"v":17}'), values('{"v":23}'), values('{"v":31}')), []);
    assert.equal(compareViews(values('{"v":17}'), values('{"v":23}'), values('{"v":314}')).length, 1);
  });
});

function evening(id: string, change: Partial<EveningRecord>): EveningRecord {
  return { ...emptyRecord(id, "plain", "", 1, 0), filmA: "Alien", filmB: "Alien", ...change };
}

describe("many evenings together", () => {
  const sentence = "A funny film about work.";
  const possible = { certainty: "possible" as const, check: "answer words", to: "phone B", source: "body x", detail: "", sentence, option: "funny" };
  const guilty = evening("00001", { answersA: ["Mood = funny"], answersB: ["Mood = tense"], revealTextB: ["Alien", sentence], leaks: [possible] });

  test("film prose shown without that answer clears it; otherwise it stands and fails the run", () => {
    const without = evening("00002", { answersA: ["Mood = tender"], answersB: ["Mood = tense"], revealTextB: ["Alien", sentence] });
    assert.equal(settlePossible([guilty, without]).cleared, 1);
    assert.equal(settlePossible([guilty]).standing.length, 1);
    assert.equal(summarise([guilty], 1).passed, false);
    assert.equal(summarise([guilty, without], 2).passed, true);
  });

  test("wording that always goes with one answer is reported", () => {
    const records = Array.from({ length: 40 }, (_, i) => {
      const mood = ["funny", "tense", "tender", "strange"][i % 4];
      return evening(String(i), { answersA: [`Mood = ${mood}`], answersB: ["Mood = tense"], revealTextB: ["Alien", `Line ${i % 4}`] });
    });
    assert.ok(inferenceAudit(records).some((x) => x.viewer === "B" && x.from === "everything shown" && x.option === "funny"));
    const flat = records.map((r) => ({ ...r, revealTextB: ["Alien", "One line"] }));
    assert.deepEqual(inferenceAudit(flat), []);
  });

  test("a run fails on a failure, a broken robot, an unread body or an evening not played", () => {
    const fine = evening("00001", {});
    assert.equal(summarise([fine], 1).passed, true);
    assert.equal(summarise([fine], 2).passed, false);
    assert.equal(summarise([evening("00001", { outcome: "fail" })], 1).passed, false);
    assert.equal(summarise([evening("00001", { outcome: "harness-error" })], 1).passed, false);
    assert.equal(summarise([evening("00001", { unreadBodies: 1 })], 1).passed, false);
  });

  test("a sentence that gives an answer away is measured against guessing without it", () => {
    const records = Array.from({ length: 60 }, (_, i) => {
      const close = i % 3 === 0;
      const change = { revealTextB: ["Alien", `In space. ${close ? "Close." : "Far apart."}`], revealFieldsB: { "x .film.reason": "In space." } };
      return evening(String(i), { answersA: [`Mood = ${close ? "tense" : "funny"}`], answersB: ["Mood = tense"], ...change });
    });
    const told = whatTheLineTells(records).find((t) => t.line === "Close.")!;
    assert.deepEqual([told.guess, told.withLine, Math.round(told.without * 100)], ["tense", 1, 33]);
  });

  test("the timing test tells different groups from equal ones", () => {
    const around = (middle: number) => Array.from({ length: 40 }, (_, i) => middle + (i % 10) * 5);
    assert.ok(shuffledMedianTest(around(700), around(900)) < 0.001);
    assert.ok(shuffledMedianTest(around(700), around(700)) > 0.5);
  });
});

test("a long run plays every special kind at least sixty times and repeats exactly from its seed", () => {
  const scenarios = [{ name: "plain", share: 0 }, { name: "rare", share: 0.001 }, { name: "usual", share: 0.1 }];
  const plan = makePlan(scenarios, 2_000, 7);
  const played = (name: string) => plan.filter((s) => s.scenario === name).length;
  assert.deepEqual([plan.length, played("rare"), played("usual"), played("plain")], [2_000, 60, 200, 1_740]);
  assert.deepEqual(plan, makePlan(scenarios, 2_000, 7));
  assert.throws(() => makePlan(scenarios, 5, 1, ["nonsense"]));
});

test("seconds added leave out the time the last person spent with a question in front of them", () => {
  assert.equal(addedSeconds(10_000, 20_000, [{ shownAt: 11_000, tappedAt: 14_000 }, { shownAt: 14_500, tappedAt: 18_500 }]), 3);
  assert.equal(addedSeconds(10_000, 20_000, [{ shownAt: 5_000, tappedAt: 12_000 }]), 8);
});

test("the film's moment is the first time its title is a visible heading after the last tap", () => {
  const seen = [{ at: 1, path: "/", headings: ["Alien"], text: "" }, { at: 5, path: "/", headings: ["Wait"], text: "" }, { at: 9, path: "/", headings: [" alien "], text: "" }];
  assert.equal(firstSighting(seen, "Alien", 4), 9);
  assert.equal(firstSighting(seen, "Arrival"), null);
});

test("reads a QR code from pixels, and nothing from a blank screen", () => {
  const cells = encodeQR("https://example.test/e/ABC234", "raw");
  const scale = 6;
  const margin = 24;
  const size = cells.length * scale + margin * 2;
  const image = new PNG({ width: size, height: size });
  image.data.fill(255);
  assert.equal(decodeQr(PNG.sync.write(image)), null);
  for (let y = margin; y < size - margin; y++) {
    for (let x = margin; x < size - margin; x++) {
      if (cells[Math.floor((y - margin) / scale)][Math.floor((x - margin) / scale)]) image.data.fill(0, (y * size + x) * 4, (y * size + x) * 4 + 3);
    }
  }
  assert.equal(decodeQr(PNG.sync.write(image)), "https://example.test/e/ABC234");
});

describe("reading screens", () => {
  const read = (yaml: string) => readScreen(parseTree(yaml));
  test("tells the screens of an evening apart", () => {
    assert.equal(read('- main:\n  - heading "One film" [level=1]\n  - button "Start an evening"\n  - textbox "Evening code"\n  - button "Join"').kind, "start");
    assert.equal(read('- main:\n  - heading "Mood?" [level=1]\n  - group "Mood?":\n    - button "Funny"\n    - button "Tense"\n  - button "Leave"').kind, "question");
    assert.equal(read('- main:\n  - heading "Done" [level=1]\n  - status: Waiting for the other person').kind, "waiting");
    const film = read('- main:\n  - heading "Alien" [level=1]\n  - paragraph: In space.\n  - heading "Or, if you\'ve seen it" [level=2]\n  - list:\n    - listitem:\n      - heading "Arrival" [level=3]\n    - listitem:\n      - heading "Playtime" [level=3]');
    assert.ok(film.kind === "film" && film.title === "Alien" && film.reason === "In space." && film.alternatives.length === 2);
    const closed = read('- main:\n  - heading "This evening already has two people" [level=1]\n  - button "Start your own evening"');
    assert.ok(closed.kind === "closed" && closed.why === "full" && closed.wayOn);
  });
  test("finds the code however it is spaced, and does not take a word for one", () => {
    const code = (yaml: string) => readInvite(parseTree(yaml)).code;
    assert.equal(code('- main:\n  - paragraph: "Code: K7PQ2M"'), "K7PQ2M");
    assert.equal(code("- main:\n  - paragraph: K7P Q2M"), "K7PQ2M");
    assert.equal(code("- main:\n  - paragraph: K, 7, P, Q, 2, M"), "K7PQ2M");
    assert.equal(code('- main:\n  - paragraph: "Comedy, 2004, 108 minutes"'), null);
    assert.equal(code("- main:\n  - paragraph: Ask them to scan this"), null);
  });
});
