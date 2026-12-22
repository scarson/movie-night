// ABOUTME: In-memory D1Database implementation backed by node:sqlite (DatabaseSync).
// ABOUTME: Real SQL semantics (FK cascades, RETURNING) with zero new test dependencies.
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

/**
 * Concatenates every migration in migrations/, in filename order, so the fake's
 * schema always matches what a fresh remote database would have.
 */
export function loadMigration(): string {
  const dir = join(process.cwd(), "migrations");
  return readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => readFileSync(join(dir, f), "utf-8"))
    .join("\n");
}

/**
 * Cloudflare D1's hard limit on bound parameters per query. node:sqlite's own
 * default (SQLITE_MAX_VARIABLE_NUMBER = 999) is far higher, so without this
 * check the fake would silently accept queries that real D1 rejects — the exact
 * blind spot that let uncapped cross-member IN(...) lists ship. Enforcing it
 * here makes the fake honest, so any query binding >100 params fails a test.
 * See https://developers.cloudflare.com/d1/platform/limits/
 */
export const D1_MAX_BOUND_PARAMS = 100;

/**
 * Cloudflare D1's hard limit on a LIKE or GLOB pattern, in bytes. node:sqlite's
 * default is 50,000, so without this a search that builds its pattern from user
 * input passes every test and fails in production once someone types a long
 * title. Only LIKE is enforced; nothing here uses GLOB.
 * See https://developers.cloudflare.com/d1/platform/limits/
 */
export const D1_MAX_LIKE_PATTERN_BYTES = 50;

/** SQLite's own LIKE, on a connection of its own so the fakes can override theirs. */
const builtinLike = new DatabaseSync(":memory:");
const likeStatement = builtinLike.prepare("SELECT ? LIKE ? AS matched");
const likeEscapeStatement = builtinLike.prepare("SELECT ? LIKE ? ESCAPE ? AS matched");

/**
 * Replaces the connection's LIKE operator, which SQLite evaluates as
 * like(pattern, value[, escape]), with one that applies D1's pattern limit
 * and leaves the matching to the built-in.
 */
function enforceLikePatternLimit(db: DatabaseSync): void {
  db.function(
    "like",
    { deterministic: true, varargs: true },
    (pattern: SQLInputValue, value: SQLInputValue, escape?: SQLInputValue) => {
      if (Buffer.byteLength(String(pattern)) > D1_MAX_LIKE_PATTERN_BYTES) {
        throw new Error("D1_ERROR: LIKE or GLOB pattern too complex: SQLITE_ERROR");
      }
      const row =
        escape === undefined
          ? likeStatement.get(value, pattern)
          : likeEscapeStatement.get(value, pattern, escape);
      return (row as { matched: number | null }).matched;
    }
  );
}

/**
 * The database whose batch() is executing a statement, set only for the
 * synchronous part of that call. A statement reaches its own database through
 * any number of wrappers, so asking at execution finds a stray one that
 * inspecting the object handed to batch() would miss.
 */
let batchingDb: DatabaseSync | null = null;

class FakeD1PreparedStatement {
  constructor(
    private readonly db: DatabaseSync,
    private readonly sql: string,
    private readonly params: SQLInputValue[] = []
  ) {}

  bind(...values: unknown[]): FakeD1PreparedStatement {
    if (values.length > D1_MAX_BOUND_PARAMS) {
      throw new Error(
        `D1_ERROR: too many SQL variables (${values.length} > ${D1_MAX_BOUND_PARAMS})`
      );
    }
    return new FakeD1PreparedStatement(this.db, this.sql, values as SQLInputValue[]);
  }

  async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
    const stmt = this.db.prepare(this.sql);
    const row = stmt.get(...this.params) as Record<string, unknown> | undefined;
    if (row == null) return null;
    if (colName) return (row[colName] as T) ?? null;
    return row as T;
  }

  async all<T = Record<string, unknown>>(): Promise<{ results: T[]; success: true; meta: Record<string, unknown> }> {
    if (batchingDb !== null && batchingDb !== this.db) {
      throw new Error("createFakeD1: batch() received a statement prepared by a different database");
    }
    const stmt = this.db.prepare(this.sql);
    const rows = stmt.all(...this.params) as T[];
    return { results: rows, success: true, meta: {} };
  }

  async run<T = Record<string, unknown>>(): Promise<{
    results: T[];
    success: true;
    meta: { changes: number; last_row_id: number };
  }> {
    const stmt = this.db.prepare(this.sql);
    const result = stmt.run(...this.params);
    return {
      results: [],
      success: true,
      meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) },
    };
  }

  async raw<T = unknown[]>(): Promise<T[]> {
    const stmt = this.db.prepare(this.sql);
    const rows = stmt.all(...this.params) as Record<string, unknown>[];
    return rows.map((row) => Object.values(row)) as T[];
  }
}

