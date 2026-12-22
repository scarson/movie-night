// ABOUTME: Tests for the shared JSON body reader — what it accepts, what it refuses, and
// ABOUTME: that it stops reading an oversized body instead of buffering it first.
import { describe, it, expect } from "vitest";
import { readJsonObject, MAX_JSON_BODY_BYTES } from "./json-body";

function post(body: BodyInit | null, headers: Record<string, string> = {}): Request {
  return new Request("https://example.com/api/x", {
    method: "POST",
    headers,
    body,
    // Node requires this for a streamed request body.
    duplex: "half",
  } as RequestInit);
}

/** `{"a":"xxx…"}` of exactly `bytes` bytes. */
function objectOfSize(bytes: number): string {
  const shell = '{"a":""}'.length;
  return `{"a":"${"x".repeat(bytes - shell)}"}`;
}

const TOO_LARGE = { body: null, refusal: { error: "Request body is too large", status: 413 } };
const INVALID = { body: null, refusal: { error: "Invalid JSON body", status: 400 } };

describe("readJsonObject", () => {
  it("returns the parsed object", async () => {
    expect(await readJsonObject(post('{"name":"Sunday Nights"}'))).toEqual({
      body: { name: "Sunday Nights" },
      refusal: null,
    });
  });

  it("reassembles a character split across chunks", async () => {
    const bytes = new TextEncoder().encode('{"name":"映画"}');
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
        controller.close();
      },
    });
    expect((await readJsonObject(post(stream))).body).toEqual({ name: "映画" });
  });

  it.each([
    ["malformed JSON", "{nope"],
    ["an empty body", ""],
    ["no body", null],
    ["null", "null"],
    ["an array", "[]"],
    ["a string", '"hi"'],
  ])("refuses %s with a 400", async (_label, body) => {
    expect(await readJsonObject(post(body))).toEqual(INVALID);
  });

  it("refuses a body whose stream breaks part-way with a 400", async () => {
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.error(new Error("client went away"));
      },
    });
    expect(await readJsonObject(post(stream))).toEqual(INVALID);
  });

  it("accepts a body of exactly the limit and refuses one byte more", async () => {
    expect((await readJsonObject(post(objectOfSize(MAX_JSON_BODY_BYTES)))).refusal).toBeNull();
    expect(await readJsonObject(post(objectOfSize(MAX_JSON_BODY_BYTES + 1)))).toEqual(TOO_LARGE);
  });

  it("counts bytes, not characters", async () => {
    const body = JSON.stringify({ a: "映".repeat(MAX_JSON_BODY_BYTES / 3) });
    expect(body.length).toBeLessThan(MAX_JSON_BODY_BYTES);
    expect(await readJsonObject(post(body))).toEqual(TOO_LARGE);
  });

  it("stops reading once over the limit, whatever Content-Length claims", async () => {
    const chunk = new Uint8Array(16 * 1024).fill(120);
    let sent = 0;
    let cancelled = false;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += 1;
        if (sent > 50) throw new Error("the reader never stopped");
        controller.enqueue(chunk);
      },
      cancel() {
        cancelled = true;
      },
    });

    expect(await readJsonObject(post(endless, { "content-length": "2" }))).toEqual(TOO_LARGE);
    expect(sent).toBeLessThanOrEqual(7);
    expect(cancelled).toBe(true);
  });
});
