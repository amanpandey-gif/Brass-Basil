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
  // Page loads run a short tick that skips the inbox, so it always finishes well inside the request's time limit.
  background(getCtx().then((ctx) => tick(ctx, { source: "lazy", minIntervalMs: config.LAZY_TICK_MIN_INTERVAL_MS, budgetMs: 20_000, skipInbox: true })));
}

export function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export function errorJson(e: unknown, status = 500) {
  const message = e instanceof Error ? e.message : String(e);
  console.error("[api]", e);
  return json({ ok: false, status: "error", error: message.includes("DATABASE_URL") ? "The database is not configured." : "Something went wrong on our side. The app is still running; please try again." }, status);
}
