import { config } from "../../../lib/config";
import { validateWorkbook } from "../../../lib/validate";
import { isTemporaryDb } from "../../../lib/db";
import { createRun, drain, listRuns } from "../../../lib/desk";
import { background, errorJson, getCtx, json, kick } from "../../../lib/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const ct = (req.headers.get("content-type") || "").toLowerCase();
    let bytes: Uint8Array | null = null;
    let fileName = "upload.xlsx";
    const len = Number(req.headers.get("content-length") || 0);
    if (len > config.MAX_FILE_BYTES + 64 * 1024) {
      return json({ status: "rejected", errors: [{ sheet: "File", row: null, field: null, message: "The file is larger than 5 MB.", fix: "Upload a smaller file." }], warnings: [], hostEmailed: false, guestEmailsSent: 0 }, 400);
    }
    if (ct.includes("multipart/form-data")) {
      let form: FormData;
      try {
        form = await req.formData();
      } catch {
        return json({ status: "rejected", errors: [{ sheet: "File", row: null, field: null, message: "The upload could not be read.", fix: "Send the .xlsx in a multipart form field named 'file'." }], warnings: [], hostEmailed: false, guestEmailsSent: 0 }, 400);
      }
      let f = form.get("file");
      if (!(f instanceof Blob)) for (const [, v] of form.entries()) if (v instanceof Blob) { f = v; break; }
      if (f instanceof Blob) {
        bytes = new Uint8Array(await f.arrayBuffer());
        if ("name" in f && typeof f.name === "string" && f.name) fileName = f.name;
      }
    } else {
      const ab = await req.arrayBuffer();
      if (ab.byteLength) bytes = new Uint8Array(ab);
    }
    // On Vercel each route runs in its own instance, so a live event needs the shared database.
    if (process.env.VERCEL && isTemporaryDb() && validateWorkbook(bytes).ok) {
      return json({ status: "unavailable", error: "The desk's database isn't connected yet, so this event can't be started. Nothing was sent to anyone. Your file passed every check." }, 503);
    }
    const ctx = await getCtx();
    const res = await createRun(ctx, bytes, fileName);
    // Send invitations (or the host's error email) right away, after the response.
    background(drain(ctx, Date.now() + 55_000));
    if (!res.ok) {
      return json({ status: "rejected", errors: res.errors, warnings: res.warnings, checks: res.validation.checks, hostEmailed: res.hostEmailed, guestEmailsSent: 0, rejectionId: res.rejectionId }, 400);
    }
    const r = res.run;
    return json({ runId: r.id, eventId: r.event_id, eventName: r.event_name, status: "active", startedAt: r.started_at, closesAt: r.closes_at, guests: res.guests, capacity: r.capacity, warnings: res.warnings, checks: res.validation.checks }, 201);
  } catch (e) {
    return errorJson(e);
  }
}

export async function GET() {
  try {
    const ctx = await getCtx();
    kick();
    const { runs, rejected, recent, totals } = await listRuns(ctx.db);
    return json({
      runs: runs.map((r) => ({ runId: r.id, eventId: r.event_id, eventName: r.event_name, status: r.status, startedAt: r.started_at, closesAt: r.closes_at, closedAt: r.closed_at, capacity: r.capacity, guests: r.guests, attendingSeats: r.attending_seats, finalSeats: r.final_seats, replied: r.replied, vipSilent: r.vip_silent })),
      rejected: rejected.map((x) => ({ id: x.id, eventId: x.event_id, eventName: x.event_name, fileName: x.file_name, errors: x.errors, createdAt: x.created_at })),
      recent: recent.map((x) => ({ at: x.at, runId: x.run_id, eventId: x.event_id, guestId: x.guest_id, name: x.name, text: x.text, reply: x.reply, kind: x.kind })),
      totals,
    });
  } catch (e) {
    return errorJson(e);
  }
}
