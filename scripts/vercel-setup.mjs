// One-time Vercel setup through the API: create/link the project, make production public,
// set every env var from the current environment, and print the IDs the GitHub Action needs.
// Usage: VERCEL_TOKEN=... [VERCEL_TEAM=slug] PROJECT=basil-brass-headcount node scripts/vercel-setup.mjs
import fs from "fs";

const token = process.env.VERCEL_TOKEN;
if (!token) throw new Error("VERCEL_TOKEN is required");
const name = process.env.PROJECT || "basil-brass-headcount";
const team = process.env.VERCEL_TEAM ? `teamId=${encodeURIComponent(process.env.VERCEL_TEAM)}` : "";
const q = (p) => `https://api.vercel.com${p}${p.includes("?") ? "&" : "?"}${team}`;
async function api(method, path, body) {
  const r = await fetch(q(path), { method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok && r.status !== 404) throw new Error(`${method} ${path} -> ${r.status} ${JSON.stringify(j).slice(0, 300)}`);
  return { status: r.status, j };
}

let { status, j: project } = await api("GET", `/v9/projects/${name}`);
if (status === 404) ({ j: project } = await api("POST", "/v11/projects", { name, framework: "nextjs" }));
console.log("project:", project.id, project.name);

// Public production: no Vercel Authentication / password wall.
await api("PATCH", `/v9/projects/${project.id}`, { ssoProtection: null, passwordProtection: null });
console.log("deployment protection: off");

const KEYS = ["DATABASE_URL", "GMAIL_ADDRESS", "GMAIL_APP_PASSWORD", "GEMINI_API_KEY", "GEMINI_MODEL", "CRON_SECRET", "ADMIN_SECRET", "SMOKE_TEST_INBOX"];
const env = KEYS.filter((k) => process.env[k]).map((k) => ({ key: k, value: process.env[k], type: "encrypted", target: ["production", "preview"] }));
if (env.length) {
  await api("POST", `/v10/projects/${project.id}/env?upsert=true`, env);
  console.log("env set:", env.map((e) => e.key).join(", "));
}

fs.mkdirSync(".vercel", { recursive: true });
fs.writeFileSync(".vercel/project.json", JSON.stringify({ projectId: project.id, orgId: project.accountId }));
console.log(JSON.stringify({ VERCEL_PROJECT_ID: project.id, VERCEL_ORG_ID: project.accountId }));
