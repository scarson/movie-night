// @vitest-environment jsdom
// ABOUTME: Tests for the page a shared card opens — the film for a good link, an invitation for any
// ABOUTME: other, one button to start, and link-preview tags a hostile request cannot alter.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { AuthProvider } from "@/components/auth-provider";
import { PUBLISHED_ORIGIN } from "@/app/card/origin";
import { gapSentence } from "@/lib/taste-gap";
import films from "@/config/guest-films.json";

const request = vi.hoisted(() => ({ headers: {} as Record<string, string> }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(request.headers) }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), prefetch: vi.fn() }),
}));

import CardPage, { generateMetadata } from "@/app/card/page";

type Params = Record<string, string | string[] | undefined>;
const FILM = films[0];
const GOOD: Params = { film: FILM.id, gap: "mood" };
const BAD: [string, Params][] = [
  ["no parameters", {}],
  ["a film that is not on the list", { film: "Q999999999999", gap: "mood" }],
  ["markup for a film", { film: "<script>alert(1)</script>", gap: "mood" }],
  ["a gap the app does not have", { film: FILM.id, gap: "veto" }],
  ["a repeated film", { film: [FILM.id, FILM.id], gap: "mood" }],
];

const metadataFor = (params: Params) => generateMetadata({ searchParams: Promise.resolve(params) });

async function open(params: Params) {
  const page = await CardPage({ searchParams: Promise.resolve(params) });
  const view = render(<AuthProvider>{page}</AuthProvider>);
  await act(async () => {});
  return view;
}

beforeEach(() => {
  request.headers = { host: "movienight.example" };
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ error: "Unauthorized" }, { status: 401 }))
  );
});

afterEach(() => vi.unstubAllGlobals());

describe("the card page", () => {
  it("shows the film, the one line, and one way to start", async () => {
    await open(GOOD);
    expect(screen.getByText(FILM.title)).toBeTruthy();
    expect(screen.getByText(gapSentence("mood"))).toBeTruthy();
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Start on two phones" })).toBeTruthy();
  });

  it.each(BAD)("is an invitation, with no word of an error, for %s", async (_what, params) => {
    const { container } = await open(params);
    expect(screen.getByRole("button", { name: "Start on two phones" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(container.textContent).not.toMatch(/sorry|error|not found|invalid|wrong|expired/i);
    expect(container.textContent).not.toContain("We're watching");
  });

  it("has one heading and a main landmark the skip link can reach", async () => {
    await open(GOOD);
    expect(screen.getAllByRole("heading")).toHaveLength(1);
    const main = screen.getByRole("main");
    expect(main.id).toBe("main");
    expect(main.tabIndex).toBe(-1);
  });

  it("does not ask for a sign-in", async () => {
    await open(GOOD);
    expect(document.body.textContent).not.toMatch(/sign in/i);
  });
});

describe("the card's link preview", () => {
  it("names the film in the title and in both sets of preview tags", async () => {
    const metadata = await metadataFor(GOOD);
    const title = `We're watching ${FILM.title} tonight. Your turn.`;
    expect(metadata.title).toBe(title);
    expect(metadata.openGraph?.title).toBe(title);
    expect(metadata.twitter?.title).toBe(title);
    expect(metadata.twitter).toMatchObject({ card: "summary_large_image" });
    expect(metadata.description).toContain(gapSentence("mood"));
  });

  it.each(BAD)("names no film for %s", async (_what, params) => {
    const metadata = await metadataFor(params);
    expect(metadata.title).toBe("Your turn");
    expect(JSON.stringify(metadata)).not.toMatch(/<script|watching/);
  });

  it("stays out of search engines", async () => {
    expect((await metadataFor(GOOD)).robots).toEqual({ index: false, follow: false });
    expect((await metadataFor({})).robots).toEqual({ index: false, follow: false });
  });

  it("points at a picture that exists, at the size it says", async () => {
    const [image] = (await metadataFor(GOOD)).openGraph!.images as { url: string; width: number; height: number }[];
    const file = path.resolve(__dirname, "../../../public", image.url.slice(1));
    expect(existsSync(file)).toBe(true);
    // A PNG's width and height are the two big-endian numbers at byte 16.
    const png = readFileSync(file);
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([image.width, image.height]);
  });

  it("addresses the picture from the site the request came to", async () => {
    expect(String((await metadataFor(GOOD)).metadataBase)).toBe("https://movienight.example/");
  });

  it("uses the published address when the Host header is not a host", async () => {
    request.headers = { host: '"><script>alert(1)</script>' };
    const metadata = await metadataFor(GOOD);
    expect(String(metadata.metadataBase)).toBe(`${PUBLISHED_ORIGIN}/`);
    expect(JSON.stringify(metadata)).not.toContain("<script");
  });
});
