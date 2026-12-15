import { classifyReply, isAutoReply, type Classification } from "./classify";
import { config } from "./config";
import type { Db } from "./db";
import * as T from "./emails";
import { mailboxKey, newMessageId, type IncomingMail, type MailSetup } from "./mail";
import { formatReport, seat, type SeatGuest } from "./seating";
import { validateWorkbook, type FileError, type ValidationResult } from "./validate";

export type Ctx = { db: Db; mail: MailSetup; now: () => Date; useLlm?: boolean; sleep?: (ms: number) => Promise<void> };
const sleepFor = (ctx: Ctx, ms: number) => (ctx.sleep ? ctx.sleep(ms) : new Promise<void>((r) => setTimeout(r, ms)));

export type RunRow = {
  id: string; event_id: string; event_name: string; capacity: number; host_email: string;
  gap_min: number | string; window_min: number | string; started_at: Date; closes_at: Date;
  status: "active" | "closed" | "superseded"; closed_at: Date | null; report_text: string | null;
  warnings: string[]; file_name: string | null; created_at: Date;
};
export type GuestRow = {
  id: string; run_id: string; guest_id: string; name: string; email: string; vip: boolean; row_order: number;
  state: SeatGuest["state"]; intent: string | null; plus_ones: number; dietary: { category: string; count: number }[];
  do_not_contact: boolean; muted: boolean; replied: boolean; clarify_sent_at: Date | null; clear_yes_at: Date | null;
  last_reply_at: Date | null; last_reply_text: string | null; final_status: string | null; final_seats: number | null;
  reminders_sent: number; bounced: boolean; rsvp_token: string;
};
export type MessageRow = {
  id: string; run_id: string | null; guest_id: string | null; direction: "out" | "in"; kind: string; dedupe_key: string | null;
  to_email: string | null; from_email: string | null; subject: string; body_text: string; smtp_message_id: string | null;
  in_reply_to: string | null; references_ids: string | null; parsed: unknown; status: string; priority: number; attempts: number;
  error: string | null; send_after: Date; created_at: Date; sent_at: Date | null;
};

const HOST_KINDS = new Set(["escalation", "final", "file_error"]);
const PRIORITY: Record<string, number> = { file_error: 0, escalation: 1, final: 2, ack: 3, clarify: 3, note: 3, invite: 4, reminder1: 5, reminder2: 5, confirm: 6, waitlist: 6 };

const num = (v: number | string) => Number(v);
const withTimeout = <T,>(p: Promise<T>, ms: number, what: string) =>
  Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error(`${what} timed out after ${ms / 1000}s`)), ms))]);
