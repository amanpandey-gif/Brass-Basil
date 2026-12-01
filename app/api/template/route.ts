import { buildWorkbook } from "../../../lib/sample";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const withReplies = q.get("replies") !== "0";
  const broken = q.get("broken") === "1";
  const buf = buildWorkbook(withReplies, broken);
  return new Response(Buffer.from(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="BasilBrass_Sample${broken ? "_broken" : withReplies ? "_with_replies" : ""}.xlsx"`,
    },
  });
}
