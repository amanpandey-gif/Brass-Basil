import * as XLSX from "xlsx";
import { config } from "./config";

export type FileError = { sheet: string; row: number | null; field: string | null; message: string; fix: string; guestId?: string };

export type ParsedGuest = { guest_id: string; name: string; email: string; vip: boolean; row: number };
export type ParsedEvent = {
  event_id: string;
  event_name: string;
  venue_capacity: number;
  host_email: string;
  reminder_gap_minutes: number;
  rsvp_window_minutes: number;
};

export type Check = { label: string; ok: boolean };

export type ValidationResult = {
  ok: boolean;
  errors: FileError[];
  warnings: string[];
  checks: Check[];
  event: Partial<ParsedEvent>;
  guests: ParsedGuest[];
};

const EMAIL_RE = /^[^\s@<>(),;:"\[\]]+@[^\s@<>(),;:"\[\]]+\.[^\s@<>(),;:"\[\]]{2,}$/;
export const isEmail = (v: string) => EMAIL_RE.test(v.trim());

const norm = (s: unknown) => String(s ?? "").trim().toLowerCase().replace(/[\s\-]+/g, "_");
function cell(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return String(v).trim();
}

function looksLikeSpreadsheet(b: Uint8Array): boolean {
  if (b.length < 8) return false;
  const zip = b[0] === 0x50 && b[1] === 0x4b; // PK.. (xlsx, xlsm)
  const ole = b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0; // legacy .xls
  return zip || ole;
}

function findSheet(wb: XLSX.WorkBook, names: string[]): XLSX.WorkSheet | null {
  for (const sn of wb.SheetNames) if (names.includes(norm(sn))) return wb.Sheets[sn];
  return null;
}

/** Reads rows keyed by normalised header. Finds the header row (handles a merged title row above it). */
function readRows(ws: XLSX.WorkSheet, expect: string[]) {
  const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: null, raw: true, blankrows: true });
  let h = 0;
  for (let i = 0; i < Math.min(aoa.length, 5); i++) {
    const r = (aoa[i] || []).map(norm);
    if (expect.some((e) => r.includes(e))) { h = i; break; }
  }
  const headers = (aoa[h] || []).map(norm);
  const rows: { row: number; data: Record<string, unknown> }[] = [];
  for (let i = h + 1; i < aoa.length; i++) {
    const r = aoa[i] || [];
    if (r.every((c) => cell(c) === "")) continue;
    const data: Record<string, unknown> = {};
    headers.forEach((k, j) => { if (k && !(k in data)) data[k] = r[j]; });
    rows.push({ row: i + 1, data });
  }
  return { headers, rows };
}

function parseVip(v: unknown): boolean | null {
  if (typeof v === "boolean") return v;
  const s = cell(v).toLowerCase();
  if (["yes", "y", "true", "1", "vip", "x", "✓"].includes(s)) return true;
  if (["no", "n", "false", "0", "", "-", "—"].includes(s)) return false;
  return null;
}

function positiveNumber(v: unknown): number | null | "bad" {
  const s = cell(v);
  if (s === "") return null;
  const n = Number(s);
  if (!Number.isFinite(n) || n <= 0) return "bad";
  return n;
}