export const appBaseUrl = () =>
  (process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000")).replace(/\/$/, "");
/** RFC 2606 / 6761 reserved names: real mail is never sent there. */
export const isReservedDomain = (email: string) =>
  /@(?:[^@]+\.)?(example\.(com|net|org)|[^@]+\.(test|example|invalid|localhost))$/i.test(email.trim());
const addMin = (d: Date, m: number) => new Date(d.getTime() + m * 60_000);

export async function log(db: Db, runId: string | null, type: string, detail: string, guestId: string | null = null, at?: Date) {
  await db.query("insert into event_log (run_id, guest_id, type, detail, at) values ($1,$2,$3,$4,$5)", [runId, guestId, type, detail, at ?? new Date()]);
}

type Enqueue = {
  runId: string | null; guestId: string | null; kind: string; dedupe: string; to: string; subject: string; text: string;
  inReplyTo?: string | null; references?: string[]; messageId?: string; sendAfter?: Date;
};
async function enqueue(ctx: Ctx, db: Db, e: Enqueue): Promise<boolean> {
  const rows = await db.query(
    `insert into messages (run_id, guest_id, direction, kind, dedupe_key, to_email, from_email, subject, body_text, smtp_message_id, in_reply_to, references_ids, priority, send_after, created_at)
     values ($1,$2,'out',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) on conflict (dedupe_key) do nothing returning id`,
    [e.runId, e.guestId, e.kind, e.dedupe, e.to, ctx.mail.mailer.fromAddress, e.subject, e.text, e.messageId || newMessageId(ctx.mail.mailer.fromAddress),
     e.inReplyTo || null, (e.references || []).join(" ") || null, PRIORITY[e.kind] ?? 5, e.sendAfter || ctx.now(), ctx.now()],
  );
  return rows.length > 0;
}

// ======================= Upload =======================

export type CreateResult =
  | { ok: true; run: RunRow; guests: number; warnings: string[]; validation: ValidationResult }
  | { ok: false; errors: FileError[]; warnings: string[]; validation: ValidationResult; hostEmailed: boolean; rejectionId: string };

export async function createRun(ctx: Ctx, bytes: Uint8Array | null, fileName = "upload.xlsx"): Promise<CreateResult> {
  const v = validateWorkbook(bytes);
  const { db } = ctx;
  const now = ctx.now();
  if (!v.ok) {
    const [rej] = await db.query<{ id: string }>(
      "insert into rejected_uploads (event_id, event_name, host_email, file_name, errors, warnings, created_at) values ($1,$2,$3,$4,$5::text::jsonb,$6::text::jsonb,$7) returning id",
      [v.event.event_id || null, v.event.event_name || null, v.event.host_email || null, fileName, JSON.stringify(v.errors), JSON.stringify(v.warnings), now],
    );
    const hostOk = !!v.event.host_email && !v.errors.some((e) => e.field === "host_email");
    if (hostOk) {
      const m = T.fileProblem(v.event.event_id, v.errors);
      await enqueue(ctx, db, { runId: null, guestId: null, kind: "file_error", dedupe: `file_error:${rej.id}`, to: v.event.host_email!, subject: m.subject, text: m.text });
    }
    await log(db, null, "file_blocked", `${fileName}: ${v.errors.length} problem(s); 0 guests emailed${hostOk ? "; host told by email" : ""}`, null, now);
    return { ok: false, errors: v.errors, warnings: v.warnings, validation: v, hostEmailed: hostOk, rejectionId: rej.id };
  }

  const ev = v.event as Required<typeof v.event>;
  const run = await db.tx(async (t) => {
    // Re-upload of the same event_id: supersede older active runs and stop their emails.
    const old = await t.query<{ id: string }>("update runs set status='superseded' where event_id=$1 and status='active' returning id", [ev.event_id]);
    for (const o of old) {
      await t.query("update messages set status='cancelled', error='run superseded' where run_id=$1 and direction='out' and status='queued'", [o.id]);
      await log(t, o.id, "superseded", `Replaced by a new upload of ${ev.event_id}; its emails were stopped.`, null, now);
    }
    const [r] = await t.query<RunRow>(
      `insert into runs (event_id, event_name, capacity, host_email, gap_min, window_min, started_at, closes_at, warnings, file_name, created_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9::text::jsonb,$10,$7) returning *`,
      [ev.event_id, ev.event_name || "", ev.venue_capacity, ev.host_email, ev.reminder_gap_minutes, ev.rsvp_window_minutes, now, addMin(now, ev.rsvp_window_minutes), JSON.stringify(v.warnings), fileName],
    );
    for (let i = 0; i < v.guests.length; i += 200) {
      const chunk = v.guests.slice(i, i + 200);
      const params: unknown[] = [];
      const values = chunk.map((g, j) => {
        params.push(r.id, g.guest_id, g.name, g.email.toLowerCase(), g.vip, i + j);
        const b = j * 6;
        return `($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6})`;
      });
      await t.query(`insert into guests (run_id, guest_id, name, email, vip, row_order) values ${values.join(",")}`, params);
    }
    for (const g of v.guests) {
      const m = T.invite(r, g);
      await enqueue(ctx, t, { runId: r.id, guestId: g.guest_id, kind: "invite", dedupe: `${r.id}:${g.guest_id}:invite`, to: g.email.toLowerCase(), subject: m.subject, text: m.text });
    }
    await log(t, r.id, "upload", `${fileName}: ${v.guests.length} guests, ${ev.venue_capacity} seats. Invitations queued; RSVPs close at ${T.istTime(r.closes_at)} IST.`, null, now);
    for (const w of v.warnings) await log(t, r.id, "warning", w, null, now);
    return r;
  });
  return { ok: true, run, guests: v.guests.length, warnings: v.warnings, validation: v };
}

// ======================= Sending (outbox drain) =======================

async function sendWithRetry(ctx: Ctx, m: MessageRow, html: string) {
  let lastErr: unknown;
  for (let i = 0; i < config.SEND_RETRIES; i++) {
    try {
      await withTimeout(ctx.mail.mailer.send({
        to: m.to_email!, subject: m.subject, text: m.body_text,
        html,
        messageId: m.smtp_message_id!, inReplyTo: m.in_reply_to, references: m.references_ids ? m.references_ids.split(" ") : undefined,
      }), 25_000, "SMTP send");
      return;
    } catch (e) {
      lastErr = e;
      if (i < config.SEND_RETRIES - 1) await new Promise((r) => setTimeout(r, 300 * 3 ** i));
    }
  }
  throw lastErr;
}

export async function drain(ctx: Ctx, deadline: number): Promise<{ sent: number; cancelled: number; failed: number }> {
  const { db } = ctx;
  const stats = { sent: 0, cancelled: 0, failed: 0 };
  while (Date.now() < deadline - 4000) {
    const batch = await db.query<MessageRow>(
      `update messages set status='sending', attempts=attempts+1, send_after=$1 where id in (
         select id from messages where direction='out' and status='queued' and send_after <= $1
         order by priority, created_at limit $2 for update skip locked) returning *`,
      [ctx.now(), config.SEND_BATCH],
    );
    if (!batch.length) break;
    batch.sort((a, b) => a.priority - b.priority || +new Date(a.created_at) - +new Date(b.created_at));
    // Host emails strictly in order (escalations before the final report); guest emails 3 at a time.
    const host = batch.filter((m) => HOST_KINDS.has(m.kind));
    const rest = batch.filter((m) => !HOST_KINDS.has(m.kind));
    for (const m of host) await sendOne(ctx, m, stats);
    for (let i = 0; i < rest.length; i += 3) {
      if (Date.now() > deadline - 3000) {
        await db.query("update messages set status='queued' where id = any($1::uuid[])", [rest.slice(i).map((m) => m.id)]);
        return stats;
      }
      await Promise.all(rest.slice(i, i + 3).map((m) => sendOne(ctx, m, stats)));
    }
  }
  return stats;
}

async function sendOne(ctx: Ctx, m: MessageRow, stats: { sent: number; cancelled: number; failed: number }) {
  const { db } = ctx;
  const cancel = async (why: string) => {
    await db.query("update messages set status='cancelled', error=$2 where id=$1", [m.id, why]);
    stats.cancelled++;
  };
  let html = T.plainHtml(m.kind === "file_error" ? "Guest list problem" : "Basil & Brass Events", m.subject.replace(/^\[[^\]]*\]\s*/, ""), m.body_text);
  if (m.run_id) {
    const [run] = await db.query<RunRow>("select * from runs where id=$1", [m.run_id]);
    if (!run || run.status === "superseded") return cancel("run superseded");
    const [gr] = m.guest_id ? await db.query<GuestRow>("select * from guests where run_id=$1 and guest_id=$2", [m.run_id, m.guest_id]) : [];
    try { html = T.renderHtml(m.kind, run, gr || null, m.body_text, ctx.mail.mailer.fromAddress, { base: appBaseUrl(), token: gr?.rsvp_token }); } catch { /* keep the plain layout */ }
    if (m.guest_id && !HOST_KINDS.has(m.kind)) {
      const g = gr;
      if (!g) return cancel("guest not found");
      if (g.muted || g.do_not_contact) return cancel("guest declined or asked not to be contacted");
      if (g.bounced) return cancel("guest address bounced");
      if (/^reminder/.test(m.kind) && (g.replied || g.state !== "awaiting")) return cancel("guest replied before the reminder went out");
      if (["invite", "reminder1", "reminder2", "ack", "clarify", "note"].includes(m.kind) && run.status !== "active") return cancel("RSVP window already closed");
      // The guest's record: everything already sent (or being sent) to them, checked before every send.
      const prior = await db.query<{ kind: string; body_text: string }>(
        "select kind, body_text from messages where run_id=$1 and guest_id=$2 and direction='out' and status in ('sent','sending') and id<>$3",
        [m.run_id, m.guest_id, m.id]);
      const ONE_SHOT = ["invite", "reminder1", "reminder2", "clarify", "note", "confirm", "waitlist"];
      if (ONE_SHOT.includes(m.kind) && prior.some((p) => p.kind === m.kind)) return cancel(`${m.kind} already sent to this guest`);
      if (m.kind === "clarify" && prior.some((p) => p.kind === "note")) return cancel("guest already had their one clarification");
      if (m.kind === "ack" && prior.some((p) => p.kind === "ack" && p.body_text === m.body_text)) return cancel("same acknowledgement already sent");
      if (m.kind === "ack" && g.state !== "attending") return cancel("guest is no longer attending");
      if (m.kind === "confirm" && g.final_status !== "ATTENDING") return cancel("guest is not seated");
      if (m.kind === "waitlist" && g.final_status !== "WAITLISTED") return cancel("guest is not waitlisted");
    }
  }
  if (ctx.mail.live && m.to_email && isReservedDomain(m.to_email)) {
    await db.query("update messages set status='skipped', error=$2 where id=$1", [m.id, "reserved test domain: never sent"]);
    stats.cancelled++;
    await log(db, m.run_id, "skipped", `${m.kind} → ${m.to_email}: not sent (example/test domain)`, m.guest_id, ctx.now());
    return;
  }
  try {
    await sendWithRetry(ctx, m, html);
    await db.query("update messages set status='sent', sent_at=$2, error=null where id=$1", [m.id, ctx.now()]);
    stats.sent++;
    await log(db, m.run_id, "sent", `${m.kind} → ${m.to_email}: ${m.subject}`, m.guest_id, ctx.now());
  } catch (e) {
    const msg = (e as Error).message?.slice(0, 300) || "send failed";
    const retry = m.attempts < config.SEND_RETRIES;
    await db.query("update messages set status=$2, error=$3, send_after=$4 where id=$1", [m.id, retry ? "queued" : "failed", msg, addMin(ctx.now(), 1)]);
    stats.failed++;
    await log(db, m.run_id, "send_failed", `${m.kind} → ${m.to_email}: ${msg}${retry ? " (will retry)" : ""}`, m.guest_id, ctx.now());
  }
}

