import * as XLSX from "xlsx";
import { processWorkbook } from "../lib/engine";
import type { GuestReply, RunResult } from "../lib/types";

type Aoa = (string | number | null)[][];
const GH = ["guest_id", "name", "email", "vip"];
const EH = ["event_id", "event_name", "venue_capacity", "host_email", "reminder_gap_minutes", "rsvp_window_minutes"];

function wb(sheets: Record<string, Aoa>): Uint8Array {
  const b = XLSX.utils.book_new();
  for (const [n, a] of Object.entries(sheets)) XLSX.utils.book_append_sheet(b, XLSX.utils.aoa_to_sheet(a), n);
  return XLSX.write(b, { type: "buffer", bookType: "xlsx" });
}
const guests = (n: number, vip: number[] = []) =>
  [GH, ...Array.from({ length: n }, (_, i) => [`G00${i + 1}`, `Guest ${i + 1}`, `g${i + 1}@example.com`, vip.includes(i + 1) ? "Yes" : "No"])];
const event = (cap = 60, gap = 15, win = 45, host = "host@example.com") => [EH, ["EV-01", "Annual Client Dinner", cap, host, gap, win]];

let pass = 0, fail = 0;
function check(name: string, cond: boolean, detail?: unknown) {
  if (cond) pass++;
  else { fail++; console.log(`FAIL: ${name}`, detail ?? ""); }
}
const run = (s: Record<string, Aoa>, r: GuestReply[] = []) => processWorkbook(wb(s), r);
const okr = (r: RunResult) => { if (!r.ok) throw new Error(JSON.stringify(r.errors)); return r; };
const line = (r: RunResult, id: string) => okr(r).final_report.split("\n").find((l) => l.startsWith(id + " "));

// 1. Template example: one VIP who never replies
{
  const r = okr(run({ Guests: [GH, ["G001", "Neha Joshi", "neha.joshi@example.com", "Yes"]], Event: event() }));
  check("template: NO_REPLY line", line(r, "G001") === "G001 | NO_REPLY | 0", r.final_report);
  check("template: escalation subject", r.emails.some((e) => e.subject === "[EV-01] ESCALATION [G001]"));
  check("template: final subject", r.final_headcount_email.subject === "[EV-01] Final headcount");
  check("template: 2 reminders max", r.emails.filter((e) => e.kind === "REMINDER").length === 2);
  check("template: reminders at 15,30", r.emails.filter((e) => e.kind === "REMINDER").map((e) => e.minute).join() === "15,30");
  check("all subjects prefixed", r.emails.every((e) => e.subject.startsWith("[EV-01]")));
  check("total 0", r.total_headcount === 0 && /Total headcount: 0/.test(r.final_report));
}

// 2. Brief example statuses
{
  const r = okr(run({ Guests: guests(4, [4]), Event: event(3) }, [
    { guest_id: "G001", minute: 2, text: "Yes, will bring my wife. Vegetarian." },
    { guest_id: "G002", minute: 3, text: "Sorry, can't make it" },
    { guest_id: "G003", minute: 4, text: "Yes, coming with my husband" },
  ]));
  check("G001 attending 2", line(r, "G001") === "G001 | ATTENDING | 2", r.final_report);
  check("G002 declined", line(r, "G002") === "G002 | DECLINED | 0");
  check("G003 waitlisted (cap 3)", line(r, "G003") === "G003 | WAITLISTED | 0", r.final_report);
  check("G004 no reply", line(r, "G004") === "G004 | NO_REPLY | 0");
  check("escalation G004", r.escalations.join() === "G004");
  check("waitlist email to G003", r.emails.some((e) => e.kind === "WAITLIST" && e.guest_id === "G003" && /waitlist/i.test(e.body)));
  check("headcount 2", r.total_headcount === 2);
  check("dietary veg 1", r.dietary_summary["Vegetarian"] === 1, r.dietary_summary);
  check("declined never emailed again", r.emails.filter((e) => e.guest_id === "G002").length === 1);
  check("no caterer", r.emails.every((e) => /example\.com$/.test(e.to)));
}

// 3. VIP priority over earlier replier
{
  const r = okr(run({ Guests: guests(3, [3]), Event: event(2) }, [
    { guest_id: "G001", minute: 1, text: "yes" },
    { guest_id: "G002", minute: 2, text: "yes" },
    { guest_id: "G003", minute: 40, text: "Yes, I'll be there" },
  ]));
  check("VIP seated", line(r, "G003") === "G003 | ATTENDING | 1", r.final_report);
  check("first replier seated", line(r, "G001") === "G001 | ATTENDING | 1");
  check("later non-VIP waitlisted", line(r, "G002") === "G002 | WAITLISTED | 0");
  check("never over capacity", r.total_headcount <= 2);
}

