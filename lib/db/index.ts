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

/** pg_cron 1.5+ accepts second-level schedules; replies are read and events closed within ~15 s. */
const CRON_SCHEDULE = "15 seconds";

/** Clears database sessions abandoned mid-transaction (e.g. a serverless function frozen by its time limit). */
async function clearAbandonedSessions(db: Db): Promise<void> {
  try {
    await db.query(
      `select pg_terminate_backend(pid) from pg_stat_activity
       where datname = current_database() and pid <> pg_backend_pid() and usename = current_user
         and ((state like 'idle in transaction%' and state_change < now() - interval '90 seconds')
           or (state = 'active' and wait_event_type = 'Lock' and query_start < now() - interval '2 minutes'))`);
  } catch { /* no permission: the per-transaction idle timeout still applies */ }
}

/** What the schema must contain; setup runs only if something is missing, and never waits on a lock. */
async function schemaComplete(db: Db): Promise<boolean> {
  const [r] = await db.query<{ ok: boolean }>(
    `select to_regclass('public.tick_lock') is not null and to_regclass('public.rejected_uploads') is not null
       and to_regclass('public.guests_rsvp_token_idx') is not null
       and exists (select 1 from information_schema.columns where table_name='guests' and column_name='rsvp_token')
       and exists (select 1 from information_schema.columns where table_name='tick_lock' and column_name='last_inbox_ok_at') as ok`);
  return !!r?.ok;
}

/** First-run / upgrade setup on a real database: tables, then the every-minute pg_cron tick (when available). */
async function ensureSetup(db: Db): Promise<void> {
  await clearAbandonedSessions(db);
  if (!(await schemaComplete(db))) {
    try {
      await db.tx(async (t) => {
        // Never queue behind other sessions: give up fast and let the next cold start retry.
        await t.query("select set_config('lock_timeout', '3000', true)");
        const [got] = await t.query<{ ok: boolean }>("select pg_try_advisory_xact_lock(424242) as ok");
        if (!got?.ok) return;
        for (const stmt of SCHEMA_SQL.split(/;\s*\n/).map((x) => x.trim()).filter(Boolean)) await t.query(stmt);
      });
    } catch (e) {
      console.error("[setup] schema upgrade skipped:", (e as Error).message);
    }
  }
  const host = process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "");
  if (!host) return;
  try {
    const [job] = await db.query<{ jobid: number; schedule: string }>("select jobid, schedule from cron.job where jobname='basil-brass-tick'");
    if (job) {
      if (job.schedule !== CRON_SCHEDULE) {
        await db.query("select cron.alter_job($1, schedule := $2)", [job.jobid, CRON_SCHEDULE])
          .then(() => db.query("insert into event_log (type, detail) values ('setup', $1)", [`Scheduler now runs every ${CRON_SCHEDULE}.`]))
          .catch(() => {});
      }
      return;
    }
  } catch {
    try {
      await db.query("create extension if not exists pg_cron");
    } catch { return; /* pg_cron not available: GitHub Actions + lazy ticks still run */ }
  }
  try {
    await db.query("create extension if not exists pg_net");
    const secret = (process.env.CRON_SECRET || "").replace(/'/g, "''");
    const cmd = `select net.http_post(url := '${host}/api/tick', headers := jsonb_build_object('x-cron-secret', '${secret}', 'content-type', 'application/json'), body := '{}'::jsonb, timeout_milliseconds := 58000)`;
    await db.query("select cron.schedule('basil-brass-tick', $2, $1)", [cmd, CRON_SCHEDULE]).catch(() => db.query("select cron.schedule('basil-brass-tick', '* * * * *', $1)", [cmd]));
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
      return sql.begin(async (t) => {
        // Limits that last only for this transaction (they work through Supabase's transaction pooler):
        // a frozen function can never hold locks for long, and nothing waits on a lock forever.
        await (t as unknown as Runner).unsafe(
          "select set_config('idle_in_transaction_session_timeout','30000',true), set_config('lock_timeout','10000',true), set_config('statement_timeout','25000',true)");
        return fn(wrap(t as unknown as Runner, false));
      }) as Promise<T>;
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
    shared = url
      ? postgresDb(url).then(async (db) => {
          // Setup must never hold up requests: after 8 s the app carries on and setup finishes (or retries) later.
          await Promise.race([ensureSetup(db).catch((e) => console.error("[setup]", e)), new Promise((r) => setTimeout(r, 8000))]);
          return db;
        })
      : pgliteDb();
    shared.catch(() => { shared = null; });
  }
  return shared;
}
