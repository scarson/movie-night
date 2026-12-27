// ABOUTME: Whether this browser probably has an evening to go back to, for pages that offer the way.
// ABOUTME: Reads a note the evening client leaves in localStorage; asks no server.
"use client";

import { useSyncExternalStore } from "react";
import { hasEveningHint } from "@/lib/evening-client";

/** Another tab may start or leave one. */
function onStorage(listener: () => void) {
  window.addEventListener("storage", listener);
  return () => window.removeEventListener("storage", listener);
}

export function useEveningHint(): boolean {
  return useSyncExternalStore(onStorage, hasEveningHint, () => false);
}
