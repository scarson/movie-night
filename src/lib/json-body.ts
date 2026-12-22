// ABOUTME: Reads a request's JSON object with a size limit enforced while streaming, so an
// ABOUTME: oversized body is refused before it is held in memory. Shared by every JSON route.

/** Several times the largest body any route accepts; field limits do the fine-grained work. */
export const MAX_JSON_BODY_BYTES = 64 * 1024;

export type JsonObjectRead =
  | { body: Record<string, unknown>; refusal: null }
  | { body: null; refusal: { error: string; status: 400 | 413 } };

const INVALID: JsonObjectRead = { body: null, refusal: { error: "Invalid JSON body", status: 400 } };
const TOO_LARGE: JsonObjectRead = {
  body: null,
  refusal: { error: "Request body is too large", status: 413 },
};

/**
 * Parses the body as a JSON object. Exactly one of `body` and `refusal` is
 * non-null; a refusal is ready to send as `{ error }` with its `status`.
 *
 * Counts what arrives rather than trusting Content-Length, which a client can
 * omit or misstate.
 */
export async function readJsonObject(request: Request): Promise<JsonObjectRead> {
  if (request.body === null) return INVALID;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let received = 0;
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > MAX_JSON_BODY_BYTES) {
        await reader.cancel();
        return TOO_LARGE;
      }
      text += decoder.decode(value, { stream: true });
    }
    const parsed: unknown = JSON.parse(text + decoder.decode());
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return INVALID;
    return { body: parsed as Record<string, unknown>, refusal: null };
  } catch {
    return INVALID;
  }
}
