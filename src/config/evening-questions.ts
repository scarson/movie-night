// ABOUTME: The four questions of a guest evening and their answers, in the order they are asked.
// ABOUTME: Each is one tap, and each is here because it changes which film is picked.

import type { EveningAnswers } from "@/types/evening";

export interface EveningQuestion<K extends keyof EveningAnswers = keyof EveningAnswers> {
  id: K;
  prompt: string;
  options: readonly { value: EveningAnswers[K]; label: string }[];
}

const question = <K extends keyof EveningAnswers>(q: EveningQuestion<K>) => q;

export const EVENING_QUESTIONS = [
  question({
    id: "mood",
    prompt: "What are you in the mood for?",
    options: [
      { value: "laugh", label: "Make me laugh" },
      { value: "warm", label: "Something warm" },
      { value: "guess", label: "Keep me guessing" },
      { value: "shake", label: "Shake me up" },
    ],
  }),
  question({
    id: "length",
    prompt: "How long can you stay awake?",
    options: [
      { value: "short", label: "Keep it short" },
      { value: "medium", label: "A normal film" },
      { value: "long", label: "As long as it takes" },
    ],
  }),
  question({
    id: "familiarity",
    prompt: "How far from the usual?",
    options: [
      { value: "familiar", label: "Something well known" },
      { value: "different", label: "A little different" },
      { value: "surprise", label: "Surprise me" },
    ],
  }),
  question({
    id: "veto",
    prompt: "Anything you can't face tonight?",
    options: [
      { value: "scary", label: "Nothing scary" },
      { value: "sad", label: "Nothing sad" },
      { value: "subtitles", label: "No subtitles" },
      { value: "none", label: "I'm up for anything" },
    ],
  }),
] as const;
