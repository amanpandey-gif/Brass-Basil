import { config } from "../../../lib/config";
import { tick } from "../../../lib/desk";
import { errorJson, getCtx, json } from "../../../lib/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function handle(req: Request) {
  const secret = process.env.CRON_SECRET;
  const got = req.headers.get("x-cron-secret") || (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const trusted = !!secret && got === secret;
  try {
    const ctx = await getCtx();
    // Unsigned calls (e.g. the GitHub Actions backup) run the same throttled tick that page loads trigger.
    const r = await tick(ctx, trusted ? { source: "cron" } : { source: "public", minIntervalMs: config.LAZY_TICK_MIN_INTERVAL_MS });
    return json({ ok: true, trusted, ...r });
  } catch (e) {
    return errorJson(e);
  }
}
export const POST = handle;
export const GET = handle; // Vercel Cron sends GET with "Authorization: Bearer <CRON_SECRET>"
