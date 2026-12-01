import { getRunDetail } from "../../../../../lib/desk";
import { errorJson, getCtx, json, kick } from "../../../../../lib/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request, { params }: { params: Promise<{ runId: string }> }) {
  try {
    const { runId } = await params;
    const ctx = await getCtx();
    kick();
    const d = await getRunDetail(ctx.db, runId);
    if (!d) return json({ ok: false, error: "No event run with that ID." }, 404);
    if (!d.run.report_text) {
      return json({ ok: false, status: d.run.status, error: d.run.status === "superseded" ? "This run was superseded by a newer upload of the same event." : "The RSVP window has not closed yet.", closesAt: d.run.closes_at }, 409);
    }
    if (new URL(req.url).searchParams.get("format") === "json") {
      return json({ ok: true, runId: d.run.id, eventId: d.run.event_id, subject: `[${d.run.event_id}] Final headcount`, report: d.run.report_text });
    }
    return new Response(d.run.report_text, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  } catch (e) {
    return errorJson(e);
  }
}
