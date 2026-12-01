import { getReports } from "../../../lib/desk";
import { errorJson, getCtx, json, kick } from "../../../lib/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET() {
  try {
    const { db } = await getCtx();
    kick();
    return json(await getReports(db));
  } catch (e) {
    return errorJson(e);
  }
}
