// ABOUTME: The steps after the film that need an account: keeping the evening, and deleting the account later.
// ABOUTME: The browser cannot reach Google (see browser.ts). The real leg between leaving for Google and coming back is untested.
import { Expected, type Phone } from "./phone.ts";
import { WORDS } from "./screen.ts";
import { sleep, until } from "./types.ts";
import type { Person, World } from "./world.ts";

/**
 * Follows the offer to keep the evening as far as Google's door, then arrives back signed in at the address
 * the app itself asked to return to.
 */
export async function keepEvening(phone: Phone, world: World): Promise<Person> {
  const offer = await until(async () => (await phone.tree()).find((n) => (n.role === "button" || n.role === "link") && (WORDS.keep.test(n.name) || WORDS.signIn.test(n.name))), 10_000);
  if (!offer) throw new Expected("No offer to keep the evening after the film");
  const before = phone.recorder.sent.length;
  await phone.tap({ role: offer.role as "button" | "link", name: offer.name }, { optional: true });

  const leaving = await until(async () => phone.recorder.sent.slice(before).find((s) => new URL(s.url).pathname.startsWith("/api/auth/google")), 10_000);
  if (!leaving) throw new Expected(`"${offer.name}" did not lead to Google sign-in`);
  const atGoogle = await until(async () => phone.recorder.foreignRequests.some((url) => new URL(url).hostname === "accounts.google.com"), 10_000);
  if (!atGoogle) throw new Expected(`"${offer.name}" did not go on to Google`);
  // Coming back must not race the browser's own page about not reaching Google.
  await until(async () => phone.page.url().startsWith("chrome-error:"), 5_000);
  const returnTo = new URL(leaving.url).searchParams.get("returnTo") ?? (await returnAddressInCookies(phone));
  if (!returnTo) throw new Expected("The app gave no address to come back to after Google, so the evening would be lost");

  const person = await world.createPerson();
  await world.signIn(phone.context, person);
  await phone.goto(returnTo);
  const kept = await until(async () => (await world.keptEvenings(person)) > 0, 5_000);
  if (!kept) {
    // Some designs ask once more on return.
    const again = (await phone.tree()).find((n) => n.role === "button" && WORDS.keep.test(n.name));
    if (again) await phone.tap({ role: "button", name: again.name }, { optional: true });
    if (!(await until(async () => (await world.keptEvenings(person)) > 0, 10_000))) throw new Expected("Signed in and came back, but the evening is not in the account");
  }
  return person;
}

async function returnAddressInCookies(phone: Phone): Promise<string | null> {
  for (const cookie of await phone.context.cookies()) {
    const value = decodeURIComponent(cookie.value);
    if (/^\/[a-z]/i.test(value)) return value;
    const inJson = /"returnTo"\s*:\s*"(\/[^"]*)"/.exec(value);
    if (inJson) return inJson[1];
  }
  return null;
}

/** Deletes the account through its own screen, typing the confirmation that screen asks for. */
export async function deleteAccount(phone: Phone, world: World, person: Person): Promise<void> {
  await phone.goto("/profile");
  const open = await until(async () => (await phone.tree()).find((n) => n.role === "button" && /delete/i.test(n.name)), 15_000);
  if (!open) throw new Expected("No way to delete the account on the profile page");
  // The profile above it is still loading when the button first appears.
  await sleep(1_000);
  await phone.tap({ role: "button", name: open.name }, { optional: true });
  const field = await until(async () => (await phone.tree()).find((n) => n.role === "textbox" && /delete/i.test(n.name)), 3_000);
  if (field) {
    await phone.tap({ role: "textbox", name: field.name }, { optional: true });
    await phone.page.keyboard.type("delete", { delay: 20 });
    const typed = await phone.locate({ role: "textbox", name: field.name }).inputValue();
    if (typed !== "delete") throw new Expected(`The confirmation field holds "${typed}" after typing "delete"`);
  }
  const confirm = await until(async () => (await phone.tree()).filter((n) => n.role === "button" && /delete/i.test(n.name) && !n.states.includes("disabled")).at(-1), 3_000);
  const buttons = async () => (await phone.tree()).filter((n) => /delete/i.test(n.name)).map((n) => `${n.role} "${n.name}" ${n.states.join(" ")}`).join(", ");
  if (!field || !confirm) throw new Expected(`The delete confirmation could not be completed; on screen: ${await buttons()}`);
  const sent = phone.recorder.sent.length;
  await phone.tap({ role: "button", name: confirm.name }, { optional: true });
  if (!(await until(async () => phone.sentSince(sent), 5_000))) throw new Expected(`"${confirm.name}" was tapped and nothing was sent; on screen: ${await buttons()}`);
  const gone = await until(async () => (await world.tracesOf(person)).length === 0, 10_000, 250);
  if (!gone) throw new Expected(`After deleting the account, the person is still named in ${(await world.tracesOf(person)).join(", ")}`);
}
