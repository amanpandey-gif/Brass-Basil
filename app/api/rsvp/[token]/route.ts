import { drain, getRsvp, submitRsvp } from "../../../../lib/desk";
import { background, errorJson, getCtx, json } from "../../../../lib/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params;
    const v = await getRsvp(await getCtx(), token);
    return v ? json(v) : json({ ok: false, error: "This RSVP link isn't valid. Please use the link in your latest invitation email." }, 404);
  } catch (e) {
    return errorJson(e);
  }
}

/** Only an explicit POST (the Send button) records an answer: link scanners that open the page change nothing. */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params;
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return json({ ok: false, error: "Couldn't read your reply. Please try again." }, 400);
    const ctx = await getCtx();
    const r = await submitRsvp(ctx, token, {
      attending: body.attending as "yes" | "no",
      plusOnes: Number(body.plusOnes ?? 0),
      dietary: (body.dietary && typeof body.dietary === "object" ? body.dietary : {}) as Record<string, number>,
      note: typeof body.note === "string" ? body.note : "",
    });
    if (!r.ok) return json({ ok: false, error: r.error }, r.status);
    background(drain(ctx, Date.now() + 50_000)); // send the acknowledgement straight away
    return json({ ok: true, summary: r.summary });
  } catch (e) {
    return errorJson(e);
  }
}
