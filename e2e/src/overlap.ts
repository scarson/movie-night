// ABOUTME: Sends overlapping requests that differ only in their address, and looks for replies meant for another visitor.
// ABOUTME: Usage: npx tsx src/overlap.ts --base URL. Exits 1 when any reply carries another request's query.
import { parseArgs } from "node:util";

const PAGES = ["/", "/join", "/evening", "/privacy"];
const ROUNDS = 40;
const AT_ONCE = 12;

const { values } = parseArgs({ options: { base: { type: "string" } } });
if (!values.base) throw new Error("Give --base URL");
let mixedAnywhere = 0;
for (const page of PAGES) {
  let mixed = 0;
  let example = "";
  for (let round = 0; round < ROUNDS; round++) {
    const marks = Array.from({ length: AT_ONCE }, (_, i) => `r${round}n${i}x`);
    const replies = await Promise.all(marks.map(async (mark) => (await fetch(`${values.base}${page}?mark=${mark}`)).text()));
    replies.forEach((text, i) => {
      const stranger = marks.find((mark, j) => j !== i && text.includes(mark));
      if (!stranger) return;
      mixed++;
      example ||= `the request marked ${marks[i]} was answered with ${stranger}`;
    });
  }
  mixedAnywhere += mixed;
  console.log(`${page}: ${mixed} of ${ROUNDS * AT_ONCE} replies carried another request's query${example ? `; ${example}` : ""}`);
}
process.exitCode = mixedAnywhere > 0 ? 1 : 0;
