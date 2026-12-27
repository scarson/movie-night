// ABOUTME: A D1Database over sql.js, so the play page runs the app's own evening code and migration
// ABOUTME: in the browser. Covers the calls guest-evenings.ts makes, and nothing else.

/** The slice of sql.js this uses. The page loads the library itself from cdnjs. */
interface SqlStatement {
  bind(values: unknown[]): boolean;
  step(): boolean;
  getAsObject(): Record<string, unknown>;
  free(): void;
}
interface SqlDatabase {
  run(sql: string): void;
  exec(sql: string): unknown;
  prepare(sql: string): SqlStatement;
  getRowsModified(): number;
}
export interface SqlJs {
  Database: new () => SqlDatabase;
}

class Statement {
  constructor(
    private readonly db: SqlDatabase,
    private readonly sql: string,
    private readonly values: unknown[] = []
  ) {}

  bind(...values: unknown[]): Statement {
    return new Statement(this.db, this.sql, values);
  }

  execute(): { results: Record<string, unknown>[]; success: true; meta: { changes: number } } {
    const statement = this.db.prepare(this.sql);
    try {
      statement.bind(this.values);
      const results = [];
      while (statement.step()) results.push(statement.getAsObject());
      const writes = /^\s*(insert|update|delete)/i.test(this.sql);
      return { results, success: true, meta: { changes: writes ? this.db.getRowsModified() : 0 } };
    } finally {
      statement.free();
    }
  }

  async all() {
    return this.execute();
  }
  async run() {
    return this.execute();
  }
  async first() {
    return this.execute().results[0] ?? null;
  }
}

export function createBrowserD1(sqlJs: SqlJs, migrations: string[]): D1Database {
  const db = new sqlJs.Database();
  db.run("PRAGMA foreign_keys = ON");
  for (const migration of migrations) db.exec(migration);

  return {
    prepare: (sql: string) => new Statement(db, sql),
    async batch(statements: Statement[]) {
      db.run("BEGIN");
      try {
        const results = statements.map((statement) => statement.execute());
        db.run("COMMIT");
        return results;
      } catch (err) {
        db.run("ROLLBACK");
        throw err;
      }
    },
  } as unknown as D1Database;
}
