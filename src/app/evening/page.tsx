// ABOUTME: /evening — this phone's evening, whatever stage it is at. Nobody signs in to be here.
// ABOUTME: Supplies the browser's client, navigation and sign-in to the Evening component.
"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Evening } from "@/components/evening/evening";
import { useAuth } from "@/hooks/use-auth";
import { browserEveningClient } from "@/lib/evening-client";

/** Its own component because useSearchParams needs a Suspense boundary to keep the page static. */
function ThisPhonesEvening() {
  const router = useRouter();
  const { user, loading, signIn } = useAuth();
  const keepOnArrival = useSearchParams().get("keep") === "1";
  const [initialView] = useState(() => browserEveningClient.recentView());

  return (
    <Evening
      client={browserEveningClient}
      initialView={initialView}
      account={user !== null ? "signed-in" : loading ? "unknown" : "signed-out"}
      onSignIn={() => signIn("/evening?keep=1")}
      onUseAccount={() => (user === null ? signIn("/tonight") : router.push("/tonight"))}
      onLeave={() => router.push("/")}
      keptHref="/evenings"
      keepOnArrival={keepOnArrival}
      onKeepSettled={() => window.history.replaceState(null, "", "/evening")}
    />
  );
}

export default function EveningPage() {
  return (
    <main id="main" tabIndex={-1}>
      <Suspense fallback={null}>
        <ThisPhonesEvening />
      </Suspense>
    </main>
  );
}