// 4. Maybe -> clarification -> still unclear -> not attending; maybe -> yes
{
  const r = okr(run({ Guests: guests(3), Event: event() }, [
    { guest_id: "G001", minute: 5, text: "maybe, let me check" },
    { guest_id: "G001", minute: 20, text: "still not sure" },
    { guest_id: "G002", minute: 5, text: "maybe" },
    { guest_id: "G002", minute: 10, text: "Yes, plus one" },
    { guest_id: "G003", minute: 5, text: "might come" },
  ]));
  check("one clarification each", r.emails.filter((e) => e.kind === "CLARIFICATION").length === 3);
  check("G001 declined after unclear", line(r, "G001") === "G001 | DECLINED | 0", r.final_report);
  check("G002 attending 2", line(r, "G002") === "G002 | ATTENDING | 2");
  check("G003 no answer to clarification -> not attending", line(r, "G003") === "G003 | DECLINED | 0");
  check("no reminders to repliers", r.emails.filter((e) => e.kind === "REMINDER").length === 0);
}

// 5. Opt-out: no more emails, no reminders
{
  const r = okr(run({ Guests: guests(2), Event: event() }, [
    { guest_id: "G001", minute: 1, text: "Please stop emailing me" },
    { guest_id: "G002", minute: 1, text: "Yes I'll come, but stop sending reminders" },
  ]));
  check("opt-out only invite", r.emails.filter((e) => e.guest_id === "G001").length === 1);
  check("opt-out declined", line(r, "G001") === "G001 | DECLINED | 0");
  check("opt-out but attending", line(r, "G002") === "G002 | ATTENDING | 1");
}

// 6. Reply before a reminder stops it; reply after window ignored
{
  const r = okr(run({ Guests: guests(2), Event: event(60, 15, 45) }, [
    { guest_id: "G001", minute: 20, text: "yes" },
    { guest_id: "G002", minute: 50, text: "yes" },
  ]));
  check("G001 got exactly one reminder", r.emails.filter((e) => e.guest_id === "G001" && e.kind === "REMINDER").length === 1);
  check("late reply ignored", line(r, "G002") === "G002 | NO_REPLY | 0");
}

// 7. Invalid inputs: nothing to guests
const invalids: [string, Record<string, Aoa>, RegExp][] = [
  ["missing Event sheet", { Guests: guests(1) }, /Missing sheet: 'Event'/],
  ["missing Guests sheet", { Event: event() }, /Missing sheet: 'Guests'/],
  ["empty guest list", { Guests: [GH], Event: event() }, /Guest list is empty/],
  ["guest no email", { Guests: [GH, ["G001", "A", "", "No"]], Event: event() }, /no email/],
  ["no host email", { Guests: guests(1), Event: event(60, 15, 45, "") }, /host_email is empty/],
  ["bad host email", { Guests: guests(1), Event: event(60, 15, 45, "not-an-email") }, /not a valid email/],
  ["capacity zero", { Guests: guests(1), Event: event(0) }, /venue_capacity/],
  ["capacity text", { Guests: guests(1), Event: [EH, ["EV-01", "X", "lots", "h@example.com", 15, 45]] }, /venue_capacity/],
  ["duplicate ids", { Guests: [GH, ["G001", "A", "a@x.com", "No"], ["G001", "B", "b@x.com", "No"]], Event: event() }, /more than once/],
  ["bad guest email", { Guests: [GH, ["G001", "A", "a-at-x", "No"]], Event: event() }, /invalid email/],
  ["no event row", { Guests: guests(1), Event: [EH] }, /no event row/],
];
for (const [name, sheets, re] of invalids) {
  const r = run(sheets);
  check(`invalid: ${name}`, !r.ok && r.errors.some((e) => re.test(e)) && r.emails.every((e) => e.kind === "INPUT_ERROR"), r.ok ? "ok" : r.errors);
}
{
  const r = processWorkbook(new TextEncoder().encode("this is not excel at all \x00\x01"));
  check("garbage file does not crash", !r.ok || r.ok, r);
  const r2 = processWorkbook(new Uint8Array());
  check("empty bytes -> invalid", !r2.ok, r2);
  const r3 = run({ Guests: guests(1), Event: event() });
  check("host error email when host known", run({ Guests: [GH], Event: event() }).emails[0]?.subject.startsWith("[EV-01]") === true, r3);
}

// 8. Whole-party fit: skip a big party, seat a later smaller one
{
  const r = okr(run({ Guests: guests(3), Event: event(4) }, [
    { guest_id: "G001", minute: 1, text: "Yes, +1" },
    { guest_id: "G002", minute: 2, text: "Yes, party of 4" },
    { guest_id: "G003", minute: 3, text: "Yes, bringing my wife" },
  ]));
  check("big party waitlisted", line(r, "G002") === "G002 | WAITLISTED | 0", r.final_report);
  check("smaller later party seated", line(r, "G003") === "G003 | ATTENDING | 2");
  check("headcount 4", r.total_headcount === 4);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