// ======================= Inbound replies =======================

async function routeReply(ctx: Ctx, mail: IncomingMail): Promise<{ run: RunRow; guest: GuestRow } | null> {
  const { db } = ctx;
  type Cand = GuestRow & { r_status: string; r_event: string; r_started: Date };
  const recent = new Date(ctx.now().getTime() - 3 * 86400_000);
  let cands = await db.query<Cand>(
    `select g.*, r.status as r_status, r.event_id as r_event, r.started_at as r_started from guests g join runs r on r.id=g.run_id
     where g.email=$1 and (r.status='active' or (r.status='closed' and r.closed_at > $2)) order by r.started_at desc`,
    [mail.from, recent],
  );
  if (!cands.length) {
    // Same mailbox under another spelling (Gmail dots / +tags), e.g. a guest listed as name+vip@gmail.com replying as name@gmail.com.
    const domain = mail.from.split("@")[1] || "";
    const key = mailboxKey(mail.from);
    const sameDomain = await db.query<Cand>(
      `select g.*, r.status as r_status, r.event_id as r_event, r.started_at as r_started from guests g join runs r on r.id=g.run_id
       where g.email like $1 and (r.status='active' or (r.status='closed' and r.closed_at > $2)) order by r.started_at desc limit 2000`,
      [`%@${domain === "googlemail.com" ? "gmail.com" : domain}`, recent],
    );
    cands = sameDomain.filter((c) => mailboxKey(c.email) === key);
  }
  if (!cands.length) return null;
  const refs = [mail.inReplyTo, ...mail.references].filter(Boolean) as string[];
  let pick = cands.length === 1 ? cands[0] : undefined;
  if (!pick && refs.length) {
    // The thread says exactly which guest (and which event) this answers.
    const hits = await db.query<{ run_id: string; guest_id: string | null }>(
      "select run_id, guest_id from messages where smtp_message_id = any($1::text[]) and run_id is not null and direction='out'", [refs]);
    pick = cands.find((c) => hits.some((h) => h.run_id === c.run_id && h.guest_id === c.guest_id)) || cands.find((c) => hits.some((h) => h.run_id === c.run_id));
  }
  if (!pick) {
    const ev = mail.subject.match(/\[([^\]]+)\]/)?.[1];
    if (ev) pick = cands.find((c) => c.r_event.toLowerCase() === ev.toLowerCase() && c.r_status === "active") || cands.find((c) => c.r_event.toLowerCase() === ev.toLowerCase());
  }
  pick ??= cands.find((c) => c.r_status === "active") || cands[0];
  const [run] = await db.query<RunRow>("select * from runs where id=$1", [pick.run_id]);
  return { run, guest: pick };
}

export function describe(c: Classification): string {
  if (c.intent === "yes") return `attending · ${1 + (c.plus_ones || 0)} seat${c.plus_ones ? "s" : ""}${c.dietary.length ? " · " + T.dietText(c.dietary) : ""}`;
  if (c.intent === "no") return c.opt_out ? "declined · asked not to be emailed" : "declined";
  return `${c.intent}${c.opt_out ? " · asked not to be emailed" : ""}`;
}

