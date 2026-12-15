/**
 * Live end-to-end self-test over real Gmail.
 * Guests are +aliases of the desk's own Gmail address, so no outside mailbox is ever emailed.
 * The test sends real invitations, real guest replies by email (in the invite threads), and one RSVP-page answer;
 * the normal scheduler must then read the replies from the inbox, answer them, run reminders, close on time and report.
 */
import * as XLSX from "xlsx";
import { createRun, drain, log, submitRsvp, type Ctx, type GuestRow, type MessageRow, type RunRow } from "./desk";
import { newMessageId } from "./mail";

export const SELFTEST_EVENT = "EV-SELFTEST";
const GAP_MIN = 2;
const WINDOW_MIN = 5;

export const EXPECTED_REPORT = [
  "G001 | NO_REPLY | 0",
  "G002 | ATTENDING | 2",
  "G003 | DECLINED | 0",
  "G004 | ATTENDING | 1",
  "",
  "Total headcount: 3",
  "",
  "Dietary requirements:",
  "Vegetarian: 2",
  "Jain: 1",
].join("\n");

const REPLIES: Record<string, string> = {
  G002: "Yes, I'll bring my wife. Both vegetarian.",
  G003: "Please stop emailing me.",
};

const alias = (desk: string, tag: string) => {
  const [local, domain] = desk.split("@");
  return `${local.split("+")[0]}+${tag}@${domain}`;
};

export async function startSelfTest(ctx: Ctx): Promise<{ ok: true; runId: string; reused: boolean } | { ok: false; status: number; error: string }> {
  if (!ctx.mail.live) return { ok: false, status: 400, error: "Gmail isn't connected (GMAIL_ADDRESS / GMAIL_APP_PASSWORD), so a live email test can't run." };
  const { db } = ctx;
  const [active] = await db.query<{ id: string }>("select id from runs where event_id=$1 and status='active' order by created_at desc limit 1", [SELFTEST_EVENT]);
  if (active) return { ok: true, runId: active.id, reused: true };
  const desk = ctx.mail.mailer.fromAddress.toLowerCase();

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ["guest_id", "name", "email", "vip"],
    ["G001", "Silent VIP", alias(desk, "st1"), "Yes"],
    ["G002", "Email Replier", alias(desk, "st2"), "No"],
    ["G003", "Opt Out", alias(desk, "st3"), "No"],
    ["G004", "Page Replier", alias(desk, "st4"), "No"],
  ]), "Guests");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ["event_id", "event_name", "venue_capacity", "host_email", "reminder_gap_minutes", "rsvp_window_minutes"],
    [SELFTEST_EVENT, "Live self-test dinner", 3, desk, GAP_MIN, WINDOW_MIN],
  ]), "Event");
  const bytes = new Uint8Array(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));
  const res = await createRun(ctx, bytes, "selftest.xlsx");
  if (!res.ok) return { ok: false, status: 500, error: `Self-test file rejected: ${res.errors.map((e) => e.message).join("; ")}` };
  const run = res.run;

  // 1) Real invitations through Gmail.
  await drain(ctx, Date.now() + 25_000);

  // 2) Real guest replies by email, in each guest's invite thread (sent from the desk's own mailbox).
  const invites = await db.query<{ guest_id: string; smtp_message_id: string; subject: string; status: string }>(
    "select guest_id, smtp_message_id, subject, status from messages where run_id=$1 and kind='invite'", [run.id]);
  for (const [gid, text] of Object.entries(REPLIES)) {
    const inv = invites.find((i) => i.guest_id === gid);
    if (!inv) continue;
    try {
      await ctx.mail.mailer.send({
        to: desk, subject: `Re: ${inv.subject}`, text, messageId: newMessageId(desk),
        inReplyTo: inv.smtp_message_id, references: [inv.smtp_message_id],
      });
      await log(db, run.id, "selftest", `Self-test: guest ${gid} replied by email (“${text}”); waiting for the desk to read it from the inbox.`, gid, ctx.now());
    } catch (e) {
      await log(db, run.id, "selftest", `Self-test: could not send ${gid}'s email reply: ${(e as Error).message.slice(0, 160)}`, gid, ctx.now());
    }
  }

  // 3) One answer through the RSVP page.
  const [g4] = await db.query<{ rsvp_token: string }>("select rsvp_token from guests where run_id=$1 and guest_id='G004'", [run.id]);
  if (g4) {
    const r = await submitRsvp(ctx, g4.rsvp_token, { attending: "yes", plusOnes: 0, dietary: { Jain: 1 } });
    await log(db, run.id, "selftest", r.ok ? "Self-test: guest G004 answered on the RSVP page (yes, Jain)." : `Self-test: RSVP page answer failed: ${r.error}`, "G004", ctx.now());
  }
  await drain(ctx, Date.now() + 15_000);
  return { ok: true, runId: run.id, reused: false };
}

