// ABOUTME: Joining an evening — straight away when the link carried a code, or by typing one.
// ABOUTME: A lost connection is retried by itself; only a code that is not open needs the person.
"use client";

import { useEffect, useId, useRef, useState } from "react";
import { primaryButtonClasses } from "@/components/control-classes";
import { screenClasses, screenHeadingClasses } from "@/components/evening/screen";
import { tidyCode, type ClientRefusal, type EveningClient } from "@/lib/evening-client";

const CODE_LENGTH = 6;
const FIRST_RETRY_MS = 500;
const LONGEST_RETRY_MS = 5000;

const NOT_OPEN = "That code isn't open. A code works for one other phone and for ten minutes. Check it, or start your own.";
const NOT_A_CODE = "A code has six letters and numbers. It's on the other phone, under the square.";

function describe(trouble: ClientRefusal | null): string {
  if (trouble === null) return "Joining…";
  if (trouble === "slow_down") return "Too many tries from this connection. Trying again in a moment…";
  return "We can't reach Movie Night. Trying again…";
}

export function JoinScreen({
  client,
  arrivedWith,
  onJoined,
  returnHref,
  children,
}: {
  client: EveningClient;
  /** The code from the scanned link, or null to ask for one. */
  arrivedWith: string | null;
  onJoined: () => void;
  /** This phone's own evening, when it probably has one. */
  returnHref?: string;
  /** The way to start an evening instead of joining one. */
  children: React.ReactNode;
}) {
  const [typed, setTyped] = useState(arrivedWith ?? "");
  const [joining, setJoining] = useState(arrivedWith);
  const [problem, setProblem] = useState<string | null>(null);
  const [trouble, setTrouble] = useState<ClientRefusal | null>(null);
  const fieldId = useId();
  const problemId = useId();
  const hintId = useId();
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (joining === null) return;
    const controller = new AbortController();
    const { signal } = controller;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    let asking = false;

    const ask = async () => {
      if (asking || signal.aborted) return;
      clearTimeout(retry);
      asking = true;
      const reply = await client.join(joining, signal);
      asking = false;
      if (signal.aborted) return;
      if (reply.ok) {
        onJoined();
      } else if (reply.refusal === "code_not_open" || reply.refusal === "bad_request") {
        setProblem(NOT_OPEN);
        setTrouble(null);
        setJoining(null);
      } else {
        failures++;
        setTrouble(reply.refusal);
        retry = setTimeout(() => void ask(), Math.min(LONGEST_RETRY_MS, FIRST_RETRY_MS * 2 ** failures));
      }
    };

    // A tick later, so a mount that React undoes at once sends nothing.
    queueMicrotask(() => void ask());
    const askNow = () => void ask();
    window.addEventListener("online", askNow);
    return () => {
      controller.abort();
      clearTimeout(retry);
      window.removeEventListener("online", askNow);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onJoined is an event; a new one must not post the join again
  }, [client, joining]);

  // Typing the code is the one thing to do here, whether the form has just opened or
  // has come back because the code needs correcting.
  useEffect(() => {
    if (joining === null) field.current?.focus();
  }, [joining, problem]);

  const type = (value: string) => {
    setTyped(value);
    const code = tidyCode(value);
    if (code.length !== CODE_LENGTH) return;
    setProblem(null);
    setJoining(code);
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const code = tidyCode(typed);
    setProblem(code.length === CODE_LENGTH ? null : NOT_A_CODE);
    if (code.length === CODE_LENGTH) setJoining(code);
  };

  return (
    <div className={screenClasses}>
      <h1 className={screenHeadingClasses}>Join an evening</h1>
      <div role="status">
        {joining !== null && (
          <p className="mt-md max-w-[42ch] text-xl/relaxed text-ash">{describe(trouble)}</p>
        )}
      </div>
      {joining === null && (
        <>
          <form onSubmit={submit} noValidate className="mt-lg">
            <label htmlFor={fieldId} className="block text-base text-cream">
              Code from the other phone
            </label>
            <input
              ref={field}
              id={fieldId}
              value={typed}
              onChange={(event) => type(event.target.value)}
              autoCapitalize="characters"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="go"
              aria-invalid={problem !== null}
              aria-describedby={problem === null ? hintId : `${problemId} ${hintId}`}
              className="mt-sm min-h-14 w-full max-w-[280px] rounded-control border border-ash bg-charcoal px-md text-[1.75rem] font-bold uppercase tabular-nums tracking-wider text-warm-white"
            />
            <p id={hintId} className="mt-sm text-sm text-ash">
              It joins by itself after the sixth character.
            </p>
            {problem !== null && (
              <p id={problemId} role="alert" className="mt-sm max-w-[42ch] text-base text-cream">
                {problem}
              </p>
            )}
            <button type="submit" className={`mt-lg ${primaryButtonClasses}`}>
              Join
            </button>
          </form>
          <div className="mt-2xl">
            <p className="mb-md text-base text-ash">No code? Start one and share it.</p>
            {children}
          </div>
          {returnHref !== undefined && (
            <a
              href={returnHref}
              className="mt-lg inline-flex min-h-11 items-center text-base font-medium text-amber hover:text-warm-white"
            >
              Back to your evening
            </a>
          )}
        </>
      )}
    </div>
  );
}