export async function handleInbound(ctx: Ctx, mail: IncomingMail): Promise<string> {
  const { db } = ctx;
  const now = ctx.now();
  if (!mail.messageId) return "no message id";
  const seen = await db.query("select 1 from inbound_seen where message_id=$1", [mail.messageId]);
  if (seen.length) return "already processed";

  const markSeen = (t: Db) => t.query("insert into inbound_seen (message_id, processed_at) values ($1,$2) on conflict do nothing returning message_id", [mail.messageId, now]);
  const storeIn = (t: Db, runId: string | null, guestId: string | null, status: string, parsed: unknown) =>
    t.query(
      `insert into messages (run_id, guest_id, direction, kind, to_email, from_email, subject, body_text, smtp_message_id, in_reply_to, references_ids, parsed, status, created_at)
       values ($1,$2,'in','reply',$3,$4,$5,$6,$7,$8,$9,$10::text::jsonb,$11,$12)`,
      [runId, guestId, mail.to[0] || null, mail.from, mail.subject, mail.text.slice(0, 5000), mail.messageId, mail.inReplyTo || null, mail.references.join(" ") || null, JSON.stringify(parsed ?? null), status, now],
    );

  if (!mail.from) {
    await markSeen(db);
    return "no sender";
  }
  // Mail from the desk's own address is skipped only if the desk sent it (an invite to a +alias, a host report...).
  // A message the account owner wrote themselves (e.g. replying as a guest listed under a +alias) is processed.
  if (mailboxKey(mail.from) === mailboxKey(ctx.mail.mailer.fromAddress)) {
    const ours = await db.query("select 1 from messages where smtp_message_id=$1 and direction='out' limit 1", [mail.messageId]);
    if (ours.length || /^x-basil-brass/i.test(mail.autoSubmitted || "")) {
      await markSeen(db);
      return "own message";
    }
  }
  if (mail.isBounce) {
    await db.tx(async (t) => {
      if (!(await markSeen(t)).length) return;
      for (const addr of mail.bouncedRecipients) {
        const hit = await t.query<{ run_id: string; guest_id: string }>(
          "update guests set bounced=true where email=$1 and run_id in (select id from runs where status='active') returning run_id, guest_id", [addr]);
        for (const h of hit) await log(t, h.run_id, "bounce", `Email to ${addr} bounced; no more emails to this guest.`, h.guest_id, now);
      }
    });
    return "bounce";
  }

  const route = await routeReply(ctx, mail);
  if (!route) {
    await db.tx(async (t) => {
      if (!(await markSeen(t)).length) return;
      await storeIn(t, null, null, "ignored", { reason: "unknown sender" });
      await log(t, null, "unknown_sender", `Ignored email from ${mail.from}: not a guest of any open event.`, null, now);
    });
    return "unknown sender";
  }
  const { run, guest } = route;

  // A reply counts if the guest sent it before the deadline (by the email's own date), even if we read it a little later,
  // as long as the event hasn't closed yet. Clock skew in the Date header is limited to `now`.
  const sentAt = mail.date && !isNaN(+new Date(mail.date)) ? new Date(Math.min(+new Date(mail.date), +now)) : now;
  if (run.status !== "active" || sentAt > new Date(run.closes_at)) {
    await db.tx(async (t) => {
      if (!(await markSeen(t)).length) return;
      await storeIn(t, run.id, guest.guest_id, "ignored", { reason: "after close" });
      await log(t, run.id, "late_reply", `${guest.guest_id} replied after RSVPs closed; not counted, nothing sent.`, guest.guest_id, now);
    });
    return "late";
  }
  if (isAutoReply(mail.text, mail.subject)) {
    await db.tx(async (t) => {
      if (!(await markSeen(t)).length) return;
      await storeIn(t, run.id, guest.guest_id, "ignored", { reason: "auto-reply" });
      await log(t, run.id, "auto_reply", `${guest.guest_id}: automatic reply (out of office) ignored; still waiting for a real answer.`, guest.guest_id, now);
    });
    return "auto-reply";
  }

  const c = await classifyReply(mail.text, { useLlm: ctx.useLlm });
  return db.tx(async (t) => {
    if (!(await markSeen(t)).length) return "already processed";
    const [g] = await t.query<GuestRow>("select * from guests where id=$1 for update", [guest.id]);
    await storeIn(t, run.id, g.guest_id, "received", c);
    const muted = g.muted || c.opt_out;
    const upd: Record<string, unknown> = { replied: true, last_reply_at: now, last_reply_text: c.cleaned.slice(0, 500), intent: c.intent };
    if (c.opt_out) { upd.do_not_contact = true; upd.muted = true; }
    const [invite] = await t.query<{ smtp_message_id: string }>("select smtp_message_id from messages where run_id=$1 and guest_id=$2 and kind='invite'", [run.id, g.guest_id]);
    const thread = { inReplyTo: mail.messageId, references: [invite?.smtp_message_id, mail.messageId].filter(Boolean) as string[] };
    let action = "";

    if (c.intent === "yes") {
      const plus = c.plus_ones ?? 0;
      if (g.state !== "attending") upd.clear_yes_at = now;
      Object.assign(upd, { state: "attending", plus_ones: plus });
      upd.dietary = JSON.stringify(c.dietary.map((d) => ({ category: d.category, count: d.count })));
      const sameAsBefore = g.state === "attending" && g.plus_ones === plus &&
        JSON.stringify([...(g.dietary || [])].map((d) => `${d.category}:${d.count}`).sort()) === JSON.stringify(c.dietary.map((d) => `${d.category}:${d.count}`).sort());
      if (sameAsBefore) {
        action = "same answer as before; no new reply sent";
      } else if (!muted) {
        const m = T.ack(run, g, plus + 1, c.dietary);
        await enqueue(ctx, t, { runId: run.id, guestId: g.guest_id, kind: "ack", dedupe: `${run.id}:${g.guest_id}:ack:${mail.messageId}`, to: g.email, subject: m.subject, text: m.text, ...thread });
        action = "reply sent";
      } else action = "no reply (asked not to be emailed)";
    } else if (c.intent === "no") {
      Object.assign(upd, { state: "declined", muted: true, clear_yes_at: null, plus_ones: 0, dietary: "[]" });
      action = c.opt_out ? "contact stopped, no reply" : "declined, never emailed again";
    } else {
      const canClarify = !muted && !g.clarify_sent_at;
      if (g.state === "attending" || g.state === "declined") {
        if (canClarify) {
          const m = T.clarify(run, g);
          await enqueue(ctx, t, { runId: run.id, guestId: g.guest_id, kind: "clarify", dedupe: `${run.id}:${g.guest_id}:clarify`, to: g.email, subject: m.subject, text: m.text, ...thread });
          upd.clarify_sent_at = now;
          action = "clarifying question sent; earlier clear answer still stands";
        } else action = "unclear; earlier clear answer still stands";
      } else if (g.state === "clarifying") {
        upd.state = "unclear";
        if (!muted && config.SEND_NOT_COUNTED_NOTE) {
          const m = T.notCounted(run, g);
          await enqueue(ctx, t, { runId: run.id, guestId: g.guest_id, kind: "note", dedupe: `${run.id}:${g.guest_id}:note`, to: g.email, subject: m.subject, text: m.text, ...thread });
        }
        action = "still unclear after clarifying; not counted";
      } else if (canClarify) {
        const m = T.clarify(run, g);
        await enqueue(ctx, t, { runId: run.id, guestId: g.guest_id, kind: "clarify", dedupe: `${run.id}:${g.guest_id}:clarify`, to: g.email, subject: m.subject, text: m.text, ...thread });
        Object.assign(upd, { state: "clarifying", clarify_sent_at: now });
        action = "clarifying question sent";
      } else {
        upd.state = "unclear";
        action = "unclear; not counted";
      }
    }
    const keys = Object.keys(upd);
    await t.query(
      `update guests set ${keys.map((k, i) => `${k}=$${i + 2}${k === "dietary" ? "::text::jsonb" : ""}`).join(", ")} where id=$1`,
      [g.id, ...keys.map((k) => upd[k])],
    );
    await log(t, run.id, "reply", `${g.guest_id} “${c.cleaned.slice(0, 120)}” → ${describe(c)} · ${action}${c.reason ? ` (${c.reason})` : ""}`, g.guest_id, now);
    return action;
  });
}

async function pollInbox(ctx: Ctx): Promise<number> {
  const { db, mail } = ctx;
  if (!mail.inbox) return 0;
  const [r] = await db.query<{ since: Date | null }>(
    "select min(started_at) as since from runs where status='active' or (status='closed' and closed_at > $1)", [new Date(ctx.now().getTime() - 15 * 60_000)]);
  if (!r?.since) return 0;
  const [lock] = await db.query<{ last_imap_uid: string | number }>("select last_imap_uid from tick_lock where id=1");
  const tags = await db.query<{ event_id: string }>(
    "select distinct event_id from runs where status='active' or (status='closed' and closed_at > $1)", [new Date(ctx.now().getTime() - 6 * 3600_000)]);
  const tagSet = tags.map((t) => `[${t.event_id.toLowerCase()}]`);
  const emails = await db.query<{ email: string }>(
    "select distinct g.email from guests g join runs r on r.id=g.run_id where r.status='active' or (r.status='closed' and r.closed_at > $1)", [new Date(ctx.now().getTime() - 6 * 3600_000)]);
  const guestSet = new Set(emails.map((e) => mailboxKey(e.email)));
  const ownKey = mailboxKey(mail.mailer.fromAddress);
  // Gmail-side filter: mail mentioning an open event in the subject, or from one of its guests (capped to keep the query short).
  const fromTerms = [...new Set(emails.map((e) => e.email))].slice(0, 60).map((e) => `from:${e}`);
  const subjTerms = tags.map((t) => `subject:"${t.event_id.replace(/"/g, "")}"`);
  const gmailQuery = emails.length <= 60 ? `newer_than:3d {${[...subjTerms, ...fromTerms].join(" ")}}` : `newer_than:3d {${subjTerms.join(" ")}}`;
  const batch = await mail.inbox.fetch(new Date(r.since), Number(lock?.last_imap_uid || 0), 200,
    (from, subject) => {
      const tagged = tagSet.some((t) => subject.toLowerCase().includes(t));
      const k = mailboxKey(from);
      return k === ownKey ? tagged : guestSet.has(k) || tagged;
    }, gmailQuery);
  let n = 0;
  for (const m of batch.messages) {
    try {
      await handleInbound(ctx, m);
      n++;
    } catch (e) {
      await log(db, null, "inbound_error", `Could not process ${m.messageId} from ${m.from}: ${(e as Error).message}`);
    }
    await db.query("update tick_lock set last_imap_uid=greatest(last_imap_uid,$1) where id=1", [m.uid]);
  }
  await db.query("update tick_lock set last_imap_uid=greatest(last_imap_uid,$1) where id=1", [batch.maxUid]);
  return n;
}

