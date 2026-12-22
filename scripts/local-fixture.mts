// ABOUTME: Fills a LOCAL D1 with people, a group and a small invented catalog, and mints signed-in
// ABOUTME: sessions for them, so every authenticated screen can be opened without Google or TMDB.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createJWT, REFRESH_EXPIRY_DAYS, sha256 } from "../src/lib/auth";
import { fixtureStatements, FIXTURE_USERS } from "./local-fixture-lib";
import { parseDevVars, sqlQuote } from "./seed-lib";

const DATABASE = "movie-night-db";
const DAY_MS = 86_400_000;

function readJwtSecret(): string {
  let content: string;
  try {
    content = readFileSync(".dev.vars", "utf-8");
  } catch {
    throw new Error("No .dev.vars here. Copy .dev.vars.example to .dev.vars; dummy values are fine locally.");
  }
  const secret = parseDevVars(content).JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET is missing from .dev.vars");
  return secret;
}

async function main(): Promise<void> {
  // No target flag exists on purpose: this deletes and rewrites rows, and the
  // only database it may ever do that to is the one on this machine.
  if (process.argv.length > 2) throw new Error("local-fixture takes no arguments and only ever targets --local");

  const secret = readJwtSecret();
  const now = new Date();
  const statements = fixtureStatements(now);
  const signedIn = [];

  for (const user of FIXTURE_USERS) {
    const jwt = await createJWT({ userId: user.id, email: user.email }, secret);
    const refresh = crypto.randomUUID();
    const expiresAt = new Date(now.getTime() + REFRESH_EXPIRY_DAYS * DAY_MS).toISOString();
    statements.push(
      `INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (${[
        await sha256(refresh),
        user.id,
        expiresAt,
        now.toISOString(),
      ]
        .map(sqlQuote)
        .join(", ")});`
    );
    signedIn.push({ userId: user.id, name: user.name, jwt, refresh });
  }

  const file = join(mkdtempSync(join(tmpdir(), "movie-night-fixture-")), "fixture.sql");
  writeFileSync(file, statements.join("\n"));
  execFileSync("npx", ["wrangler", "d1", "execute", DATABASE, "--local", `--file=${file}`], {
    stdio: ["ignore", "ignore", "inherit"],
  });

  // JSON on stdout so a browser script can consume it; each `cookies` string can
  // also be pasted into a page's console by hand.
  console.log(
    JSON.stringify(
      signedIn.map((s) => ({
        ...s,
        cookies: `document.cookie='mn-session=${s.jwt}; path=/'; document.cookie='mn-refresh=${s.refresh}; path=/';`,
      })),
      null,
      2
    )
  );
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
