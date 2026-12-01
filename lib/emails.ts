import { config } from "./config";

export type RunLike = { event_id: string; event_name: string; closes_at: Date | string; capacity?: number };
export type GuestLike = { guest_id: string; name: string; email: string };

export const tag = (r: RunLike) => `[${r.event_id}]`;
const title = (r: RunLike) => r.event_name || r.event_id;
const hello = (g: GuestLike) => (g.name ? `Hi ${g.name.split(/\s+/)[0]}` : "Hello");

export function istTime(d: Date | string): string {
  return new Date(d).toLocaleTimeString("en-IN", { timeZone: config.TIME_ZONE, hour: "numeric", minute: "2-digit", hour12: true }).replace(/\s?(am|pm)/i, (m) => " " + m.trim().toLowerCase());
}

const SIGN = "\n\nWarm regards,\nThe Basil & Brass desk";

export function dietText(d: { category: string; count: number }[]): string {
  if (!d.length) return "";
  return d.map((x) => `${x.count} ${x.category}`).join(", ");
}

export const threadSubject = (r: RunLike) => `${tag(r)} You're invited: ${title(r)}`;

export function invite(r: RunLike, g: GuestLike) {
  return {
    subject: threadSubject(r),
    text: `${hello(g)},\n\nYou're invited to ${title(r)}, hosted by Basil & Brass Events. Just reply to this email in your own words and tell us:\n\n1. Are you coming?\n2. Are you bringing anyone? If yes, how many?\n3. Any dietary requirements (for you and anyone you bring)?\n\nRSVPs close at ${istTime(r.closes_at)} IST. If you'd rather not get emails about this event, just say so.${SIGN}`,
  };
}

export function reminder(r: RunLike, g: GuestLike, k: number) {
  return {
    subject: threadSubject(r),
    text: `${hello(g)},\n\n${k >= config.MAX_REMINDERS ? "A last" : "A friendly"} nudge: we haven't heard from you about ${title(r)}. Could you reply in your own words?\n\n1. Are you coming?\n2. Are you bringing anyone?\n3. Any dietary requirements?\n\nRSVPs close at ${istTime(r.closes_at)} IST.${SIGN}`,
  };
}

export function ack(r: RunLike, g: GuestLike, seats: number, diet: { category: string; count: number }[]) {
  const d = dietText(diet);
  return {
    subject: threadSubject(r),
    text: `Thanks ${g.name ? g.name.split(/\s+/)[0] : "for replying"}! Noted: ${seats} seat${seats === 1 ? "" : "s"}${d ? `, ${d}` : ""}. We'll confirm your seat${seats === 1 ? "" : "s"} when RSVPs close at ${istTime(r.closes_at)} IST.${SIGN}`,
  };
}

export function clarify(r: RunLike, g: GuestLike) {
  return {
    subject: threadSubject(r),
    text: `${hello(g)},\n\nNo problem! Could you reply yes or no, and whether you're bringing anyone (and how many)? Any dietary requirements too.\n\nIf we don't get a clear answer before RSVPs close at ${istTime(r.closes_at)} IST, we won't be able to count you in.${SIGN}`,
  };
}

export function notCounted(r: RunLike, g: GuestLike) {
  return {
    subject: threadSubject(r),
    text: `${hello(g)},\n\nThanks for getting back to us. As we still couldn't tell whether you're coming, you are not counted in the headcount for ${title(r)}.${SIGN}`,
  };
}

export function confirmed(r: RunLike, g: GuestLike, seats: number, diet: { category: string; count: number }[]) {
  const d = dietText(diet);
  return {
    subject: `${tag(r)} You're confirmed`,
    text: `${hello(g)},\n\nYou're confirmed for ${title(r)}: ${seats} seat${seats === 1 ? "" : "s"}.${d ? ` Dietary needs noted: ${d}.` : ""}\n\nWe look forward to seeing you.${SIGN}`,
  };
}

export function waitlisted(r: RunLike, g: GuestLike, seats: number) {
  return {
    subject: `${tag(r)} You're on the waitlist`,
    text: `${hello(g)},\n\nThank you for wanting to join ${title(r)}. The venue is full, so you${seats > 1 ? ` and your party of ${seats}` : ""} are on the WAITLIST. You do not have a confirmed seat.\n\nWe'll write to you if a seat opens up.${SIGN}`,
  };
}

export function escalation(r: RunLike, g: GuestLike & { vip?: boolean }, why: "silent" | "clarify") {
  return {
    subject: `${tag(r)} ESCALATION [${g.guest_id}]`,
    text: `VIP ${g.guest_id} (${g.name || "no name"}, ${g.email}) ${why === "silent" ? "has not replied" : "never answered our clarifying question"} by the time RSVPs closed for ${title(r)}.\n\nThey are NOT counted in the final headcount. This is your call: contact them directly if you want to hold seats for them.\n\n— Basil & Brass desk`,
  };
}

export function finalReport(r: RunLike, report: string) {
  return { subject: `${tag(r)} Final headcount`, text: report };
}

export function fileProblem(eventId: string | undefined, errors: { message: string; fix: string; sheet: string; row: number | null }[]) {
  const lines = errors.map((e, i) => `${i + 1}. ${e.message}${e.row ? ` (${e.sheet} sheet, row ${e.row})` : ""}\n   Fix: ${e.fix}`);
  return {
    subject: `[${eventId || "NO-EVENT-ID"}] Guest list problem`,
    text: `Your guest list was paused before anything went out: 0 guests were emailed.\n\nPlease fix ${errors.length === 1 ? "this" : `these ${errors.length} things`} and upload the file again:\n\n${lines.join("\n\n")}\n\n— Basil & Brass desk`,
  };
}

export function toHtml(text: string): string {
  const esc = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<div style="font-family:Inter,Arial,sans-serif;font-size:15px;line-height:1.5;color:#1d2a22;white-space:pre-wrap">${esc}</div>`;
}

export function reportHtml(text: string): string {
  const esc = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<pre style="font-family:Menlo,Consolas,monospace;font-size:14px;line-height:1.5">${esc}</pre>`;
}
