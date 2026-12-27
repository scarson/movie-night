// ABOUTME: The button that starts an evening, wherever it appears, and what it says when it cannot.
// ABOUTME: The caller supplies the request; a retry after a lost reply is the same request again.
"use client";

import { useEffect, useRef, useState } from "react";
import { primaryButtonClasses, secondaryButtonClasses } from "@/components/control-classes";
import type { ClientRefusal, EveningReply } from "@/lib/evening-client";

function explain(refusal: ClientRefusal, signedIn: boolean): string {
  switch (refusal) {
    case "busy":
      return signedIn
        ? "Movie Night is full for the moment. Try again a little later, or match with your own account now."
        : "Movie Night is full for the moment. Try again a little later, or sign in to use your own account now.";
    case "slow_down":
      return "That's a lot of tries from this connection. Wait a minute, then try again.";
    case "unreachable":
      return "We couldn't reach Movie Night. Check your connection and try again.";
    default:
      return "Something went wrong on our side. Try again.";
  }
}

export interface StartButtonProps {
  label: string;
  /** Null means the screen went away first, and there is nothing to show. */
  start: () => Promise<EveningReply | null>;
  onStarted?: () => void;
  signedIn: boolean;
  /** The way in when evenings without an account are full: sign in, or go to the signed-in match. */
  onUseAccount: () => void;
  /** Outlined, for a screen whose main action is something else. */
  secondary?: boolean;
}

export function StartButton({
  label,
  start,
  onStarted,
  signedIn,
  onUseAccount,
  secondary = false,
}: StartButtonProps) {
  const [pending, setPending] = useState(false);
  const [refusal, setRefusal] = useState<ClientRefusal | null>(null);
  const button = useRef<HTMLButtonElement>(null);

  // Disabling the button dropped the focus it had.
  useEffect(() => {
    if (refusal !== null) button.current?.focus();
  }, [refusal]);

  const press = async () => {
    setPending(true);
    setRefusal(null);
    const reply = await start();
    if (reply === null) return;
    // Kept pressed while the next page loads, which only the caller knows about.
    if (reply.ok && onStarted) {
      onStarted();
      return;
    }
    setPending(false);
    if (reply.ok) return;
    setRefusal(reply.refusal);
  };

  return (
    <div>
      <button
        ref={button}
        type="button"
        disabled={pending}
        onClick={() => void press()}
        className={`touch-manipulation ${secondary ? secondaryButtonClasses : primaryButtonClasses}`}
      >
        {pending ? "Starting…" : label}
      </button>
      {refusal !== null && (
        <p role="alert" className="mt-md max-w-[42ch] text-base text-cream">
          {explain(refusal, signedIn)}
        </p>
      )}
      {refusal === "busy" && (
        <button
          type="button"
          onClick={onUseAccount}
          className="mt-xs inline-flex min-h-11 items-center text-base font-medium text-amber hover:text-warm-white"
        >
          {signedIn ? "Go to your matches" : "Sign in with Google"}
        </button>
      )}
    </div>
  );
}
