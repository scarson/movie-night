// @vitest-environment jsdom
// ABOUTME: WCAG 2.4.2 guard — every route names its own surface instead of inheriting
// ABOUTME: the generic root title, and the segment layouts that carry the name stay passthrough.
import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { Metadata } from "next";
import { TITLE_TEMPLATE } from "@/app/title-template";

vi.mock("next/font/google", () => ({
  Fraunces: () => ({ variable: "--font-fraunces", className: "font-fraunces" }),
}));
vi.mock("next/font/local", () => ({
  default: () => ({ variable: "--font-satoshi", className: "font-satoshi" }),
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "movienight.scarson.io" }),
}));

interface SegmentLayout {
  metadata: Metadata;
  default: React.ComponentType<{ children: React.ReactNode }>;
}

/** Route segment → the title it must contribute, naming the surface a user is on. */
const SEGMENT_TITLES: [string, string, () => Promise<SegmentLayout>][] = [
  ["tonight", "Tonight", () => import("@/app/tonight/layout")],
  ["quick", "Quick match", () => import("@/app/quick/layout")],
  ["ritual", "The full ritual", () => import("@/app/ritual/layout")],
  ["groups", "Groups", () => import("@/app/groups/layout")],
  ["groups/join/[code]", "Join a group", () => import("@/app/groups/join/[code]/layout")],
  ["evening", "Your evening", () => import("@/app/evening/layout")],
  ["join", "Join an evening", () => import("@/app/join/layout")],
  ["evenings", "Kept evenings", () => import("@/app/evenings/layout")],
  ["profile", "Profile", () => import("@/app/profile/layout")],
  ["results/[sessionId]", "Tonight's picks", () => import("@/app/results/[sessionId]/layout")],
];

/**
 * Segments that have route segments beneath them. A title template applies only
 * to a segment's children, and a plain-string title carries none — so a segment
 * that sets a bare string leaves its *grandchildren* with no template at all.
 * Verified in-browser: /groups/join/[code] rendered "Join a group" with no suffix.
 */
const SEGMENTS_WITH_CHILDREN = SEGMENT_TITLES.filter(([segment]) => segment === "groups");

describe("2.4.2 Page Titled", () => {
  it("the root layout supplies a template so segments need only name themselves", async () => {
    const { metadata } = (await import("@/app/layout")) as { metadata: Metadata };
    expect(metadata.title).toEqual({
      default: "Movie Night",
      template: TITLE_TEMPLATE,
    });
  });

  it.each(SEGMENT_TITLES)("/%s is titled %s", async (_segment, title, loadLayout) => {
    const actual = (await loadLayout()).metadata.title;
    // Segments with children carry the template forward; the rest are bare strings.
    expect(typeof actual === "string" ? actual : (actual as { default: string }).default).toBe(
      title
    );
  });

  it.each(SEGMENTS_WITH_CHILDREN)(
    "/%s forwards the template so its children keep the suffix",
    async (_segment, _title, loadLayout) => {
      expect((await loadLayout()).metadata.title).toHaveProperty("template", TITLE_TEMPLATE);
    }
  );

  it.each(SEGMENT_TITLES)(
    "the /%s layout only adds a title — it renders children untouched",
    async (_segment, _title, loadLayout) => {
      const { default: Layout } = await loadLayout();
      expect(renderToStaticMarkup(<Layout>{<p>page body</p>}</Layout>)).toBe(
        "<p>page body</p>"
      );
    }
  );

  it("titles are all distinct", () => {
    const titles = SEGMENT_TITLES.map(([, t]) => t).concat("Privacy", "Your turn", "Movie Night");
    expect(new Set(titles).size).toBe(titles.length);
  });

  it.each([
    ["evening", () => import("@/app/evening/layout")],
    ["join", () => import("@/app/join/layout")],
  ])("/%s, which belongs to two phones, stays out of search results", async (_segment, loadLayout) => {
    expect((await loadLayout()).metadata.robots).toEqual({ index: false });
  });

  it("a card with no film on it is titled for the person who opened it", async () => {
    const { generateMetadata } = await import("@/app/card/page");
    expect((await generateMetadata({ searchParams: Promise.resolve({}) })).title).toBe("Your turn");
  });

  it("privacy names only its surface, letting the template add the suffix", async () => {
    const { metadata } = (await import("@/app/privacy/page")) as { metadata: Metadata };
    expect(metadata.title).toBe("Privacy");
  });
});
