// ABOUTME: Tests for the local provider's replies: each must land in the app's real parser and
// ABOUTME: error taxonomy the way the mode's name claims, or the harness shows the wrong screen.
import { describe, expect, it } from "vitest";
import Anthropic from "@anthropic-ai/sdk";
import { callClaude, buildMatchingPrompt, parseMatchingResponse, type PromptMember } from "../src/lib/matching";
import { fixtureCatalog } from "./local-fixture-lib";
import { cannedReply, type ProviderMode } from "./local-provider-lib";

const member = (name: string): PromptMember => ({
  userId: `u-${name}`,
  name,
  comfortTitles: [],
  watchlist: [],
  vibes: ["Cozy"],
  dealbreakers: [],
  streamingServices: [],
  roughDay: false,
});

const candidates = fixtureCatalog().slice(0, 10);
const candidateIds = new Set(candidates.map((c) => c.tmdbId));
const prompt = buildMatchingPrompt({
  members: [member("Ana"), member("Ben")],
  moodVibes: [],
  moodText: "",
  discoverNew: false,
  keptTitles: [],
  removedTitles: [],
  previousRoundTitles: [],
  earlierRoundTitles: [],
  steeringFeedback: "",
  candidates,
  solo: false,
});

/** Runs the app's real provider call against the reply, through the real SDK. */
function callThrough(mode: ProviderMode) {
  return callClaude({ ANTHROPIC_API_KEY: "local" }, prompt, (apiKey) =>
    new Anthropic({
      apiKey,
      maxRetries: 0,
      fetch: async (_url, init) => {
        const { status, payload } = cannedReply(JSON.parse(String(init?.body)), mode);
        return new Response(JSON.stringify(payload), {
          status,
          headers: { "content-type": "application/json" },
        });
      },
    })
  );
}

describe("cannedReply", () => {
  it("ok: survives the real parser, naming every member and only offered candidates", async () => {
    const { text } = await callThrough("ok");
    const { response, droppedIds } = parseMatchingResponse(text!, candidateIds);
    expect(droppedIds).toEqual([]);
    expect(response.recommendations).toHaveLength(6);
    expect(response.tasteMap.members.map((m) => m.name)).toEqual(["Ana", "Ben"]);
  });

  it.each([
    ["garbled", "malformed"],
    ["thin", "thin_results"],
  ] as const)("%s: the parser rejects it as %s", async (mode, kind) => {
    const { text } = await callThrough(mode);
    expect(() => parseMatchingResponse(text!, candidateIds)).toThrow(expect.objectContaining({ kind }));
  });

  it.each([
    ["overloaded", "overloaded"],
    ["rate_limited", "rate_limited"],
  ] as const)("%s: the call maps to %s", async (mode, kind) => {
    await expect(callThrough(mode)).rejects.toMatchObject({ kind });
  });
});