// ======================= Reminders & close =======================

export async function scheduleReminders(ctx: Ctx): Promise<number> {
  const { db } = ctx;
  const now = ctx.now();
  const runs = await db.query<RunRow>("select * from runs where status='active' and closes_at > $1", [now]);
  let n = 0;
  for (const r of runs) {
    let k = 0;
    for (let i = 1; i <= config.MAX_REMINDERS; i++) {
      const due = addMin(new Date(r.started_at), i * num(r.gap_min));
      if (due < new Date(r.closes_at) && due <= now) k = i;
    }
    if (!k) continue;
    const gs = await db.query<GuestRow>(
      `select g.* from guests g where g.run_id=$1 and g.state='awaiting' and not g.replied and not g.muted and not g.bounced and g.reminders_sent < $2
       and exists (select 1 from messages m where m.run_id=g.run_id and m.guest_id=g.guest_id and m.kind='invite' and m.status='sent')`,
      [r.id, k],
    );
    for (const g of gs) {
      const [inv] = await db.query<{ smtp_message_id: string }>("select smtp_message_id from messages where run_id=$1 and guest_id=$2 and kind='invite'", [r.id, g.guest_id]);
      const m = T.reminder(r, g, k);
      const ok = await enqueue(ctx, db, { runId: r.id, guestId: g.guest_id, kind: `reminder${k}`, dedupe: `${r.id}:${g.guest_id}:reminder${k}`, to: g.email, subject: m.subject, text: m.text, inReplyTo: inv?.smtp_message_id, references: inv ? [inv.smtp_message_id] : [] });
      await db.query("update guests set reminders_sent=$2 where id=$1", [g.id, k]);
      if (ok) n++;
    }
    if (gs.length) await log(db, r.id, "reminders", `Reminder ${k} queued for ${gs.length} guest(s) who haven't replied.`, null, now);
  }
  return n;
}

export async function closeRun(ctx: Ctx, runId: string): Promise<boolean> {
  const { db } = ctx;
  const now = ctx.now();
  return db.tx(async (t) => {
    const [r] = await t.query<RunRow>("update runs set status='closed', closed_at=$2 where id=$1 and status='active' returning *", [runId, now]);
    if (!r) return false;
    const gs = await t.query<GuestRow>("select * from guests where run_id=$1 order by row_order", [r.id]);
    const results = seat(gs as unknown as SeatGuest[], r.capacity);
    const report = formatReport(results, gs as unknown as SeatGuest[]);
    await t.query("update runs set report_text=$2 where id=$1", [r.id, report.text]);
    const byId = new Map(gs.map((g) => [g.guest_id, g]));
    for (const res of results) {
      const g = byId.get(res.guest_id)!;
      await t.query("update guests set final_status=$2, final_seats=$3 where id=$1", [g.id, res.status, res.seats]);
      if (res.escalate) {
        const m = T.escalation(r, g, res.escalate);
        await enqueue(ctx, t, { runId: r.id, guestId: g.guest_id, kind: "escalation", dedupe: `${r.id}:${g.guest_id}:escalation`, to: r.host_email, subject: m.subject, text: m.text });
      }
    }
    const f = T.finalReport(r, report.text);
    await enqueue(ctx, t, { runId: r.id, guestId: null, kind: "final", dedupe: `${r.id}:host:final`, to: r.host_email, subject: f.subject, text: f.text });
    for (const res of results) {
      const g = byId.get(res.guest_id)!;
      if (g.muted || g.do_not_contact || g.bounced) continue;
      if (res.status === "ATTENDING" && config.SEND_CONFIRMATIONS) {
        const m = T.confirmed(r, g, res.seats, g.dietary || []);
        await enqueue(ctx, t, { runId: r.id, guestId: g.guest_id, kind: "confirm", dedupe: `${r.id}:${g.guest_id}:confirm`, to: g.email, subject: m.subject, text: m.text });
      } else if (res.status === "WAITLISTED") {
        const m = T.waitlisted(r, g, res.requested);
        await enqueue(ctx, t, { runId: r.id, guestId: g.guest_id, kind: "waitlist", dedupe: `${r.id}:${g.guest_id}:waitlist`, to: g.email, subject: m.subject, text: m.text });
      }
    }
    await t.query("update messages set status='cancelled', error='RSVP window closed' where run_id=$1 and status='queued' and kind in ('invite','reminder1','reminder2','ack','clarify','note')", [r.id]);
    const esc = results.filter((x) => x.escalate).map((x) => x.guest_id);
    await log(t, r.id, "closed", `RSVPs closed. Headcount ${report.total} of ${r.capacity}.${esc.length ? ` Escalated: ${esc.join(", ")}.` : ""} Final report queued to ${r.host_email}.`, null, now);
    return true;
  });
}

export async function closeDue(ctx: Ctx): Promise<number> {
  // Close only once the inbox has been read at or after the deadline, so replies sent in time are counted.
  // If the inbox can't be read, close anyway 3 minutes after the deadline.
  const [lk] = await ctx.db.query<{ last_inbox_ok_at: Date }>("select last_inbox_ok_at from tick_lock where id=1");
  const inboxAt = ctx.mail.inbox ? new Date(lk?.last_inbox_ok_at ?? 0) : ctx.now();
  const due = await ctx.db.query<{ id: string }>(
    "select id from runs where status='active' and closes_at <= $1 and (closes_at <= $2 or closes_at <= $3) order by closes_at",
    [ctx.now(), inboxAt, new Date(ctx.now().getTime() - 3 * 60_000)]);
  let n = 0;
  for (const d of due) if (await closeRun(ctx, d.id)) n++;
  return n;
}

// ======================= Tick =======================

export type TickResult = { skipped?: string; inboxError?: string; inbound?: number; reminders?: number; closed?: number; sent?: number; cancelled?: number; failed?: number; ms?: number };

