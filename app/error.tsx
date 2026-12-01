"use client";
export default function Error({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="empty section">
      <div className="serif" style={{ fontSize: 28, color: "var(--ink)" }}>Something went wrong on this page</div>
      <p>The desk is still running in the background. No emails were affected.</p>
      <button className="btn gold" onClick={reset}>Try again</button>
    </div>
  );
}
