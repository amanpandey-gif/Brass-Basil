import { getGuestDetail } from "../../../lib/desk";
import { errorJson, getCtx, json, kick } from "../../../lib/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  try {
    const { db } = await getCtx();
    kick();
    const email = new URL(req.url).searchParams.get("email");
    if (email) {
      const d = await getGuestDetail(db, email);
      return d ? json(d) : json({ ok: false, error: "No guest with that email." }, 404);
    }
    const rows = await db.query<Record<string, unknown>>(
      `select g.email, max(g.name) as name, bool_or(g.vip) as vip, count(*)::int as events,
         count(*) filter (where g.final_status='ATTENDING')::int as attended,
         (array_agg(coalesce(g.final_status, g.state) || ' · ' || r.event_id order by r.started_at desc))[1] as latest,
         (array_agg(g.dietary order by r.started_at desc))[1] as dietary,
         bool_or(g.do_not_contact) as opted_out,
         (array_agg(g.last_reply_text order by r.started_at desc))[1] as last_reply
       from guests g join runs r on r.id=g.run_id where r.status <> 'superseded'
       group by g.email order by max(r.started_at) desc limit 500`);
    return json({ guests: rows });
  } catch (e) {
    return errorJson(e);
  }
}
