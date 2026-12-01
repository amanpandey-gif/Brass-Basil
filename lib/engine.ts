import { describeParsed, parseReply } from "./replyParser";
import { parseWorkbook } from "./roster";
import type {
  Email, EventInfo, FinalStatus, Guest, GuestReply, GuestResult, ParsedReply, RunResult,
} from "./types";

type State = "PENDING" | "ATTENDING" | "DECLINED" | "AWAITING_CLARIFICATION" | "UNCLEAR";

type GuestState = {
  g: Guest;
  state: State;
  everReplied: boolean;
  everDeclined: boolean;
  optedOut: boolean;
  reminders: number;
  lastEmailAt: number;
  clarificationSent: boolean;
  plusOnes: number;
  dietary: Record<string, number>;
  attendingSince: number; // minute their attendance was confirmed (queue order)
  seq: number; // tie-breaker: order the confirming reply was received
  replies: { minute: number; text: string; interpreted: string }[];
  note: string;
};

const MAX_REMINDERS = 2;

const tag = (ev: EventInfo) => `[${ev.event_id}]`;

function fmtMin(m: number) {
  return Number.isInteger(m) ? `${m}` : m.toFixed(1);
}

function inviteBody(ev: EventInfo, g: Guest): string {
  return [
    `Dear ${g.name || "Guest"},`,
    "",
    `You are invited to ${ev.event_name || ev.event_id}, organised by Basil & Brass Events.`,
    "",
    "Please reply to this email and let us know:",
    "  1. Are you coming? (yes / no)",
    "  2. Are you bringing anyone? If so, how many people?",
    "  3. Do you or your guests have any dietary requirements?",
    "",
    `RSVPs close ${fmtMin(ev.rsvp_window_minutes)} minutes after this email.`,
    "If you would rather not receive further emails about this event, just reply and say so.",
    "",
    "Warm regards,",
    "Basil & Brass Events",
  ].join("\n");
}

function reminderBody(ev: EventInfo, g: Guest, n: number): string {
  return [
    `Dear ${g.name || "Guest"},`,
    "",
    `A gentle reminder${n === MAX_REMINDERS ? " (final)" : ""}: we haven't yet heard from you about ${ev.event_name || ev.event_id}.`,
    "Could you reply with whether you're coming, whether you're bringing anyone, and any dietary requirements?",
    "",
    "Warm regards,",
    "Basil & Brass Events",
  ].join("\n");
}

function clarifyBody(ev: EventInfo, g: Guest): string {
  return [
    `Dear ${g.name || "Guest"},`,
    "",
    `Thank you for your reply about ${ev.event_name || ev.event_id}. We weren't able to tell for certain whether you'll attend.`,
    "Could you reply with a clear YES or NO, how many people (if any) you're bringing, and any dietary requirements?",
    "",
    "If we don't receive a clear answer before RSVPs close, we'll have to count you as not attending.",
    "",
    "Warm regards,",
    "Basil & Brass Events",
  ].join("\n");
}

function waitlistBody(ev: EventInfo, g: Guest, seats: number): string {
  return [
    `Dear ${g.name || "Guest"},`,
    "",
    `Thank you for wanting to join us at ${ev.event_name || ev.event_id}. Unfortunately the venue is at full capacity,`,
    `so you${seats > 1 ? ` and your party of ${seats}` : ""} are on the WAITLIST. You do not have a confirmed seat at this time.`,
    "",
    "We will contact you if a seat becomes available.",
    "",
    "Warm regards,",
    "Basil & Brass Events",
  ].join("\n");
}

function escalationBody(ev: EventInfo, g: Guest): string {
  return [
    `VIP guest ${g.guest_id} (${g.name || "no name"}, ${g.email}) has not replied by the time the RSVP window closed.`,
    "",
    `Event: ${ev.event_id} ${ev.event_name}`,
    "They have NOT been counted in the final headcount. This is your call: please contact them directly if you want to hold a seat.",
  ].join("\n");
}

export function buildFinalReport(results: GuestResult[], total: number, dietary: Record<string, number>): string {
  const lines = results.map((r) => `${r.guest_id} | ${r.status} | ${r.seats}`);
  lines.push("");
  lines.push(`Total headcount: ${total}`);
  lines.push("");
  lines.push("Dietary requirements:");
  const d = Object.entries(dietary).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  if (d.length === 0) lines.push("None");
  else for (const [k, v] of d) lines.push(`${k}: ${v}`);
  return lines.join("\n");
}

export function invalidResult(errors: string[], warnings: string[], ev: Partial<EventInfo>): RunResult {
  const hostOk = !!ev.host_email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ev.host_email);
  const emails: Email[] = [];
  if (hostOk) {
    emails.push({
      minute: 0,
      to: ev.host_email!,
      kind: "INPUT_ERROR",
      subject: `[${ev.event_id || "UNKNOWN-EVENT"}] Input error: guest list not processed`,
      body: [
        "Your guest list could not be processed, so NO emails have been sent to guests.",
        "",
        "Please fix the following and upload the file again:",
        ...errors.map((e) => `  - ${e}`),
      ].join("\n"),
    });
  }
  return {
    ok: false,
    status: "INVALID_INPUT",
    errors,
    warnings,
    host_email: hostOk ? ev.host_email! : null,
    emails,
    guest_emails_sent: 0,
  };
}

