// ABOUTME: Tells the screens inside a phone frame on the play page which phone they are on.
import { createContext } from "react";
import type { PlayPhone } from "./play-phone";

export const PhoneContext = createContext<PlayPhone | null>(null);
