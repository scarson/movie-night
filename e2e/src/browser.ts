// ABOUTME: Starts the browser so that it can reach the app and nothing else.
// ABOUTME: Requests to other sites are still recorded as attempts; they fail before leaving this machine.
import { chromium, type Browser } from "playwright";

export function launchBrowser(base: string): Promise<Browser> {
  const { hostname } = new URL(base);
  // Request interception does not see redirects, and Google sign-in is reached by one, so names are blocked instead.
  return chromium.launch({ args: [`--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE ${hostname}, EXCLUDE localhost, EXCLUDE 127.0.0.1`] });
}
