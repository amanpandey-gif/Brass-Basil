import { afterAll, describe, expect, it } from "vitest";

describe("first-run setup on a real (empty) database via the production driver", () => {
  let stop: (() => Promise<void>) | null = null;
  afterAll(async () => { await stop?.(); });
  it("creates the schema from POSTGRES_URL with Vercel/Supabase extra params, and survives no pg_cron", async () => {
    const { PGlite } = await import("@electric-sql/pglite");
    const { PGLiteSocketServer } = await import("@electric-sql/pglite-socket");
    const pg = await PGlite.create();
    const server = new PGLiteSocketServer({ db: pg, port: 54331, host: "127.0.0.1" });
    await server.start();
    stop = async () => { await server.stop(); await pg.close(); };
    delete process.env.DATABASE_URL;
    process.env.POSTGRES_URL = "postgres://postgres@127.0.0.1:54331/postgres?sslmode=disable&supa=base-pooler.x";
    process.env.VERCEL_PROJECT_PRODUCTION_URL = "brass-basil.example.invalid";
    const { getDb, isTemporaryDb } = await import("../lib/db");
    expect(isTemporaryDb()).toBe(false);
    const db = await getDb();
    const tables = await db.query<{ t: string }>("select table_name as t from information_schema.tables where table_schema='public' order by 1");
    expect(tables.map((x) => x.t)).toEqual(["event_log", "guests", "inbound_seen", "messages", "rejected_uploads", "runs", "tick_lock"]);
    const [lock] = await db.query<{ n: number }>("select count(*)::int as n from tick_lock");
    expect(lock.n).toBe(1);
    await db.close?.();
    delete process.env.POSTGRES_URL;
  });
});
