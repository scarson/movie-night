// ABOUTME: Client auth context — fetches /api/auth/me and exposes user state
// ABOUTME: plus signIn/signOut actions to the component tree via AuthContext.
"use client";

import { createContext, useEffect, useState } from "react";
import type { LandingNoticeCode } from "@/lib/landing-notice";

export interface AuthUser {
  userId: string;
  email: string;
  name: string;
  avatarUrl: string | null;
}

export interface AuthState {
  user: AuthUser | null;
  loading: boolean;
  /**
   * The identity check got no answer, so `user` is null without meaning "signed
   * out". Only a 401 means that.
   */
  failed: boolean;
  /** Repeats a failed identity check. */
  retry: () => void;
  signIn: (returnTo?: string) => void;
  /** Resolves to a message to show beside the control when the sign-out did not happen. */
  signOut: () => Promise<string | null>;
}

export const AuthContext = createContext<AuthState | null>(null);

/** The Google OAuth entry point, returning the user to `returnTo` once signed in. */
export function googleSignInUrl(returnTo: string): string {
  return `/api/auth/google?returnTo=${encodeURIComponent(returnTo)}`;
}

/**
 * Leaves for the landing page once the server side of a session is gone. A full
 * document load, so nothing the signed-out user had in memory survives: a client
 * navigation keeps this provider's `user`, and the landing page would send them
 * straight back into the app.
 */
export function leaveSignedOut(notice?: LandingNoticeCode): void {
  window.location.href = notice === undefined ? "/" : `/?error=${notice}`;
}

const SIGN_OUT_FAILED = "We couldn't sign you out just now. Check your connection and try again.";

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/auth/me");
        if (!res.ok && res.status !== 401) throw new Error(`auth check failed: ${res.status}`);
        const me = res.ok ? ((await res.json()) as AuthUser) : null;
        if (cancelled) return;
        setUser(me);
        setFailed(false);
      } catch {
        if (!cancelled) setFailed(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  // `failed` stands until an answer arrives, so the retry control stays put.
  const retry = () => {
    setLoading(true);
    setAttempt((n) => n + 1);
  };

  const signIn = (returnTo?: string) => {
    // After a failed attempt the landing page's address still says where the
    // person was going. The sign-in route validates it like any other returnTo.
    const interrupted = new URLSearchParams(window.location.search).get("returnTo");
    const target = interrupted ?? returnTo ?? window.location.pathname;
    window.location.href = googleSignInUrl(target);
  };

  const signOut = async () => {
    try {
      const res = await fetch("/api/auth/logout", { method: "POST" });
      if (res.ok) {
        leaveSignedOut();
        return null;
      }
      const body = (await res.json().catch(() => null)) as { kind?: string } | null;
      if (body?.kind === "session_not_ended") {
        // This browser's cookies are gone, so it is signed out and a second
        // attempt has nothing left to send.
        leaveSignedOut("session_not_ended");
        return null;
      }
      return SIGN_OUT_FAILED;
    } catch {
      return SIGN_OUT_FAILED;
    }
  };

  return (
    <AuthContext.Provider value={{ user, loading, failed, retry, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}
