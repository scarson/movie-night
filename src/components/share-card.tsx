// ABOUTME: Sends the card to another couple — by the phone's share sheet where there is one, then by
// ABOUTME: copying the link, then by showing the link to copy by hand.
"use client";

import { useEffect, useId, useRef, useState } from "react";
import { outlinedBoundaryClasses, primaryButtonClasses } from "@/components/control-classes";
import { EveningCard } from "@/components/evening-card";
import { cardImage } from "@/lib/card-image";
import { cardMessage, cardPath } from "@/lib/card-link";
import type { EveningResult } from "@/types/evening";

type ShareOutcome = "shared" | "cancelled" | "refused";

async function tryShare(data: ShareData): Promise<ShareOutcome> {
  try {
    await navigator.share(data);
    return "shared";
  } catch (err) {
    return err instanceof DOMException && err.name === "AbortError" ? "cancelled" : "refused";
  }
}

/** The picture and link if this phone takes pictures, then the link alone. */
async function openShareSheet(text: string, url: string, image: File | null): Promise<ShareOutcome> {
  if (typeof navigator.share !== "function") return "refused";
  if (image && navigator.canShare?.({ files: [image] })) {
    // The link goes in the words: apps given a file and a url often keep only the file.
    const outcome = await tryShare({ files: [image], text: `${text} ${url}` });
    if (outcome !== "refused") return outcome;
  }
  return tryShare({ text, url });
}

export function ShareCard({ result }: { result: EveningResult }) {
  const headingId = useId();
  const fieldId = useId();
  const [status, setStatus] = useState("");
  const [linkByHand, setLinkByHand] = useState<string | null>(null);
  const image = useRef<File | null>(null);
  const sharing = useRef(false);

  // Drawn before the tap, because a phone opens its share sheet only straight after one.
  useEffect(() => {
    let current = true;
    cardImage({ film: result.film, gap: result.gap, address: location.host }).then(
      (png) => {
        if (current && png) image.current = new File([png], "movie-night.png", { type: "image/png" });
      },
      () => {
        // The card is still sent, as a link without its picture.
      }
    );
    return () => {
      current = false;
      image.current = null;
    };
  }, [result]);

  const link = () => new URL(cardPath(result), location.origin).href;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(link());
      setStatus("Link copied. Paste it to another couple.");
    } catch {
      // No clipboard on a plain-HTTP page, or no permission to use it.
      setLinkByHand(link());
      setStatus("Copy this link and send it to another couple.");
    }
  };

  const send = async () => {
    if (sharing.current) return;
    sharing.current = true;
    setStatus("");
    const outcome = await openShareSheet(cardMessage(result.film.title), link(), image.current);
    sharing.current = false;
    if (outcome === "shared") setStatus("Card shared.");
    if (outcome === "refused") await copyLink();
  };

  return (
    <section aria-labelledby={headingId}>
      <h2 id={headingId} className="font-display text-[1.75rem]/snug font-bold text-cream">
        Send it to another couple
      </h2>
      <p className="mt-sm max-w-[42ch] text-base/relaxed text-ash">
        They see this card and nothing either of you answered. Its link starts a game of their own.
      </p>
      <div className="mt-lg max-w-[360px]">
        <EveningCard film={result.film} gap={result.gap} />
        <button type="button" onClick={() => void send()} className={`${primaryButtonClasses} mt-lg w-full`}>
          Send the card
        </button>
        <button
          type="button"
          onClick={() => void copyLink()}
          className="mt-sm inline-flex min-h-11 items-center text-base font-medium text-amber hover:text-warm-white"
        >
          Copy the link
        </button>
        <p role="status" className="text-base text-cream">
          {status}
        </p>
        {linkByHand !== null && (
          <>
            <label htmlFor={fieldId} className="mt-md block text-sm font-medium text-cream">
              Link to the card
            </label>
            <textarea
              id={fieldId}
              readOnly
              rows={3}
              value={linkByHand}
              autoFocus
              onFocus={(event) => event.currentTarget.select()}
              className={`mt-sm w-full resize-none break-all rounded-control border bg-charcoal px-md py-sm text-base text-cream ${outlinedBoundaryClasses}`}
            />
          </>
        )}
      </div>
    </section>
  );
}
