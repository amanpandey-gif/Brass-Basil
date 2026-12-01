import { tick } from "../../../lib/desk";
import { errorJson, getCtx, json } from "../../../lib/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function handle(req: Request) {
  const secret = process.env.CRON_SECRET;
  const got = req.headers.get("x-cron-secret") || (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!secret || got !== secret) return json({ ok: false, error: "unauthorised" }, 401);
  try {
    const ctx = await getCtx();
    return json({ ok: true, ...(await tick(ctx, { source: "cron" })) });
  } catch (e) {
    return errorJson(e);
  }
}
export const POST = handle;
export const GET = handle; // Vercel Cron sends GET with "Authorization: Bearer <CRON_SECRET>"
