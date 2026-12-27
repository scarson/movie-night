// ABOUTME: Plays one evening over plain HTTP under a home-network style name, where browsers withhold secure-only features.
// ABOUTME: Usage: npx tsx src/plain-http.ts [--port 8787]. Two real phones on Wi-Fi reach a local server this way.
import { parseArgs } from "node:util";
import { chromium } from "playwright";

const { values } = parseArgs({ options: { port: { type: "string", default: "8787" } } });
const base = `http://sofa.test:${values.port}`;
const browser = await chromium.launch({ args: ["--host-resolver-rules=MAP sofa.test 127.0.0.1"] });
try {
  const phone = async () => (await browser.newContext({ viewport: { width: 375, height: 667 } })).newPage();
  const [a, b] = [await phone(), await phone()];
  await a.goto(base);
  if (await a.evaluate(() => window.isSecureContext)) throw new Error("This page counts as secure, so the check proves nothing");
  await a.getByRole("button", { name: "Start on two phones" }).click();
  await a.getByRole("button", { name: "Copy link" }).click();
  const link = (await a.locator(".select-all").innerText()).trim();
  if (!link.startsWith(`${base}/join#`)) throw new Error(`The link points elsewhere: ${link.split("#")[0]}`);
  await b.goto(link);
  for (const page of [a, b]) {
    for (const answer of ["Make me laugh", "A normal film", "Something well known", "I'm up for anything"]) {
      await page.getByRole("button", { name: answer }).click({ delay: 20 });
      await page.waitForTimeout(500);
    }
  }
  const films = await Promise.all(
    [a, b].map(async (page) => {
      await page.getByRole("button", { name: "Send the card" }).waitFor();
      return page.locator("h1").innerText();
    })
  );
  if (films[0] !== films[1]) throw new Error(`Different films: ${films.join(" and ")}`);
  await a.getByRole("button", { name: "Send the card" }).click();
  await a.getByLabel("Link to the card").waitFor();
  console.log(`PASS over plain HTTP: both phones show ${films[0]}, and both links can be copied by hand`);
} finally {
  await browser.close();
}
