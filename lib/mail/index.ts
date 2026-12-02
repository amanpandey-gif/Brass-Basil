export type OutgoingMail = {
  to: string;
  subject: string;
  text: string;
  html?: string;
  messageId: string; // we choose it, so threading works and it is known before sending
  inReplyTo?: string | null;
  references?: string[];
};

export type IncomingMail = {
  uid: number;
  messageId: string;
  from: string; // lowercased address
  fromName?: string;
  to: string[];
  subject: string;
  text: string;
  inReplyTo?: string | null;
  references: string[];
  date: Date;
  isBounce: boolean;
  autoSubmitted?: string | null;
  bouncedRecipients: string[];
};

export interface Mailer {
  readonly fromAddress: string;
  send(mail: OutgoingMail): Promise<void>;
}

export type InboxBatch = { messages: IncomingMail[]; maxUid: number };

export interface Inbox {
  /**
   * New messages (UID > afterUid, received on/after `since`). Only messages whose sender passes `wanted`
   * (guests of open events, bounces) are downloaded in full; `maxUid` covers everything looked at.
   */
  fetch(since: Date, afterUid: number, limit: number, wanted?: (from: string, subject: string) => boolean, gmailQuery?: string): Promise<InboxBatch>;
}

/** Same mailbox? Gmail ignores dots and +tags; other providers ignore +tags. */
export function mailboxKey(addr: string): string {
  const a = (addr || "").trim().toLowerCase();
  const [local, domain] = a.split("@");
  if (!domain) return a;
  let l = local.split("+")[0];
  if (domain === "gmail.com" || domain === "googlemail.com") l = l.replace(/\./g, "");
  return `${l}@${domain === "googlemail.com" ? "gmail.com" : domain}`;
}

export function domainOf(addr: string): string {
  return (addr.split("@")[1] || "basil-brass.local").toLowerCase();
}

export function newMessageId(from: string): string {
  const id = globalThis.crypto.randomUUID();
  return `<${id}@${domainOf(from)}>`;
}

// ---------------- Fake transport (tests, local demo without Gmail) ----------------

export class FakeMailer implements Mailer {
  sent: OutgoingMail[] = [];
  failNext = 0;
  constructor(readonly fromAddress = "desk@basil-brass.test") {}
  async send(mail: OutgoingMail) {
    if (this.failNext > 0) {
      this.failNext--;
      throw new Error("simulated SMTP failure");
    }
    this.sent.push(mail);
  }
}

export class FakeInbox implements Inbox {
  messages: IncomingMail[] = [];
  private uid = 0;
  push(m: Partial<IncomingMail> & { from: string; text: string }) {
    const full: IncomingMail = {
      uid: ++this.uid,
      messageId: m.messageId || `<in-${this.uid}-${Math.random().toString(36).slice(2)}@guest.test>`,
      from: m.from.toLowerCase(),
      to: m.to || [],
      subject: m.subject || "",
      text: m.text,
      inReplyTo: m.inReplyTo ?? null,
      references: m.references || [],
      date: m.date || new Date(),
      isBounce: m.isBounce || false,
      autoSubmitted: m.autoSubmitted ?? null,
      bouncedRecipients: m.bouncedRecipients || [],
    };
    this.messages.push(full);
    return full;
  }
  async fetch(_since: Date, afterUid: number, limit: number, wanted?: (from: string, subject: string) => boolean): Promise<InboxBatch> {
    const batch = this.messages.filter((m) => m.uid > afterUid).slice(0, limit);
    return { messages: batch.filter((m) => !wanted || m.isBounce || /mailer-daemon|postmaster/i.test(m.from) || wanted(m.from, m.subject)), maxUid: batch.reduce((a, m) => Math.max(a, m.uid), afterUid) };
  }
}

// ---------------- Gmail (SMTP via nodemailer, IMAP via imapflow) ----------------

export class GmailMailer implements Mailer {
  private transport: import("nodemailer").Transporter | null = null;
  constructor(readonly fromAddress: string, private password: string, private fromName = "Basil & Brass Events") {}
  private async t() {
    if (!this.transport) {
      const nodemailer = (await import("nodemailer")).default;
      this.transport = nodemailer.createTransport({
        host: "smtp.gmail.com",
        port: 465,
        secure: true,
        pool: true,
        maxConnections: 3,
        // Never let a slow SMTP server hang a serverless function.
        connectionTimeout: 10_000,
        greetingTimeout: 8_000,
        socketTimeout: 20_000,
        auth: { user: this.fromAddress, pass: this.password },
      });
    }
    return this.transport;
  }
  async verify(): Promise<void> {
    await (await this.t()).verify();
  }
  async send(m: OutgoingMail) {
    const t = await this.t();
    await t.sendMail({
      from: { name: this.fromName, address: this.fromAddress },
      to: m.to,
      subject: m.subject,
      text: m.text,
      html: m.html,
      messageId: m.messageId,
      inReplyTo: m.inReplyTo || undefined,
      references: m.references && m.references.length ? m.references : undefined,
      headers: { "X-Basil-Brass": "headcount-desk" },
    });
  }
}

/** Hard limits so a slow or refused IMAP login can never hang a scheduler run. */
const IMAP_TIMEOUTS = { connectionTimeout: 8_000, greetingTimeout: 6_000, socketTimeout: 15_000 };

