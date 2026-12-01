import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { schemaSql, type Db } from "../lib/db";

/**
 * Runs the desk against the production driver (postgres.js) talking to a real Postgres wire server
 * (PGlite behind pglite-socket), so SQL that only the production path uses (arrays, row locks, jsonb params) is exercised.
 */
let server: { stop: () => Promise<void> } | null = null;
let db: Db;
const PORT = 54329;

beforeAll(async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const { PGLiteSocketServer } = await import("@electric-sql/pglite-socket");
  const pg = await PGlite.create();
  await pg.exec(schemaSql());
  const s = new PGLiteSocketServer({ db: pg, port: PORT, host: "127.0.0.1" });
  await s.start();
  server = s;
  const { default: postgres } = await import("postgres");
  const sql = postgres(`postgres://postgres@127.0.0.1:${PORT}/postgres`, { prepare: false, max: 1, onnotice: () => {} });
  type Runner = { unsafe: (q: string, p?: unknown[]) => Promise<unknown> };
  const wrap = (r: Runner, root: boolean): Db => ({
    query: async <T,>(q: string, p: unknown[] = []) => (await r.unsafe(q, p as never[])) as T[],
    tx: <T,>(fn: (d: Db) => Promise<T>) => (root ? (sql.begin((t) => fn(wrap(t as unknown as Runner, false))) as Promise<T>) : fn(wrap(r, false))),
    close: () => sql.end(),
  });
  db = wrap(sql as unknown as Runner, true);
});
afterAll(async () => {
  await db?.close?.();
  await server?.stop();
});

describe("production Postgres driver path", () => {
  it("passes array parameters (used by routing and the send queue)", async () => {
    const [a] = await db.query<{ n: number }>("select count(*)::int as n from unnest($1::text[]) x", [["<a@x>", "<b@x>"]]);
    expect(a.n).toBe(2);
    const [b] = await db.query<{ n: number }>("select count(*)::int as n from unnest($1::uuid[]) x", [[globalThis.crypto.randomUUID()]]);
    expect(b.n).toBe(1);
  });
  it("runs a full event end to end", async () => {
    const { Harness, guests, event } = await import("./helpers");
    const h = new Harness();
    h.db = db;
    h.ctx = { db, mail: { mailer: h.mailer, inbox: h.inbox, live: false }, now: () => new Date(h.t), useLlm: false };
    const r = await h.upload({ Guests: guests(3, [3]), Event: event(3, 5, 12) });
    expect(r.ok).toBe(true);
    await h.advance(1);
    h.reply("g1@guest.test", "Yes, +1, both vegan");
    h.reply("g2@guest.test", "maybe");
    await h.advance(13);
    const f = h.finalReport()[0];
    expect(f).toBe(["G001 | ATTENDING | 2", "G002 | NO_REPLY | 0", "G003 | NO_REPLY | 0", "", "Total headcount: 2", "", "Dietary requirements:", "Vegan: 2"].join("\n"));
    expect(h.subjects("host@host.test")).toEqual(["[EV-01] ESCALATION [G003]", "[EV-01] Final headcount"]);
    const { getReports, getGuestDetail } = await import("../lib/desk");
    const rep = await getReports(db);
    expect(rep.runs[0].seats).toBe(2);
    expect(rep.dietary).toEqual([{ category: "Vegan", n: 2 }]);
    expect(rep.curve[10].pct).toBeGreaterThan(0);
    const gd = await getGuestDetail(db, "G1@guest.test");
    expect(gd?.history[0]).toMatchObject({ finalStatus: "ATTENDING", seats: 2 });
    expect(gd?.thread.some((m) => m.direction === "in")).toBe(true);
    const dups = await db.query("select dedupe_key from messages where dedupe_key is not null group by dedupe_key having count(*) > 1");
    expect(dups).toHaveLength(0);
  });
});
