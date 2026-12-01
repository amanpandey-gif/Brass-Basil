import { SCHEMA_SQL } from "./schema";

/** Minimal SQL interface. Production: Postgres (Supabase) via `postgres`. Tests/local: PGlite (in-process Postgres). */
export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>;
  close?(): Promise<void>;
}

let shared: Promise<Db> | null = null;

export function schemaSql(): string {
  return SCHEMA_SQL;
}

/** True when running without DATABASE_URL: an in-process database that resets when the server restarts. */
export const isTemporaryDb = () => !databaseUrl();

/** DATABASE_URL, or the POSTGRES_URL that Vercel's Supabase integration sets (its non-Postgres query params removed). */
export function databaseUrl(): string | null {
  const env = process.env;
  // Vercel's Supabase integration may add a custom prefix (e.g. STORAGE_POSTGRES_URL); prefer pooled URLs.
  const prefixed = Object.keys(env).filter((k) => /(^|_)POSTGRES_URL$/.test(k) || /(^|_)DATABASE_URL$/.test(k)).sort();
  const raw = env.DATABASE_URL || env.POSTGRES_URL || (prefixed[0] ? env[prefixed[0]] : "") || "";
  if (!raw) return null;
  try {
    const u = new URL(raw);
    for (const k of [...u.searchParams.keys()]) if (k !== "sslmode") u.searchParams.delete(k);
    return u.toString();
  } catch {
    return raw;
  }
}

/** Idempotent first-run setup on a real database: tables, then the every-minute pg_cron tick (when available). */
async function ensureSetup(db: Db): Promise<void> {
  await db.tx(async (t) => {
    await t.query("select pg_advisory_xact_lock(424242)");
    const [has] = await t.query<{ ok: boolean }>("select to_regclass('public.tick_lock') is not null as ok");
    void has; // always re-apply: every statement is idempotent, so schema additions roll out on deploy
    for (const stmt of SCHEMA_SQL.split(/;\s*\n/).map((x) => x.trim()).filter(Boolean)) await t.query(stmt);
  });
  const host = process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "");
  if (!host) return;
  try {
    const [job] = await db.query<{ n: number }>("select count(*)::int as n from cron.job where jobname='basil-brass-tick'");
    if (job?.n) return;
  } catch {
    try {
      await db.query("create extension if not exists pg_cron");
    } catch { return; /* pg_cron not available: GitHub Actions + lazy ticks still run */ }
  }
  try {
    await db.query("create extension if not exists pg_net");
    const secret = (process.env.CRON_SECRET || "").replace(/'/g, "''");
    const cmd = `select net.http_post(url := '${host}/api/tick', headers := jsonb_build_object('x-cron-secret', '${secret}', 'content-type', 'application/json'), body := '{}'::jsonb, timeout_milliseconds := 58000)`;
    await db.query("select cron.schedule('basil-brass-tick', '* * * * *', $1)", [cmd]);
    await db.query("insert into event_log (type, detail) values ('setup', $1)", [`Scheduled pg_cron every minute → ${host}/api/tick`]);
  } catch (e) {
    await db.query("insert into event_log (type, detail) values ('setup', $1)", [`pg_cron scheduling failed: ${(e as Error).message.slice(0, 200)}`]).catch(() => {});
  }
}

async function postgresDb(url: string): Promise<Db> {
  const { default: postgres } = await import("postgres");
  const sql = postgres(url, { prepare: false, max: Number(process.env.DB_POOL_MAX || 3), idle_timeout: 20, connect_timeout: 15, onnotice: () => {} });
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
    const url = databaseUrl();
    // Without DATABASE_URL (local dev, or production before Supabase is connected) use an in-process Postgres.
    shared = url ? postgresDb(url).then(async (db) => { await ensureSetup(db); return db; }) : pgliteDb();
    shared.catch(() => { shared = null; });
  }
  return shared;
}
