/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ["@electric-sql/pglite", "postgres", "nodemailer", "imapflow", "mailparser"],
  outputFileTracingIncludes: { "/api/**": ["./db/schema.sql"] },
  poweredByHeader: false,
  env: { BUILD_COMMIT: process.env.GIT_COMMIT_SHA || process.env.VERCEL_GIT_COMMIT_SHA || "local" },
};
export default nextConfig;
