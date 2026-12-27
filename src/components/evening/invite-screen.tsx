// ABOUTME: What the first phone shows while it waits for the second — a QR code to scan, the same
// ABOUTME: code to type, and a link to copy. The screen moves on by itself when someone joins.
"use client";

import { useState } from "react";
import { compactOutlinedButtonClasses } from "@/components/control-classes";
import { QrCode } from "@/components/evening/qr-code";
import { ScreenHeading, screenClasses } from "@/components/evening/screen";

export function InviteScreen({
  code,
  link,
  onLeave,
}: {
  code: string;
  link: string;
  /** Resolves to false when the evening could not be ended. */
  onLeave: () => Promise<boolean>;
}) {
  const [copied, setCopied] = useState<"no" | "yes" | "blocked">("no");
  const [leaving, setLeaving] = useState<"no" | "pending" | "failed">("no");
  const typedAddress = link.replace(/^https?:\/\//, "").replace(/#.*$/, "");

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied("yes");
    } catch {
      setCopied("blocked");
    }
  };

  const leave = async () => {
    if (leaving === "pending") return;
    setLeaving("pending");
    if (!(await onLeave())) setLeaving("failed");
  };

  return (
    <div className={screenClasses}>
      <ScreenHeading>Point the other phone&apos;s camera here.</ScreenHeading>
      <div className="mt-lg max-w-[280px]">
        <QrCode text={link} label="QR code that opens this evening on the other phone. The code below does the same." />
      </div>

      <p className="mt-xl max-w-[42ch] text-base text-ash">
        No camera? On that phone, go to <span className="break-all text-cream">{typedAddress}</span> and type this
        code:
      </p>
      <p className="mt-xs text-[2.5rem]/[1.2] font-bold tabular-nums tracking-wider text-warm-white">
        <span aria-hidden="true">
          {code.slice(0, 3)} {code.slice(3)}
        </span>
        <span className="sr-only">{code.split("").join(", ")}</span>
      </p>
      <p className="mt-xs text-sm text-ash">It works for one other phone, for ten minutes.</p>

      <div className="mt-lg flex flex-wrap items-center gap-md">
        <button type="button" onClick={() => void copy()} className={compactOutlinedButtonClasses}>
          Copy link
        </button>
        <button
          type="button"
          onClick={() => void leave()}
          className="inline-flex min-h-11 items-center px-sm text-sm font-medium text-amber hover:text-warm-white"
        >
          Never mind
        </button>
      </div>
      <div role="status" className="mt-sm text-sm text-ash">
        {copied === "yes" && <p>Link copied.</p>}
        {copied === "blocked" && (
          <p>
            This browser won&apos;t copy for us. Here is the link:{" "}
            <span className="select-all break-all text-cream">{link}</span>
          </p>
        )}
      </div>
      {leaving === "failed" && (
        <p role="alert" className="mt-sm max-w-[42ch] text-sm text-cream">
          We couldn&apos;t end the evening just now. Check your connection and try again.
        </p>
      )}
    </div>
  );
}