export function runEvent(ev: EventInfo, guests: Guest[], inputReplies: GuestReply[], warningsIn: string[] = []): RunResult {
  const warnings = [...warningsIn];
  const emails: Email[] = [];
  const close = ev.rsvp_window_minutes;
  const gap = ev.reminder_gap_minutes;

  const states: GuestState[] = guests.map((g) => ({
    g, state: "PENDING", everReplied: false, everDeclined: false, optedOut: false, reminders: 0,
    lastEmailAt: 0, clarificationSent: false, plusOnes: 0, dietary: {}, attendingSince: Infinity, seq: Infinity,
    replies: [], note: "",
  }));
  const byId = new Map(states.map((s) => [s.g.guest_id.toLowerCase(), s]));
  const byEmail = new Map(states.map((s) => [s.g.email.toLowerCase(), s]));

  const send = (minute: number, s: GuestState | null, to: string, kind: Email["kind"], subject: string, body: string) => {
    emails.push({ minute, to, kind, subject: `${tag(ev)} ${subject}`, body, guest_id: s?.g.guest_id });
  };
  const mayEmail = (s: GuestState) => !s.optedOut && !s.everDeclined;

  // t = 0: invite everyone
  for (const s of states) {
    send(0, s, s.g.email, "INVITE", `You're invited: ${ev.event_name || ev.event_id} - please RSVP`, inviteBody(ev, s.g));
  }

  // Resolve and order replies
  const replies = inputReplies
    .map((r, i) => ({ ...r, i, minute: Number(r.minute) }))
    .filter((r) => {
      const s = (r.guest_id && byId.get(String(r.guest_id).trim().toLowerCase())) || (r.email && byEmail.get(String(r.email).trim().toLowerCase()));
      if (!s) {
        warnings.push(`Reply from unknown guest ${r.guest_id || r.email} ignored.`);
        return false;
      }
      if (!Number.isFinite(r.minute) || r.minute < 0) {
        warnings.push(`Reply from ${r.guest_id || r.email} has an invalid time and was ignored.`);
        return false;
      }
      if (r.minute > close) {
        warnings.push(`Reply from ${s.g.guest_id} at minute ${fmtMin(r.minute)} arrived after the RSVP window closed (minute ${fmtMin(close)}) and was ignored.`);
        s.replies.push({ minute: r.minute, text: r.text, interpreted: "LATE - ignored" });
        return false;
      }
      return true;
    })
    .sort((a, b) => a.minute - b.minute || a.i - b.i);

  let seq = 0;
  const applyReply = (s: GuestState, minute: number, text: string) => {
    const p: ParsedReply = parseReply(text);
    s.replies.push({ minute, text, interpreted: describeParsed(p) });
    s.everReplied = true;
    if (p.optOut) s.optedOut = true;

    if (p.intent === "YES") {
      if (s.state !== "ATTENDING") { s.attendingSince = minute; s.seq = seq++; }
      s.state = "ATTENDING";
      s.plusOnes = p.plusOnes;
      s.dietary = p.dietary;
      s.note = p.plusOnes ? `Bringing ${p.plusOnes}` : "";
    } else if (p.intent === "NO") {
      s.state = "DECLINED";
      s.everDeclined = true;
      s.plusOnes = 0;
      s.dietary = {};
      s.attendingSince = Infinity;
      s.note = p.optOut && !/\b(no|not|can'?t|decline|regret)/i.test(text) ? "Asked not to be contacted" : "Declined";
    } else {
      // MAYBE / UNCLEAR: one clarifying email, then counted as not attending
      if (!s.clarificationSent && mayEmail(s)) {
        s.clarificationSent = true;
        s.state = "AWAITING_CLARIFICATION";
        s.note = "Unclear reply; clarification sent";
        send(minute, s, s.g.email, "CLARIFICATION", "Please confirm: are you attending?", clarifyBody(ev, s.g));
      } else {
        s.state = "UNCLEAR";
        s.note = s.clarificationSent ? "Still unclear after clarification; counted as not attending" : "Unclear reply; guest opted out of email so no clarification sent; counted as not attending";
      }
      s.attendingSince = Infinity;
      s.plusOnes = 0;
      s.dietary = {};
    }
  };

  // Event loop: interleave replies with reminder sends, in time order (replies win ties).
  let ri = 0;
  for (;;) {
    let nextRem = Infinity;
    for (const s of states) {
      if (s.everReplied || s.reminders >= MAX_REMINDERS || !mayEmail(s)) continue;
      const due = s.lastEmailAt + gap;
      if (due < close && due < nextRem) nextRem = due;
    }
    const nextReply = ri < replies.length ? replies[ri].minute : Infinity;
    if (nextRem === Infinity && nextReply === Infinity) break;
    if (nextReply <= nextRem) {
      const r = replies[ri++];
      const s = (r.guest_id && byId.get(String(r.guest_id).trim().toLowerCase())) || byEmail.get(String(r.email).trim().toLowerCase())!;
      applyReply(s, r.minute, r.text);
    } else {
      for (const s of states) {
        if (s.everReplied || s.reminders >= MAX_REMINDERS || !mayEmail(s)) continue;
        if (s.lastEmailAt + gap === nextRem) {
          s.reminders++;
          s.lastEmailAt = nextRem;
          send(nextRem, s, s.g.email, "REMINDER", `Reminder ${s.reminders}: please RSVP for ${ev.event_name || ev.event_id}`, reminderBody(ev, s.g, s.reminders));
        }
      }
    }
  }

  // ---- Window closes ----
  // 1. VIP escalations, straight away
  const escalations: string[] = [];
  for (const s of states) {
    if (s.g.vip && !s.everReplied) {
      escalations.push(s.g.guest_id);
      send(close, null, ev.host_email, "ESCALATION", `ESCALATION [${s.g.guest_id}]`, escalationBody(ev, s.g));
    }
  }

  // 2. Seat allocation: VIPs first, then others in reply order; whole parties only.
  const wanting = states
    .filter((s) => s.state === "ATTENDING")
    .sort((a, b) => (Number(b.g.vip) - Number(a.g.vip)) || a.attendingSince - b.attendingSince || a.seq - b.seq);
  let free = ev.venue_capacity;
  const seated = new Set<GuestState>();
  const waitlisted = new Set<GuestState>();
  for (const s of wanting) {
    const need = 1 + s.plusOnes;
    if (need <= free) { seated.add(s); free -= need; }
    else waitlisted.add(s);
  }

  for (const s of states) {
    if (!waitlisted.has(s)) continue;
    s.note = `Waitlisted: venue full (party of ${1 + s.plusOnes})`;
    if (mayEmail(s)) send(close, s, s.g.email, "WAITLIST", `You are on the waitlist for ${ev.event_name || ev.event_id}`, waitlistBody(ev, s.g, 1 + s.plusOnes));
    else s.note += "; not emailed (asked not to be contacted)";
  }

  // 3. Final results
  const results: GuestResult[] = states.map((s) => {
    let status: FinalStatus;
    if (seated.has(s)) status = "ATTENDING";
    else if (waitlisted.has(s)) status = "WAITLISTED";
    else if (!s.everReplied) status = "NO_REPLY";
    else status = "DECLINED";
    let note = s.note;
    if (status === "NO_REPLY") note = s.g.vip ? "VIP did not reply; escalated to host; not counted" : `No reply after ${s.reminders} reminder(s)`;
    if (s.state === "AWAITING_CLARIFICATION") note = "No answer to clarification; counted as not attending";
    return {
      guest_id: s.g.guest_id,
      name: s.g.name,
      email: s.g.email,
      vip: s.g.vip,
      status,
      seats: status === "ATTENDING" ? 1 + s.plusOnes : 0,
      requested_seats: s.state === "ATTENDING" ? 1 + s.plusOnes : 0,
      plus_ones: status === "ATTENDING" ? s.plusOnes : 0,
      dietary: status === "ATTENDING" ? s.dietary : {},
      opted_out: s.optedOut,
      reminders_sent: s.reminders,
      clarification_sent: s.clarificationSent,
      escalated: escalations.includes(s.g.guest_id),
      note: (status === "ATTENDING" && !note) ? "Confirmed" : note,
      replies: s.replies,
    };
  });

  const total = results.reduce((a, r) => a + r.seats, 0);
  const dietary: Record<string, number> = {};
  for (const r of results) for (const [k, v] of Object.entries(r.dietary)) dietary[k] = (dietary[k] || 0) + v;

  const final_report = buildFinalReport(results, total, dietary);
  const finalEmail: Email = {
    minute: close,
    to: ev.host_email,
    kind: "FINAL_HEADCOUNT",
    subject: `${tag(ev)} Final headcount`,
    body: final_report,
  };
  emails.push(finalEmail);

  return {
    ok: true,
    status: "COMPLETED",
    event: ev,
    guests: results,
    total_headcount: total,
    venue_capacity: ev.venue_capacity,
    dietary_summary: dietary,
    escalations,
    final_headcount_email: finalEmail,
    final_report,
    emails,
    warnings,
  };
}

/** Full pipeline: Excel bytes (+ optional extra replies) -> result. Never throws. */
export function processWorkbook(buf: ArrayBuffer | Uint8Array, extraReplies: GuestReply[] = []): RunResult {
  try {
    const parsed = parseWorkbook(buf);
    if (parsed.errors.length) return invalidResult(parsed.errors, parsed.warnings, parsed.event);
    return runEvent(parsed.event as EventInfo, parsed.guests, [...parsed.replies, ...extraReplies], parsed.warnings);
  } catch (e) {
    return invalidResult([`Unexpected problem while processing the file: ${(e as Error).message}`], [], {});
  }
}
