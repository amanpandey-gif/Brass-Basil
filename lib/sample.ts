import * as XLSX from "xlsx";

export const SAMPLE_GUESTS = [
  ["guest_id", "name", "email", "vip"],
  ["G001", "Neha Joshi", "neha.joshi@example.com", "Yes"],
  ["G002", "Rohan Mehta", "rohan.mehta@example.com", "No"],
  ["G003", "Aisha Khan", "aisha.khan@example.com", "No"],
  ["G004", "Vikram Rao", "vikram.rao@example.com", "Yes"],
  ["G005", "Priya Nair", "priya.nair@example.com", "No"],
  ["G006", "Karan Shah", "karan.shah@example.com", "No"],
];

export const SAMPLE_EVENT = [
  ["event_id", "event_name", "venue_capacity", "host_email", "reminder_gap_minutes", "rsvp_window_minutes"],
  ["EV-01", "Annual Client Dinner", 6, "host@example.com", 15, 45],
];

export const SAMPLE_REPLIES = [
  ["guest_id", "minute", "reply"],
  ["G001", 3, "Yes, will bring my wife. She is vegetarian."],
  ["G002", 5, "Sorry, can't make it."],
  ["G005", 8, "maybe, let me check"],
  ["G006", 12, "Count me in with two colleagues"],
  ["G003", 20, "Yes! Coming alone, nut allergy."],
  ["G005", 25, "Yes, I'll be there. Vegan please."],
];

export function buildWorkbook(withReplies: boolean, broken = false): Uint8Array {
  const wb = XLSX.utils.book_new();
  const guests = broken ? SAMPLE_GUESTS.map((r, i) => (i === 3 ? [r[0], r[1], "", r[3]] : r)) : SAMPLE_GUESTS;
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(guests), "Guests");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(SAMPLE_EVENT), "Event");
  if (withReplies) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(SAMPLE_REPLIES), "Replies");
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Uint8Array;
}
