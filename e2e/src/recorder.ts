// ABOUTME: Records everything one phone receives and sends: bodies, headers, frames, console, addresses, storage.
// ABOUTME: Each reply is held until its body has been read, so a page that moves on at once cannot lose it.
import type { BrowserContext, CDPSession, Page, Request, Response } from "playwright";
import type { Received, Sent } from "./types.ts";

/** Headers that change on every reply and are set below the app. */
const TRANSPORT_HEADERS = new Set(["date", "connection", "keep-alive", "transfer-encoding", "content-encoding", "cf-ray", "server"]);

export class Recorder {
  readonly received: Received[] = [];
  readonly sent: Sent[] = [];
  readonly foreignRequests: string[] = [];
  private readonly pending = new Set<Promise<void>>();
  /** Replies the browser reported, less those read here, by address. */
  private readonly unaccounted = new Map<string, number>();
  private readonly origin: string;

  constructor(base: string) {
    this.origin = new URL(base).origin;
  }

  watchContext(context: BrowserContext): void {
    context.on("request", (request) => this.onRequest(request));
    context.on("response", (response) => this.expectBody(response));
    context.on("console", (message) => this.add("console", message.page()?.url() ?? "", message.text()));
    context.on("weberror", (error) => this.add("console", "page error", String(error.error())));
  }

  /** Streams never finish, so their messages are read from the browser's own network events. */
  async watchPage(page: Page, cdp: CDPSession): Promise<void> {
    page.on("framenavigated", (frame) => this.add("url", "address bar", frame.url()));
    page.on("websocket", (socket) => {
      socket.on("framereceived", (frame) => this.add("websocket", socket.url(), frame.payload.toString()));
    });
    cdp.on("Fetch.requestPaused", (event) => this.track(this.onReply(cdp, event)));
    await cdp.send("Fetch.enable", { patterns: [{ requestStage: "Response" }] });
    await cdp.send("Network.enable");
    cdp.on("Network.eventSourceMessageReceived", (event) => this.add("event-stream", "event stream", event.data));
  }

  /** Replies nobody could check. Anything but zero means the leak checks have a gap. */
  get unreadBodies(): number {
    return [...this.unaccounted.values()].reduce((sum, n) => sum + Math.max(0, n), 0);
  }

  add(kind: Received["kind"], source: string, text: string, shared = false, at = Date.now()): void {
    this.received.push({ at, kind, source, text, shared });
  }

  /** Cookies, page storage and the words on screen, as they stand now. */
  async addPageState(page: Page, context: BrowserContext): Promise<void> {
    const cookies = await context.cookies();
    if (cookies.length > 0) this.add("storage", "cookies", cookies.map((c) => `${c.name}=${c.value}`).join("; "));
    const state = await page.evaluate(() => ({
      storage: JSON.stringify([{ ...localStorage }, { ...sessionStorage }]),
      title: document.title,
      html: document.documentElement.outerHTML,
      history: JSON.stringify(history.state),
    }));
    this.add("storage", "page storage", state.storage);
    this.add("storage", "history state", state.history);
    this.add("screen", page.url(), `${state.title}\n${state.html}`);
  }

  /** Waits for bodies still being read, so nothing is judged half recorded. */
  async settle(): Promise<void> {
    await Promise.race([Promise.allSettled([...this.pending]), new Promise((r) => setTimeout(r, 5_000))]);
  }

  private track(work: Promise<void>): void {
    this.pending.add(work);
    void work.finally(() => this.pending.delete(work));
  }

  private onRequest(request: Request): void {
    const url = request.url();
    if (/^https?:/.test(url) && new URL(url).origin !== this.origin) this.foreignRequests.push(url);
    this.sent.push({ at: Date.now(), method: request.method(), url, headers: request.headers(), body: request.postData() });
  }

  private expectBody(response: Response): void {
    // Bundle files may come from the browser's own cache, which is not a reply.
    if (!hasBody(response.status()) || isBundleFile(response.url(), response.headers()) || !/^https?:/.test(response.url())) return;
    this.tally(response.url(), 1);
  }

  private tally(url: string, change: number): void {
    this.unaccounted.set(url, (this.unaccounted.get(url) ?? 0) + change);
  }

  private async onReply(cdp: CDPSession, event: PausedReply): Promise<void> {
    const at = Date.now();
    const { url } = event.request;
    const status = event.responseStatusCode;
    try {
      if (status === undefined) return;
      const headers: Record<string, string> = {};
      for (const { name, value } of event.responseHeaders ?? []) {
        const key = name.toLowerCase();
        headers[key] = key in headers ? `${headers[key]}\n${value}` : value;
      }
      const shared = isBundleFile(url, headers);
      const kept = Object.entries(headers).filter(([name]) => !TRANSPORT_HEADERS.has(name));
      this.add("headers", url, `${status}\n${kept.map(([k, v]) => `${k}: ${v}`).join("\n")}`, shared, at);
      this.add("url", "response address", url, shared, at);
      if (!hasBody(status)) return;
      if (!shared) this.tally(url, -1);
      // A stream has no end to wait for; its messages arrive through the network events.
      if (headers["content-type"]?.startsWith("text/event-stream")) return;
      const { body, base64Encoded } = await cdp.send("Fetch.getResponseBody", { requestId: event.requestId });
      const bytes = base64Encoded ? Buffer.from(body, "base64") : Buffer.from(body);
      this.add("body", url, isText(headers) ? bytes.toString("utf8") : `[${bytes.length} bytes]`, shared, at);
    } catch {
      // The connection broke while the body was arriving, or the phone was closed: the page did not get it either.
      this.add("body", url, "[cut short]", false, at);
    } finally {
      await cdp.send("Fetch.continueRequest", { requestId: event.requestId }).catch(() => undefined);
    }
  }
}

interface PausedReply {
  requestId: string;
  request: { url: string };
  responseStatusCode?: number;
  responseHeaders?: { name: string; value: string }[];
}

/** Files named by the hash of their contents: every visitor is served the same bytes. */
export function isBundleFile(url: string, headers: Record<string, string>): boolean {
  const { pathname } = new URL(url);
  if (pathname.startsWith("/_next/static/")) return true;
  return /\.(?:woff2?|ttf|css|ico)$/.test(pathname) && !("set-cookie" in headers);
}

function hasBody(status: number): boolean {
  return status >= 200 && status !== 204 && status !== 304 && !(status >= 300 && status < 400);
}

function isText(headers: Record<string, string>): boolean {
  return /text|json|javascript|xml|x-component|^$/.test(headers["content-type"] ?? "");
}
