import fs from "fs";
import path from "path";

/** Minimal SQL interface. Production: Postgres (Supabase) via `postgres`. Tests/local: PGlite (in-process Postgres). */
export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>;
  close?(): Promise<void>;
}

let shared: Promise<Db> | null = null;

export function schemaSql(): string {
  const p = path.join(process.cwd(), "db", "schema.sql");
  return fs.readFileSync(p, "utf8");
}

async function postgresDb(url: string): Promise<Db> {
  const { default: postgres } = await import("postgres");
  const sql = postgres(url, { prepare: false, max: 3, idle_timeout: 20, connect_timeout: 15, onnotice: () => {} });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type Runner = { unsafe: (q: string, p?: any[]) => Promise<unknown> };
  const wrap = (s: Runner, root: boolean): Db => ({
    async query<T>(q: string, params: unknown[] = []) {
      return (await s.unsafe(q, params as never[])) as unknown as T[];
    },
    tx<T>(fn: (db: Db) => Promise<T>) {
      if (!root) return fn(wrap(s, false));
      return sql.begin((t) => fn(wrap(t as unknown as Runner, false))) as Promise<T>;
    },
    close: () => sql.end({ timeout: 5 }),
  });
  return wrap(sql as unknown as Runner, true);
}

export async function pgliteDb(): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = new PGlite();
  await pg.exec(schemaSql());
  const wrap = (s: { query: (q: string, p?: unknown[]) => Promise<{ rows: unknown[] }> }, root: boolean): Db => ({
    async query<T>(q: string, params: unknown[] = []) {
      // PGlite doesn't understand row locks inside a single connection; they are harmless to drop.
      const cleaned = q.replace(/\bfor update skip locked\b/gi, "");
      return (await s.query(cleaned, params)).rows as T[];
    },
    tx<T>(fn: (db: Db) => Promise<T>) {
      if (!root) return fn(wrap(s, false));
      return pg.transaction((t) => fn(wrap(t as never, false))) as Promise<T>;
    },
    close: () => pg.close(),
  });
  return wrap(pg as never, true);
}

/** The app-wide database. DATABASE_URL is required in production. */
export function getDb(): Promise<Db> {
  if (!shared) {
    const url = process.env.DATABASE_URL;
    if (url) shared = postgresDb(url);
    else if (process.env.NODE_ENV === "production" && process.env.VERCEL) shared = Promise.reject(new Error("DATABASE_URL is not configured"));
    else shared = pgliteDb();
    shared.catch(() => { shared = null; });
  }
  return shared;
}
