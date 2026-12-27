// ABOUTME: OpenNext configuration for Cloudflare Workers deployment.
// ABOUTME: Defines how Next.js is adapted for the Cloudflare runtime.

import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import staticAssetsIncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache";

export default defineCloudflareConfig({
  // Serves the static pages as the build made them. Without a cache Next renders one
  // on every request, and requests that overlap share a render, so one visitor's page
  // arrives with another's query string in it. `npm run build:worker` fills this cache.
  // It is read-only: a page that needs `revalidate` needs a different one.
  incrementalCache: staticAssetsIncrementalCache,
});
