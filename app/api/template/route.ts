import { buildWorkbook } from "../../../lib/sample";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const withReplies = new URL(req.url).searchParams.get("replies") !== "0";
  const buf = buildWorkbook(withReplies);
  return new Response(Buffer.from(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="BasilBrass_Sample${withReplies ? "_with_replies" : ""}.xlsx"`,
    },
  });
}
