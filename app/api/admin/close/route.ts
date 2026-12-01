import { adminAllowed } from "../../../../lib/admin";
import { closeRun, drain } from "../../../../lib/desk";
import { errorJson, getCtx, json } from "../../../../lib/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Close an event's RSVP window now (testing / demo). */
export async function POST(req: Request) {
  if (!adminAllowed(req)) return json({ ok: false, error: "unauthorised" }, 401);
  try {
    const { runId } = (await req.json().catch(() => ({}))) as { runId?: string };
    if (!runId) return json({ ok: false, error: "runId is required" }, 400);
    const ctx = await getCtx();
    const closed = await closeRun(ctx, runId);
    const sent = await drain(ctx, Date.now() + 50_000);
    return json({ ok: true, closed, sent });
  } catch (e) {
    return errorJson(e);
  }
}
