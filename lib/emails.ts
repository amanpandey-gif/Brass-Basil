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

// ======================= Designed HTML (rendered at send time) =======================

type HtmlRun = { event_id: string; event_name: string; closes_at: Date | string; capacity?: number; host_email?: string };
type HtmlGuest = { guest_id: string; name: string; email: string; plus_ones?: number; dietary?: { category: string; count: number }[]; final_seats?: number | null; vip?: boolean } | null;

const C = { page: "#f6f1e7", card: "#ffffff", line: "#e9e2d3", green: "#2f5d3a", greenSoft: "#eef3ec", brass: "#8a6417", ink: "#1f2a22", muted: "#5d665f" };
const SERIF = "Georgia,'Times New Roman',serif";
const SANS = "-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const e = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function closesLabel(d: Date | string): string {
  const day = (x: Date) => x.toLocaleDateString("en-CA", { timeZone: config.TIME_ZONE });
  const t = istTime(d);
  return day(new Date(d)) === day(new Date()) ? `today at ${t} (IST)` : `${new Date(d).toLocaleDateString("en-IN", { timeZone: config.TIME_ZONE, day: "numeric", month: "short" })} at ${t} (IST)`;
}

function rows(items: [string, string][]): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:18px 0 22px">${items
    .map(([k, v]) => `<tr><td style="border-top:1px solid ${C.line};padding:12px 0;font:13px/1.4 ${SANS};letter-spacing:.06em;text-transform:uppercase;color:${C.muted};width:42%;vertical-align:top">${e(k)}</td><td style="border-top:1px solid ${C.line};padding:12px 0;font:600 16px/1.4 ${SANS};color:${C.ink}">${e(v)}</td></tr>`)
    .join("")}<tr><td colspan="2" style="border-top:1px solid ${C.line};font-size:0;line-height:0">&nbsp;</td></tr></table>`;
}
const p = (html: string) => `<p style="margin:0 0 14px;font:16px/1.6 ${SANS};color:${C.ink}">${html}</p>`;

type Links = { base?: string; token?: string };
const pageLink = (l: Links, q: string) => (l.base && l.token ? `${l.base}/r/${l.token}?${q}` : null);

function buttons(desk: string, threadSubj: string, l: Links = {}): string {
  const mailto = (body: string) => `mailto:${desk}?subject=${encodeURIComponent(`Re: ${threadSubj}`)}&body=${encodeURIComponent(body)}`;
  const mail = (body: string) => pageLink(l, body.startsWith("Yes") ? "a=yes" : "a=no") || mailto(body);
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 20px"><tr>
    <td width="50%" style="padding-right:6px"><a href="${e(mail("Yes, I'll be there."))}" style="display:block;background:${C.green};color:#ffffff;text-decoration:none;text-align:center;border-radius:10px;padding:16px 10px;font:600 17px/1.3 ${SANS}">Yes, I'll be there</a></td>
    <td width="50%" style="padding-left:6px"><a href="${e(mail("Sorry, I can't make it."))}" style="display:block;background:#ffffff;color:${C.muted};text-decoration:none;text-align:center;border-radius:10px;padding:15px 10px;border:1px solid ${C.line};font:600 17px/1.3 ${SANS}">Sorry, I can't make it</a></td>
  </tr></table>`;
}

function askBox(l: Links = {}): string {
  const chips = ["Vegetarian", "Vegan", "Jain", "Gluten-free", "Dairy-free", "Nut allergy", "Halal", "Other"]
    .map((c) => {
      const href = pageLink(l, `a=yes&d=${encodeURIComponent(c)}`);
      const style = `display:inline-block;margin:0 6px 8px 0;padding:6px 14px;border:1px solid #cfdccb;border-radius:999px;background:#ffffff;font:14px/1.2 ${SANS};color:${C.ink};text-decoration:none`;
      return href ? `<a href="${e(href)}" style="${style}">${c}</a>` : `<span style="${style}">${c}</span>`;
    }).join("");
  return `<div style="background:${C.greenSoft};border:1px solid #d8e3d4;border-radius:12px;padding:18px 18px 10px;margin:0 0 20px">
    <div style="font:600 12px/1.4 ${SANS};letter-spacing:.14em;text-transform:uppercase;color:${C.green};margin-bottom:10px">Also tell us</div>
    ${p(`<b>Is anyone coming with you?</b> If so, how many are you bringing? We already have you down, so this is just the extra guests.`)}
    ${p(`<b>Any dietary requirements</b> for anyone in your party?`)}
    <div>${chips}</div></div>`;
}

