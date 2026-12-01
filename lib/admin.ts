/** Admin endpoints need ADMIN_SECRET in production; locally (no secret set, simulated mail) they're open. */
export function adminAllowed(req: Request): boolean {
  const secret = process.env.ADMIN_SECRET;
  const got = req.headers.get("x-admin-secret") || "";
  if (secret) return got === secret;
  return !process.env.VERCEL;
}