export async function tick(ctx: Ctx, opts: { source?: string; minIntervalMs?: number; budgetMs?: number; skipInbox?: boolean; inboxTimeoutMs?: number } = {}): Promise<TickResult> {
  const { db } = ctx;
  const start = Date.now();
  const budget = opts.budgetMs ?? config.TICK_BUDGET_MS;
  const deadline = start + budget;
  const now = ctx.now();
  const holder = globalThis.crypto.randomUUID();
  const lockArgs: unknown[] = [new Date(now.getTime() + budget + 10_000), holder, now];
  let cond = "locked_until < $3";
  if (opts.minIntervalMs) {
    // Page-load ticks throttle on their own timestamp; inbox ticks throttle on the inbox timestamp,
    // so frequent page loads can never starve the inbox (they used to share one timer).
    cond += opts.skipInbox ? " and last_tick_at < $4" : " and last_inbox_at < $4";
    lockArgs.push(new Date(now.getTime() - opts.minIntervalMs));
  }
  const setCol = opts.skipInbox ? "last_tick_at=$3" : "last_tick_at=$3, last_inbox_at=$3";
  let got = await db.query(`update tick_lock set locked_until=$1, holder=$2, ${setCol} where id=1 and ${cond} returning id`, lockArgs);
  // A scheduler (inbox) tick waits briefly for a running page-load tick instead of giving up.
  for (let i = 0; !got.length && !opts.skipInbox && i < 16; i++) {
    const [row] = await db.query<{ busy: boolean; recent: boolean }>(
      "select locked_until >= $1 as busy, last_inbox_at >= $2 as recent from tick_lock where id=1", [ctx.now(), opts.minIntervalMs ? new Date(now.getTime() - opts.minIntervalMs) : new Date(0)]);
    if (!row?.busy || row.recent) break;
    await new Promise((r) => setTimeout(r, 500));
    got = await db.query(`update tick_lock set locked_until=$1, holder=$2, ${setCol} where id=1 and ${cond} returning id`, lockArgs);
  }
  if (!got.length) return { skipped: "another tick is running or ran recently" };
  const out: TickResult = {};
  try {
    // An email whose send was cut off (function stopped mid-send) is retried after 3 minutes.
    const stuck = await db.query<{ id: string }>(
      `update messages set status='queued', error='retry: previous send was interrupted' where direction='out' and status='sending' and send_after < $1 and attempts < $2
         and kind in ('invite','final','escalation','file_error','confirm','waitlist') returning id`,
      [new Date(now.getTime() - 3 * 60_000), config.SEND_RETRIES]);
    // Anything else cut off mid-send may already have gone out; never risk sending it twice.
    await db.query(`update messages set status='failed', error='interrupted mid-send; not retried to avoid a duplicate'
      where direction='out' and status='sending' and send_after < $1 and kind not in ('invite','final','escalation','file_error','confirm','waitlist')`,
      [new Date(now.getTime() - 3 * 60_000)]);
    if (stuck.length) await log(db, null, "send_retry", `${stuck.length} interrupted email(s) queued again.`, null, now);
    // The inbox step is capped so reminders, closing and sending always run even if Gmail IMAP is slow.
    if (!opts.skipInbox) try {
      const readStart = ctx.now();
      out.inbound = await Promise.race([
        pollInbox(ctx),
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error(`inbox check timed out after ${(opts.inboxTimeoutMs ?? 25_000) / 1000}s`)), opts.inboxTimeoutMs ?? 25_000)),
      ]);
      // Everything that had arrived by `readStart` has now been read.
      await db.query("update tick_lock set last_inbox_ok_at=greatest(last_inbox_ok_at,$1) where id=1", [readStart]);
    } catch (e) {
      out.inboxError = (e as Error).message.slice(0, 300);
      await log(db, null, "inbox_error", out.inboxError).catch(() => {});
    }
    // On-time close: if an event's deadline falls within the next 20 s, wait for it here, read the inbox once more
    // (so replies sent right up to the deadline count), then close and send the report straight away,
    // instead of leaving it to the next scheduler run.
    if (!opts.skipInbox && ctx.mail.inbox) {
      const [soon] = await db.query<{ closes_at: Date | null }>(
        "select min(closes_at) as closes_at from runs where status='active' and closes_at > $1 and closes_at <= $2",
        [ctx.now(), new Date(ctx.now().getTime() + 20_000)]);
      const waitMs = soon?.closes_at ? +new Date(soon.closes_at) - +ctx.now() + 500 : 0;
      if (waitMs > 0 && Date.now() + waitMs + 20_000 < deadline) {
        await sleepFor(ctx, waitMs);
        try {
          const readStart = ctx.now();
          out.inbound = (out.inbound || 0) + (await Promise.race([
            pollInbox(ctx),
            new Promise<never>((_, rej) => setTimeout(() => rej(new Error("inbox check at deadline timed out after 12s")), 12_000)),
          ]));
          await db.query("update tick_lock set last_inbox_ok_at=greatest(last_inbox_ok_at,$1) where id=1", [readStart]);
        } catch (e) {
          await log(db, null, "inbox_error", (e as Error).message.slice(0, 300)).catch(() => {});
        }
      }
    }
    out.reminders = await scheduleReminders(ctx);
    out.closed = await closeDue(ctx);
    Object.assign(out, await drain(ctx, deadline));
  } finally {
    await db.query("update tick_lock set locked_until='epoch' where id=1 and holder=$1", [holder]);
  }
  out.ms = Date.now() - start;
  return out;
}

// ======================= Read models =======================

export async function getRunDetail(db: Db, runId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(runId)) return null;
  const [run] = await db.query<RunRow>("select * from runs where id=$1", [runId]);
  if (!run) return null;
  const guests = await db.query<GuestRow>("select * from guests where run_id=$1 order by row_order", [runId]);
  const messages = await db.query<MessageRow>(
    "select id, run_id, guest_id, direction, kind, to_email, from_email, subject, body_text, status, error, created_at, sent_at, parsed from messages where run_id=$1 order by created_at, priority", [runId]);
  const activity = await db.query<{ at: Date; type: string; detail: string; guest_id: string | null }>(
    "select at, type, detail, guest_id from event_log where run_id=$1 order by at desc, id desc limit 200", [runId]);
  if (!run) return null;
  const counts = {
    total: guests.length,
    attending: guests.filter((g) => g.state === "attending").length,
    awaiting: guests.filter((g) => g.state === "awaiting").length,
    clarifying: guests.filter((g) => g.state === "clarifying").length,
    out: guests.filter((g) => g.state === "declined" || g.state === "unclear").length,
    replied: guests.filter((g) => g.replied).length,
    seatsRequested: guests.filter((g) => g.state === "attending").reduce((a, g) => a + 1 + g.plus_ones, 0),
    vipSilent: guests.filter((g) => g.vip && (g.state === "awaiting" || g.state === "clarifying")).map((g) => g.guest_id),
    emailsSent: messages.filter((m) => m.direction === "out" && m.status === "sent").length,
    emailsQueued: messages.filter((m) => m.direction === "out" && (m.status === "queued" || m.status === "sending")).length,
    repliesAnswered: messages.filter((m) => m.direction === "out" && ["ack", "clarify", "note"].includes(m.kind) && m.status === "sent").length,
  };
  const nextReminder = (() => {
    if (run.status !== "active") return null;
    for (let i = 1; i <= config.MAX_REMINDERS; i++) {
      const due = addMin(new Date(run.started_at), i * num(run.gap_min));
      if (due < new Date(run.closes_at) && due > new Date()) return { k: i, at: due };
    }
    return null;
  })();
  return { run, guests, messages, activity, counts, nextReminder };
}

