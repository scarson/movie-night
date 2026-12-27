// ABOUTME: Builds the private play page into dev/play/dist, as one script and one stylesheet beside index.html.
// ABOUTME: Run with: npx vite build --config dev/play/vite.config.mts
import { fileURLToPath } from "url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  root: here("../.."),
  base: "./",
  publicDir: here("static"),
  plugins: [react()],
  resolve: {
    alias: [
      { find: "next/navigation", replacement: here("next-navigation.tsx") },
      { find: "next/link", replacement: here("next-link.tsx") },
      { find: "next/server", replacement: here("next-server.ts") },
      { find: "@/components/evening/start-evening", replacement: here("start-evening.tsx") },
      { find: /^@\//, replacement: `${here("../../src")}/` },
    ],
  },
  build: {
    outDir: here("dist"),
    emptyOutDir: true,
    cssCodeSplit: false,
    // Left readable, for whoever changes the published page next.
    minify: false,
    rollupOptions: {
      input: here("play.tsx"),
      output: { format: "iife", entryFileNames: "play.js", assetFileNames: ({ names }) => (names[0]?.endsWith(".css") ? "play.css" : "[name][extname]") },
    },
  },
});
