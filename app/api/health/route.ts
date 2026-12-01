import { classifyReply } from "../../../lib/classify";
import { getDb, isTemporaryDb } from "../../../lib/db";
import { getMail, GmailInbox, GmailMailer } from "../../../lib/mail";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const short = (e: unknown) => String((e as Error)?.message || e).replace(/\s+/g, " ").slice(0, 160);

export async function GET(req: Request) {
  let db = "ok";
  try {
    const d = await getDb();
    await d.query("select 1");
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
    if (mail.mailer instanceof GmailMailer) {
      checks.smtp = await mail.mailer.verify().then(() => "ok", (e) => `failed: ${short(e)}`);
      checks.imap = mail.inbox instanceof GmailInbox ? await mail.inbox.verify().then(() => "ok", (e) => `failed: ${short(e)}`) : "not configured";
    } else checks.gmail = "not configured (GMAIL_ADDRESS / GMAIL_APP_PASSWORD missing)";
    if (process.env.GEMINI_API_KEY) {
      const c = await classifyReply("Yes, I'll come with my wife", { useLlm: true });
      checks.gemini = c.source === "llm" ? `ok (${process.env.GEMINI_MODEL || "gemini-3.5-flash-lite"})` : `fell back to rules: ${c.reason || "unknown"}`;
    } else checks.gemini = "not configured";
    try {
      const d = await getDb();
      const [j] = await d.query<{ n: number }>("select count(*)::int as n from cron.job where jobname='basil-brass-tick'");
      checks.scheduler = j?.n ? "pg_cron every minute" : "pg_cron job missing";
    } catch {
      checks.scheduler = isTemporaryDb() ? "no database" : "pg_cron not available (GitHub Actions + page-load ticks only)";
    }
    body.checks = checks;
    // Names only (never values) of configuration variables present, to diagnose setup.
    body.envNames = Object.keys(process.env).filter((k) => /POSTGRES|DATABASE|SUPABASE|GMAIL|GEMINI|MAIL|SMTP|CRON|ADMIN/i.test(k)).sort();
    body.environment = process.env.VERCEL_ENV || "local";
  }
  return Response.json(body, { headers: { "Cache-Control": "no-store" } });
}
