import { classifyReply } from "../../../lib/classify";
import { databaseUrl, getDb, isTemporaryDb } from "../../../lib/db";
import { getMail, GmailInbox, GmailMailer } from "../../../lib/mail";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const within = <T,>(p: Promise<T>, ms: number, what: string) =>
  Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error(`${what} timed out after ${ms / 1000}s`)), ms))]);
const short = (e: unknown) => String((e as Error)?.message || e).replace(/\s+/g, " ").slice(0, 160);

export async function GET(req: Request) {
  let db = "ok";
  try {
    const d = await within(getDb(), 15_000, "database connect");
    await within(d.query("select 1"), 5_000, "database query");
    if (isTemporaryDb()) db = "temporary (in-memory; set DATABASE_URL)";
  } catch (e) {
    db = `unavailable: ${short(e)}`;
  }
  const mail = getMail();
  const body: Record<string, unknown> = {
    ok: true,
    commit: process.env.VERCEL_GIT_COMMIT_SHA || process.env.BUILD_COMMIT || "local",
    db,
    email: mail.live ? "gmail" : "simulated",
    ai: process.env.GEMINI_API_KEY ? "gemini" : "rules",
    time: new Date().toISOString(),
  };
  // ?deep=1 actually logs in to Gmail (SMTP + IMAP) and calls Gemini once. Never returns secrets.
  if (new URL(req.url).searchParams.get("deep") === "1") {
    const checks: Record<string, string> = {};
    const ok = (p: Promise<unknown>, what: string) => within(p, 12_000, what).then(() => "ok", (e) => `failed: ${short(e)}`);
    const tasks: Promise<void>[] = [];
    if (mail.mailer instanceof GmailMailer) {
      tasks.push(ok(mail.mailer.verify(), "SMTP").then((r) => { checks.smtp = r; }));
      if (mail.inbox instanceof GmailInbox) {
        const inbox = mail.inbox;
        // Time a real scan of the last day's sender lines (downloads nothing, marks nothing read).
        const t0 = Date.now();
        tasks.push(within(inbox.fetch(new Date(), 0, 500, () => false), 25_000, "IMAP scan").then(
          (b) => { checks.imap = `ok: inbox scanned in ${Date.now() - t0} ms (${b.maxUid ? "has mail" : "empty"})`; },
          (e) => { checks.imap = `failed after ${Date.now() - t0} ms: ${short(e)}`; }));
      }
    } else checks.gmail = "not configured (GMAIL_ADDRESS / GMAIL_APP_PASSWORD missing)";
    if (process.env.GEMINI_API_KEY) {
      tasks.push(within(classifyReply("Yes, I'll come with my wife", { useLlm: true }), 12_000, "Gemini").then(
        (c) => { checks.gemini = c.source === "llm" ? `ok (${process.env.GEMINI_MODEL || "gemini-3.5-flash-lite"})` : `fell back to rules: ${c.reason || "unknown"}`; },
        (e) => { checks.gemini = `failed: ${short(e)}`; }));
    } else checks.gemini = "not configured";
    tasks.push(within((async () => {
      const d = await getDb();
      try {
        const [j] = await d.query<{ n: number }>("select count(*)::int as n from cron.job where jobname='basil-brass-tick'");
        checks.scheduler = j?.n ? "pg_cron every minute" : "pg_cron job missing";
      } catch {
        checks.scheduler = isTemporaryDb() ? "no database" : "pg_cron not available (GitHub Actions + page-load ticks only)";
      }
    })(), 12_000, "scheduler check").catch((e) => { checks.scheduler = `failed: ${short(e)}`; }));
    await Promise.all(tasks);
    body.checks = checks;
    try {
      const d = await getDb();
      body.cronJob = await within(d.query("select schedule, active from cron.job where jobname='basil-brass-tick'"), 5_000, "cron job");
      body.cronResponses = await within(d.query(
        "select status_code, left(coalesce(content,''), 60) as content, created from net._http_response order by id desc limit 8"), 5_000, "cron responses");
      body.cronCodes24h = await within(d.query(
        "select status_code, count(*)::int as n, min(created) as first, max(created) as last from net._http_response where created > now() - interval '7 days' group by 1 order by 2 desc"), 5_000, "cron codes");
    } catch (e) { body.cron = `unavailable: ${short(e)}`; }
    try {
      const d = await getDb();
      body.dbSessions = await within(d.query(
        `select state, wait_event_type as wait, left(regexp_replace(query, '\\s+', ' ', 'g'), 70) as query, round(extract(epoch from now() - coalesce(query_start, state_change)))::int as secs
         from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid() and usename = current_user
         order by secs desc nulls last limit 12`), 5_000, "session list");
    } catch (e) { body.dbSessions = `unavailable: ${short(e)}`; }
    try {
      const d = await getDb();
      const [e] = await d.query<{ at: Date; detail: string }>("select at, detail from event_log where type='inbox_error' order by at desc limit 1");
      const [t] = await d.query<{ last_tick_at: Date }>("select last_tick_at from tick_lock where id=1");
      body.lastTickAt = t?.last_tick_at ?? null;
      body.lastInboxError = e ? `${new Date(e.at).toISOString()} ${e.detail}` : null;
    } catch { /* no database */ }
    // Names only (never values) of configuration variables present, to diagnose setup.
    body.envNames = Object.keys(process.env).filter((k) => /POSTGRES|DATABASE|SUPABASE|GMAIL|GEMINI|MAIL|SMTP|CRON|ADMIN/i.test(k)).sort();
    body.environment = process.env.VERCEL_ENV || "local";
    const u = databaseUrl();
    if (u) {
      try {
        const h = new URL(u);
        body.dbRegion = h.hostname.match(/^aws-\d+-([a-z]{2}-[a-z]+-\d)\.pooler/)?.[1] || h.hostname.split(".").slice(-3).join(".");
        body.appRegion = process.env.VERCEL_REGION || "local";
        body.dbEndpoint = `${/pooler\.supabase\.com$/.test(h.hostname) ? "supabase pooler" : /\.supabase\.co$/.test(h.hostname) ? "supabase direct (IPv6; may not work on Vercel)" : "other"}, port ${h.port || "5432"}`;
      } catch {
        body.dbEndpoint = "unparseable connection string (check special characters in the password)";
      }
    }
  }
  return Response.json(body, { headers: { "Cache-Control": "no-store" } });
}
