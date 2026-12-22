// ABOUTME: Builds the replies scripts/local-provider.mts serves — a schema-valid MatchingResponse
// ABOUTME: drawn from the request's own prompt, or one of the failures the app has a screen for.
import type { MatchingResponse } from "../src/types/matching";

export type ProviderMode = "ok" | "garbled" | "thin" | "overloaded" | "rate_limited" | "auth";

export interface ProviderReply {
  status: number;
  payload: unknown;
}

const ERROR_STATUS: Partial<Record<ProviderMode, { status: number; type: string }>> = {
  overloaded: { status: 529, type: "overloaded_error" },
  rate_limited: { status: 429, type: "rate_limit_error" },
  auth: { status: 401, type: "authentication_error" },
};

const PICKS = 6;

function userPrompt(body: unknown): string {
  const messages = (body as { messages?: { content?: unknown }[] }).messages;
  const content = messages?.[0]?.content;
  if (typeof content !== "string") throw new Error("Expected a Messages request with string content");
  return content;
}

export function responseFromPrompt(prompt: string, picks: number): MatchingResponse {
  const names = [...prompt.matchAll(/^Member: (.+)$/gm)].map((match) => match[1]);
  const candidateIds = [...prompt.matchAll(/^(\d+) \| /gm)].map((match) => Number(match[1]));
  return {
    tasteMap: {
      members: names.map((name) => ({
        // The real model is not told any ids either, so whatever comes back here
        // has to be treated as invented.
        userId: name.toLowerCase(),
        name,
        summary: `${name} likes a film that takes its time and trusts them to keep up.`,
        primaryVibes: ["Slow-Burn", "Cerebral"],
        genreAffinities: ["Drama", "Mystery"],
      })),
      overlap: {
        summary: "The disagreement is about tempo, not intelligence.",
        sharedVibes: ["Mind-Bending"],
        tensionPoints: names.length > 1 ? ["Pacing", "Ambiguous endings"] : [],
      },
    },
    recommendations: candidateIds.slice(0, picks).map((tmdbId, i) => ({
      tmdbId,
      matchScore: 94 - i * 5,
      explanation: "Patient for one of you, tense for the other, and short enough for a weeknight.",
    })),
    conversational: `**Start with the first one.** ${names.join(" and ")} should both make it to the end.`,
  };
}

export function cannedReply(body: unknown, mode: ProviderMode): ProviderReply {
  const failure = ERROR_STATUS[mode];
  if (failure) {
    return {
      status: failure.status,
      payload: { type: "error", error: { type: failure.type, message: `local provider: ${mode}` } },
    };
  }
  const text =
    mode === "garbled"
      ? "{ not json"
      : JSON.stringify(responseFromPrompt(userPrompt(body), mode === "thin" ? 1 : PICKS));
  return {
    status: 200,
    payload: {
      id: "msg_local",
      type: "message",
      role: "assistant",
      model: "local-provider",
      content: [{ type: "text", text }],
      stop_reason: "end_turn",
      stop_sequence: null,
      usage: { input_tokens: 0, output_tokens: 0 },
    },
  };
}
