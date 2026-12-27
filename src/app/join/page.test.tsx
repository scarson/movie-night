// @vitest-environment jsdom
// ABOUTME: Tests for /join — the code in the link, the typed code, retries, reloads and refusals.
// ABOUTME: fetch is stubbed at the network boundary; the router is a boundary stub.
import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "@/components/auth-provider";

const router = { replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import JoinPage from "@/app/join/page";

const ANSWERING = { stage: "answering", id: "e1", youAnswered: false, theyAnswered: false };
const joined = () => Response.json(ANSWERING);
const refused = (refusal: string, status: number) => () => Response.json({ refusal }, { status });
const offline = () => Promise.reject(new TypeError("offline"));

/** Every join sent, as the server would read it. */
let joins: { code: string; key: string }[] = [];
let answer: () => Response | Promise<Response>;

beforeEach(() => {
  joins = [];
  answer = joined;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === "/api/auth/me") return Response.json({ error: "Unauthorized" }, { status: 401 });
      expect([String(input), init?.method]).toEqual(["/api/evening/join", "POST"]);
      joins.push(JSON.parse(String(init?.body)));
      return answer();
    })
  );
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Object.values(router).forEach((stub) => stub.mockClear());
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, "", "/");
});

async function arrive(address: string) {
  window.history.replaceState({ __NA: true }, "", address);
  render(
    <StrictMode>
      <AuthProvider>
        <JoinPage />
      </AuthProvider>
    </StrictMode>
  );
  await act(async () => {});
}

const field = () => screen.getByLabelText<HTMLInputElement>("Code from the other phone");
const type = (value: string) => fireEvent.change(field(), { target: { value } });
const submit = () => fireEvent.click(screen.getByRole("button", { name: "Join" }));

describe("arriving from the QR code", () => {
  it("joins at once, with no tap, and opens the evening", async () => {
    await arrive("/join#K7M4PQ");
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/evening"));
    expect(joins).toHaveLength(1);
    expect(joins[0].code).toBe("K7M4PQ");
    expect(router.prefetch).toHaveBeenCalledWith("/evening");
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("takes the code out of the address bar and keeps the router's own record", async () => {
    await arrive("/join#K7M4PQ");
    expect(window.location.href).toMatch(/\/join$/);
    expect(window.history.state).toEqual({ __NA: true });
  });

  it("retries by itself with the same key, and at once when the phone is back online", async () => {
    vi.useFakeTimers();
    answer = offline;
    await arrive("/join#K7M4PQ");
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getAllByRole("status")[0].textContent).toMatch(/can't reach Movie Night/);
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(joins).toHaveLength(2);
    answer = joined;
    act(() => void window.dispatchEvent(new Event("online")));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(router.replace).toHaveBeenCalledWith("/evening");
    expect(joins).toHaveLength(3);
    expect(new Set(joins.map(({ key }) => key)).size).toBe(1);
  });

  it("picks up where it was after a reload, though the address no longer has the code", async () => {
    answer = offline;
    await arrive("/join#K7M4PQ");
    await waitFor(() => expect(joins).toHaveLength(1));
    cleanup();
    answer = joined;
    await arrive("/join");
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/evening"));
    expect(joins[1]).toEqual(joins[0]);
  });

  it("does not drag someone back who has left the page", async () => {
    let reply = (_response: Response) => {};
    answer = () => new Promise((resolve) => (reply = resolve));
    await arrive("/join#K7M4PQ");
    cleanup();
    await act(async () => reply(joined()));
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("takes a second code pasted into the same tab", async () => {
    answer = refused("code_not_open", 404);
    await arrive("/join#K7M4PQ");
    await screen.findByRole("alert");
    answer = joined;
    window.history.replaceState(window.history.state, "", "/join#B2B2B2");
    act(() => void window.dispatchEvent(new Event("hashchange")));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/evening"));
    expect(joins.at(-1)?.code).toBe("B2B2B2");
    expect(window.location.hash).toBe("");
  });

  it("explains a code that is not open, and leaves it there to correct", async () => {
    answer = refused("code_not_open", 404);
    await arrive("/join#K7M4PQ");
    expect((await screen.findByRole("alert")).textContent).toMatch(/isn't open.*one other phone.*ten minutes/);
    expect(field().value).toBe("K7M4PQ");
    expect(field().getAttribute("aria-describedby")).toContain(screen.getByRole("alert").id);
    expect(document.activeElement).toBe(field());
    expect(screen.getByRole("button", { name: "Start your own" })).toBeDefined();
    expect(router.replace).not.toHaveBeenCalled();
  });
});

describe("typing the code", () => {
  it("asks for one thing, in a field a phone keyboard does not fight", async () => {
    await arrive("/join");
    expect(screen.getAllByRole("textbox")).toEqual([field()]);
    expect(field().getAttribute("autocapitalize")).toBe("characters");
    expect(field().getAttribute("autocomplete")).toBe("off");
    expect(document.activeElement).toBe(field());
    expect(joins).toHaveLength(0);
  });

  it("joins by itself at the sixth character, as it says it will, in lower case and with spaces", async () => {
    await arrive("/join");
    const hint = document.getElementById(field().getAttribute("aria-describedby") ?? "");
    expect(hint?.textContent).toMatch(/joins by itself/);
    type("k7m 4p");
    expect(joins).toHaveLength(0);
    type("k7m 4pq");
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/evening"));
    expect(joins.map(({ code }) => code)).toEqual(["K7M4PQ"]);
  });

  it.each(["", "K7M", "K7M4PQX"])("explains %o without asking the server", async (value) => {
    await arrive("/join");
    type(value);
    submit();
    expect(screen.getByRole("alert").textContent).toMatch(/six letters and numbers/);
    expect(document.activeElement).toBe(field());
    expect(joins).toHaveLength(0);
  });

  it("can be corrected after a refusal", async () => {
    answer = refused("code_not_open", 404);
    await arrive("/join");
    type("K7M4PX");
    await screen.findByRole("alert");
    answer = joined;
    type("K7M4PQ");
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/evening"));
  });
});

it("offers the way back to a phone that already has an evening", async () => {
  await arrive("/join");
  expect(screen.queryByRole("link", { name: "Back to your evening" })).toBeNull();
  cleanup();
  localStorage.setItem("mn-evening", String(Date.now() + 60_000));
  await arrive("/join");
  expect(screen.getByRole("link", { name: "Back to your evening" }).getAttribute("href")).toBe("/evening");
});

it("prerenders a named page that promises neither outcome", () => {
  const html = renderToString(<JoinPage />);
  expect(html).toContain("Join an evening");
  expect(html).not.toMatch(/<input|Joining/);
});