function shell(eyebrow: string, title: string, inner: string, guestFooter = true): string {
  return `<!doctype html><html><body style="margin:0;padding:0;background:${C.page}">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.page}"><tr><td align="center" style="padding:24px 12px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:${C.card};border:1px solid ${C.line};border-left:5px solid ${C.green};border-radius:14px">
      <tr><td style="padding:30px 28px 26px">
        <div style="font:700 13px/1.5 ${SANS};letter-spacing:.14em;text-transform:uppercase;color:${C.brass}">${e(eyebrow)}</div>
        <div style="font:400 34px/1.15 ${SERIF};color:${C.green};margin:8px 0 0">${e(title)}</div>
        ${inner}
        <div style="margin-top:22px;font:20px/1.3 ${SERIF};color:${C.green}">With warm regards,<br><b>Basil &amp; Brass Events</b></div>
      </td></tr>
    </table>
    ${guestFooter ? `<div style="max-width:560px;font:12px/1.5 ${SANS};color:${C.muted};padding:12px 8px">You're receiving this because you're on the guest list. Reply "please stop emailing me" and we won't email you again.</div>` : ""}
  </td></tr></table></body></html>`;
}

const first = (g: HtmlGuest) => (g?.name ? e(g.name.split(/\s+/)[0]) : "there");
const dietLine = (d: { category: string; count: number }[] = []) => (d.length ? d.map((x) => `${x.count} ${x.category}`).join(", ") : "None stated");

/** Designed HTML version of an email. The plain-text part is always the stored text, unchanged. */
export function renderHtml(kind: string, run: HtmlRun, g: HtmlGuest, text: string, desk: string, links: Links = {}): string {
  const title = run.event_name || run.event_id;
  const subj = threadSubject(run);
  const meta = rows([["Replies close", closesLabel(run.closes_at)], ["Reference", run.event_id]]);
  const hasPage = !!pageLink(links, "a=yes");
  const ask = `${p(`<b style="font-size:19px">Will you be joining us?</b>`)}${buttons(desk, subj, links)}${askBox(links)}${p(`<span style="color:${C.muted}">${hasPage ? "Tap any option to choose on a short page, then press <b>Send reply</b>. Or just reply to this email in your own words; a single line is more than enough." : "A single line in reply is more than enough."}</span>`)}`;
  const seats = 1 + (g?.plus_ones || 0);
  switch (kind) {
    case "invite":
      return shell("Basil & Brass Events · You're invited", title, `${meta}${p(`Dear ${first(g)},`)}${p(`We'd love to have you join us for <b>${e(title)}</b>. Just reply to this email in your own words, or tap a button below.`)}${ask}`);
    case "reminder1":
    case "reminder2": {
      const k = kind === "reminder2" ? 2 : 1;
      const line = k === 2 ? "We have written to you twice already and we don't want to keep bothering you, so this is the last time we will ask." : "A friendly nudge: we haven't heard back from you yet.";
      return shell(`Basil & Brass Events · Reminder ${k} of ${config.MAX_REMINDERS}`, title, `${meta}${p(`Dear ${first(g)},`)}${p(line)}${ask}`);
    }
    case "clarify":
      return shell("Basil & Brass Events · Quick question", title, `${meta}${p(`Dear ${first(g)},`)}${p(`Thanks for getting back to us! We couldn't quite tell whether you'll be joining.`)}${ask}${p(`<span style="color:${C.muted}">If we don't get a clear answer before replies close, we won't be able to count you in.</span>`)}`);
    case "ack":
      return shell("Basil & Brass Events · Reply received", title, `${rows([["Seats noted", String(seats)], ["Dietary", dietLine(g?.dietary)], ["Confirmation", closesLabel(run.closes_at)]])}${p(`Thanks ${first(g)}! We've noted your reply. We'll confirm your seat${seats > 1 ? "s" : ""} when replies close.`)}${p(`<span style="color:${C.muted}">Plans changed? Just reply to this email.</span>`)}`);
    case "note":
      return shell("Basil & Brass Events · Update", title, `${meta}${p(`Dear ${first(g)},`)}${p(`Thanks for getting back to us. As we still couldn't tell whether you're coming, you are <b>not counted</b> in the headcount for ${e(title)}.`)}`);
    case "confirm": {
      const s = g?.final_seats || seats;
      return shell("Basil & Brass Events · You're confirmed", title, `${rows([["Seats", String(s)], ["Dietary", dietLine(g?.dietary)], ["Reference", run.event_id]])}${p(`Dear ${first(g)},`)}${p(`You're confirmed for <b>${e(title)}</b>. We look forward to seeing you.`)}`);
    }
    case "waitlist":
      return shell("Basil & Brass Events · Waitlist", title, `${rows([["Party", String(seats)], ["Status", "Waitlist (no seat yet)"], ["Reference", run.event_id]])}${p(`Dear ${first(g)},`)}${p(`Thank you for wanting to join us. The venue is full, so you${seats > 1 ? ` and your party of ${seats}` : ""} are on the <b>waitlist</b>. You do not have a confirmed seat.`)}${p(`We'll write to you if a seat opens up.`)}`);
    case "escalation":
      return shell("Action needed · VIP escalation", title, `${rows([["Guest", `${g?.name || g?.guest_id || ""} (${g?.guest_id || ""})`], ["Email", g?.email || ""], ["Counted", "No"]])}${p(e(text).replace(/\n\n/g, "</p><p style=\"margin:0 0 14px\">").replace(/\n/g, "<br>"))}`, false);
    case "final": {
      const total = text.match(/Total headcount: (\d+)/)?.[1] || "0";
      return shell("Final headcount", title, `${rows([["Headcount", `${total}${run.capacity ? ` of ${run.capacity} seats` : ""}`], ["Reference", run.event_id]])}<pre style="margin:0 0 16px;padding:16px;background:#f7f5ef;border:1px solid ${C.line};border-radius:10px;font:14px/1.6 Menlo,Consolas,monospace;color:${C.ink};white-space:pre-wrap">${e(text)}</pre>${p(`Check it, then pass it to the caterer. The desk never contacts the caterer.`)}`, false);
    }
    default:
      return shell("Basil & Brass Events", title, `<div style="margin-top:16px">${p(e(text).replace(/\n/g, "<br>"))}</div>`);
  }
}

export function plainHtml(eyebrow: string, title: string, text: string): string {
  return shell(eyebrow, title, `<div style="margin-top:16px">${p(e(text).replace(/\n/g, "<br>"))}</div>`, false);
}
