// ABOUTME: Decides which evening is played in which place of a run, from the seed alone.
// ABOUTME: The same arguments always give the same plan, which is what makes a run resumable.
import { seeded } from "./random.ts";

export interface Slot {
  id: string;
  scenario: string;
  seed: number;
}

export interface Weighted {
  name: string;
  share: number;
}

/** In a run this long every special kind is played at least this often. */
export const LONG_RUN = 2_000;
export const LEAST_OF_EACH = 60;

export function makePlan(scenarios: Weighted[], evenings: number, seed: number, only: string[] = []): Slot[] {
  const unknown = only.filter((name) => !scenarios.some((s) => s.name === name));
  if (unknown.length > 0) throw new Error(`No scenario called ${unknown.join(", ")}. There are: ${scenarios.map((s) => s.name).join(", ")}`);
  const random = seeded(seed);
  const names: string[] = [];
  if (only.length > 0) {
    for (let i = 0; i < evenings; i++) names.push(only[i % only.length]);
  } else {
    const specials = scenarios.filter((s) => s.share > 0);
    for (const { name, share } of specials) {
      const wanted = Math.round(share * evenings);
      const least = evenings >= LONG_RUN ? LEAST_OF_EACH : 1;
      names.push(...Array<string>(Math.max(least, wanted)).fill(name));
    }
    const plain = scenarios.find((s) => s.share === 0)!;
    while (names.length < evenings) names.push(plain.name);
  }
  return random.shuffle(names).map((scenario, i) => ({ id: String(i + 1).padStart(5, "0"), scenario, seed: Math.floor(random.next() * 2 ** 31) }));
}
