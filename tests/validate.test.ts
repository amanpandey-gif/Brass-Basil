import * as XLSX from "xlsx";
import { describe, expect, it } from "vitest";
import { validateWorkbook } from "../lib/validate";
import { EH, event, GH, guests, xlsx } from "./helpers";

const v = (s: Parameters<typeof xlsx>[0]) => validateWorkbook(xlsx(s));
const msgs = (r: ReturnType<typeof validateWorkbook>) => r.errors.map((e) => e.message).join(" | ");

describe("file validation (RUBRIC D1–D13)", () => {
  it("accepts the official template format", () => {
    const r = v({ Guests: [GH, ["G001", "Neha Joshi", "neha.joshi@example.com", "Yes"]], Event: event(60, 15, 45, "host@example.com") });
    expect(r.ok).toBe(true);
    expect(r.guests[0]).toMatchObject({ guest_id: "G001", vip: true, email: "neha.joshi@example.com" });
  });
  it("D1 Guests sheet missing", () => expect(msgs(v({ Event: event() }))).toContain("Sheet 'Guests' is missing"));
  it("D2 Event sheet missing", () => expect(msgs(v({ Guests: guests(1) }))).toContain("Sheet 'Event' is missing"));
  it("D3 empty guest list (headers only)", () => expect(msgs(v({ Guests: [GH], Event: event() }))).toContain("Guest list is empty"));
  it("D4 guest with no email names row and guest ID", () => {
    const r = v({ Guests: [GH, ["G001", "A", "a@x.com", "No"], ["G006", "B", "", "No"]], Event: event() });
    expect(r.errors[0]).toMatchObject({ sheet: "Guests", row: 3, field: "email", guestId: "G006" });
    expect(r.errors[0].message).toMatch(/Row 3.*G006.*no email/);
  });
  it("D5 malformed guest email names the row", () => expect(v({ Guests: [GH, ["G1", "A", "a-at-x", "No"]], Event: event() }).errors[0]).toMatchObject({ row: 2, field: "email" }));
  it("D6 no host email", () => expect(v({ Guests: guests(1), Event: event(60, 15, 45, "") }).errors[0]).toMatchObject({ field: "host_email" }));
  it("D7 malformed host email", () => expect(msgs(v({ Guests: guests(1), Event: event(60, 15, 45, "host@") }))).toMatch(/host email .* not a valid/));
  it("D8 duplicate IDs and duplicate emails name both rows", () => {
    const r = v({ Guests: [GH, ["G1", "A", "a@x.com", "No"], ["G1", "B", "b@x.com", "No"], ["G3", "C", "A@X.COM", "No"]], Event: event() });
    expect(msgs(r)).toContain("G1 is used twice (rows 2 and 3)");
    expect(msgs(r)).toContain("a@x.com is used twice (rows 2 and 4)");
  });
  it.each([
    ["venue_capacity", event("", 15, 45)], ["venue_capacity", event("lots", 15, 45)], ["venue_capacity", event(0, 15, 45)], ["venue_capacity", event(-5, 15, 45)],
    ["reminder_gap_minutes", event(60, "", 45)], ["reminder_gap_minutes", event(60, "x", 45)], ["reminder_gap_minutes", event(60, 0, 45)],
    ["rsvp_window_minutes", event(60, 15, "")], ["rsvp_window_minutes", event(60, 15, -1)],
  ])("D9 %s missing/text/0/negative is rejected naming the field", (field, ev) => {
    expect(v({ Guests: guests(1), Event: ev }).errors.map((e) => e.field)).toContain(field);
  });
  it("D10 not Excel, 0 bytes, corrupt, > 5 MB", () => {
    expect(validateWorkbook(new TextEncoder().encode("guest_id,name\nG1,A")).errors[0].message).toBe("This is not an Excel file.");
    expect(validateWorkbook(new Uint8Array()).errors[0].message).toMatch(/empty \(0 bytes\)/);
    const corrupt = new Uint8Array(200).fill(7); corrupt[0] = 0x50; corrupt[1] = 0x4b;
    expect(validateWorkbook(corrupt).ok).toBe(false);
    expect(validateWorkbook(new Uint8Array(5 * 1024 * 1024 + 10)).errors[0].message).toMatch(/limit is 5 MB/);
    expect(validateWorkbook(null).ok).toBe(false);
  });
  it("D11 several problems at once are all listed", () => {
    const r = v({ Guests: [GH, ["G1", "A", "", "No"], ["G1", "B", "bad", "No"]], Event: [EH, ["", "X", "x", "", -1, 0]] });
    expect(r.errors.length).toBeGreaterThanOrEqual(7);
  });
  it("D12 gap ≥ window accepted with warning", () => {
    const r = v({ Guests: guests(1), Event: event(60, 45, 30) });
    expect(r.ok).toBe(true);
    expect(r.warnings.join()).toMatch(/no reminders/);
  });
  it("D13 VIP column missing or odd values: accepted, VIP = No, warning", () => {
    const a = v({ Guests: [["guest_id", "name", "email"], ["G1", "A", "a@x.com"]], Event: event() });
    expect(a.ok && a.guests[0].vip === false && a.warnings.some((w) => /vip/i.test(w))).toBe(true);
    const b = v({ Guests: [GH, ["G1", "A", "a@x.com", "maybe"], ["G2", "B", "b@x.com", "TRUE"], ["G3", "C", "c@x.com", "y"]], Event: event() });
    expect(b.ok).toBe(true);
    expect(b.guests.map((g) => g.vip)).toEqual([false, true, true]);
    expect(b.warnings.join()).toMatch(/G1/);
  });
  it("robustness: trailing spaces, uppercase emails, numeric IDs, unicode names, header case, title row above headers, formulas", () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([["Basil & Brass guest list"], ["  Guest_ID ", "Name", " EMAIL", "VIP "], [101, "Zoë Ångström  ", "  ZOE@Example.COM ", " yes "], [102, "राहुल शर्मा", "rahul@example.com", null]]);
    ws["A5"] = { t: "n", f: "100+3", v: 103 }; ws["C5"] = { t: "s", v: "x@example.com" };
    ws["!ref"] = "A1:D5";
    XLSX.utils.book_append_sheet(wb, ws, " guests ");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(event()), "EVENT");
    const r = validateWorkbook(new Uint8Array(XLSX.write(wb, { type: "buffer", bookType: "xlsx" })));
    expect(r.errors).toEqual([]);
    expect(r.guests.map((g) => [g.guest_id, g.email, g.vip])).toEqual([["101", "zoe@example.com", true], ["102", "rahul@example.com", false], ["103", "x@example.com", false]]);
  });
  it("caps the guest list at 1,000", () => {
    expect(msgs(v({ Guests: guests(1001), Event: event() }))).toMatch(/limit is 1000/);
    expect(v({ Guests: guests(1000), Event: event() }).ok).toBe(true);
  });
});

describe("embedded schema", () => {
  it("matches db/schema.sql", async () => {
    const fs = await import("fs");
    const { SCHEMA_SQL } = await import("../lib/db/schema");
    expect(SCHEMA_SQL).toBe(fs.readFileSync("db/schema.sql", "utf8"));
  });
});
