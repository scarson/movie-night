// ABOUTME: Works out the origin a card page was asked for, because a link preview needs its image
// ABOUTME: as a full address. A Host header that is not a plain host name is never used.

/** Where the app is published. Used when a request does not name a usable host. */
export const PUBLISHED_ORIGIN = "https://movienight.scarson.io";

const HOST_SHAPE = /^[a-z0-9.-]+(:[0-9]{1,5})?$/i;

export function requestOrigin(headers: Headers): URL {
  const host = headers.get("host") ?? "";
  const forwardedProtocol = headers.get("x-forwarded-proto")?.split(",")[0].trim();
  const candidate = `${forwardedProtocol === "http" ? "http" : "https"}://${host}`;
  return new URL(HOST_SHAPE.test(host) && URL.canParse(candidate) ? candidate : PUBLISHED_ORIGIN);
}
