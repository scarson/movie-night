// ABOUTME: What the harness needs from behind the app: moving time, signed-in people, and counting rows.
// ABOUTME: LocalWorld does it in the local D1 file; the self-tests supply their own.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";
import type { BrowserContext } from "playwright";

export interface Person {
  id: string;
  name: string;
  email: string;
}

export interface World {
  /** Makes the code too old to join with, without waiting. */
  expireCode(code: string): Promise<void>;
  /** Moves the whole evening back, as if this were the next day. */
  ageEvening(code: string, hours: number): Promise<void>;
  createPerson(): Promise<Person>;
  /** Gives the browser the cookies a completed Google sign-in would have left. */
  signIn(context: BrowserContext, person: Person): Promise<void>;
  keptEvenings(person: Person): Promise<number>;
  /** Tables and columns that still name this person. */
  tracesOf(person: Person): Promise<string[]>;
  countRows(): Promise<Record<string, number>>;
  close(): void;
}

const DAY_MS = 86_400_000;
const D1_FOLDER = ".wrangler/state/v3/d1/miniflare-D1DatabaseObject";

interface AuthModule {
  createJWT(claims: { userId: string; email: string }, secret: string): Promise<string>;
  sha256(value: string): Promise<string>;
}

export class LocalWorld implements World {
  private readonly db: DatabaseSync;
  private readonly repo: string;
  private readonly base: string;

  constructor(repo: string, base: string, file = findDatabase(repo)) {
    this.repo = repo;
    this.base = base;
    this.db = new DatabaseSync(file);
    // The server holds the same file open; wait for its writes instead of failing.
    this.db.exec("PRAGMA busy_timeout = 10000; PRAGMA foreign_keys = ON;");
  }

  async expireCode(code: string): Promise<void> {
    const past = new Date(Date.now() - 60_000).toISOString();
    this.mustChange(this.db.prepare("UPDATE guest_evenings SET code_expires_at = ? WHERE code = ?").run(past, code).changes, code);
  }

  async ageEvening(code: string, hours: number): Promise<void> {
    const row = this.db.prepare("SELECT id, code_expires_at, created_at, expires_at, ended_at, reveal_at FROM guest_evenings WHERE code = ?").get(code) as Record<string, string | null> | undefined;
    if (!row) throw new Error(`No evening has the code the page showed (${code})`);
    const back = (value: string | null) => (value ? new Date(Date.parse(value) - hours * 3_600_000).toISOString() : null);
    this.db
      .prepare("UPDATE guest_evenings SET code_expires_at = ?, created_at = ?, expires_at = ?, ended_at = ?, reveal_at = ? WHERE id = ?")
      .run(back(row.code_expires_at), back(row.created_at), back(row.expires_at), back(row.ended_at), back(row.reveal_at), row.id);
  }

  async createPerson(): Promise<Person> {
    const id = `blind-${randomUUID()}`;
    const person = { id, name: `Blindtest ${id.slice(6, 14)}`, email: `${id}@example.test` };
    this.db
      .prepare("INSERT INTO users (id, google_id, email, name, avatar_url, created_at) VALUES (?, ?, ?, ?, NULL, ?)")
      .run(id, `google-${id}`, person.email, person.name, new Date().toISOString());
    return person;
  }

  async signIn(context: BrowserContext, person: Person): Promise<void> {
    const auth = (await import(pathToFileURL(join(this.repo, "src/lib/auth.ts")).href)) as AuthModule;
    const session = await auth.createJWT({ userId: person.id, email: person.email }, readSecret(this.repo));
    const refresh = randomUUID();
    const now = Date.now();
    this.db
      .prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)")
      .run(await auth.sha256(refresh), person.id, new Date(now + 30 * DAY_MS).toISOString(), new Date(now).toISOString());
    const cookie = { url: this.base, httpOnly: true, sameSite: "Lax" as const };
    await context.addCookies([
      { name: "mn-session", value: session, ...cookie },
      { name: "mn-refresh", value: refresh, ...cookie },
    ]);
  }

  async keptEvenings(person: Person): Promise<number> {
    return (this.db.prepare("SELECT COUNT(*) AS n FROM guest_seats WHERE user_id = ?").get(person.id) as { n: number }).n;
  }

  async tracesOf(person: Person): Promise<string[]> {
    const found: string[] = [];
    for (const table of this.tables()) {
      const columns = this.db.prepare(`PRAGMA table_info("${table}")`).all() as { name: string; type: string }[];
      for (const { name, type } of columns) {
        if (type !== "TEXT") continue;
        const { n } = this.db
          .prepare(`SELECT COUNT(*) AS n FROM "${table}" WHERE instr("${name}", ?) OR instr("${name}", ?) OR instr("${name}", ?)`)
          .get(person.id, person.email, person.name) as { n: number };
        if (n > 0) found.push(`${table}.${name}`);
      }
    }
    return found;
  }

  async countRows(): Promise<Record<string, number>> {
    return Object.fromEntries(this.tables().map((t) => [t, (this.db.prepare(`SELECT COUNT(*) AS n FROM "${t}"`).get() as { n: number }).n]));
  }

  close(): void {
    this.db.close();
  }

  private tables(): string[] {
    const rows = this.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '\\_cf%' ESCAPE '\\' AND name NOT LIKE 'd1\\_%' ESCAPE '\\'").all();
    return (rows as { name: string }[]).map((r) => r.name);
  }

  private mustChange(changes: number | bigint, code: string): void {
    if (Number(changes) !== 1) throw new Error(`No evening has the code the page showed (${code})`);
  }
}

export function findDatabase(repo: string): string {
  const folder = join(repo, D1_FOLDER);
  if (!existsSync(folder)) throw new Error(`No local database under ${folder}. Run the app's migrate:local first.`);
  const holding = readdirSync(folder)
    .filter((f) => f.endsWith(".sqlite") && f !== "metadata.sqlite")
    .map((f) => join(folder, f))
    .filter((file) => {
      const db = new DatabaseSync(file, { readOnly: true });
      try {
        return !!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'guest_evenings'").get();
      } finally {
        db.close();
      }
    });
  if (holding.length !== 1) throw new Error(`Expected one local database with guest evenings, found ${holding.length}`);
  return holding[0];
}

/** The local signing secret. Its value is never logged. */
function readSecret(repo: string): string {
  const line = readFileSync(join(repo, ".dev.vars"), "utf8").split(/\r?\n/).find((l) => /^\s*JWT_SECRET\s*=/.test(l));
  if (!line) throw new Error("JWT_SECRET is missing from .dev.vars");
  return line.slice(line.indexOf("=") + 1).trim().replace(/^(["'])(.*)\1$/, "$2");
}
