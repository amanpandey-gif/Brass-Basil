"use client";

import Link from "next/link";
import { ErrorBox, ist, usePoll } from "../ui";

type R = { runId: string; eventId: string; eventName: string; status: string; closedAt: string | null; capacity: number; guests: number; attendingSeats: number; replied: number };

export default function Reports() {
  const { data, error, loading } = usePoll<{ runs: R[]; totals: { invited: number; replied: number; delivered: number } }>("/api/events", 30_000);
  const closed = (data?.runs || []).filter((r) => r.status === "closed");
  const guests = closed.reduce((a, r) => a + r.guests, 0);
  const replied = closed.reduce((a, r) => a + r.replied, 0);
  const fill = closed.length ? closed.reduce((a, r) => a + Math.min(1, r.attendingSeats / r.capacity), 0) / closed.length : 0;
  return (
    <>
      <h1>Reports</h1>
      <div className="muted">{closed.length} event{closed.length === 1 ? "" : "s"} closed</div>
      {error && <ErrorBox msg={error} />}
      <div className="card glow section">
        <div className="grid g2">
          <div><div className="eyebrow" style={{ color: "var(--brass)" }}>Wrong headcounts avoided</div>
            <div className="serif" style={{ fontSize: 46, color: "var(--brass)" }}>{closed.length ? `₹${(closed.length / 3 * 0.4).toFixed(1)}–${(closed.length / 3 * 0.6).toFixed(1)} lakh` : "—"}</div>
            <div className="muted small">Before the desk, about 1 event in 3 had a wrong headcount, costing ₹40,000–60,000 each. Estimate for {closed.length} closed event{closed.length === 1 ? "" : "s"}.</div></div>
          <div className="grid g2" style={{ gap: 10 }}>
            <div className="stat"><div className="n">{guests ? Math.round((100 * replied) / guests) : 0}%</div><div className="muted small">average reply rate</div></div>
            <div className="stat"><div className="n">{Math.round(fill * 100)}%</div><div className="muted small">average seat fill</div></div>
            <div className="stat"><div className="n">{replied}</div><div className="muted small">replies answered</div></div>
            <div className="stat"><div className="n">0</div><div className="muted small">guests chased by the team</div></div>
          </div>
        </div>
      </div>
      <div className="grid g-main section">
        <div className="card"><h2>Headcount vs capacity</h2>
          {closed.length === 0 ? <div className="empty">{loading ? "Loading…" : "Charts appear once an event closes."}</div> : (
            <div className="bars" role="img" aria-label="Headcount versus capacity per closed event">{closed.slice(0, 12).reverse().map((r) => (
              <div key={r.runId} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 4, height: "100%", justifyContent: "flex-end" }}>
                <div className={`b ${r.attendingSeats >= r.capacity ? "full" : ""}`} title={`${r.eventId}: ${r.attendingSeats}/${r.capacity}`} style={{ height: `${Math.max(4, (100 * Math.min(r.attendingSeats, r.capacity)) / r.capacity)}%`, width: "100%" }} />
                <div className="mono" style={{ fontSize: 10, color: "var(--faint)" }}>{r.eventId}</div></div>))}</div>)}
        </div>
        <div className="card"><h2>Report archive</h2>
          {closed.length === 0 && <p className="muted small">No reports yet.</p>}
          {closed.slice(0, 12).map((r) => <div key={r.runId} className="row between" style={{ padding: "8px 0", borderBottom: "1px solid var(--line)" }}>
            <Link href={`/events/${r.runId}`} style={{ textDecoration: "none" }}><b>{r.eventName || r.eventId}</b><div className="muted small">{r.eventId} · {ist(r.closedAt, true)}</div></Link>
            <a className="btn" href={`/api/events/${r.runId}/report`} target="_blank" rel="noreferrer">{r.attendingSeats}/{r.capacity} ⤓</a></div>)}
        </div>
      </div>
    </>
  );
}
