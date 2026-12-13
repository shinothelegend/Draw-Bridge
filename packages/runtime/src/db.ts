/**
 * One SQL dialect over two engines: the SQLite built into Node for local runs, Postgres when
 * DATABASE_URL points at one. Placeholders are `?`; big integers and times are stored as text.
 */
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

export type Param = string | number | null;

export interface Db {
  run(sql: string, params?: Param[]): Promise<void>;
  all<T>(sql: string, params?: Param[]): Promise<T[]>;
  close(): Promise<void>;
}

const numbered = (sql: string): string => {
  let n = 0;
  return sql.replace(/\?/g, () => `$${++n}`);
};

export async function openDb(url: string): Promise<Db> {
  if (/^postgres(ql)?:\/\//.test(url)) {
    const { default: pg } = await import("pg");
    const pool = new pg.Pool({ connectionString: url, max: 4 });
    return {
      run: async (sql, params = []) => void (await pool.query(numbered(sql), params)),
      all: async <T>(sql: string, params: Param[] = []) =>
        (await pool.query(numbered(sql), params)).rows as T[],
      close: () => pool.end(),
    };
  }
  const { DatabaseSync } = await import("node:sqlite");
  const path = url === ":memory:" ? url : resolve(url);
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000");
  return {
    run: async (sql, params = []) => void db.prepare(sql).run(...params),
    // SQLite hands back objects with no prototype, which React will not pass to the browser.
    all: async <T>(sql: string, params: Param[] = []) => db.prepare(sql).all(...params).map((row) => ({ ...row })) as T[],
    close: async () => db.close(),
  };
}
