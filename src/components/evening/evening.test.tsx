// @vitest-environment jsdom
// ABOUTME: Tests for the whole evening on one phone — each screen, what takes focus, what is
// ABOUTME: announced, double taps, lost connections, and keeping the film.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Evening, type EveningProps } from "@/components/evening/evening";
import { answering, FakeEvening, inviting, INVITING, RESULT, revealed } from "@/test/fake-evening";

const props = () => ({ onSignIn: vi.fn(), onUseAccount: vi.fn(), onLeave: vi.fn() });

beforeEach(() => {
  // jsdom draws nothing; the share card then goes without its picture.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

async function open(server: FakeEvening, extra: Partial<EveningProps> = {}) {
  const callbacks = props();
  const view = render(<Evening client={server} account="signed-out" {...callbacks} {...extra} />);
  await advance(server.roundTripMs);
  return { ...callbacks, ...view };
}

const heading = () => screen.getByRole("heading", { level: 1 });
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const announced = () => screen.getAllByRole("status").map((region) => region.textContent).join("");

/** Answers after the settling time, as a person who read the question would. */
async function answer(name: string) {
  await advance(350);
  fireEvent.click(button(name));
}

async function answerAll() {
  await answer("Make me laugh");
  await answer("Keep it short");
  await answer("Something well known");
  await answer("Nothing sad");
  await advance(0);
}

describe("inviting", () => {
  it("shows the code to scan, to type, and to hear", async () => {
    await open(new FakeEvening(INVITING));
    expect(document.activeElement).toBe(heading());
    expect(screen.getByRole("img", { name: /QR code/ })).toBeDefined();
    expect(screen.getByText("K7M 4PQ").getAttribute("aria-hidden")).toBe("true");
    expect(screen.getByText("K, 7, M, 4, P, Q")).toBeDefined();
    expect(screen.getByText("movies.example/join")).toBeDefined();
  });

  it("copies the link, and shows it when the browser will not copy", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    await open(new FakeEvening(INVITING));
    fireEvent.click(button("Copy link"));
    await advance(0);
    expect(writeText).toHaveBeenCalledWith("https://movies.example/join#K7M4PQ");
    expect(announced()).toContain("Link copied.");

    writeText.mockRejectedValue(new Error("denied"));
    fireEvent.click(button("Copy link"));
    await advance(0);
    expect(screen.getByText("https://movies.example/join#K7M4PQ")).toBeDefined();
  });

  it("moves to the first question by itself when the other phone joins", async () => {
    const server = new FakeEvening(INVITING);
    await open(server);
    server.now = answering();
    await advance(1000);
    expect(heading().textContent).toBe("What are you in the mood for?");
    expect(document.activeElement).toBe(heading());
    expect(announced()).toContain("They're in.");
  });

  it("leaves, and says so when it could not", async () => {
    const server = new FakeEvening(INVITING);
    const { onLeave } = await open(server);
    server.now = "unreachable";
    fireEvent.click(button("Never mind"));
    await advance(0);
    expect(screen.getByRole("alert").textContent).toMatch(/couldn't end the evening/);
    expect(onLeave).not.toHaveBeenCalled();
    server.now = INVITING;
    fireEvent.click(button("Never mind"));
    await advance(0);
    expect(onLeave).toHaveBeenCalledTimes(1);
  });
});

describe("the questions", () => {
  it("asks four, one tap each, moving focus to each new one, and sends them by itself", async () => {
    const server = new FakeEvening(answering());
    await open(server);
    const seen: string[] = [];
    for (const name of ["Make me laugh", "Keep it short", "Something well known", "Nothing sad"]) {
      seen.push(heading().textContent!);
      expect(document.activeElement).toBe(heading());
      expect(screen.getByText(`${seen.length} of 4`).id).toBe(heading().getAttribute("aria-describedby"));
      await answer(name);
    }
    await advance(0);
    expect(new Set(seen).size).toBe(4);
    expect(server.sent).toEqual([{ mood: "laugh", length: "short", familiarity: "familiar", veto: "sad" }]);
  });

  it("does not let a double tap answer the next question", async () => {
    await open(new FakeEvening(answering()));
    await answer("Make me laugh");
    const next = screen.getAllByRole("listitem").map((item) => within(item).getByRole("button"));
    fireEvent.click(next[0]);
    await advance(349);
    fireEvent.click(next[0]);
    expect(screen.getByText("2 of 4")).toBeDefined();
    // It is ignored quietly: nothing looks or reads as disabled meanwhile.
    expect(next[0].hasAttribute("disabled")).toBe(false);
    expect(next[0].hasAttribute("aria-disabled")).toBe(false);
    await advance(1);
    fireEvent.click(next[0]);
    expect(screen.getByText("3 of 4")).toBeDefined();
  });

  it("does not let a double tap on Back go back twice", async () => {
    await open(new FakeEvening(answering()));
    await answer("Make me laugh");
    await answer("Keep it short");
    await answer("Back");
    fireEvent.click(button("Back"));
    expect(screen.getByText("2 of 4")).toBeDefined();
  });

  it("offers Back from the second question and marks the answer already given", async () => {
    await open(new FakeEvening(answering()));
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
    await answer("Something warm");
    await answer("Back");
    expect(button(/Something warm.*your answer/)).toBeDefined();
    expect(button("Make me laugh")).toBeDefined();
  });

  it("resumes where a refresh left off", async () => {
    const server = new FakeEvening(answering());
    await open(server);
    await answer("Make me laugh");
    await answer("Keep it short");
    cleanup();
    await open(server);
    expect(screen.getByText("3 of 4")).toBeDefined();
  });

  it("says the answers are private, and makes each option a target of at least 56px", async () => {
    await open(new FakeEvening(answering()));
    expect(screen.getByText("Only you see your answers.")).toBeDefined();
    // jsdom has no layout, so this reads the class; the browser pass measures it.
    for (const item of screen.getAllByRole("listitem")) {
      expect(within(item).getByRole("button").className).toMatch(/\bmin-h-14\b.*\bw-full\b/);
    }
  });
});

describe("waiting", () => {
  it("says theirs are still coming, politely, without saying how far they are", async () => {
    await open(new FakeEvening(answering()));
    await answerAll();
    expect(document.activeElement).toBe(heading());
    expect(announced()).toContain("Yours are in. They're still answering.");
    expect(document.body.textContent).not.toMatch(/of 4/);
    expect(document.querySelector("[class*=animate-spin]")).toBeNull();
  });

  it("moves focus to the heading when Try now has done its work and gone", async () => {
    const server = new FakeEvening(answering());
    await open(server);
    server.now = "unreachable";
    await answerAll();
    button("Try now").focus();
    server.now = answering();
    fireEvent.click(button("Try now"));
    await advance(0);
    expect(heading().textContent).toBe("Yours are in.");
    expect(document.activeElement).toBe(heading());
  });

  it("moves focus to the heading when Start over goes because the film is coming", async () => {
    const server = new FakeEvening(answering(true));
    await open(server);
    await advance(45_000);
    button("Start over").focus();
    server.now = revealed(1500);
    await advance(800);
    expect(heading().textContent).toBe("That's both of you.");
    expect(document.activeElement).toBe(heading());
  });

  it("offers a way out after 45 seconds, which starts another evening", async () => {
    const server = new FakeEvening(answering(true));
    server.on.start = () => (server.now = inviting("e2"));
    await open(server);
    await advance(44_999);
    expect(screen.queryByRole("button")).toBeNull();
    await advance(1);
    fireEvent.click(button("Start over"));
    await advance(0);
    expect(heading().textContent).toMatch(/other phone's camera/);
  });

  it("keeps the answers when the phone is offline, says so, and sends them when it is back", async () => {
    const server = new FakeEvening(answering());
    await open(server);
    server.now = "unreachable";
    await answerAll();
    expect(announced()).toMatch(/answers are safe on this phone/);
    expect(button("Try now")).toBeDefined();
    server.now = answering();
    act(() => void window.dispatchEvent(new Event("online")));
    await advance(0);
    expect(server.sent).toHaveLength(2);
    expect(heading().textContent).toBe("Yours are in.");
  });

  it("mentions a lost connection only once it has lasted", async () => {
    const server = new FakeEvening(answering(true));
    await open(server);
    server.now = "failed";
    await advance(800);
    expect(announced()).not.toContain("Reconnecting");
    await advance(1600);
    expect(announced()).toContain("Reconnecting…");
    server.now = answering(true);
    await advance(5000);
    expect(announced()).not.toContain("Reconnecting");
  });
});

describe("the film", () => {
  it("appears on both phones together, not when each first hears of it", async () => {
    const one = new FakeEvening(answering(true));
    const two = new FakeEvening(answering(true));
    two.roundTripMs = 400;
    const pair = (sharesPage: boolean) => (
      <>
        <Evening client={one} account="signed-out" {...props()} sharesPage={sharesPage} />
        <Evening client={two} account="signed-out" {...props()} sharesPage={sharesPage} />
      </>
    );
    render(pair(true));
    await advance(400);
    const revealAt = performance.now() + 1500;
    for (const server of [one, two]) {
      Object.defineProperty(server, "now", { get: () => revealed(Math.max(0, revealAt - performance.now())) });
    }
    await advance(1499);
    const films = () => screen.queryAllByRole("heading", { level: 1, name: RESULT.film.title });
    expect(films()).toHaveLength(0);
    expect(screen.getAllByText("That's both of you.")).toHaveLength(2);
    await advance(1);
    expect(films()).toHaveLength(2);
  });

  it("puts the title first, with the facts, the reason, the gap, and two others", async () => {
    await open(new FakeEvening(revealed()));
    expect(heading().textContent).toBe(RESULT.film.title);
    expect(document.activeElement).toBe(heading());
    const text = document.body.textContent!;
    for (const part of [
      "1994, 103 minutes",
      "comedy and drama",
      "Directed by Ines Example",
      RESULT.film.reason,
      "Furthest apart on how long a film should be.",
      "Second Film",
      "Third Film",
      "Film facts from Wikidata",
    ]) {
      expect(text).toContain(part);
    }
    expect(screen.getByRole("heading", { name: /if you've seen it/ })).toBeDefined();
    expect(document.querySelector("img")).toBeNull();
  });

  it("names three genres at most, however many the facts list", async () => {
    const film = { ...RESULT.film, genres: ["comedy", "drama", "thriller", "crime", "mystery"] };
    const server = new FakeEvening({ stage: "revealed", id: "e1", revealInMs: 0, result: { ...RESULT, film }, kept: false });
    await open(server);
    expect(document.body.textContent).toContain("comedy, drama, and thriller");
    expect(screen.queryByText(/minutes.*(crime|mystery)/)).toBeNull();
  });

  it("starts another", async () => {
    const server = new FakeEvening(revealed());
    server.on.start = () => (server.now = inviting("e2"));
    await open(server);
    fireEvent.click(button("Start another"));
    await advance(0);
    expect(heading().textContent).toMatch(/other phone's camera/);
  });

  it("says when evenings are full, and what a signed-out person can do about it", async () => {
    const server = new FakeEvening(revealed());
    const { onUseAccount } = await open(server);
    server.now = "busy";
    fireEvent.click(button("Start another"));
    await advance(0);
    expect(screen.getByRole("alert").textContent).toMatch(/full for the moment.*sign in/);
    expect(document.activeElement).toBe(button("Start another"));
    fireEvent.click(button("Sign in with Google"));
    expect(onUseAccount).toHaveBeenCalledTimes(1);
  });

  it("does not tell a signed-in person to sign in", async () => {
    const server = new FakeEvening(revealed());
    await open(server, { account: "signed-in" });
    server.now = "busy";
    fireEvent.click(button("Start another"));
    await advance(0);
    expect(screen.getByRole("alert").textContent).not.toMatch(/sign in/i);
    expect(screen.queryByRole("button", { name: /sign.?in/i })).toBeNull();
  });
});

describe("keeping it", () => {
  it("offers Google sign-in as optional to a signed-out person", async () => {
    const { onSignIn } = await open(new FakeEvening(revealed()));
    expect(screen.getByText(/^Optional\./)).toBeDefined();
    fireEvent.click(button("Keep it with Google sign-in"));
    expect(onSignIn).toHaveBeenCalledTimes(1);
  });

  it("keeps it with one tap for a signed-in person, and links to the list", async () => {
    const server = new FakeEvening(revealed());
    await open(server, { account: "signed-in", keptHref: "/evenings" });
    fireEvent.click(button("Keep this evening"));
    await advance(0);
    expect(server.count("keep")).toBe(1);
    expect(announced()).toContain("This evening has been kept.");
    expect(screen.getByRole("link", { name: "See your kept evenings" }).getAttribute("href")).toBe("/evenings");
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Keep this evening" }));
  });

  it("offers nothing until it knows who is signed in, and nothing once kept", async () => {
    await open(new FakeEvening(revealed()), { account: "unknown" });
    expect(screen.queryByRole("button", { name: /keep/i })).toBeNull();
    cleanup();
    await open(new FakeEvening(revealed(0, true)), { account: "signed-in" });
    expect(screen.queryByRole("button", { name: /keep/i })).toBeNull();
    expect(announced()).toContain("This evening has been kept.");
  });

  it("keeps it once by itself when the person is back from signing in", async () => {
    const server = new FakeEvening(revealed());
    const onKeepSettled = vi.fn();
    const callbacks = props();
    const at = (account: EveningProps["account"]) => (
      <Evening client={server} {...callbacks} account={account} keepOnArrival onKeepSettled={onKeepSettled} />
    );
    const { rerender } = render(at("unknown"));
    await advance(0);
    expect(server.count("keep")).toBe(0);
    rerender(at("signed-in"));
    await advance(0);
    rerender(at("signed-in"));
    await advance(0);
    expect(server.count("keep")).toBe(1);
    expect(onKeepSettled).toHaveBeenCalledTimes(1);
  });

  it.each(["signed-out", "unknown"] as const)("claims no account for whoever holds a %s phone", async (account) => {
    await open(new FakeEvening(revealed(0, true)), { account, keptHref: "/evenings" });
    expect(announced()).toContain("This evening has been kept.");
    expect(document.body.textContent).not.toMatch(/your account/i);
    expect(screen.queryByRole("link", { name: /kept evenings/ })).toBeNull();
  });

  it("does not leave Start another stuck when a slow keep is still open", async () => {
    const server = new FakeEvening(revealed());
    await open(server, { account: "signed-in" });
    server.on.start = () => (server.now = inviting("e2"));
    server.roundTripMs = 4000;
    fireEvent.click(button("Keep this evening"));
    fireEvent.click(button("Start another"));
    await advance(8000);
    expect(server.calls).toEqual(["view", "keep", "start"]);
    expect(heading().textContent).toMatch(/other phone's camera/);
  });

  it("cannot keep while another evening is starting, which would keep the wrong one", async () => {
    const server = new FakeEvening(revealed());
    await open(server, { account: "signed-in" });
    server.roundTripMs = 4000;
    server.now = "busy";
    fireEvent.click(button("Start another"));
    await advance(10);
    expect(button("Keep this evening").hasAttribute("disabled")).toBe(true);
    fireEvent.click(button("Keep this evening"));
    await advance(4000);
    expect(server.count("keep")).toBe(0);
    expect(button("Keep this evening").hasAttribute("disabled")).toBe(false);
  });

  it("leaves the next page's address alone when the person has moved on", async () => {
    const server = new FakeEvening(revealed());
    const onKeepSettled = vi.fn();
    const { unmount } = await open(server, { account: "signed-in", keepOnArrival: true, onKeepSettled });
    expect(onKeepSettled).toHaveBeenCalledTimes(1);
    cleanup();

    server.now = revealed();
    server.on.keep = () => {};
    const slow = await open(server, { account: "signed-in" });
    server.roundTripMs = 4000;
    onKeepSettled.mockClear();
    slow.rerender(
      <Evening client={server} {...props()} account="signed-in" keepOnArrival onKeepSettled={onKeepSettled} />
    );
    await advance(100);
    expect(server.calls.at(-1)).toBe("keep");
    slow.unmount();
    await advance(10_000);
    expect(onKeepSettled).not.toHaveBeenCalled();
    unmount();
  });

  it("says when keeping failed and leaves a button", async () => {
    const server = new FakeEvening(revealed());
    const { onSignIn } = await open(server, { account: "signed-in" });
    server.now = "unreachable";
    fireEvent.click(button("Keep this evening"));
    await advance(0);
    expect(screen.getByRole("alert").textContent).toMatch(/couldn't keep this evening/);
    server.now = "sign_in";
    fireEvent.click(button("Keep this evening"));
    await advance(0);
    fireEvent.click(button("Keep it with Google sign-in"));
    expect(onSignIn).toHaveBeenCalledTimes(1);
  });
});

describe("when it is over", () => {
  it.each([
    [{ stage: "none" } as const, /No evening on this phone/],
    [{ stage: "ended", id: "e1", because: "left" } as const, /This evening has ended/],
    [{ stage: "ended", id: "e1", because: "code_expired" } as const, /code has run out/],
  ])("explains, and starts again in one tap: %o", async (view, text) => {
    const server = new FakeEvening(view);
    server.on.start = () => (server.now = inviting("e2"));
    await open(server);
    expect(heading().textContent).toMatch(text);
    expect(document.activeElement).toBe(heading());
    expect(screen.getAllByRole("button")).toHaveLength(1);
    fireEvent.click(button("Start again"));
    await advance(0);
    expect(heading().textContent).toMatch(/other phone's camera/);
  });

  it("can be tried again when a start brings back the same ended evening", async () => {
    const server = new FakeEvening({ stage: "ended", id: "e1", because: "code_expired" });
    await open(server);
    fireEvent.click(button("Start again"));
    await advance(0);
    expect(button("Start again").hasAttribute("disabled")).toBe(false);
  });
});

describe("two evenings on one page", () => {
  it("do not take focus from each other", async () => {
    const mine = new FakeEvening(answering());
    const theirs = new FakeEvening(inviting("e1"));
    render(
      <>
        <Evening client={mine} account="signed-out" {...props()} sharesPage />
        <Evening client={theirs} account="signed-out" {...props()} sharesPage />
      </>
    );
    await advance(0);
    const option = button("Make me laugh");
    option.focus();
    theirs.now = answering();
    await advance(1000);
    expect(screen.getAllByText("1 of 4")).toHaveLength(2);
    expect(document.activeElement).toBe(option);
    fireEvent.click(option);
    expect(document.activeElement?.textContent).toBe("How long can you stay awake?");
  });
});
