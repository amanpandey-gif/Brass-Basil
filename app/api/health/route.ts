import { getDb, isTemporaryDb } from "../../../lib/db";
import { getMail } from "../../../lib/mail";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  let db = "ok";
  try {
    const d = await getDb();
    await d.query("select 1");
    if (isTemporaryDb()) db = "temporary (in-memory; set DATABASE_URL)";
  } catch {
    db = "unavailable";
  }
  return Response.json(
    {
      ok: true,
      commit: process.env.VERCEL_GIT_COMMIT_SHA || process.env.BUILD_COMMIT || "local",
      db,
      email: getMail().live ? "gmail" : "simulated",
      ai: process.env.GEMINI_API_KEY ? "gemini" : "rules",
      time: new Date().toISOString(),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
