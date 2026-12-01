import { getRunDetail } from "../../../../lib/desk";
import { errorJson, getCtx, json, kick } from "../../../../lib/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(_req: Request, { params }: { params: Promise<{ runId: string }> }) {
  try {
    const { runId } = await params;
    const ctx = await getCtx();
    kick();
    const d = await getRunDetail(ctx.db, runId);
    if (!d) return json({ ok: false, error: "No event run with that ID." }, 404);
    const { run, guests, messages, activity, counts, nextReminder } = d;
    return json({
      runId: run.id, eventId: run.event_id, eventName: run.event_name, status: run.status, capacity: run.capacity, hostEmail: run.host_email,
      gapMinutes: Number(run.gap_min), windowMinutes: Number(run.window_min), startedAt: run.started_at, closesAt: run.closes_at, closedAt: run.closed_at,
      warnings: run.warnings, fileName: run.file_name, counts, nextReminder, report: run.report_text,
      guests: guests.map((g) => ({
        guestId: g.guest_id, name: g.name, email: g.email, vip: g.vip, state: g.state, plusOnes: g.plus_ones, dietary: g.dietary,
        doNotContact: g.do_not_contact, muted: g.muted, replied: g.replied, lastReply: g.last_reply_text, lastReplyAt: g.last_reply_at,
        clarifySentAt: g.clarify_sent_at, clearYesAt: g.clear_yes_at, remindersSent: g.reminders_sent, bounced: g.bounced,
        finalStatus: g.final_status, finalSeats: g.final_seats,
      })),
      messages: messages.map((m) => ({ id: m.id, guestId: m.guest_id, direction: m.direction, kind: m.kind, to: m.to_email, from: m.from_email, subject: m.subject, body: m.body_text, status: m.status, error: m.error, createdAt: m.created_at, sentAt: m.sent_at, parsed: m.parsed })),
      activity,
    });
  } catch (e) {
    return errorJson(e);
  }
}
