// ABOUTME: Opens the card made at the end of an evening and collects everything it could tell a stranger.
// ABOUTME: The link is also fetched with no cookies, as another couple's phone or a chat preview would.
import type { Evening, Seat } from "./evening.ts";
import { Expected, type Phone } from "./phone.ts";
import { WORDS } from "./screen.ts";
import { until, type Received } from "./types.ts";

export interface Card {
  /** The address meant for another couple. */
  link: string;
  /** Words on the card as a person sees them. */
  text: string;
  /** Every byte the card exposes: page, metadata, addresses, share text. */
  exposed: Received[];
}

export async function openCard(evening: Evening, seat: Seat, phone: Phone): Promise<Card> {
  const nodes = await phone.tree();
  const region = nodes.find((n) => n.role === "region" && WORDS.card.test(n.name));
  if (!evening.films[seat]?.hasCard || !region) throw new Expected("No card is offered with the film");
  const exposed: Received[] = [];
  const add = (kind: Received["kind"], source: string, value: string) => void exposed.push({ at: Date.now(), kind, source, text: value, shared: false });
  const place = phone.page.getByRole("region", { name: region.name, exact: true });
  const text = await place.innerText();
  add("screen", "the card", text);
  add("body", "the card's markup", await place.innerHTML());

  const controls = nodes.filter((n) => (n.role === "button" || n.role === "link") && n.within.some((w) => w === `region ${region.name}`));
  let link: string | null = null;
  for (const wanted of [WORDS.share, WORDS.copyLink]) {
    const node = controls.find((n) => wanted.test(n.name));
    if (!node) continue;
    const state = async () => `${await phone.clipboard()}|${phone.shared.length}`;
    const before = await state();
    await phone.tap({ role: node.role as "button" | "link", name: node.name }, { optional: true });
    const changed = await until(async () => (await state()) !== before, 5_000);
    // The two controls may give the same link, which leaves the clipboard as it was.
    if (!changed && !link) evening.notes.push(`"${node.name}" shared and copied nothing`);
    link = /https?:\/\/[^\s"}]+/.exec(`${phone.shared.at(-1) ?? ""} ${await phone.clipboard()}`)?.[0] ?? link;
  }
  if (!link) throw new Expected("The card has no link to send to another couple");
  add("url", "card link", link);
  for (const payload of phone.shared) add("body", "share sheet", payload);
  await fetchAsStranger(evening, link, add);
  return { link, text, exposed };
}

async function fetchAsStranger(evening: Evening, link: string, add: (kind: Received["kind"], source: string, value: string) => void): Promise<void> {
  const headers = { "cf-connecting-ip": evening.setup.address, "user-agent": "link-preview" };
  if (new URL(link).origin !== new URL(evening.setup.base).origin) throw new Expected(`The card links to another site: ${new URL(link).origin}`);
  const page = await fetch(link, { headers });
  const html = await page.text();
  add("body", "card link, no cookies", html);
  const images = [...html.matchAll(/<meta[^>]+(?:og|twitter):image(?::url)?"[^>]*content="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, "&"));
  for (const image of new Set(images)) {
    add("url", "card preview image address", image);
    // The page names its image by the address it thinks it has; only this app's own server is ever asked.
    const reply = await fetch(new URL(new URL(image, link).pathname, evening.setup.base), { headers });
    const type = reply.headers.get("content-type") ?? "";
    // Words drawn into a bitmap cannot be read here; an SVG's can.
    if (type.includes("svg") || type.includes("text")) add("body", "card preview image", await reply.text());
    else evening.notes.push(`Card preview image is ${type || "of unknown type"} (${reply.status}); its drawn words were not read`);
  }
}