export async function listRuns(db: Db) {
  const runs = await db.query<RunRow & { guests: number; attending_seats: number; final_seats: number | null; replied: number; vip_silent: number }>(
    `select r.*, (select count(*)::int from guests g where g.run_id=r.id) as guests,
       (select coalesce(sum(case when g.state='attending' then 1+g.plus_ones else 0 end),0)::int from guests g where g.run_id=r.id) as attending_seats,
       (select sum(g.final_seats)::int from guests g where g.run_id=r.id) as final_seats,
       (select count(*)::int from guests g where g.run_id=r.id and g.replied) as replied,
       (select count(*)::int from guests g where g.run_id=r.id and g.vip and g.state in ('awaiting','clarifying')) as vip_silent
     from runs r order by r.created_at desc limit 200`);
  const rejected = await db.query<{ id: string; event_id: string | null; event_name: string | null; host_email: string | null; file_name: string | null; errors: FileError[]; created_at: Date }>(
    "select * from rejected_uploads order by created_at desc limit 20");
  const recent = await db.query<{ at: Date; run_id: string; event_id: string; guest_id: string; name: string; text: string; reply: string | null; kind: string | null }>(
    `select m.created_at as at, m.run_id, r.event_id, m.guest_id, g.name, coalesce(m.parsed->>'cleaned', m.body_text) as text,
       (select o.body_text from messages o where o.run_id=m.run_id and o.guest_id=m.guest_id and o.direction='out' and o.kind in ('ack','clarify','note') and o.created_at >= m.created_at order by o.created_at limit 1) as reply,
       (select o.kind from messages o where o.run_id=m.run_id and o.guest_id=m.guest_id and o.direction='out' and o.kind in ('ack','clarify','note') and o.created_at >= m.created_at order by o.created_at limit 1) as kind
     from messages m join runs r on r.id=m.run_id left join guests g on g.run_id=m.run_id and g.guest_id=m.guest_id
     where m.direction='in' and m.status='received' order by m.created_at desc limit 8`);
  const totals = await db.query<{ invited: number; replied: number; delivered: number }>(
    `select (select count(*)::int from guests) as invited, (select count(*)::int from guests where replied) as replied,
       (select count(*)::int from runs where status='closed') as delivered`);
  return { runs, rejected, recent, totals: totals[0] };
}


/** One guest (by email) across events: history plus the latest conversation. */
export async function getGuestDetail(db: Db, email: string) {
  const e = email.trim().toLowerCase();
  const history = await db.query<{ run_id: string; event_id: string; event_name: string; started_at: Date; status: string; state: string; final_status: string | null; final_seats: number | null; plus_ones: number; vip: boolean; name: string; dietary: { category: string; count: number }[]; replied: boolean; last_reply_at: Date | null; do_not_contact: boolean }>(
    `select g.run_id, r.event_id, r.event_name, r.started_at, r.status, g.state, g.final_status, g.final_seats, g.plus_ones, g.vip, g.name, g.dietary, g.replied, g.last_reply_at, g.do_not_contact
     from guests g join runs r on r.id=g.run_id where g.email=$1 and r.status <> 'superseded' order by r.started_at desc limit 50`, [e]);
  if (!history.length) return null;
  const latest = history[0];
  const [{ guest_id }] = await db.query<{ guest_id: string }>("select guest_id from guests where run_id=$1 and email=$2", [latest.run_id, e]);
  const thread = await db.query<{ direction: string; kind: string; body_text: string; parsed: { cleaned?: string } | null; created_at: Date; sent_at: Date | null; status: string }>(
    "select direction, kind, body_text, parsed, created_at, sent_at, status from messages where run_id=$1 and guest_id=$2 and kind not in ('escalation','final') order by created_at", [latest.run_id, guest_id]);
  const replyMins = history.filter((h) => h.last_reply_at).map((h) => (+new Date(h.last_reply_at!) - +new Date(h.started_at)) / 60000);
  return {
    email: e, name: latest.name, vip: history.some((h) => h.vip), invited: history.length,
    attended: history.filter((h) => h.final_status === "ATTENDING").length,
    avgReplyMinutes: replyMins.length ? Math.round(replyMins.reduce((a, b) => a + b, 0) / replyMins.length) : null,
    usualPlusOnes: Math.round(history.filter((h) => h.state === "attending").reduce((a, h) => a + h.plus_ones, 0) / Math.max(1, history.filter((h) => h.state === "attending").length)),
    dietary: latest.dietary, optedOut: history.some((h) => h.do_not_contact),
    history: history.map((h) => ({ runId: h.run_id, eventId: h.event_id, eventName: h.event_name, startedAt: h.started_at, runStatus: h.status, state: h.state, finalStatus: h.final_status, seats: h.final_seats ?? (h.state === "attending" ? 1 + h.plus_ones : 0) })),
    thread: thread.map((m) => ({ direction: m.direction, kind: m.kind, text: m.direction === "in" ? (m.parsed?.cleaned ?? m.body_text) : m.body_text, at: m.sent_at || m.created_at, status: m.status })),
  };
}

/** Aggregates across closed events for the Reports tab. */
export async function getReports(db: Db) {
  const runs = await db.query<{ id: string; event_id: string; event_name: string; capacity: number; started_at: Date; closed_at: Date; window_min: string | number; gap_min: string | number; seats: number; guests: number; replied: number }>(
    `select r.id, r.event_id, r.event_name, r.capacity, r.started_at, r.closed_at, r.window_min, r.gap_min,
       coalesce((select sum(final_seats) from guests g where g.run_id=r.id),0)::int as seats,
       (select count(*)::int from guests g where g.run_id=r.id) as guests,
       (select count(*)::int from guests g where g.run_id=r.id and g.replied) as replied
     from runs r where r.status='closed' order by r.closed_at desc limit 100`);
  // Reply speed: share of guests whose FIRST reply arrived by each tenth of the window, averaged over events.
  const firsts = await db.query<{ run_id: string; frac: number }>(
    `select m.run_id, min(extract(epoch from (m.created_at - r.started_at)) / (r.window_min * 60)) as frac
     from messages m join runs r on r.id=m.run_id
     where r.status='closed' and m.direction='in' and m.status='received' group by m.run_id, m.guest_id`);
  const curve = Array.from({ length: 11 }, (_, i) => {
    const x = i / 10;
    const per = runs.filter((r) => r.guests > 0).map((r) => firsts.filter((f) => f.run_id === r.id && Number(f.frac) <= x).length / r.guests);
    return { x, pct: per.length ? Math.round((100 * per.reduce((a, b) => a + b, 0)) / per.length) : 0 };
  });
  const reminderMarks = runs.length ? [1, 2].map((k) => (k * Number(runs[0].gap_min)) / Number(runs[0].window_min)).filter((x) => x < 1) : [];
  const diet = await db.query<{ category: string; n: number }>(
    `select d->>'category' as category, sum(least((d->>'count')::int, g.final_seats))::int as n
     from guests g join runs r on r.id=g.run_id, jsonb_array_elements(g.dietary) d
     where r.status='closed' and g.final_status='ATTENDING' group by 1 order by 2 desc`);
  const seatsTotal = runs.reduce((a, r) => a + r.seats, 0);
  const stated = diet.reduce((a, d) => a + d.n, 0);
  return {
    runs: runs.map((r) => ({ runId: r.id, eventId: r.event_id, eventName: r.event_name, capacity: r.capacity, seats: r.seats, guests: r.guests, replied: r.replied, closedAt: r.closed_at })),
    curve, reminderMarks, dietary: diet, seatsTotal, noneStated: Math.max(0, seatsTotal - stated),
    overCapacity: runs.filter((r) => r.seats > r.capacity).length,
  };
}


