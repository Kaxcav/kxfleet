import { DatabaseSync } from "node:sqlite";

import type { SqliteDatabase, SqliteValue } from "../../src/db/database";

export class TestSqlite implements SqliteDatabase {
  private readonly db = new DatabaseSync(":memory:");
  private failure: { fragment: string; error: Error } | undefined;

  execSync(sql: string): void {
    this.db.exec(sql);
  }

  runSync(sql: string, ...params: SqliteValue[]): { changes: number } {
    if (this.failure && sql.includes(this.failure.fragment)) {
      const { error } = this.failure;
      this.failure = undefined;
      throw error;
    }
    const result = this.db.prepare(sql).run(...params);
    return { changes: Number(result.changes) };
  }

  getFirstSync<T>(sql: string, ...params: SqliteValue[]): T | null {
    return (this.db.prepare(sql).get(...params) as T | undefined) ?? null;
  }

  getAllSync<T>(sql: string, ...params: SqliteValue[]): T[] {
    return this.db.prepare(sql).all(...params) as T[];
  }

  withTransactionSync(fn: () => void): void {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      fn();
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  failNext(sqlFragment: string, message = "falha injetada"): void {
    this.failure = { fragment: sqlFragment, error: new Error(message) };
  }

  close(): void {
    this.db.close();
  }
}
