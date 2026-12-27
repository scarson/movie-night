// ABOUTME: Kept evenings — the films a signed-in person saved from evenings on two phones,
// ABOUTME: newest first, with a way to start another.
"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/hooks/use-auth";
import { AuthGate } from "@/components/auth-gate";
import { secondaryButtonClasses } from "@/components/control-classes";
import { StartEvening } from "@/components/evening/start-evening";
import { gapSentence } from "@/lib/taste-gap";
import type { KeptEvening } from "@/types/evening";

/** Fetches the account's kept evenings, newest first. Returns null on any failure. */
async function fetchKeptEvenings(): Promise<KeptEvening[] | null> {
  try {
    const res = await fetch("/api/evenings");
    if (!res.ok) return null;
    const body = (await res.json()) as { evenings: KeptEvening[] };
    return body.evenings;
  } catch {
    return null;
  }
}

/** The evening's date where the reader is, e.g. "December 27, 2026". */
function eveningDate(at: string): string {
  return new Date(at).toLocaleDateString("en-US", { dateStyle: "long" });
}

export default function KeptEvenings() {
  const { user } = useAuth();
  const [evenings, setEvenings] = useState<KeptEvening[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const retryRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      const list = await fetchKeptEvenings();
      if (cancelled) return;
      setEvenings(list);
      setLoadFailed(list === null);
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  async function retry() {
    if (retrying) return;
    setRetrying(true);
    const list = await fetchKeptEvenings();
    // The button goes away once the list is here, so a keyboard user who is
    // still on it is moved to the heading.
    if (list !== null && document.activeElement === retryRef.current) titleRef.current?.focus();
    setEvenings(list);
    setLoadFailed(list === null);
    setRetrying(false);
  }

  if (!user) return <AuthGate />;

  return (
    <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[680px] px-md pb-4xl pt-2xl">
      <h1
        ref={titleRef}
        tabIndex={-1}
        className="font-display text-[1.75rem]/[1.2] font-extrabold italic text-warm-white sm:text-[2.5rem]/[1.15]"
      >
        Kept evenings
      </h1>

      <section aria-labelledby="your-evenings" className="mt-2xl">
        <h2 id="your-evenings" className="sr-only">
          Your evenings
        </h2>

        {loadFailed ? (
          <>
            <p role="alert" className="text-base text-cream">
              Couldn&apos;t load your evenings. Check your connection and try again.
            </p>
            <button
              type="button"
              ref={retryRef}
              onClick={() => void retry()}
              className={`${secondaryButtonClasses} mt-lg w-full sm:w-auto`}
            >
              {retrying ? "Trying…" : "Try again"}
            </button>
          </>
        ) : evenings === null ? (
          <>
            <p className="sr-only">Loading your evenings…</p>
            <div aria-hidden="true" className="h-48 rounded-panel bg-charcoal" />
          </>
        ) : evenings.length === 0 ? (
          <div className="rounded-panel bg-charcoal p-lg">
            <p className="text-base font-medium text-cream">No evenings kept yet.</p>
            <p className="mt-sm max-w-[52ch] text-sm text-ash">
              After you and someone else choose a film on two phones, you can keep
              the evening here.
            </p>
          </div>
        ) : (
          <ul className="space-y-md">
            {evenings.map(({ id, at, result: { film, gap } }) => (
              <li key={id} className="animate-rise-fade rounded-panel bg-charcoal p-lg">
                <p className="text-sm text-ash">
                  <time dateTime={at}>{eveningDate(at)}</time>
                </p>
                <h3 className="mt-2xs text-xl font-semibold text-cream">{film.title}</h3>
                <p className="mt-2xs text-sm text-ash">
                  {film.year}, {film.minutes} minutes
                </p>
                <p className="mt-md text-base text-cream">{film.reason}</p>
                <p className="mt-sm text-base text-cream">{gapSentence(gap)}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="another-evening" className="mt-2xl">
        <h2 id="another-evening" className="text-base font-semibold text-cream">
          Choose tonight&apos;s film together
        </h2>
        <div className="mt-md">
          <StartEvening />
        </div>
      </section>

      <div className="mt-2xl">
        <Link
          href="/tonight"
          className="inline-flex min-h-11 items-center text-sm font-medium text-amber hover:text-warm-white"
        >
          Back to tonight
        </Link>
      </div>
    </main>
  );
}
