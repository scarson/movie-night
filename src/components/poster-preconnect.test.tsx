// ABOUTME: Tests for PosterPreconnect — the TMDB hint appears on poster routes and nowhere else,
// ABOUTME: so nobody on a guest's path through the app contacts TMDB.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

let pathname: string | null = null;
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));

import { PosterPreconnect } from "@/components/poster-preconnect";

const markupAt = (path: string | null) => {
  pathname = path;
  return renderToStaticMarkup(<PosterPreconnect />);
};

beforeEach(() => {
  pathname = null;
});

describe("PosterPreconnect", () => {
  it.each(["/profile", "/ritual", "/quick", "/results", "/results/abc123"])(
    "connects early on %s, which shows posters",
    (path) => {
      const markup = markupAt(path);
      expect(markup).toContain('rel="preconnect"');
      expect(markup).toContain('href="https://image.tmdb.org"');
      // image.tmdb.org serves no Access-Control-Allow-Origin and Poster renders a
      // bare <img src>, so the posters are no-CORS requests. Browsers pool CORS
      // and no-CORS connections separately, so a crossorigin preconnect here would
      // warm a socket the LCP poster can never reuse.
      expect(markup).not.toContain("crossorigin");
    }
  );

  it.each(["/", "/evening", "/join", "/card", "/privacy", "/evenings", "/tonight", "/groups", "/quicker", null])(
    "says nothing to TMDB on %s",
    (path) => {
      expect(markupAt(path)).toBe("");
    }
  );
});
