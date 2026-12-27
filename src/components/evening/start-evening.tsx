// ABOUTME: "Start on two phones" for any page of the app — one tap makes an evening and opens it.
// ABOUTME: Wires StartButton to the browser's client, the router and Google sign-in.
"use client";

import { useRouter } from "next/navigation";
import { StartButton } from "@/components/evening/start-button";
import { useAuth } from "@/hooks/use-auth";
import { browserEveningClient } from "@/lib/evening-client";

export function StartEvening({
  label = "Start on two phones",
  secondary,
}: {
  label?: string;
  secondary?: boolean;
}) {
  const router = useRouter();
  const { user, signIn } = useAuth();
  return (
    <StartButton
      label={label}
      secondary={secondary}
      start={() => {
        // Fetched alongside the request, so the next page is ready when the reply is.
        router.prefetch("/evening");
        return browserEveningClient.start();
      }}
      onStarted={() => router.push("/evening")}
      signedIn={user !== null}
      onUseAccount={() => (user === null ? signIn("/tonight") : router.push("/tonight"))}
    />
  );
}
