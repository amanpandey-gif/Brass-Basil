import { adminAllowed } from "../../../../lib/admin";
import { handleInbound, tick } from "../../../../lib/desk";
import { errorJson, getCtx, json } from "../../../../lib/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Inject a guest reply as if it had arrived by email (testing / demo fallback). */
export async function POST(req: Request) {
  if (!adminAllowed(req)) return json({ ok: false, error: "unauthorised" }, 401);
  try {
    const b = await req.json().catch(() => ({}));
    const { runId, guestId, text } = b as { runId?: string; guestId?: string; text?: string };
    if (!runId || !guestId || typeof text !== "string") return json({ ok: false, error: "runId, guestId and text are required" }, 400);
    const ctx = await getCtx();
    const [g] = await ctx.db.query<{ email: string }>("select email from guests where run_id=$1 and guest_id=$2", [runId, guestId]);
    if (!g) return json({ ok: false, error: "guest not found" }, 404);
    const [inv] = await ctx.db.query<{ smtp_message_id: string; subject: string }>("select smtp_message_id, subject from messages where run_id=$1 and guest_id=$2 and kind='invite'", [runId, guestId]);
    const action = await handleInbound(ctx, {
      uid: 0, messageId: `<sim-${globalThis.crypto.randomUUID()}@admin>`, from: g.email, to: [], subject: `Re: ${inv?.subject || ""}`, text,
      inReplyTo: inv?.smtp_message_id || null, references: inv ? [inv.smtp_message_id] : [], date: new Date(), isBounce: false, bouncedRecipients: [],
    });
    const t = await tick(ctx, { source: "admin" });
    return json({ ok: true, action, tick: t });
  } catch (e) {
    return errorJson(e);
  }
}
