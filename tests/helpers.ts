import * as XLSX from "xlsx";
import { pgliteDb, type Db } from "../lib/db";
import { createRun, handleInbound, tick, type Ctx } from "../lib/desk";
import { FakeInbox, FakeMailer } from "../lib/mail";

export const GH = ["guest_id", "name", "email", "vip"];
export const EH = ["event_id", "event_name", "venue_capacity", "host_email", "reminder_gap_minutes", "rsvp_window_minutes"];
type Aoa = (string | number | boolean | null)[][];

export function xlsx(sheets: Record<string, Aoa>): Uint8Array {
  const wb = XLSX.utils.book_new();
  for (const [n, a] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(a), n);
  return new Uint8Array(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));
}
export const guests = (n: number, vip: number[] = [], domain = "guest.test"): Aoa =>
  [GH, ...Array.from({ length: n }, (_, i) => [`G${String(i + 1).padStart(3, "0")}`, `Guest ${i + 1}`, `g${i + 1}@${domain}`, vip.includes(i + 1) ? "Yes" : "No"])];
export const event = (cap: number | string = 60, gap: number | string = 15, win: number | string = 45, host = "host@host.test", id = "EV-01"): Aoa =>
  [EH, [id, "Annual Client Dinner", cap, host, gap, win]];

export class Harness {
  t = new Date("2026-12-04T12:30:00Z").getTime();
  mailer = new FakeMailer("desk@basil-brass.test");
  inbox = new FakeInbox();
  ctx!: Ctx;
  db!: Db;
  static async create() {
    const h = new Harness();
    h.db = await pgliteDb();
    h.ctx = { db: h.db, mail: { mailer: h.mailer, inbox: h.inbox, live: false }, now: () => new Date(h.t), useLlm: false, sleep: async (ms) => { h.t += ms; } };
    return h;
  }
  async upload(sheets: Record<string, Aoa>) {
    const r = await createRun(this.ctx, xlsx(sheets), "test.xlsx");
    await this.tick();
    return r;
  }
  async advance(min: number) {
    // Step minute by minute, ticking like pg_cron.
    for (let i = 0; i < min; i++) {
      this.t += 60_000;
      await this.tick();
    }
  }
  tick() {
    return tick(this.ctx, { source: "test" });
  }
  /** Guest replies to their invite thread. */
  reply(email: string, text: string, extra: Partial<Parameters<FakeInbox["push"]>[0]> = {}) {
    const inv = this.mailer.sent.find((m) => m.to === email && /You're invited/.test(m.subject));
    return this.inbox.push({ from: email, text, subject: inv ? `Re: ${inv.subject}` : "Re: RSVP", inReplyTo: inv?.messageId, references: inv ? [inv.messageId] : [], date: new Date(this.t), ...extra });
  }
  async replyNow(email: string, text: string) {
    const m = this.reply(email, text);
    await handleInbound(this.ctx, m);
    return m;
  }
  sentTo(email: string) {
    return this.mailer.sent.filter((m) => m.to === email);
  }
  subjects(email?: string) {
    return (email ? this.sentTo(email) : this.mailer.sent).map((m) => m.subject);
  }
  finalReport() {
    return this.mailer.sent.filter((m) => /Final headcount$/.test(m.subject)).map((m) => m.text);
  }
}
