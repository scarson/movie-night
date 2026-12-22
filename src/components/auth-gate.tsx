// ABOUTME: What a signed-in-only page renders without a user — a redirect home when signed
// ABOUTME: out, or a retry when the identity check itself failed and nobody knows.
"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/hooks/use-auth";
import { primaryButtonClasses } from "@/components/control-classes";

/** The retry on its own, for a page that has other things to show around it. */
export function AuthRetry() {
  const { loading, retry } = useAuth();
  const pressed = useRef(false);

  // A retry that works replaces this button with the page it was standing in
  // for, which would leave a keyboard user on <body>.
  useEffect(
    () => () => {
      if (pressed.current && document.activeElement === document.body) {
        document.getElementById("main")?.focus();
      }
    },
    []
  );

  return (
    <>
      <p role="alert" className="mt-md max-w-[62ch] text-base text-cream">
        That looked like a connection blip, not a sign-out — give it another go.
      </p>
      <button
        type="button"
        onClick={() => {
          pressed.current = true;
          if (!loading) retry();
        }}
        className={`${primaryButtonClasses} mt-xl w-full sm:w-auto`}
      >
        {loading ? "Trying…" : "Try again"}
      </button>
    </>
  );
}

export function AuthGate() {
  const { user, loading, failed } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !failed && !user) router.replace("/");
  }, [loading, failed, user, router]);

  if (!failed) return null;
  return (
    <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[680px] px-md pb-4xl pt-2xl">
      <h1 className="font-display text-[1.75rem]/[1.2] font-extrabold italic text-warm-white">
        We couldn&apos;t load your account
      </h1>
      <AuthRetry />
    </main>
  );
}