// ======================= RSVP page (guest picks options, then presses Send) =======================

export type RsvpView = {
  guestName: string; eventId: string; eventName: string; closesAt: Date; open: boolean; superseded: boolean;
  state: string; plusOnes: number; dietary: { category: string; count: number }[]; categories: readonly string[]; maxPlusOnes: number;
};

async function rsvpLookup(db: Db, token: string) {
  if (!/^[0-9a-f]{32}$/i.test(token)) return null;
  const [g] = await db.query<GuestRow>("select * from guests where rsvp_token=$1", [token.toLowerCase()]);
  if (!g) return null;
  const [run] = await db.query<RunRow>("select * from runs where id=$1", [g.run_id]);
  return run ? { g, run } : null;
}

export async function getRsvp(ctx: Ctx, token: string): Promise<RsvpView | null> {
  const x = await rsvpLookup(ctx.db, token);
  if (!x) return null;
  const { g, run } = x;
  return {
    guestName: g.name, eventId: run.event_id, eventName: run.event_name || run.event_id, closesAt: run.closes_at,
    open: run.status === "active" && ctx.now() < new Date(run.closes_at), superseded: run.status === "superseded",
    state: g.state, plusOnes: g.plus_ones, dietary: g.dietary || [], categories: config.DIETARY_CATEGORIES, maxPlusOnes: config.MAX_PLUS_ONES,
  };
}

export type RsvpInput = { attending: "yes" | "no"; plusOnes?: number; dietary?: Record<string, number>; note?: string };

export async function submitRsvp(ctx: Ctx, token: string, input: RsvpInput): Promise<{ ok: true; summary: string } | { ok: false; status: number; error: string }> {
  const { db } = ctx;
  const now = ctx.now();
  const x = await rsvpLookup(db, token);
  if (!x) return { ok: false, status: 404, error: "This RSVP link isn't valid. Please use the link in your latest invitation email." };
  const { run } = x;
  if (run.status === "superseded") return { ok: false, status: 409, error: "This invitation was replaced by a newer one. Please use the link in your latest email." };
  if (run.status !== "active" || now >= new Date(run.closes_at)) {
    await log(db, run.id, "late_reply", `${x.g.guest_id} tried to reply on the RSVP page after RSVPs closed; not counted.`, x.g.guest_id, now);
    return { ok: false, status: 409, error: "Replies for this event have closed, so we can't take your answer now." };
  }
  if (input.attending !== "yes" && input.attending !== "no") return { ok: false, status: 400, error: "Please choose whether you're coming." };
  const plus = input.attending === "yes" ? Math.round(Number(input.plusOnes ?? 0)) : 0;
  if (!Number.isFinite(plus) || plus < 0 || plus > config.MAX_PLUS_ONES) return { ok: false, status: 400, error: `You can bring between 0 and ${config.MAX_PLUS_ONES} guests.` };
  const party = plus + 1;
  const dietary: { category: string; count: number }[] = [];
  if (input.attending === "yes") {
    for (const [cat, n] of Object.entries(input.dietary || {})) {
      if (!(config.DIETARY_CATEGORIES as readonly string[]).includes(cat)) return { ok: false, status: 400, error: `Unknown dietary option '${cat}'.` };
      const c = Math.round(Number(n));
      if (!Number.isFinite(c) || c < 1 || c > party) return { ok: false, status: 400, error: `${cat}: choose between 1 and ${party} ${party === 1 ? "person" : "people"}.` };
      dietary.push({ category: cat, count: c });
    }
  }
  const note = String(input.note || "").slice(0, 500).trim();
  const summary = input.attending === "yes"
    ? `Yes, I'll be there${plus ? ` with ${plus} guest${plus > 1 ? "s" : ""}` : ""}.${dietary.length ? ` Dietary: ${dietary.map((d) => `${d.category} x${d.count}`).join(", ")}.` : ""}${note ? ` ${note}` : ""}`
    : `Sorry, I can't make it.${note ? ` ${note}` : ""}`;
  const formId = `<rsvp-${globalThis.crypto.randomUUID()}@${(ctx.mail.mailer.fromAddress.split("@")[1] || "desk")}>`;
  return db.tx(async (t) => {
    const [g] = await t.query<GuestRow>("select * from guests where id=$1 for update", [x.g.id]);
    const parsed = { intent: input.attending, opt_out: false, plus_ones: input.attending === "yes" ? plus : null, dietary, confidence: 1, source: "form", cleaned: summary };
    await t.query(
      `insert into messages (run_id, guest_id, direction, kind, to_email, from_email, subject, body_text, smtp_message_id, parsed, status, created_at)
       values ($1,$2,'in','reply',$3,$4,$5,$6,$7,$8::text::jsonb,'received',$9)`,
      [run.id, g.guest_id, ctx.mail.mailer.fromAddress, g.email, `${T.threadSubject(run)} (RSVP page)`, summary, formId, JSON.stringify(parsed), now]);
    const upd: Record<string, unknown> = { replied: true, last_reply_at: now, last_reply_text: summary, intent: input.attending };
    let action: string;
    if (input.attending === "yes") {
      if (g.state !== "attending") upd.clear_yes_at = now;
      Object.assign(upd, { state: "attending", plus_ones: plus, dietary: JSON.stringify(dietary) });
      if (!g.muted && !g.do_not_contact) {
        const [invite] = await t.query<{ smtp_message_id: string }>("select smtp_message_id from messages where run_id=$1 and guest_id=$2 and kind='invite'", [run.id, g.guest_id]);
        const m = T.ack(run, g, party, dietary);
        await enqueue(ctx, t, { runId: run.id, guestId: g.guest_id, kind: "ack", dedupe: `${run.id}:${g.guest_id}:ack:${formId}`, to: g.email, subject: m.subject, text: m.text,
          inReplyTo: invite?.smtp_message_id || null, references: invite ? [invite.smtp_message_id] : [] });
        action = "reply sent";
      } else action = "no reply (asked not to be emailed)";
    } else {
      Object.assign(upd, { state: "declined", muted: true, clear_yes_at: null, plus_ones: 0, dietary: "[]" });
      action = "declined, never emailed again";
    }
    const keys = Object.keys(upd);
    await t.query(`update guests set ${keys.map((k, i) => `${k}=$${i + 2}${k === "dietary" ? "::text::jsonb" : ""}`).join(", ")} where id=$1`, [g.id, ...keys.map((k) => upd[k])]);
    await log(t, run.id, "reply", `${g.guest_id} via RSVP page: “${summary.slice(0, 120)}” · ${action}`, g.guest_id, now);
    return { ok: true as const, summary };
  });
}
