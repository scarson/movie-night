// ABOUTME: A whole evening on one phone, from the QR code to the film. Everything it needs from the
// ABOUTME: browser or the app comes in as props, so it can also run beside another inside one page.
"use client";

import { useRef } from "react";
import { InviteScreen } from "@/components/evening/invite-screen";
import { QuestionScreen } from "@/components/evening/question-screen";
import { RevealScreen, type Account } from "@/components/evening/reveal-screen";
import { FocusBounds, ScreenHeading, screenClasses } from "@/components/evening/screen";
import { StartButton } from "@/components/evening/start-button";
import { WaitScreen, waitingAnnouncement, type WaitingFor } from "@/components/evening/wait-screen";
import { EVENING_QUESTIONS, type EveningQuestion } from "@/config/evening-questions";
import { useEvening, type EveningState } from "@/hooks/use-evening";
import type { EveningClient } from "@/lib/evening-client";
import type { EveningAnswers, EveningView } from "@/types/evening";

/** A question whose options are plain strings, as the buttons see them. */
const QUESTIONS: readonly EveningQuestion[] = EVENING_QUESTIONS;

export interface EveningProps {
  client: EveningClient;
  /** What the previous page learned a moment ago, if there was one. */
  initialView?: EveningView | null;
  account: Account;
  /** Sign in to keep the film. */
  onSignIn: () => void;
  /** Evenings without an account are full: sign in, or go to the signed-in match. */
  onUseAccount: () => void;
  onLeave: () => void;
  /** Where kept evenings are listed. */
  keptHref?: string;
  /** The person asked to keep the evening before signing in, and is now back. */
  keepOnArrival?: boolean;
  onKeepSettled?: () => void;
  /** Another evening is on the same page, so this one must not take focus from it. */
  sharesPage?: boolean;
}

function waitingFor({ view, unsent }: EveningState): WaitingFor {
  if (view?.stage === "revealed") return "film";
  if (view?.stage === "answering" && view.youAnswered) return view.theyAnswered ? "film" : "them";
  return unsent ? "unsent" : "sending";
}

/** What a screen reader hears beyond the heading that takes focus. */
function announcement(evening: EveningState): string {
  const { view, step, justJoined, filmShown } = evening;
  if (view === null || filmShown) return "";
  if (view.stage === "answering" && !view.youAnswered && step < QUESTIONS.length) {
    return justJoined ? "They're in. Answer on your own phones." : "";
  }
  return view.stage === "answering" || view.stage === "revealed" ? waitingAnnouncement(waitingFor(evening)) : "";
}

const OVER = {
  left: { heading: "This evening has ended.", line: "The other phone left before the film was chosen." },
  code_expired: { heading: "That code has run out.", line: "Nobody joined within ten minutes, so it no longer works." },
  none: {
    heading: "No evening on this phone.",
    line: "Either it's over or it started somewhere else. Evenings disappear after a day.",
  },
};

export function Evening({
  client,
  initialView = null,
  account,
  onSignIn,
  onUseAccount,
  onLeave,
  keptHref,
  keepOnArrival = false,
  onKeepSettled,
  sharesPage = false,
}: EveningProps) {
  const evening = useEvening(client, initialView);
  const bounds = useRef<HTMLDivElement>(null);
  const { view, step, draft, filmShown, reconnecting } = evening;
  const restart = { start: evening.start, signedIn: account === "signed-in", onUseAccount };

  const leave = async () => {
    const reply = await evening.leave();
    if (reply?.ok) onLeave();
    return reply === null || reply.ok;
  };

  const over = (because: keyof typeof OVER) => (
    <div className={screenClasses}>
      <ScreenHeading>{OVER[because].heading}</ScreenHeading>
      <p className="mt-md max-w-[42ch] text-xl/relaxed text-ash">{OVER[because].line}</p>
      <div className="mt-xl">
        <StartButton label="Start again" {...restart} />
      </div>
    </div>
  );

  const screen = () => {
    if (view === null) {
      return (
        <div className={screenClasses}>
          <p className="font-display text-xl italic text-cream">Finding your evening…</p>
        </div>
      );
    }
    if (view.stage === "none") return over("none");
    if (view.stage === "ended") return over(view.because);
    if (view.stage === "inviting") {
      return <InviteScreen code={view.code} link={client.invite(view.code)} onLeave={leave} />;
    }
    if (view.stage === "revealed" && filmShown) {
      return (
        <RevealScreen
          result={view.result}
          start={evening.start}
          onUseAccount={onUseAccount}
          kept={view.kept}
          account={account}
          keep={evening.keep}
          acting={evening.acting}
          keepOnArrival={keepOnArrival}
          onKeepSettled={onKeepSettled}
          onSignIn={onSignIn}
          keptHref={keptHref}
        />
      );
    }
    if (view.stage === "answering" && !view.youAnswered && step < QUESTIONS.length) {
      const { id, prompt, options } = QUESTIONS[step];
      return (
        <QuestionScreen
          key={id}
          number={step + 1}
          of={QUESTIONS.length}
          prompt={prompt}
          options={options}
          chosen={draft[id]}
          onAnswer={(value) => evening.answer(id, value as EveningAnswers[typeof id])}
          onBack={step > 0 ? evening.back : undefined}
        />
      );
    }
    return <WaitScreen waitingFor={waitingFor(evening)} onTryNow={evening.tryNow} {...restart} />;
  };

  return (
    <FocusBounds value={sharesPage ? bounds : null}>
      <div ref={bounds}>
        {/* Both regions stay mounted: one that arrives with its text is often not read. */}
        <div role="status" className="sr-only">
          {announcement(evening)}
        </div>
        {screen()}
        <div role="status" className="mx-auto min-h-11 w-full max-w-[680px] px-md text-sm text-ash">
          {reconnecting && !evening.unsent && <p>Reconnecting…</p>}
        </div>
      </div>
    </FocusBounds>
  );
}
