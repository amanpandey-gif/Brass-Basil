import * as XLSX from "xlsx";
import type { EventInfo, Guest, GuestReply } from "./types";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isEmail(v: string): boolean {
  return EMAIL_RE.test(v.trim());
}

type Row = Record<string, unknown>;

const norm = (s: string) =>
  s.toString().trim().toLowerCase().replace(/[\s\-]+/g, "_");

function cell(v: unknown): string {
  if (v === null || v === undefined) return "";
  return String(v).trim();
}

function findSheet(wb: XLSX.WorkBook, names: string[]): XLSX.WorkSheet | null {
  for (const sn of wb.SheetNames) {
    if (names.includes(norm(sn))) return wb.Sheets[sn];
  }
  return null;
}

/** Reads a sheet as rows keyed by normalised header. Blank rows are dropped. */
function readRows(ws: XLSX.WorkSheet): { headers: string[]; rows: { row: number; data: Row }[] } {
  const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: null, raw: true });
  if (aoa.length === 0) return { headers: [], rows: [] };
  const headers = (aoa[0] || []).map((h) => norm(cell(h)));
  const rows: { row: number; data: Row }[] = [];
  for (let i = 1; i < aoa.length; i++) {
    const r = aoa[i] || [];
    if (r.every((c) => cell(c) === "")) continue;
    const data: Row = {};
    headers.forEach((h, j) => {
      if (h) data[h] = r[j];
    });
    rows.push({ row: i + 1, data });
  }
  return { headers, rows };
}

function parseVip(v: unknown): boolean | null {
  if (typeof v === "boolean") return v;
  const s = cell(v).toLowerCase();
  if (["yes", "y", "true", "1", "vip"].includes(s)) return true;
  if (["no", "n", "false", "0", ""].includes(s)) return false;
  return null;
}

