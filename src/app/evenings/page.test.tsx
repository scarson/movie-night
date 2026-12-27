// @vitest-environment jsdom
// ABOUTME: Tests for the kept-evenings page — what each evening shows, and the loading, empty,
// ABOUTME: failed and signed-out states.
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AuthProvider } from "@/components/auth-provider";
import { gapSentence } from "@/lib/taste-gap";
import type { KeptEvening } from "@/types/evening";

const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/evenings",
}));

import KeptEvenings from "@/app/evenings/page";

const USER = { userId: "u1", email: "alice@example.com", name: "Alice Chen", avatarUrl: null };

function evening(id: string, at: string, title: string): KeptEvening {
  return {
    id,
    at,
    result: {
      film: { id: "Q1", title, year: 1999, minutes: 101, genres: [], directors: [], reason: `Why ${title}.` },
      alternatives: [],
      gap: "mood",
    },
  };
}
// Midday UTC is the same date in nearly every time zone, so the test runs anywhere.
const NEWER = evening("e2", "2026-12-27T12:00:00.000Z", "The Newer Film");
const OLDER = evening("e1", "2026-11-02T12:00:00.000Z", "The Older Film");

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

/** Answers the identity check with `me`, and each call for the evenings with the next of `lists`. */
function stubApi({ me = () => json(USER), lists = [] }: { me?: () => Response; lists?: (() => Response | Promise<Response>)[] }) {
  const pending = [...lists];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === "/api/auth/me") return me();
      if (String(input) === "/api/evenings" && pending.length > 0) return pending.shift()!();
      throw new Error(`unexpected fetch: ${input}`);
    })
  );
}

const renderPage = () =>
  render(
    <AuthProvider>
      <KeptEvenings />
    </AuthProvider>
  );

afterEach(() => {
  vi.unstubAllGlobals();
  replace.mockClear();
});

describe("Kept evenings", () => {
  it("shows each evening's date, film, length, reason and taste line, in the order given", async () => {
    stubApi({ lists: [() => json({ evenings: [NEWER, OLDER] })] });
    renderPage();
    const items = await screen.findAllByRole("listitem");

    expect(items.map((item) => within(item).getByRole("heading", { level: 3 }).textContent)).toEqual([
      "The Newer Film",
      "The Older Film",
    ]);
    const text = items[0].textContent;
    for (const shown of ["December 27, 2026", "1999", "101 minutes", "Why The Newer Film.", gapSentence("mood")]) {
      expect(text).toContain(shown);
    }
    expect(items[0].querySelector("time")!.dateTime).toBe(NEWER.at);
  });

  it("says when nothing has been kept", async () => {
    stubApi({ lists: [() => json({ evenings: [] })] });
    renderPage();
    expect(await screen.findByText(/no evenings kept yet/i)).toBeDefined();
  });

  it("offers a two-phone evening whether or not any were kept", async () => {
    for (const evenings of [[], [NEWER]]) {
      stubApi({ lists: [() => json({ evenings })] });
      const { unmount } = renderPage();
      const section = (await screen.findByRole("heading", { name: /choose tonight's film together/i })).closest("section")!;
      expect(within(section).getAllByRole("button").length).toBeGreaterThan(0);
      unmount();
    }
  });

  it("says it is loading until the evenings arrive", async () => {
    stubApi({ lists: [() => new Promise<Response>(() => {})] });
    renderPage();
    expect(await screen.findByText(/loading your evenings/i)).toBeDefined();
    expect(screen.queryByText(/no evenings kept yet/i)).toBeNull();
  });

  it.each([
    ["the server fails", () => json({ error: "Failed to load evenings" }, 500)],
    ["the network drops", () => Promise.reject(new TypeError("Failed to fetch"))],
  ])("does not call a list empty when %s, and recovers on a retry", async (_when, failure) => {
    stubApi({ lists: [failure, failure, () => json({ evenings: [NEWER] })] });
    renderPage();
    expect((await screen.findByRole("alert")).textContent).toMatch(/couldn't load your evenings/i);
    expect(screen.queryByText(/no evenings kept yet/i)).toBeNull();

    const retry = screen.getByRole("button", { name: "Try again" });
    retry.focus();
    fireEvent.click(retry);
    await screen.findByRole("button", { name: "Trying…" });
    await screen.findByRole("button", { name: "Try again" });
    expect(document.activeElement).toBe(retry);

    fireEvent.click(retry);
    expect(await screen.findByText("The Newer Film")).toBeDefined();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
  });

  it("sends someone who is signed out to the landing page", async () => {
    stubApi({ me: () => json({ error: "Unauthorized" }, 401) });
    renderPage();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
  });

  it("offers a retry, not a redirect, when the identity check itself failed", async () => {
    stubApi({ me: () => json({ error: "down" }, 500) });
    renderPage();
    expect(await screen.findByRole("heading", { name: /couldn't load your account/i })).toBeDefined();
    expect(replace).not.toHaveBeenCalled();
  });
});
