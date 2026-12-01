import { getRunDetail } from "../../../../../lib/desk";
import { errorJson, getCtx, json } from "../../../../../lib/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const q = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;

export async function GET(_req: Request, { params }: { params: Promise<{ runId: string }> }) {
  try {
    const { runId } = await params;
    const d = await getRunDetail((await getCtx()).db, runId);
    if (!d) return json({ ok: false, error: "No event run with that ID." }, 404);
    const rows = [["guest_id", "name", "email", "vip", "status", "seats", "dietary", "last_reply"].join(",")];
    for (const g of d.guests) {
      rows.push([g.guest_id, g.name, g.email, g.vip ? "Yes" : "No", g.final_status || g.state.toUpperCase(), g.final_seats ?? "", (g.dietary || []).map((x) => `${x.category} x${x.count}`).join("; "), g.last_reply_text || ""].map(q).join(","));
    }
    return new Response(rows.join("\n"), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${d.run.event_id}-headcount.csv"` } });
  } catch (e) {
    return errorJson(e);
  }
}
