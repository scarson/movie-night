// @vitest-environment jsdom
// ABOUTME: Tests for /evening — the view handed over by /join, a cold load, leaving, and keeping
// ABOUTME: the film after Google sign-in. fetch is stubbed at the network boundary.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "@/components/auth-provider";
import { RESULT } from "@/test/fake-evening";

const router = { replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() };
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(search),
}));

import EveningPage from "@/app/evening/page";
import { browserEveningClient } from "@/lib/evening-client";

const ANSWERING = { stage: "answering", id: "e1", youAnswered: false, theyAnswered: false };
const REVEALED = { stage: "revealed", id: "e1", revealInMs: 0, result: RESULT, kept: false };

let signedIn = false;
let replies: Record<string, () => Response>;
let calls: string[] = [];

beforeEach(() => {
  signedIn = false;
  calls = [];
  replies = {};
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === "/api/auth/me") {
        return signedIn
          ? Response.json({ userId: "u1", email: "a@example.com", name: "Alice", avatarUrl: null })
          : Response.json({ error: "Unauthorized" }, { status: 401 });
      }
      const call = `${init?.method} ${String(input)}`;
      calls.push(call);
      if (!replies[call]) throw new Error(`unexpected request: ${call}`);
      return replies[call]();
    })
  );
});

afterEach(async () => {
  cleanup();
  // Forgets the view the shared client would hand to the next page.
  replies["DELETE /api/evening"] = () => Response.json({ stage: "none" });
  await browserEveningClient.leave();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Object.values(router).forEach((stub) => stub.mockClear());
  localStorage.clear();
  sessionStorage.clear();
  search = "";
  window.history.replaceState(null, "", "/");
});

async function open() {
  render(
    <AuthProvider>
      <EveningPage />
    </AuthProvider>
  );
  await act(async () => {});
}

describe("/evening", () => {
  it("shows the first question at once after a join, before any further request", async () => {
    replies["POST /api/evening/join"] = () => Response.json(ANSWERING);
    await browserEveningClient.join("K7M4PQ");
    render(
      <AuthProvider>
        <EveningPage />
      </AuthProvider>
    );
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("What are you in the mood for?");
    await act(async () => {});
    expect(calls).toEqual(["POST /api/evening/join"]);
  });

  it("asks where the phone stands on a cold load", async () => {
    replies["GET /api/evening"] = () => Response.json(ANSWERING);
    await open();
    expect(await screen.findByText("1 of 4")).toBeDefined();
    expect(calls).toEqual(["GET /api/evening"]);
  });

  it("goes home when the person leaves", async () => {
    replies["GET /api/evening"] = () =>
      Response.json({ stage: "inviting", id: "e1", code: "K7M4PQ", codeExpiresInMs: 600_000 });
    replies["DELETE /api/evening"] = () => Response.json({ stage: "none" });
    await open();
    fireEvent.click(await screen.findByRole("button", { name: "Never mind" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/"));
  });

  it("keeps the film once after sign-in, then drops the request from the address", async () => {
    signedIn = true;
    search = "keep=1&justSignedIn=true";
    window.history.replaceState(null, "", `/evening?${search}`);
    replies["GET /api/evening"] = () => Response.json(REVEALED);
    replies["POST /api/evening/keep"] = () => Response.json({ ...REVEALED, kept: true });
    await open();
    expect(await screen.findByText(/This evening has been kept/)).toBeDefined();
    expect(screen.getByRole("link", { name: "See your kept evenings" }).getAttribute("href")).toBe("/evenings");
    await waitFor(() => expect(window.location.search).toBe(""));
    expect(calls).toEqual(["GET /api/evening", "POST /api/evening/keep"]);
  });

  it("does not keep anything when the person came back without signing in", async () => {
    search = "keep=1";
    replies["GET /api/evening"] = () => Response.json(REVEALED);
    await open();
    expect(await screen.findByRole("button", { name: "Keep it with Google sign-in" })).toBeDefined();
    expect(calls).toEqual(["GET /api/evening"]);
  });
});
