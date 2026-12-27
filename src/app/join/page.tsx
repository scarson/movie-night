// ABOUTME: /join — where the QR code leads. Takes the code from the link's fragment, which no
// ABOUTME: server ever sees, joins at once, and opens /evening on the first question.
"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { JoinScreen } from "@/components/evening/join-screen";
import { screenClasses, screenHeadingClasses } from "@/components/evening/screen";
import { StartEvening } from "@/components/evening/start-evening";
import { useEveningHint } from "@/hooks/use-evening-hint";
import { browserEveningClient, tidyCode } from "@/lib/evening-client";

const codeInAddress = (): string | null => tidyCode(window.location.hash) || null;

/** The code would otherwise stay in the address bar, the history and any screenshot. */
function clearAddress(): void {
  if (window.location.hash === "") return;
  // The state is Next's own record of this page and has to survive.
  window.history.replaceState(window.history.state, "", window.location.pathname);
}

function Join() {
  const router = useRouter();
  const hasEvening = useEveningHint();
  // A reload after the address was cleared finds the code where the client keeps it.
  const [arrival, setArrival] = useState(() => ({
    code: codeInAddress() ?? browserEveningClient.pendingJoin(),
    count: 0,
  }));

  useEffect(() => {
    clearAddress();
    // Fetched alongside the join, so the questions are ready when the reply is.
    router.prefetch("/evening");
    const onHashChange = () => {
      const code = codeInAddress();
      if (code === null) return;
      setArrival(({ count }) => ({ code, count: count + 1 }));
      clearAddress();
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [router]);

  return (
    <JoinScreen
      key={arrival.count}
      client={browserEveningClient}
      arrivedWith={arrival.code}
      onJoined={() => router.replace("/evening")}
      returnHref={hasEvening ? "/evening" : undefined}
    >
      <StartEvening secondary label="Start your own" />
    </JoinScreen>
  );
}

const never = () => () => {};

export default function JoinPage() {
  // The prerendered page cannot know the fragment, so it shows only the heading
  // both outcomes share.
  const inBrowser = useSyncExternalStore(never, () => true, () => false);
  return (
    <main id="main" tabIndex={-1}>
      {inBrowser ? (
        <Join />
      ) : (
        <div className={screenClasses}>
          <h1 className={screenHeadingClasses}>Join an evening</h1>
        </div>
      )}
    </main>
  );
}