export class GmailInbox implements Inbox {
  constructor(private user: string, private password: string) {}
  async verify(): Promise<void> {
    const { ImapFlow } = await import("imapflow");
    const c = new ImapFlow({ ...IMAP_TIMEOUTS, host: "imap.gmail.com", port: 993, secure: true, auth: { user: this.user, pass: this.password }, logger: false });
    c.on?.("error", () => {});
    await c.connect();
    await c.logout().catch(() => {});
  }
  async fetch(since: Date, afterUid: number, limit: number, wanted?: (from: string, subject: string) => boolean, gmailQuery?: string): Promise<InboxBatch> {
    const { ImapFlow } = await import("imapflow");
    const { simpleParser } = await import("mailparser");
    const client = new ImapFlow({ ...IMAP_TIMEOUTS, host: "imap.gmail.com", port: 993, secure: true, auth: { user: this.user, pass: this.password }, logger: false });
    client.on?.("error", () => {});
    const out: IncomingMail[] = [];
    let maxUid = afterUid;
    await client.connect();
    try {
      const lock = await client.getMailboxLock("INBOX");
      try {
        const sinceDay = new Date(since.getTime() - 24 * 3600 * 1000);
        // Let Gmail filter on its side (only mail about open events), so the scan stays fast on a busy inbox.
        let uids: number[] = [];
        let allUids: number[] | null = null;
        try {
          if (!gmailQuery) throw new Error("no query");
          // Read the inbox's high-water mark FIRST, then search only up to it: mail arriving mid-scan is left for the next tick.
          // The mailbox was just selected, so its UIDNEXT is known without another round trip.
          const next = Number((client as unknown as { mailbox?: { uidNext?: number } }).mailbox?.uidNext || 0);
          const top = next ? next - 1 : 0;
          if (top <= afterUid) { uids = []; allUids = null; }
          else {
            uids = ((await client.search({ uid: `${afterUid + 1}:${top}`, gmraw: gmailQuery }, { uid: true })) || []) as number[];
            allUids = [top]; // advance past everything else up to `top` without downloading it
          }
        } catch {
          uids = ((await client.search({ since: sinceDay, uid: `${afterUid + 1}:*` }, { uid: true })) || []) as number[];
        }
        const fresh = uids.filter((u) => u > afterUid).sort((a, b) => a - b).slice(0, limit);
        if (allUids && fresh.length < limit) maxUid = Math.max(maxUid, ...allUids.filter((u) => u > afterUid));
        if (fresh.length) {
          // 1) Cheap pass: sender only. Personal mail is skipped without downloading or marking it read.
          const keep: number[] = [];
          for await (const msg of client.fetch(fresh.join(","), { uid: true, envelope: true }, { uid: true })) {
            const env = msg.envelope as { from?: { address?: string }[]; subject?: string } | undefined;
            const from = (env?.from?.[0]?.address || "").toLowerCase();
            const bounce = /mailer-daemon|postmaster/i.test(from) || /delivery status notification|undeliverable|returned mail/i.test(env?.subject || "");
            if (!wanted || bounce || wanted(from, env?.subject || "")) keep.push(msg.uid);
            maxUid = Math.max(maxUid, msg.uid);
          }
          // 2) Full download only for guest replies and bounces.
          if (keep.length) {
            for await (const msg of client.fetch(keep.join(","), { uid: true, source: true }, { uid: true })) {
              try {
                const p = await simpleParser(msg.source as Buffer);
                const fromAddr = (p.from?.value?.[0]?.address || "").toLowerCase();
                const refs = Array.isArray(p.references) ? p.references : p.references ? [p.references] : [];
                const ct = String(p.headers.get("content-type") && (p.headers.get("content-type") as { value?: string }).value || "");
                const isBounce = /mailer-daemon|postmaster/i.test(fromAddr) || /multipart\/report/i.test(ct) || /delivery status notification/i.test(p.subject || "");
                const text = p.text || (typeof p.html === "string" ? p.html.replace(/<[^>]+>/g, " ") : "") || "";
                const bounced = isBounce ? Array.from(new Set((text.match(/[\w.+-]+@[\w-]+\.[\w.-]+/g) || []).map((x) => x.toLowerCase()))) : [];
                out.push({
                  uid: msg.uid, messageId: p.messageId || `<uid-${msg.uid}@imap>`, from: fromAddr, fromName: p.from?.value?.[0]?.name,
                  to: (Array.isArray(p.to) ? p.to : p.to ? [p.to] : []).flatMap((a) => a.value.map((v) => (v.address || "").toLowerCase())),
                  subject: p.subject || "", text, inReplyTo: p.inReplyTo || null, references: refs, date: p.date || new Date(),
                  isBounce, autoSubmitted: (p.headers.get("auto-submitted") as string) || null, bouncedRecipients: bounced,
                });
              } catch {
                out.push({ uid: msg.uid, messageId: `<uid-${msg.uid}@imap>`, from: "", to: [], subject: "", text: "", references: [], date: new Date(), isBounce: false, bouncedRecipients: [] });
              }
            }
            await client.messageFlagsAdd(keep.join(","), ["\\Seen"], { uid: true }).catch(() => {});
          }
        }
      } finally {
        lock.release();
      }
    } finally {
      await client.logout().catch(() => {});
      try { client.close?.(); } catch { /* already closed */ }
    }
    return { messages: out, maxUid };
  }
}

export type MailSetup = { mailer: Mailer; inbox: Inbox | null; live: boolean };

let setup: MailSetup | null = null;
export function getMail(): MailSetup {
  if (setup) return setup;
  const user = process.env.GMAIL_ADDRESS;
  const pass = process.env.GMAIL_APP_PASSWORD?.replace(/\s+/g, "");
  if (user && pass) setup = { mailer: new GmailMailer(user.toLowerCase(), pass), inbox: new GmailInbox(user, pass), live: true };
  else setup = { mailer: new FakeMailer(), inbox: null, live: false };
  return setup;
}
