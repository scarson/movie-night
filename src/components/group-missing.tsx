// ABOUTME: The screen /quick and /ritual show for a group id the visitor can't use —
// ABOUTME: one they have left, or one that never existed. The hub is the way out.
import Link from "next/link";
import { primaryButtonClasses } from "@/components/control-classes";

export function GroupMissing() {
  return (
    <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[680px] px-md pb-4xl pt-2xl">
      <h1 className="font-display text-[1.75rem]/[1.2] font-extrabold italic text-warm-white">
        We can&apos;t find that group
      </h1>
      <p role="alert" className="mt-md max-w-[62ch] text-base text-cream">
        It either doesn&apos;t exist or you&apos;re not in it anymore. Pick who&apos;s
        watching and start from there.
      </p>
      <Link href="/tonight" className={`${primaryButtonClasses} mt-xl w-fit`}>
        Back to tonight
      </Link>
    </main>
  );
}