export type Check = { id: string; label: string; status: "pass" | "fail" | "pending"; detail: string };

export async function selfTestReport(ctx: Ctx, runId?: string) {
  const { db } = ctx;
  const [run] = runId
    ? await db.query<RunRow>("select * from runs where id=$1 and event_id=$2", [runId, SELFTEST_EVENT])
    : await db.query<RunRow>("select * from runs where event_id=$1 order by created_at desc limit 1", [SELFTEST_EVENT]);
  if (!run) return null;
  const guests = await db.query<GuestRow>("select * from guests where run_id=$1 order by row_order", [run.id]);
  const msgs = await db.query<MessageRow>("select * from messages where run_id=$1 order by created_at", [run.id]);
  const logs = await db.query<{ type: string; detail: string; guest_id: string | null; at: Date }>("select type, detail, guest_id, at from event_log where run_id=$1 order by at", [run.id]);
  const g = (id: string) => guests.find((x) => x.guest_id === id)!;
  const out = (kind: string, gid?: string | null) => msgs.filter((m) => m.direction === "out" && m.kind === kind && (gid === undefined || m.guest_id === gid));
  const inbound = (gid: string) => msgs.filter((m) => m.direction === "in" && m.guest_id === gid && m.status === "received");
  const now = ctx.now();
  // Emails queued at close (escalations, report, confirmations) go out over the next few seconds:
  // only judge them as missing once the event has been closed for a minute.
  const closed = run.status === "closed" && !!run.closed_at && now.getTime() - new Date(run.closed_at).getTime() > 60_000;
  const c: Check[] = [];
  const add = (id: string, label: string, ok: boolean, detail: string, pendingUntilClosed = true) =>
    c.push({ id, label, status: ok ? "pass" : pendingUntilClosed && !closed ? "pending" : "fail", detail });

  const sent = (rows: MessageRow[]) => rows.filter((m) => m.status === "sent");
  add("upload", "File accepted and event started automatically", true, `Run ${run.id.slice(0, 8)} started ${new Date(run.started_at).toISOString()}`);
  const inv = out("invite");
  add("invites", "4 real invitations sent through Gmail", sent(inv).length === 4, `${sent(inv).length}/4 sent${inv.some((m) => m.error) ? ` · ${inv.find((m) => m.error)!.error}` : ""}`, !closed);
  const replyLogs = logs.filter((l) => l.type === "selftest" && /replied by email/.test(l.detail));
  add("replies_sent", "2 guest replies sent by real email (in the invite threads)", replyLogs.length === 2, `${replyLogs.length}/2 sent`, false);

  const r2 = inbound("G002").find((m) => !(m.parsed as { source?: string })?.source?.startsWith("form"));
  add("g2_read", "G002's email reply read from the Gmail inbox and recorded", !!r2, r2 ? `recorded ${new Date(r2.created_at).toISOString()} from ${r2.from_email}` : "not read yet");
  const d2 = g("G002").dietary || [];
  add("g2_understood", "G002 understood: attending, +1, 2 vegetarian", g("G002").state === "attending" && g("G002").plus_ones === 1 && d2.some((d) => d.category === "Vegetarian" && d.count === 2),
    `state ${g("G002").state}, +${g("G002").plus_ones}, ${d2.map((d) => `${d.category}×${d.count}`).join(", ") || "no dietary"}`);
  const ack2 = sent(out("ack", "G002"));
  add("g2_ack", "G002 got the desk's answer in the same thread", ack2.length >= 1 && !!ack2[0].in_reply_to, ack2.length ? `“${ack2[0].body_text.split("\n")[0]}”` : "not sent yet");

  const r3 = inbound("G003")[0];
  const after3 = r3 ? msgs.filter((m) => m.direction === "out" && m.guest_id === "G003" && m.status === "sent" && new Date(m.created_at) > new Date(r3.created_at)) : [];
  add("g3_optout", "G003's “stop emailing me” recorded; never emailed again", !!r3 && g("G003").do_not_contact && g("G003").state === "declined" && after3.length === 0,
    r3 ? `recorded; ${after3.length} email(s) after the reply` : "not read yet");

  const r4 = inbound("G004").find((m) => (m.parsed as { source?: string })?.source === "form");
  add("g4_page", "G004's RSVP-page answer recorded (yes, Jain)", !!r4 && g("G004").state === "attending" && (g("G004").dietary || []).some((d) => d.category === "Jain"), r4 ? "recorded" : "not recorded", false);

  const rem = out("reminder1").concat(out("reminder2"));
  const remTo = [...new Set(rem.map((m) => m.guest_id))];
  const reminderDue = now.getTime() > new Date(run.started_at).getTime() + (GAP_MIN + 1.5) * 60_000;
  c.push({ id: "reminders", label: "Reminders only to the guest who never replied (G001)", detail: `reminders to: ${remTo.join(", ") || "none yet"}`,
    status: remTo.some((x) => x !== "G001") ? "fail" : remTo.includes("G001") ? "pass" : reminderDue || closed ? "fail" : "pending" });

  const lateBy = run.closed_at ? (new Date(run.closed_at).getTime() - new Date(run.closes_at).getTime()) / 1000 : null;
  add("closed", "RSVP window closed on time (within ~1 minute)", lateBy !== null && lateBy < 120, lateBy === null ? `closes ${new Date(run.closes_at).toISOString()}` : `closed ${Math.round(lateBy)} s after the deadline`);
  const esc = sent(out("escalation", "G001"));
  add("escalation", "Separate ESCALATION [G001] email to the host", esc.length === 1 && esc[0].subject === `[${SELFTEST_EVENT}] ESCALATION [G001]`, esc[0]?.subject || "not sent yet");
  const fin = sent(out("final", null));
  add("final", "Final headcount email: exact text, sent once", fin.length === 1 && fin[0].body_text === EXPECTED_REPORT && run.report_text === EXPECTED_REPORT,
    fin.length ? (fin[0].body_text === EXPECTED_REPORT ? "exact match" : `differs:\n${fin[0].body_text}`) : "not sent yet");
  const conf = sent(out("confirm")).map((m) => m.guest_id).sort().join(",");
  add("confirm", "Seat confirmations to G002 and G004 only", conf === "G002,G004", conf || "not sent yet");

  const overall = c.some((x) => x.status === "fail") ? "fail" : c.every((x) => x.status === "pass") ? "pass" : "running";
  return {
    runId: run.id, eventId: run.event_id, status: run.status, overall, startedAt: run.started_at, closesAt: run.closes_at, closedAt: run.closed_at,
    checks: c, expectedReport: EXPECTED_REPORT, report: run.report_text,
    timeline: logs.map((l) => ({ at: l.at, type: l.type, guestId: l.guest_id, detail: l.detail })),
  };
}
