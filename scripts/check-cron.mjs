// Shows the last pg_cron runs and pg_net responses for the tick job.
import postgres from "postgres";
const sql = postgres(process.env.DATABASE_URL, { prepare: false, max: 1 });
try {
  console.log(await sql`select status, return_message, start_time from cron.job_run_details d join cron.job j using (jobid) where j.jobname='basil-brass-tick' order by start_time desc limit 5`);
  console.log(await sql`select status_code, left(content, 160) as content, created from net._http_response order by created desc limit 5`);
} finally {
  await sql.end();
}
