// @vitest-environment jsdom
// ABOUTME: Tests for the landing page — starting on two phones, sign-in, and the redirect to /tonight.
// ABOUTME: Auth comes through AuthProvider with fetch stubbed; the router is a boundary stub.
import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AuthProvider } from "@/components/auth-provider";

const replace = vi.fn();
const push = vi.fn();
const prefetch = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push, prefetch }),
  useSearchParams: () => new URLSearchParams(search),
}));

import Home from "@/app/page";

function stubMe(response: { status: number; body: unknown }) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === "/api/auth/me") {
        return new Response(JSON.stringify(response.body), {
          status: response.status,
          headers: { "Content-Type": "application/json" },
        });
      }
      throw new Error(`unexpected fetch: ${String(input)}`);
    })
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  replace.mockClear();
  push.mockClear();
  localStorage.clear();
  search = "";
});

describe("Home (landing)", () => {
  it("shows the Google sign-in CTA when signed out", async () => {
    stubMe({ status: 401, body: { error: "Unauthorized" } });
    render(
      <AuthProvider>
        <Home />
      </AuthProvider>
    );
    expect(
      await screen.findByRole("button", { name: "Sign in with Google" })
    ).toBeDefined();
    expect(replace).not.toHaveBeenCalled();
  });

  it("redirects to /tonight when signed in", async () => {
    stubMe({
      status: 200,
      body: {
        userId: "u1",
        email: "alice@example.com",
        name: "Alice Chen",
        avatarUrl: null,
      },
    });
    render(
      <AuthProvider>
        <Home />
      </AuthProvider>
    );
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/tonight"));
  });

  async function renderSignedOut(query: string) {
    search = query;
    stubMe({ status: 401, body: { error: "Unauthorized" } });
    render(
      <AuthProvider>
        <Home />
      </AuthProvider>
    );
    await screen.findByRole("button", { name: "Sign in with Google" });
  }

  /** The API as a signed-out visitor meets it; `start` answers POST /api/evening. */
  function stubApi(start: () => Response | Promise<Response>) {
    const starts: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input) === "/api/auth/me") return Response.json({ error: "Unauthorized" }, { status: 401 });
        expect([String(input), init?.method]).toEqual(["/api/evening", "POST"]);
        starts.push(JSON.parse(String(init?.body)).key);
        return start();
      })
    );
    render(
      <AuthProvider>
        <Home />
      </AuthProvider>
    );
    return starts;
  }
  const INVITING = { stage: "inviting", id: "e1", code: "K7M4PQ", codeExpiresInMs: 600_000 };
  const startButton = () => screen.getByRole<HTMLButtonElement>("button", { name: /start/i });

  it("starts an evening in one tap, without signing in", async () => {
    let answer = (_response: Response) => {};
    const starts = stubApi(() => new Promise((resolve) => (answer = resolve)));
    fireEvent.click(startButton());
    expect(startButton().disabled).toBe(true);
    fireEvent.click(startButton());
    expect(push).not.toHaveBeenCalled();
    answer(Response.json(INVITING));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/evening"));
    expect(starts).toHaveLength(1);
  });

  it.each([
    [() => Response.json({ refusal: "busy" }, { status: 503 }), /full for the moment.*later.*sign in/i],
    [() => Response.json({ refusal: "slow_down" }, { status: 429 }), /Wait a minute/],
    [() => Promise.reject(new TypeError("offline")), /Check your connection/],
  ])("says why it could not start, and retries with the same key", async (refuse, text) => {
    const responses = [refuse, () => Response.json(INVITING)];
    const starts = stubApi(() => responses.shift()!());
    fireEvent.click(startButton());
    expect((await screen.findByRole("alert")).textContent).toMatch(text);
    fireEvent.click(startButton());
    await waitFor(() => expect(push).toHaveBeenCalledWith("/evening"));
    expect(starts[1]).toBe(starts[0]);
  });

  it("has one amber button, which is the one that needs no account", async () => {
    await renderSignedOut("");
    const filled = screen.getAllByRole("button").filter((button) => /(^|\s)bg-amber\b/.test(button.className));
    expect(filled.map((button) => button.textContent)).toEqual(["Start on two phones"]);
    expect(screen.getByRole("link", { name: "Have a code?" }).getAttribute("href")).toBe("/join");
  });

  it("offers the way back only to a browser that has an evening, without asking the server", async () => {
    await renderSignedOut("");
    expect(screen.queryByRole("link", { name: "Back to your evening" })).toBeNull();
    cleanup();
    localStorage.setItem("mn-evening", String(Date.now() + 60_000));
    await renderSignedOut("");
    expect(screen.getByRole("link", { name: "Back to your evening" }).getAttribute("href")).toBe("/evening");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("explains a sign-in that failed", async () => {
    await renderSignedOut("error=code_exchange");
    expect(screen.getByRole("alert").textContent).toMatch(/sign-in didn't go through/i);
  });

  it.each(["error=You+have+been+hacked", "error=constructor", "error="])(
    "says nothing for a code the app never issues: %s",
    async (query) => {
      await renderSignedOut(query);
      expect(screen.queryByRole("alert")).toBeNull();
      expect(document.body.textContent).not.toContain("hacked");
    }
  );
});
