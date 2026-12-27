// ABOUTME: What the guest evening routes share — reading the phone's key and answers from a request,
// ABOUTME: and replying with a view or a refusal, never cached, with the key in an HttpOnly cookie.

import { NextResponse, type NextRequest } from "next/server";
import { EVENING_LIFETIME_MS } from "@/lib/guest-evenings";
import {
  FAMILIARITIES,
  LENGTHS,
  MOODS,
  VETOES,
  type EveningAnswers,
  type EveningRefusal,
  type EveningView,
} from "@/types/evening";

export const GUEST_COOKIE = "mn-guest";

/** crypto.randomUUID()'s shape: 122 random bits, made by the phone. */
const KEY_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Evenings the whole app may start in an hour when GUEST_EVENINGS_PER_HOUR is not set. */
const DEFAULT_EVENINGS_PER_HOUR = 300;

export function parseKey(value: unknown): string | null {
  return typeof value === "string" && KEY_SHAPE.test(value) ? value : null;
}

export function cookieKey(request: NextRequest): string | null {
  return parseKey(request.cookies.get(GUEST_COOKIE)?.value);
}

function oneOf<T extends string>(allowed: readonly T[], value: unknown): T | null {
  return allowed.find((item) => item === value) ?? null;
}

/** The four answers, or null if any is missing or not one of the app's own. */
export function parseAnswers(value: unknown): EveningAnswers | null {
  if (value === null || typeof value !== "object") return null;
  const given = value as Record<string, unknown>;
  const length = oneOf(LENGTHS, given.length);
  const mood = oneOf(MOODS, given.mood);
  const familiarity = oneOf(FAMILIARITIES, given.familiarity);
  const veto = oneOf(VETOES, given.veto);
  if (length === null || mood === null || familiarity === null || veto === null) return null;
  return { length, mood, familiarity, veto };
}

/** 0 is a real setting: it closes the feature. */
export function eveningsPerHour(env: { GUEST_EVENINGS_PER_HOUR?: string }): number {
  const configured = Number.parseInt(env.GUEST_EVENINGS_PER_HOUR ?? "", 10);
  return Number.isNaN(configured) ? DEFAULT_EVENINGS_PER_HOUR : configured;
}

const REFUSAL_STATUS: Record<EveningRefusal, number> = {
  bad_request: 400,
  sign_in: 401,
  code_not_open: 404,
  no_evening: 404,
  slow_down: 429,
  failed: 500,
  busy: 503,
};

export function refuse(refusal: EveningRefusal): NextResponse {
  return NextResponse.json(
    { refusal },
    { status: REFUSAL_STATUS[refusal], headers: { "Cache-Control": "no-store" } }
  );
}

export function reply(view: EveningView): NextResponse {
  return NextResponse.json(view, { headers: { "Cache-Control": "no-store" } });
}

/** Hands the phone its key to hold, or takes it back when `key` is null. */
export function setGuestCookie(request: NextRequest, response: NextResponse, key: string | null): void {
  response.cookies.set(GUEST_COOKIE, key ?? "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: request.url.startsWith("https://"),
    maxAge: key === null ? 0 : EVENING_LIFETIME_MS / 1000,
  });
}

/**
 * Runs a route body. A failure is logged by name and message only: no key, code
 * or answer is ever part of either.
 */
export async function guarded(route: string, body: () => Promise<NextResponse>): Promise<NextResponse> {
  try {
    return await body();
  } catch (err) {
    console.error(`${route}:`, err instanceof Error ? err.message : "unknown error");
    return refuse("failed");
  }
}
