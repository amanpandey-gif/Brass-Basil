import Link from "next/link";
export default function NotFound() {
  return (
    <div className="empty section">
      <div className="serif" style={{ fontSize: 28, color: "var(--ink)" }}>Page not found</div>
      <p>That page doesn&apos;t exist.</p>
      <Link className="btn gold" href="/">Go home</Link>
    </div>
  );
}