/**
 * Builds an in-memory D1Database fake against a fresh :memory: SQLite database,
 * applying the given migration SQL and enabling foreign key enforcement (SQLite
 * defaults FKs to off; D1 enforces them, so the fake must opt in to match).
 */
export function createFakeD1(migrationSql: string): D1Database {
  const sqliteDb = new DatabaseSync(":memory:");
  sqliteDb.exec("PRAGMA foreign_keys = ON");
  enforceLikePatternLimit(sqliteDb);
  sqliteDb.exec(migrationSql);

  // total_changes() is monotonic, so differencing it isolates one statement's
  // changed rows even though SELECTs leave changes() holding a stale value.
  const readCounters = (): { total_changes: number; last_row_id: number } =>
    sqliteDb
      .prepare("SELECT total_changes() AS total_changes, last_insert_rowid() AS last_row_id")
      .get() as { total_changes: number; last_row_id: number };

  const fakeDb = {
    prepare(sql: string): D1PreparedStatement {
      return new FakeD1PreparedStatement(sqliteDb, sql) as unknown as D1PreparedStatement;
    },

    // all() rather than run(), because D1's batch returns a read statement's
    // rows and node:sqlite's run() discards them — batched reads would come
    // back empty. The changes count run() would have reported is recovered
    // from the connection's own counters instead, so a batched write still
    // reports meta.changes. Going through the statement's public interface
    // also keeps every wrapper (failure injection, recording, seams) working.
    // A statement prepared by another fake would run against that fake, outside
    // this transaction, so it is refused and the batch rolls back.
    async batch<T = Record<string, unknown>>(
      statements: D1PreparedStatement[]
    ): Promise<{ results: T[]; success: true; meta: Record<string, unknown> }[]> {
      sqliteDb.exec("BEGIN");
      try {
        const results = [];
        for (const statement of statements) {
          const changesBefore = readCounters().total_changes;
          batchingDb = sqliteDb;
          const execution = statement.all<T>();
          batchingDb = null;
          const { results: rows } = await execution;
          const counters = readCounters();
          results.push({
            results: rows,
            success: true as const,
            meta: {
              changes: counters.total_changes - changesBefore,
              last_row_id: counters.last_row_id,
            },
          });
        }
        sqliteDb.exec("COMMIT");
        return results;
      } catch (err) {
        sqliteDb.exec("ROLLBACK");
        throw err;
      }
    },

    async exec(sql: string): Promise<{ count: number; duration: number }> {
      sqliteDb.exec(sql);
      return { count: 0, duration: 0 };
    },

    withSession(): never {
      throw new Error("withSession is not implemented in the fake D1");
    },

    async dump(): Promise<ArrayBuffer> {
      throw new Error("dump is not implemented in the fake D1");
    },
  };

  return fakeDb as unknown as D1Database;
}

export interface FailureInjection {
  /**
   * Fail when the statement's SQL matches. Substring for a literal, RegExp for a
   * pattern. Substrings match anywhere, so `"sessions"` also matches
   * `movie_sessions` — match on enough of the statement to be unambiguous.
   */
  match: string | RegExp;
  /**
   * Fail only the Nth matching execution (1-based). Defaults to every match.
   * `exec()` counts as an execution, so fixture setup run through the wrapper
   * advances this too.
   */
  onCall?: number;
  /** The error thrown. Defaults to `new Error("D1_ERROR: injected failure")`. */
  error?: Error;
}

/** Key under which a wrapper stashes the reader for its own firing count. */
const INJECTED_FAILURES = Symbol("injectedFailures");

/**
 * Delegates to a real fake-D1 statement, throwing at execution time when the
 * gate says this SQL is the one that should fail. bind() rewraps so the
 * injection survives the new instance FakeD1PreparedStatement.bind() returns.
 */
