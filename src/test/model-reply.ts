// ABOUTME: Builds an Anthropic reply the way a model has to — from the request it was sent, so a
// ABOUTME: fixture cannot hand the parser an identifier the prompt never contained.

import type { Message, MessageCreateParamsNonStreaming } from "@anthropic-ai/sdk/resources/messages";
import type { MatchingResponse } from "@/types/matching";

/** A reply computed from the request, as opposed to a fixed Message. */
export type ModelReply = (params: MessageCreateParamsNonStreaming) => Message;

/** Leading thinking block included deliberately: content[0] is never the text on this model. */
export function apiMessage(text: string, stopReason = "end_turn"): Message {
  return {
    content: [
      { type: "thinking", thinking: "", signature: "x" },
      { type: "text", text },
    ],
    stop_reason: stopReason,
    usage: { input_tokens: 100, output_tokens: 200 },
  } as unknown as Message;
}

/** The member ids a prompt states, in block order. */
export function promptMemberIds(params: MessageCreateParamsNonStreaming): string[] {
  const content = params.messages[0].content;
  if (typeof content !== "string") throw new Error("expected a string user message");
  return [...content.matchAll(/^- Id: (\S+)$/gm)].map((match) => match[1]);
}

/**
 * `response` with its taste-map members re-keyed to the ids the prompt states:
 * one entry per member block, taking its content from the entry in the same
 * position. The userIds written in `response` never reach the parser.
 */
export function modelReply(response: MatchingResponse): ModelReply {
  return (params) => {
    const written = response.tasteMap.members;
    const members = promptMemberIds(params).map((id, i) => ({
      ...(written[i] ?? written[0]),
      userId: id,
    }));
    return apiMessage(JSON.stringify({ ...response, tasteMap: { ...response.tasteMap, members } }));
  };
}
