// ABOUTME: Custom Cloudflare Worker entry point.
// ABOUTME: Serves HTTP through OpenNext's generated worker + adds scheduled() for cron triggers.

import openNextWorker from "./.open-next/worker.js";
import { runScheduled } from "./src/lib/cron-handler";
import { refuseGuestTraffic } from "./src/lib/guest-traffic";

const worker = {
  // OpenNext's whole chain, not just its server handler: the routing step in front
  // of that handler is what applies next.config.ts headers(). The guest brake runs
  // before it, so a refused request starts neither Next nor a database query.
  async fetch(request: Request, env: any, ctx: any) {
    return (await refuseGuestTraffic(request, env)) ?? openNextWorker.fetch(request, env, ctx);
  },

  // The awaited call, its logging and its rethrow live in runScheduled so they
  // are reachable from a test — this file imports build-time OpenNext artifacts
  // and cannot itself be imported by one.
  async scheduled(event: any, env: any) {
    await runScheduled(event, env);
  },
};

export default worker;
