// ABOUTME: Everything between the last answer and the film — sending, waiting for the other person,
// ABOUTME: and the short pause before both phones show it. One screen, so focus moves once.
"use client";

import { useEffect, useState } from "react";
import { compactOutlinedButtonClasses } from "@/components/control-classes";
import { ScreenHeading, screenClasses } from "@/components/evening/screen";
import { StartButton, type StartButtonProps } from "@/components/evening/start-button";

export type WaitingFor = "sending" | "unsent" | "them" | "film";

/** Long enough that a slow answerer is not hurried, short enough to rescue a phone left alone. */
const OFFER_START_OVER_MS = 45_000;

const TEXT: Record<WaitingFor, { heading: string; line: string }> = {
  sending: { heading: "That's all four.", line: "Sending your answers…" },
  unsent: {
    heading: "That's all four.",
    line: "We can't reach Movie Night. Your answers are safe on this phone, and we'll keep trying.",
  },
  them: { heading: "Yours are in.", line: "They're still answering." },
  film: { heading: "That's both of you.", line: "Your film is on its way…" },
};

/** What a screen reader hears when the wait changes, as one sentence. */
export function waitingAnnouncement(waitingFor: WaitingFor): string {
  const { heading, line } = TEXT[waitingFor];
  return waitingFor === "them" || waitingFor === "film" ? `${heading} ${line}` : line;
}

/** Two lamps, one per person, lit once that person's answers are in. */
function Lamps({ yours, theirs }: { yours: boolean; theirs: boolean }) {
  return (
    <div aria-hidden="true" className="mt-xl flex gap-md">
      {[yours, theirs].map((lit, index) => (
        <span
          key={index}
          className={`size-4 rounded-pill border transition-colors duration-[400ms] ${
            lit ? "border-amber bg-amber" : "border-ash bg-transparent"
          }`}
        />
      ))}
    </div>
  );
}

type Restart = Pick<StartButtonProps, "start" | "signedIn" | "onUseAccount">;

function StartOver(restart: Restart) {
  const [offered, setOffered] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setOffered(true), OFFER_START_OVER_MS);
    return () => clearTimeout(timer);
  }, []);
  if (!offered) return null;
  return (
    <div className="mt-2xl">
      <p className="mb-md max-w-[42ch] text-sm text-ash">
        Has the other phone gone? Starting over ends this evening on both.
      </p>
      <StartButton secondary label="Start over" {...restart} />
    </div>
  );
}

export function WaitScreen({
  waitingFor,
  onTryNow,
  ...restart
}: {
  waitingFor: WaitingFor;
  onTryNow: () => void;
} & Restart) {
  const { heading, line } = TEXT[waitingFor];
  const sent = waitingFor === "them" || waitingFor === "film";
  return (
    <div className={screenClasses}>
      <Lamps yours={sent} theirs={waitingFor === "film"} />
      <div className="mt-lg">
        <ScreenHeading stage={waitingFor}>{heading}</ScreenHeading>
      </div>
      <p className="mt-md max-w-[42ch] text-xl/relaxed text-ash">{line}</p>
      {waitingFor === "unsent" && (
        <button type="button" onClick={onTryNow} className={`${compactOutlinedButtonClasses} mt-lg`}>
          Try now
        </button>
      )}
      {waitingFor === "them" && <StartOver {...restart} />}
    </div>
  );
}
