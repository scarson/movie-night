// ABOUTME: Tests for the matching error taxonomy — the heading and the ways out each kind gets,
// ABOUTME: and the framing for a kind this screen does not know.

import { describe, it, expect } from "vitest";
import { DEFAULT_FRAMING, ERROR_FRAMING, framingFor, type ErrorFraming } from "./match-errors";

const FRAMINGS: Record<string, ErrorFraming> = {
  timeout: { heading: "Our movie brain is having a lie-down", retry: true },
  overloaded: { heading: "Our movie brain is having a lie-down", retry: true },
  provider_auth: { heading: "Our movie brain is having a lie-down", retry: true },
  rate_limited: { heading: "Everyone picked tonight", retry: true },
  monthly_cap: { heading: "We're out of matches for now", retry: false },
  malformed: { heading: "That came back garbled", retry: true },
  thin_results: {
    heading: "That was a tough brief — loosen a dealbreaker?",
    retry: false,
    loosen: true,
  },
  round_limit: { heading: "That's the evening's last round", retry: false },
  daily_limit: { heading: "That's today's last round", retry: false },
  member_deleted: { heading: "Your group just changed", retry: true },
  left_group: { heading: "You've left this group", retry: false },
};

describe("framingFor", () => {
  it.each(Object.entries(FRAMINGS))("frames %s", (kind, framing) => {
    expect(framingFor(kind)).toEqual(framing);
  });

  it("has no kind this file leaves out", () => {
    expect([...ERROR_FRAMING.keys()].sort()).toEqual(Object.keys(FRAMINGS).sort());
  });

  // "constructor" is a key every plain object inherits, and kind comes off the wire.
  it.each([null, "", "unlisted_kind", "constructor"])("falls back to a retryable default for %j", (kind) => {
    expect(framingFor(kind)).toBe(DEFAULT_FRAMING);
    expect(DEFAULT_FRAMING).toEqual({ heading: "That didn't work", retry: true });
  });
});
