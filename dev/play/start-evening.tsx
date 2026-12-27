// ABOUTME: The play page's start button: the app's own StartButton, wired to the phone it sits in
// ABOUTME: instead of to the browser's one evening.
import { useContext } from "react";
import { StartButton } from "@/components/evening/start-button";
import { PhoneContext } from "./phone-context";

export function StartEvening({
  label = "Start on two phones",
  secondary,
}: {
  label?: string;
  secondary?: boolean;
}) {
  const phone = useContext(PhoneContext);
  if (phone === null) throw new Error("This button is not inside a phone");
  return (
    <StartButton
      label={label}
      secondary={secondary}
      start={() => phone.client.start()}
      onStarted={() => phone.visit("/evening")}
      signedIn={phone.state.user !== null}
      onUseAccount={() => phone.visit("/tonight")}
    />
  );
}
