// Applies db/schema.sql and schedules the every-minute tick with pg_cron + pg_net (Supabase).
// Usage: DATABASE_URL=... APP_URL=https://... CRON_SECRET=... node scripts/setup-db.mjs
import fs from "fs";
import postgres from "postgres";

const { DATABASE_URL, APP_URL, CRON_SECRET } = process.env;
if (!DATABASE_URL) throw new Error("DATABASE_URL is required");
const sql = postgres(DATABASE_URL, { prepare: false, max: 1, onnotice: () => {} });
try {
  await sql.unsafe(fs.readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8"));
  console.log("schema applied");
  if (APP_URL && CRON_SECRET) {
    await sql.unsafe("create extension if not exists pg_cron");
    await sql.unsafe("create extension if not exists pg_net");
    await sql.unsafe("select cron.unschedule(jobid) from cron.job where jobname = 'basil-brass-tick'");
    const url = APP_URL.replace(/\/$/, "") + "/api/tick";
    const cmd = `select net.http_post(url := '${url}', headers := jsonb_build_object('x-cron-secret', '${CRON_SECRET.replace(/'/g, "''")}', 'content-type', 'application/json'), body := '{}'::jsonb, timeout_milliseconds := 58000)`;
    await sql`select cron.schedule('basil-brass-tick', '* * * * *', ${cmd})`;
    const jobs = await sql`select jobid, schedule, active from cron.job where jobname = 'basil-brass-tick'`;
    console.log("pg_cron job:", jobs[0]);
  } else console.log("APP_URL / CRON_SECRET not set: skipped pg_cron scheduling");
} finally {
  await sql.end();
}