export function validateWorkbook(input: Uint8Array | ArrayBuffer | null | undefined): ValidationResult {
  const errors: FileError[] = [];
  const warnings: string[] = [];
  const res: ValidationResult = { ok: false, errors, warnings, checks: [], event: {}, guests: [] };
  const err = (e: FileError) => errors.push(e);
  const bytes = input ? (input instanceof Uint8Array ? input : new Uint8Array(input)) : new Uint8Array();

  if (bytes.byteLength === 0) {
    err({ sheet: "File", row: null, field: null, message: "The uploaded file is empty (0 bytes).", fix: "Upload the filled-in Basil & Brass template (.xlsx)." });
    return finish(res);
  }
  if (bytes.byteLength > config.MAX_FILE_BYTES) {
    err({ sheet: "File", row: null, field: null, message: `The file is ${(bytes.byteLength / 1048576).toFixed(1)} MB; the limit is 5 MB.`, fix: "Remove images or extra sheets, or split the guest list." });
    return finish(res);
  }
  if (!looksLikeSpreadsheet(bytes)) {
    err({ sheet: "File", row: null, field: null, message: "This is not an Excel file.", fix: "Upload the Basil & Brass template saved as .xlsx." });
    return finish(res);
  }
  let wb: XLSX.WorkBook;
  try {
    wb = XLSX.read(bytes, { type: "array", cellFormula: false });
  } catch {
    err({ sheet: "File", row: null, field: null, message: "The Excel file is corrupt and could not be read.", fix: "Re-save the template in Excel and upload it again." });
    return finish(res);
  }

  const guestsWs = findSheet(wb, ["guests", "guest", "guest_list"]);
  const eventWs = findSheet(wb, ["event", "events", "event_details"]);
  if (!guestsWs) err({ sheet: "Guests", row: null, field: null, message: "Sheet 'Guests' is missing.", fix: "Add a sheet named 'Guests' with columns guest_id, name, email, vip." });
  if (!eventWs) err({ sheet: "Event", row: null, field: null, message: "Sheet 'Event' is missing.", fix: "Add a sheet named 'Event' with one row of event details." });

  // ---- Event ----
  if (eventWs) {
    const required = ["event_id", "event_name", "venue_capacity", "host_email", "reminder_gap_minutes", "rsvp_window_minutes"];
    const { headers, rows } = readRows(eventWs, required);
    for (const c of required) {
      if (!headers.includes(c) && c !== "event_name")
        err({ sheet: "Event", row: 1, field: c, message: `Event sheet is missing the '${c}' column.`, fix: `Add a '${c}' column header.` });
    }
    if (rows.length === 0) {
      err({ sheet: "Event", row: 2, field: null, message: "The Event sheet has no event row.", fix: "Fill in one row below the headers." });
    } else {
      if (rows.length > 1) err({ sheet: "Event", row: rows[1].row, field: null, message: `The Event sheet must have exactly one event row; it has ${rows.length}.`, fix: "Keep one event per file; remove the extra rows." });
      const { row, data } = rows[0];
      const ev = res.event;
      ev.event_id = cell(data.event_id);
      ev.event_name = cell(data.event_name);
      ev.host_email = cell(data.host_email).toLowerCase();
      if (!ev.event_id && headers.includes("event_id")) err({ sheet: "Event", row, field: "event_id", message: "event_id is empty.", fix: "Give the event an ID such as EV-01." });
      if (!ev.event_name) warnings.push("event_name is empty; the event ID will be used in emails.");
      if (headers.includes("host_email")) {
        if (!ev.host_email) err({ sheet: "Event", row, field: "host_email", message: "The host email is empty.", fix: "Add the host's email address. There is nowhere to send the headcount or escalations." });
        else if (!isEmail(ev.host_email)) err({ sheet: "Event", row, field: "host_email", message: `The host email '${ev.host_email}' is not a valid email address.`, fix: "Correct the host's email address." });
      }
      const num = (f: "venue_capacity" | "reminder_gap_minutes" | "rsvp_window_minutes", label: string, integer: boolean) => {
        if (!headers.includes(f)) return;
        const v = positiveNumber(data[f]);
        if (v === null) err({ sheet: "Event", row, field: f, message: `${label} is missing.`, fix: `Enter ${label.toLowerCase()} as a number greater than 0.` });
        else if (v === "bad" || (integer && !Number.isInteger(v)))
          err({ sheet: "Event", row, field: f, message: `${label} must be a ${integer ? "whole " : ""}number greater than 0 (got '${cell(data[f])}').`, fix: `Enter ${label.toLowerCase()} as a ${integer ? "whole " : ""}number greater than 0.` });
        else (ev as Record<string, unknown>)[f] = v;
      };
      num("venue_capacity", "Venue capacity", true);
      num("reminder_gap_minutes", "Reminder gap (minutes)", false);
      num("rsvp_window_minutes", "RSVP window (minutes)", false);
      if (ev.reminder_gap_minutes && ev.rsvp_window_minutes) {
        if (ev.reminder_gap_minutes >= ev.rsvp_window_minutes)
          warnings.push(`The reminder gap (${ev.reminder_gap_minutes} min) is not shorter than the RSVP window (${ev.rsvp_window_minutes} min), so no reminders will be sent.`);
        if (ev.rsvp_window_minutes > 120) warnings.push(`The RSVP window is ${ev.rsvp_window_minutes} minutes; the owner expects the headcount within 2 hours.`);
      }
    }
  }

  // ---- Guests ----
  if (guestsWs) {
    const { headers, rows } = readRows(guestsWs, ["guest_id", "email"]);
    for (const c of ["guest_id", "email"]) {
      if (!headers.includes(c)) err({ sheet: "Guests", row: 1, field: c, message: `Guests sheet is missing the '${c}' column.`, fix: `Add a '${c}' column header.` });
    }
    if (!headers.includes("name")) warnings.push("Guests sheet has no 'name' column; guests will be greeted with 'Hello'.");
    const hasVip = headers.includes("vip");
    if (!hasVip) warnings.push("Guests sheet has no 'vip' column; everyone is treated as non-VIP.");
    if (rows.length === 0) {
      err({ sheet: "Guests", row: null, field: null, message: "Guest list is empty.", fix: "Add at least one guest below the headers." });
    } else if (rows.length > config.MAX_GUESTS) {
      err({ sheet: "Guests", row: null, field: null, message: `The guest list has ${rows.length} guests; the limit is ${config.MAX_GUESTS}.`, fix: "Split the list into smaller events." });
    } else if (headers.includes("guest_id") && headers.includes("email")) {
      const ids = new Map<string, number>();
      const emails = new Map<string, number>();
      const oddVip: string[] = [];
      for (const { row, data } of rows) {
        const id = cell(data.guest_id);
        const email = cell(data.email).toLowerCase();
        const name = cell(data.name);
        const label = id ? `${id}` : "this guest";
        if (!id) err({ sheet: "Guests", row, field: "guest_id", message: `Row ${row}: guest_id is empty.`, fix: "Give each guest a unique ID such as G001." });
        if (!email) err({ sheet: "Guests", row, field: "email", guestId: id || undefined, message: `Row ${row}: ${label} has no email.`, fix: "Add an email, or remove the row. Guests can only be reached by email." });
        else if (!isEmail(email)) err({ sheet: "Guests", row, field: "email", guestId: id || undefined, message: `Row ${row}: ${label} has a malformed email '${email}'.`, fix: "Correct the email address." });
        if (id) {
          const k = id.toLowerCase();
          if (ids.has(k)) err({ sheet: "Guests", row, field: "guest_id", guestId: id, message: `${id} is used twice (rows ${ids.get(k)} and ${row}).`, fix: "Give each guest a unique ID. Replies couldn't be matched to the right person." });
          else ids.set(k, row);
        }
        if (email && isEmail(email)) {
          if (emails.has(email)) err({ sheet: "Guests", row, field: "email", guestId: id || undefined, message: `${email} is used twice (rows ${emails.get(email)} and ${row}).`, fix: "Give each guest their own email. Replies couldn't be matched to the right person." });
          else emails.set(email, row);
        }
        let vip = false;
        if (hasVip) {
          const v = parseVip(data.vip);
          if (v === null) oddVip.push(`${label} (row ${row}: '${cell(data.vip)}')`);
          vip = v === true;
        }
        res.guests.push({ guest_id: id, name, email, vip, row });
      }
      if (oddVip.length) warnings.push(`Unrecognised VIP value for ${oddVip.slice(0, 5).join(", ")}${oddVip.length > 5 ? ` and ${oddVip.length - 5} more` : ""}; treated as not VIP.`);
    }
  }
  return finish(res);
}

