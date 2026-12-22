// ABOUTME: A local stand-in for the Anthropic Messages API. Point ANTHROPIC_BASE_URL at it to drive a
// ABOUTME: whole evening offline; it answers from the prompt's own candidates and says nothing about quality.
import { createServer } from "node:http";
import { cannedReply, type ProviderMode } from "./local-provider-lib";

const port = Number(process.env.PORT ?? 9911);

/** Mutable while running: POST /__mode {"mode":"garbled","delayMs":9000}. */
let mode: ProviderMode = "ok";
let delayMs = 6000;

const server = createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on("data", (chunk: Buffer) => chunks.push(chunk));
  req.on("end", () => {
    const body: unknown = JSON.parse(Buffer.concat(chunks).toString("utf-8") || "{}");
    if (req.url === "/__mode") {
      const next = body as { mode?: ProviderMode; delayMs?: number };
      mode = next.mode ?? mode;
      delayMs = next.delayMs ?? delayMs;
      res.end(JSON.stringify({ mode, delayMs }));
      return;
    }
    const { status, payload } = cannedReply(body, mode);
    setTimeout(() => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(payload));
    }, delayMs);
  });
});

server.listen(port, "127.0.0.1", () => {
  console.log(`Local provider on http://127.0.0.1:${port} — mode ${mode}, delay ${delayMs}ms`);
});
