import { waitUntil } from "@vercel/functions";
import { config } from "./config";
import { getDb } from "./db";
import { tick, type Ctx } from "./desk";
import { getMail } from "./mail";

export async function getCtx(): Promise<Ctx> {
  return { db: await getDb(), mail: getMail(), now: () => new Date() };
}

/** Runs work after the response is sent (Vercel waitUntil); falls back to fire-and-forget locally. */
export function background(p: Promise<unknown>) {
  const safe = p.catch((e) => console.error("[background]", e));
  try {
    waitUntil(safe);
  } catch {
    /* not on Vercel */
  }
}

/** Lazy tick: page/API reads nudge the scheduler (throttled, lock-protected). */
export function kick() {
  // While a dashboard is open, its polling runs a short tick at most every 15 s that also checks the inbox
  // (capped at 10 s), so email replies show up within seconds instead of waiting for the once-a-minute cron.
  background(getCtx().then((ctx) => tick(ctx, { source: "lazy", minIntervalMs: config.LAZY_TICK_MIN_INTERVAL_MS, budgetMs: 25_000, inboxTimeoutMs: 10_000 })));
}

export function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export function errorJson(e: unknown, status = 500) {
  const message = e instanceof Error ? e.message : String(e);
  console.error("[api]", e);
  return json({ ok: false, status: "error", error: message.includes("DATABASE_URL") ? "The database is not configured." : "Something went wrong on our side. The app is still running; please try again." }, status);
}
