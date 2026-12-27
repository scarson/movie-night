// ABOUTME: Landing page — editorial hook, "Start on two phones", taste-map vignette, Google sign-in.
// ABOUTME: Signed-in visitors are redirected to /tonight; signed-out visitors see the pitch.
"use client";

import { Suspense, useEffect } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/hooks/use-auth";
import { landingNotice } from "@/lib/landing-notice";
import { secondaryButtonClasses } from "@/components/control-classes";
import { StartEvening } from "@/components/evening/start-evening";
import { Starfield } from "@/components/starfield";
import { useEveningHint } from "@/hooks/use-evening-hint";

/** Its own component because useSearchParams needs a Suspense boundary to keep the page static. */
function Notice() {
  const notice = landingNotice(useSearchParams().get("error"));
  if (notice === null) return null;
  // Its own surface, because this corner of the starfield is washed in amber-glow
  // and ember text does not clear 4.5:1 over that.
  return (
    <p
      role="alert"
      className="mb-xl rounded-panel border border-ember bg-charcoal p-md text-base text-cream"
    >
      {notice}
    </p>
  );
}

export default function Home() {
  const { user, loading, signIn } = useAuth();
  const router = useRouter();
  const hasEvening = useEveningHint();

  useEffect(() => {
    if (!loading && user) {
      router.replace("/tonight");
    }
  }, [loading, user, router]);

  return (
    <div className="relative overflow-hidden">
      <Starfield />
      <main id="main" tabIndex={-1} className="relative mx-auto w-full max-w-[680px] px-md pb-4xl pt-3xl">
        <Suspense fallback={null}>
          <Notice />
        </Suspense>
        <h1 className="animate-rise-fade max-w-[14ch] font-display text-[2.5rem]/[1.15] font-extrabold italic text-warm-white sm:text-[3.5rem]/[1.1]">
          What should we watch tonight?
        </h1>
        <p className="mt-lg max-w-[42ch] animate-rise-fade text-xl/relaxed text-ash [animation-delay:80ms]">
          Ask something that knows you both. Movie Night reads two tastes, one
          mood, and finds the film in the middle.
        </p>

        <div className="mt-xl animate-rise-fade [animation-delay:160ms]">
          <StartEvening />
          <p className="mt-md max-w-[42ch] text-sm text-ash">
            Four questions each, then one film on both screens. No sign-up.
          </p>
          <div className="mt-xs flex flex-wrap gap-x-lg">
            <Link
              href="/join"
              className="inline-flex min-h-11 items-center text-base font-medium text-amber hover:text-warm-white"
            >
              Have a code?
            </Link>
            {hasEvening && (
              <Link
                href="/evening"
                className="inline-flex min-h-11 items-center text-base font-medium text-amber hover:text-warm-white"
              >
                Back to your evening
              </Link>
            )}
          </div>
        </div>

        <section
          aria-label="A taste map, in miniature"
          className="mt-2xl animate-rise-fade border-y border-slate py-xl [animation-delay:240ms]"
        >
          <p className="font-display text-base italic text-ash">
            A taste map, in miniature
          </p>
          <div className="mt-lg space-y-md text-base/relaxed text-cream">
            <p>
              <span className="font-semibold text-person-a">Alice</span> keeps
              returning to slow-burn science fiction — films that trust her to
              wait.
            </p>
            <p>
              <span className="font-semibold text-person-b">Bob</span> wants
              warmth on a weeknight: comedies with heart, nothing cruel.
            </p>
            <p>
              Where they overlap:{" "}
              <span className="font-semibold text-overlap">
                wry, human, a little strange
              </span>
              . Tonight that looks like{" "}
              <em className="font-display font-semibold not-italic text-warm-white">
                Arrival
              </em>{" "}
              <span className="tabular-nums text-ash">— 92% match.</span>
            </p>
          </div>
        </section>

        <div className="mt-xl animate-rise-fade [animation-delay:320ms]">
          <p className="mb-md max-w-[42ch] text-base text-cream">
            Or sign in for the two-minute ritual: saved profiles, tonight&apos;s
            mood, and a shortlist you can both live with — before the
            popcorn&apos;s done.
          </p>
          <button
            type="button"
            onClick={() => signIn("/tonight")}
            className={secondaryButtonClasses}
          >
            Sign in with Google
          </button>
        </div>
      </main>
    </div>
  );
}