class FailingPreparedStatement {
  constructor(
    private readonly inner: D1PreparedStatement,
    private readonly sql: string,
    private readonly gate: (sql: string) => void
  ) {}

  bind(...values: unknown[]): D1PreparedStatement {
    return new FailingPreparedStatement(
      this.inner.bind(...values),
      this.sql,
      this.gate
    ) as unknown as D1PreparedStatement;
  }

  isGatedBy(gate: (sql: string) => void): boolean {
    return this.gate === gate;
  }

  async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
    this.gate(this.sql);
    return colName === undefined ? this.inner.first<T>() : this.inner.first<T>(colName);
  }

  async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    this.gate(this.sql);
    return this.inner.all<T>();
  }

  async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    this.gate(this.sql);
    return this.inner.run<T>();
  }

  async raw<T = unknown[]>(): Promise<T[]> {
    this.gate(this.sql);
    return this.inner.raw<T>();
  }
}

/**
 * Wraps a fake D1 so a chosen statement throws, leaving every other statement
 * working. Interrupted-success paths (a write that fails after earlier writes
 * committed) are otherwise unreachable in this suite — see
 * docs/pitfalls/testing-pitfalls.md §3.
 *
 * Interception rides on the statements this handle prepares, so the code under
 * test must receive the handle this returns — wrap the db before handing it to
 * a route's mocked `getCloudflareContext`, not after. A statement prepared from
 * the unwrapped db runs ungated.
 *
 * A `match` that never matches fires nothing and the test passes against
 * unfixed code. Assert `injectedFailureCount(db)` to prove the failure happened.
 */
export function withFailingStatement(db: D1Database, injection: FailureInjection): D1Database {
  if (injection.onCall !== undefined && injection.onCall < 1) {
    throw new Error("withFailingStatement: onCall is 1-based, so it can never fire below 1");
  }
  let matchedExecutions = 0;
  let firedFailures = 0;

  const gate = (sql: string): void => {
    const { match, onCall } = injection;
    // String.prototype.search leaves a global RegExp's lastIndex alone, so a /g
    // pattern cannot go stale between statements.
    const matched = typeof match === "string" ? sql.includes(match) : sql.search(match) !== -1;
    if (!matched) return;
    matchedExecutions += 1;
    if (onCall !== undefined && matchedExecutions !== onCall) return;
    firedFailures += 1;
    // Built per throw, so a caller that annotates the error it catches cannot
    // leak that mutation into the next injected failure.
    throw injection.error ?? new Error("D1_ERROR: injected failure");
  };

  const wrappedDb = {
    [INJECTED_FAILURES]: (): number => firedFailures,

    prepare(sql: string): D1PreparedStatement {
      return new FailingPreparedStatement(db.prepare(sql), sql, gate) as unknown as D1PreparedStatement;
    },

    // The wrapped statements carry this handle's gate, so the underlying batch's
    // BEGIN/ROLLBACK still sees the injected throw and rolls the transaction back.
    // A statement from any other handle answers to a different gate or none at
    // all, so refuse it rather than run it under the wrong injection.
    async batch<T = Record<string, unknown>>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
      for (const statement of statements) {
        const owned =
          statement instanceof FailingPreparedStatement && statement.isGatedBy(gate);
        if (!owned) {
          throw new Error(
            "withFailingStatement: batch() received a statement not prepared from this handle"
          );
        }
      }
      return db.batch<T>(statements);
    },

    async exec(sql: string): Promise<D1ExecResult> {
      gate(sql);
      return db.exec(sql);
    },

    withSession(): never {
      throw new Error("withSession is not implemented in the fake D1");
    },

    dump(): Promise<ArrayBuffer> {
      return db.dump();
    },
  };

  return wrappedDb as unknown as D1Database;
}

/**
 * How many times the wrapper's injected failure has actually been thrown.
 * A `match` that never matches, or an `onCall` past the number of matching
 * executions, injects nothing and leaves the code under test on its happy
 * path — assert this to prove the failure the test claims to exercise occurred.
 */
export function injectedFailureCount(db: D1Database): number {
  const read = (db as unknown as Record<symbol, unknown>)[INJECTED_FAILURES];
  if (typeof read !== "function") {
    throw new Error("injectedFailureCount: db was not built by withFailingStatement");
  }
  return (read as () => number)();
}
