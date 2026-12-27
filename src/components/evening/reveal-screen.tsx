// ABOUTME: The film both phones show at the same moment. With no poster to look at, the title is
// ABOUTME: set like a title card; below it, the reason, two alternatives, sharing and keeping.
"use client";

import { useEffect, useRef, useState } from "react";
import { secondaryButtonClasses } from "@/components/control-classes";
import { ScreenHeading } from "@/components/evening/screen";
import { StartButton, type StartButtonProps } from "@/components/evening/start-button";
import { ShareCard } from "@/components/share-card";
import { Starfield } from "@/components/starfield";
import type { ClientRefusal, EveningReply } from "@/lib/evening-client";
import { gapSentence } from "@/lib/taste-gap";
import type { EveningResult, FilmView } from "@/types/evening";

/** Whether this browser is signed in with Google; unknown until the app has checked. */
export type Account = "unknown" | "signed-out" | "signed-in";

const list = new Intl.ListFormat("en", { type: "conjunction" });

/** Wikidata may list seven; the first few say what kind of film it is. */
const GENRES_SHOWN = 3;

/**
 * The largest size a title can take without its longest word leaving a 320px
 * screen, and without a long title filling the first screen by itself.
 */
function titleSize(title: string): string {
  const longestWord = Math.max(...title.split(/\s+/).map((word) => word.length));
  return longestWord <= 8 && title.length <= 28 ? "text-[3.5rem]/[1.02]" : "text-[2.5rem]/[1.08]";
}

function Facts({ film }: { film: FilmView }) {
  const genres = list.format(film.genres.slice(0, GENRES_SHOWN));
  return (
    <div className="text-base text-ash">
      <p>
        <span className="tabular-nums">
          {film.year}, {film.minutes} minutes
        </span>
        {genres !== "" && `, ${genres}`}
      </p>
      {film.directors.length > 0 && <p>Directed by {list.format(film.directors)}</p>}
    </div>
  );
}

function keepProblem(refusal: ClientRefusal): string {
  switch (refusal) {
    case "sign_in":
      return "You're signed out, so this wasn't kept. Sign in and it will be.";
    case "no_evening":
      return "This evening can't be kept: it's over, or another account kept it from this phone.";
    default:
      return "We couldn't keep this evening just now. Check your connection and try again.";
  }
}

interface KeepProps {
  /** Kept from this phone, though not necessarily by the account signed in here now. */
  kept: boolean;
  account: Account;
  /** Another request is open. A keep sent after a start would be for the wrong evening. */
  acting: boolean;
  keep: () => Promise<EveningReply | null>;
  keepOnArrival: boolean;
  onKeepSettled?: () => void;
  onSignIn: () => void;
  keptHref?: string;
}

function Keep({ kept, account, acting, keep, keepOnArrival, onKeepSettled, onSignIn, keptHref }: KeepProps) {
  const [pending, setPending] = useState(false);
  const [refusal, setRefusal] = useState<ClientRefusal | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const arrivalHandled = useRef(false);

  /** False when the screen went away before the reply. */
  const keepNow = async (): Promise<boolean> => {
    setPending(true);
    setRefusal(null);
    const reply = await keep();
    if (reply === null) return false;
    setPending(false);
    if (!reply.ok) setRefusal(reply.refusal);
    // The button that was pressed is gone, or on the way back from Google the
    // whole section is below the fold.
    heading.current?.focus();
    return true;
  };

  // Back from Google: the tap that asked for this was made before signing in.
  useEffect(() => {
    if (!keepOnArrival || account !== "signed-in" || acting || arrivalHandled.current) return;
    arrivalHandled.current = true;
    queueMicrotask(async () => {
      if (kept || (await keepNow())) onKeepSettled?.();
    });
  });

  const signedIn = account === "signed-in" && refusal !== "sign_in";
  return (
    <section className="mt-2xl">
      <h2
        ref={heading}
        tabIndex={-1}
        className="font-display text-xl font-semibold text-warm-white outline-none!"
      >
        Keep this evening
      </h2>
      <div role="status">
        {kept && (
          <p className="mt-sm text-base text-cream">
            This evening has been kept.{" "}
            {signedIn && keptHref !== undefined && (
              <a
                href={keptHref}
                className="inline-flex min-h-11 items-center text-amber underline underline-offset-4 hover:text-warm-white"
              >
                See your kept evenings
              </a>
            )}
          </p>
        )}
      </div>
      {!kept && (
        <>
          <p className="mt-sm max-w-[46ch] text-base text-ash">
            {signedIn
              ? "Save this film to your account. Otherwise this page is gone within a day."
              : "Optional. Sign in and this film is saved to your account. Otherwise this page is gone within a day."}
          </p>
          {refusal !== null && (
            <p role="alert" className="mt-sm max-w-[46ch] text-base text-cream">
              {keepProblem(refusal)}
            </p>
          )}
          {account !== "unknown" && (
            <button
              type="button"
              disabled={pending || acting}
              onClick={signedIn ? () => void keepNow() : onSignIn}
              className={`mt-md ${secondaryButtonClasses}`}
            >
              {pending ? "Keeping…" : signedIn ? "Keep this evening" : "Keep it with Google sign-in"}
            </button>
          )}
        </>
      )}
    </section>
  );
}

export function RevealScreen({
  result,
  start,
  onUseAccount,
  ...keeping
}: {
  result: EveningResult;
} & Pick<StartButtonProps, "start" | "onUseAccount"> &
  KeepProps) {
  const { film, alternatives, gap } = result;
  return (
    <div>
      <div className="relative overflow-hidden">
        <Starfield />
        <div className="relative mx-auto flex min-h-[44svh] w-full max-w-[680px] animate-rise-fade flex-col justify-end px-md pt-2xl">
          <ScreenHeading
            className={`font-display font-black tracking-tight text-balance break-words hyphens-auto text-warm-white ${titleSize(film.title)}`}
          >
            {film.title}
          </ScreenHeading>
        </div>
      </div>

      <div className="mx-auto w-full max-w-[680px] px-md pb-2xl">
        <div className="mt-md animate-rise-fade [animation-delay:80ms]">
          <Facts film={film} />
          <p className="mt-lg max-w-[42ch] text-xl/relaxed text-cream">{film.reason}</p>
          <p className="mt-md max-w-[42ch] font-display text-xl/relaxed italic text-ash">{gapSentence(gap)}</p>
        </div>

        {alternatives.length > 0 && (
          <section className="mt-2xl animate-rise-fade [animation-delay:160ms]">
            <h2 className="font-display text-xl font-semibold text-warm-white">Or, if you&apos;ve seen it</h2>
            <ul className="mt-md space-y-lg">
              {alternatives.map((other) => (
                <li key={other.id}>
                  <h3 className="font-display text-[1.75rem]/[1.2] font-extrabold break-words text-cream">
                    {other.title}
                  </h3>
                  <Facts film={other} />
                  <p className="mt-xs max-w-[46ch] text-base text-cream">{other.reason}</p>
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="mt-2xl">
          <ShareCard result={result} />
        </div>

        <Keep {...keeping} />

        <div className="mt-2xl">
          <StartButton
            secondary
            label="Start another"
            start={start}
            signedIn={keeping.account === "signed-in"}
            onUseAccount={onUseAccount}
          />
        </div>

        <p className="mt-2xl text-sm text-ash">Film facts from Wikidata</p>
      </div>
    </div>
  );
}