function finish(res: ValidationResult): ValidationResult {
  const has = (pred: (e: FileError) => boolean) => res.errors.some(pred);
  const fileBad = has((e) => e.sheet === "File");
  res.checks = [
    { label: "Both sheets found", ok: !fileBad && !has((e) => /Sheet '.*' is missing/.test(e.message)) },
    { label: "Guest list not empty", ok: !fileBad && !has((e) => /Guest list is empty|limit is/.test(e.message)) && res.guests.length > 0 },
    { label: "Every guest has a valid email", ok: !fileBad && res.guests.length > 0 && !has((e) => e.sheet === "Guests" && e.field === "email" && !/used twice/.test(e.message)) },
    { label: "Unique guest IDs and emails", ok: !fileBad && res.guests.length > 0 && !has((e) => /used twice|guest_id is empty/.test(e.message)) },
    { label: "Host email valid", ok: !fileBad && !has((e) => e.field === "host_email") && !!res.event.host_email },
    { label: "Capacity, gap and window are positive numbers", ok: !fileBad && !has((e) => ["venue_capacity", "reminder_gap_minutes", "rsvp_window_minutes"].includes(e.field || "")) && !!res.event.venue_capacity },
    { label: "Reminder gap shorter than window", ok: !!(res.event.reminder_gap_minutes && res.event.rsvp_window_minutes && res.event.reminder_gap_minutes < res.event.rsvp_window_minutes) },
  ];
  res.ok = res.errors.length === 0;
  return res;
}
