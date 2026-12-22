// @vitest-environment jsdom
// ABOUTME: Tests for the landing page — signed-out CTA and signed-in redirect to /tonight.
// ABOUTME: Auth comes through AuthProvider with fetch stubbed; the router is a boundary stub.
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { AuthProvider } from "@/components/auth-provider";

const replace = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push: vi.fn(), prefetch: vi.fn() }),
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
