// ABOUTME: Opens the connection to TMDB's image host early, on the routes that show posters.
// ABOUTME: Everywhere else — the landing page, a guest's whole evening — TMDB is never contacted.
"use client";

import { usePathname } from "next/navigation";

const POSTER_ROUTES = ["/profile", "/ritual", "/quick", "/results"];

export function PosterPreconnect() {
  const pathname = usePathname() ?? "";
  if (!POSTER_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`))) return null;
  // Every TMDB image in the app comes from this origin, so the DNS + TCP + TLS
  // handshake is otherwise paid on whichever image is requested first — most
  // often the w92 thumbnails in TitleSearch on /profile. React hoists this into
  // <head>; the root layout deliberately declares no <head> of its own, because
  // the Metadata API owns that element.
  //
  // This hint carries no crossOrigin, and must not. image.tmdb.org serves no
  // Access-Control-Allow-Origin, and Poster renders a bare <img src>, so poster
  // requests are no-CORS. Browsers keep CORS and no-CORS connections in separate
  // pools: a crossOrigin preconnect would warm a socket the posters can never
  // reuse, leaving the handshake on the critical path — the opposite of what this
  // hint is for.
  //
  // The origin is written out rather than imported from poster.tsx: every page
  // loads this component, and should not pull in a component module for a <link>.
  return <link rel="preconnect" href="https://image.tmdb.org" />;
}
