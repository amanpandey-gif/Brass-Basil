export const dynamic = "force-dynamic";
export function GET(req: Request) {
  return Response.redirect(new URL("/BasilBrass_Input_Template.xlsx", req.url), 302);
}
