// ABOUTME: A watcher that runs inside the page and reports, on this machine's clock, what became visible and when.
// ABOUTME: Film timing and the gap between two phones are read from it afterwards, so no polling delay is in them.

export interface Sighting {
  at: number;
  path: string;
  headings: string[];
  text: string;
}

/** Name of the function the page calls to hand a sighting to Node. */
export const REPORT = "__blindTestsReport";

/** Runs in the page before any of its own scripts. Must not refer to anything outside itself. */
export function watchVisibleText(reportName: string): void {
  if (window.top !== window) return;
  const report = (window as unknown as Record<string, (entry: unknown) => void>)[reportName];
  if (!report) return;
  let last = "";
  const visible = (element: Element) => element.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const look = () => {
    if (!document.body) return;
    const headings = [...document.querySelectorAll("h1, h2, h3, legend, [role=heading]")]
      .filter(visible)
      .map((h) => (h.textContent ?? "").trim())
      .filter(Boolean);
    const main = document.querySelector("main") ?? document.body;
    const text = (main as HTMLElement).innerText.slice(0, 4000);
    const key = `${location.pathname}\n${headings.join("\n")}\n${text}`;
    if (key === last) return;
    last = key;
    report({ at: Date.now(), path: location.pathname, headings, text });
  };
  // The interval catches fades, which change what is visible without changing the document.
  setInterval(look, 50);
  const start = () => {
    new MutationObserver(look).observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true });
    look();
  };
  if (document.documentElement) start();
  else document.addEventListener("readystatechange", start, { once: true });
}

export function firstSighting(sightings: Sighting[], heading: string, after = 0): number | null {
  const wanted = normal(heading);
  return sightings.find((s) => s.at >= after && s.headings.some((h) => normal(h) === wanted))?.at ?? null;
}

/** The run of different screens a person met, named by their first heading. */
export function screensMet(sightings: Sighting[]): string[] {
  const met: string[] = [];
  for (const sighting of sightings) {
    const name = sighting.headings[0];
    if (name && met.at(-1) !== name) met.push(name);
  }
  return met;
}

const normal = (value: string) => value.replace(/\s+/g, " ").trim().toLowerCase();