function parseNumber(v: unknown): number | null {
  const s = cell(v);
  if (s === "") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export type RosterParse = {
  errors: string[];
  warnings: string[];
  event: Partial<EventInfo>;
  guests: Guest[];
  replies: GuestReply[];
};

export function parseWorkbook(buf: ArrayBuffer | Uint8Array): RosterParse {
  const errors: string[] = [];
  const warnings: string[] = [];
  const out: RosterParse = { errors, warnings, event: {}, guests: [], replies: [] };

  let wb: XLSX.WorkBook;
  try {
    wb = XLSX.read(buf, { type: "array" });
  } catch {
    errors.push("The file could not be read as an Excel workbook (.xlsx). Please upload the Basil & Brass input template.");
    return out;
  }
  if (!wb.SheetNames || wb.SheetNames.length === 0) {
    errors.push("The workbook has no sheets. It needs a 'Guests' sheet and an 'Event' sheet.");
    return out;
  }

  const guestsWs = findSheet(wb, ["guests", "guest", "guest_list", "roster"]);
  const eventWs = findSheet(wb, ["event", "events", "event_details"]);
  if (!guestsWs) errors.push("Missing sheet: 'Guests'. The workbook must contain a sheet named 'Guests' listing guest_id, name, email and vip.");
  if (!eventWs) errors.push("Missing sheet: 'Event'. The workbook must contain a sheet named 'Event' with the event's details.");

  // ---- Event sheet ----
  if (eventWs) {
    const { headers, rows } = readRows(eventWs);
    const required = ["event_id", "event_name", "venue_capacity", "host_email", "reminder_gap_minutes", "rsvp_window_minutes"];
    const missingCols = required.filter((c) => !headers.includes(c));
    if (missingCols.length) errors.push(`Event sheet is missing column(s): ${missingCols.join(", ")}.`);
    if (rows.length === 0) {
      errors.push("Event sheet has no event row. Add one row with the event's details below the header.");
    } else {
      if (rows.length > 1) errors.push(`Event sheet must have exactly one event row, but it has ${rows.length}.`);
      const d = rows[0].data;
      const ev = out.event;
      ev.event_id = cell(d.event_id);
      ev.event_name = cell(d.event_name);
      ev.host_email = cell(d.host_email);
      if (!ev.event_id) errors.push("Event sheet: event_id is empty.");
      if (!ev.event_name) warnings.push("Event sheet: event_name is empty.");
      if (!ev.host_email) errors.push("Event sheet: host_email is empty. There is no host to report to.");
      else if (!isEmail(ev.host_email)) errors.push(`Event sheet: host_email '${ev.host_email}' is not a valid email address.`);

      const cap = parseNumber(d.venue_capacity);
      if (cap === null) errors.push("Event sheet: venue_capacity is missing or not a number.");
      else if (!Number.isInteger(cap) || cap <= 0) errors.push(`Event sheet: venue_capacity must be a whole number greater than 0 (got ${cell(d.venue_capacity)}).`);
      else ev.venue_capacity = cap;

      const gap = parseNumber(d.reminder_gap_minutes);
      if (gap === null) errors.push("Event sheet: reminder_gap_minutes is missing or not a number.");
      else if (gap <= 0) errors.push(`Event sheet: reminder_gap_minutes must be greater than 0 (got ${cell(d.reminder_gap_minutes)}).`);
      else ev.reminder_gap_minutes = gap;

      const win = parseNumber(d.rsvp_window_minutes);
      if (win === null) errors.push("Event sheet: rsvp_window_minutes is missing or not a number.");
      else if (win <= 0) errors.push(`Event sheet: rsvp_window_minutes must be greater than 0 (got ${cell(d.rsvp_window_minutes)}).`);
      else ev.rsvp_window_minutes = win;

      if (gap !== null && win !== null && gap > 0 && win > 0) {
        if (gap >= win) warnings.push(`reminder_gap_minutes (${gap}) is not shorter than rsvp_window_minutes (${win}), so no reminders will go out before the window closes.`);
        if (win > 120) warnings.push(`rsvp_window_minutes is ${win}; the owner expects the final headcount within 120 minutes of upload.`);
      }
    }
  }

  // ---- Guests sheet ----
  if (guestsWs) {
    const { headers, rows } = readRows(guestsWs);
    const required = ["guest_id", "name", "email", "vip"];
    const missingCols = required.filter((c) => !headers.includes(c));
    if (missingCols.length) errors.push(`Guests sheet is missing column(s): ${missingCols.join(", ")}.`);
    if (rows.length === 0) {
      errors.push("Guest list is empty. Add at least one guest to the 'Guests' sheet.");
    } else if (!missingCols.includes("guest_id") && !missingCols.includes("email")) {
      const seenIds = new Map<string, number>();
      const seenEmails = new Map<string, number>();
      for (const { row, data } of rows) {
        const id = cell(data.guest_id);
        const name = cell(data.name);
        const email = cell(data.email);
        const vip = parseVip(data.vip);
        const label = id ? `guest ${id} (row ${row})` : `row ${row}`;
        if (!id) errors.push(`Guests sheet row ${row}: guest_id is empty.`);
        if (!email) errors.push(`Guests sheet: ${label} has no email address.`);
        else if (!isEmail(email)) errors.push(`Guests sheet: ${label} has an invalid email address '${email}'.`);
        if (vip === null) errors.push(`Guests sheet: ${label} has vip = '${cell(data.vip)}'; use Yes or No.`);
        if (!name) warnings.push(`Guests sheet: ${label} has no name.`);
        if (id) {
          if (seenIds.has(id)) errors.push(`Guests sheet: guest_id ${id} appears more than once (rows ${seenIds.get(id)} and ${row}).`);
          else seenIds.set(id, row);
        }
        if (email && isEmail(email)) {
          const k = email.toLowerCase();
          if (seenEmails.has(k)) errors.push(`Guests sheet: email ${email} is used by more than one guest (rows ${seenEmails.get(k)} and ${row}); replies could not be told apart.`);
          else seenEmails.set(k, row);
        }
        out.guests.push({ guest_id: id, name, email, vip: vip === true, row });
      }
    }
  }

  // ---- Optional Replies sheet (simulated guest replies) ----
  const repliesWs = findSheet(wb, ["replies", "reply", "responses", "rsvps"]);
  if (repliesWs) {
    const { rows } = readRows(repliesWs);
    for (const { row, data } of rows) {
      const text = cell(data.reply ?? data.reply_text ?? data.text ?? data.message);
      const minute = parseNumber(data.minute ?? data.minutes ?? data.reply_minute ?? data.minutes_after_start);
      const guest_id = cell(data.guest_id);
      const email = cell(data.email);
      if (!guest_id && !email) {
        warnings.push(`Replies sheet row ${row}: no guest_id or email, so the reply was ignored.`);
        continue;
      }
      if (minute === null || minute < 0) {
        warnings.push(`Replies sheet row ${row}: minute is missing or negative, so the reply was ignored.`);
        continue;
      }
      out.replies.push({ guest_id: guest_id || undefined, email: email || undefined, minute, text });
    }
  }

  return out;
}
