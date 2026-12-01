import { invalidResult, processWorkbook } from "../../../lib/engine";
import type { GuestReply, RunResult } from "../../../lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

const USAGE = {
  endpoint: "POST /api/run",
  description:
    "Upload one event's Basil & Brass input workbook (.xlsx with 'Guests' and 'Event' sheets). The app emails every guest, simulates the RSVP timeline (reminders, clarifications, waitlist), and returns every email sent plus the 'Final headcount' email for the host.",
  accepts: [
    "multipart/form-data with field 'file' (the .xlsx) and optional field 'replies' (JSON array)",
    "raw .xlsx bytes as the request body (Content-Type: application/octet-stream or the xlsx MIME type)",
    "application/json: { \"file_base64\": \"<base64 xlsx>\", \"replies\": [...] }",
  ],
  replies_format:
    "Optional guest replies: [{ \"guest_id\": \"G001\", \"minute\": 10, \"text\": \"Yes, will bring my wife\" }]. 'minute' = minutes after the first email. Replies can also be given in an optional 'Replies' sheet with columns guest_id, minute, reply.",
  query: "?format=text returns only the Final headcount email body as plain text.",
  responses: {
    "200": "{ ok: true, status: 'COMPLETED', final_headcount_email, final_report, total_headcount, dietary_summary, escalations, guests, emails, warnings }",
    "400": "{ ok: false, status: 'INVALID_INPUT', errors: [...], emails: [host error email], guest_emails_sent: 0 }",
  },
};

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

export function GET() {
  return Response.json(USAGE, { headers: CORS });
}

function parseReplies(v: unknown): { replies: GuestReply[]; error?: string } {
  if (v === undefined || v === null || v === "") return { replies: [] };
  let arr: unknown = v;
  if (typeof v === "string") {
    try {
      arr = JSON.parse(v);
    } catch {
      return { replies: [], error: "'replies' is not valid JSON. Expected an array like [{\"guest_id\":\"G001\",\"minute\":10,\"text\":\"Yes\"}]." };
    }
  }
  if (!Array.isArray(arr)) return { replies: [], error: "'replies' must be a JSON array." };
  const replies: GuestReply[] = [];
  for (const r of arr) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    replies.push({
      guest_id: o.guest_id != null ? String(o.guest_id) : undefined,
      email: o.email != null ? String(o.email) : undefined,
      minute: Number(o.minute ?? o.minutes ?? o.at_minute ?? 0),
      text: String(o.text ?? o.reply ?? o.message ?? ""),
    });
  }
  return { replies };
}

function respond(result: RunResult, format: string | null) {
  const status = result.ok ? 200 : 400;
  if (format === "text") {
    const body = result.ok
      ? result.final_report
      : `INPUT ERROR - nothing was sent to guests.\n${result.errors.map((e) => `- ${e}`).join("\n")}`;
    return new Response(body, { status, headers: { ...CORS, "Content-Type": "text/plain; charset=utf-8" } });
  }
  return Response.json(result, { status, headers: CORS });
}

export async function POST(req: Request) {
  const format = new URL(req.url).searchParams.get("format");
  try {
    const ct = (req.headers.get("content-type") || "").toLowerCase();
    let bytes: Uint8Array | null = null;
    let repliesRaw: unknown;

    if (ct.includes("multipart/form-data")) {
      let form: FormData;
      try {
        form = await req.formData();
      } catch {
        return respond(invalidResult(["Could not read the uploaded form data."], [], {}), format);
      }
      let file = form.get("file");
      if (!(file instanceof Blob)) {
        for (const [, v] of form.entries()) if (v instanceof Blob) { file = v; break; }
      }
      if (file instanceof Blob) bytes = new Uint8Array(await file.arrayBuffer());
      repliesRaw = form.get("replies") ?? undefined;
    } else if (ct.includes("application/json")) {
      let body: Record<string, unknown>;
      try {
        body = await req.json();
      } catch {
        return respond(invalidResult(["Request body is not valid JSON."], [], {}), format);
      }
      const b64 = (body.file_base64 ?? body.fileBase64 ?? body.file) as string | undefined;
      if (typeof b64 === "string" && b64.length) {
        const clean = b64.replace(/^data:[^,]*,/, "");
        bytes = new Uint8Array(Buffer.from(clean, "base64"));
      }
      repliesRaw = body.replies;
    } else {
      const ab = await req.arrayBuffer();
      if (ab.byteLength) bytes = new Uint8Array(ab);
    }

    if (!bytes || bytes.byteLength === 0) {
      return respond(invalidResult(["No file was uploaded. Send the event workbook (.xlsx) in a form field named 'file'."], [], {}), format);
    }
    const { replies, error } = parseReplies(repliesRaw);
    if (error) return respond(invalidResult([error], [], {}), format);

    return respond(processWorkbook(bytes, replies), format);
  } catch (e) {
    return respond(invalidResult([`Unexpected server problem: ${(e as Error).message}`], [], {}), format);
  }
}
