import { drain } from "../../../lib/desk";
import { background, errorJson, getCtx, json, kick } from "../../../lib/runtime";
import { selfTestReport, startSelfTest } from "../../../lib/selftest";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Start the live end-to-end test (only emails the desk's own Gmail aliases). */
export async function POST() {
  try {
    const ctx = await getCtx();
    const r = await startSelfTest(ctx);
    if (!r.ok) return json({ ok: false, error: r.error }, r.status);
    background(drain(ctx, Date.now() + 30_000));
    return json({ ok: true, runId: r.runId, reused: r.reused }, r.reused ? 200 : 201);
  } catch (e) {
    return errorJson(e);
  }
}

/** Checklist for the latest (or a given) self-test run. */
export async function GET(req: Request) {
  try {
    const ctx = await getCtx();
    kick();
    const rep = await selfTestReport(ctx, new URL(req.url).searchParams.get("runId") || undefined);
    return rep ? json(rep) : json({ ok: false, error: "No self-test has been run yet." }, 404);
  } catch (e) {
    return errorJson(e);
  }
}
