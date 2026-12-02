"use client";

import Link from "next/link";
import { DIET_COLORS, Donut, ErrorBox, ist, usePoll } from "../ui";

type Rep = {
  runs: { runId: string; eventId: string; eventName: string; capacity: number; seats: number; guests: number; replied: number; closedAt: string }[];
  curve: { x: number; pct: number }[]; reminderMarks: number[];
  dietary: { category: string; n: number }[]; seatsTotal: number; noneStated: number; overCapacity: number;
};

function ReplyCurve({ curve, marks }: { curve: Rep["curve"]; marks: number[] }) {
  const W = 560, H = 220, L = 40, B = 28, T = 10, R = 12;
  const x = (v: number) => L + v * (W - L - R), y = (p: number) => T + (1 - p / 100) * (H - T - B);
  const pts = curve.map((c) => `${x(c.x)},${y(c.pct)}`).join(" ");
  const last = curve[curve.length - 1];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`Share of guests who replied, by fraction of the RSVP window: ${curve.map((c) => `${Math.round(c.x * 100)}% → ${c.pct}%`).join(", ")}`}>
      {[0, 25, 50, 75, 100].map((p) => <g key={p}><line x1={L} x2={W - R} y1={y(p)} y2={y(p)} stroke="var(--line)" /><text x={L - 8} y={y(p) + 4} fill="var(--faint)" fontSize="11" textAnchor="end">{p}%</text></g>)}
      {marks.map((m, i) => <g key={i}><line x1={x(m)} x2={x(m)} y1={T} y2={H - B} stroke="var(--brass)" strokeDasharray="3 4" /><text x={x(m) + 4} y={T + 12} fill="var(--brass)" fontSize="11">Reminder {i + 1}</text></g>)}
      <polygon points={`${x(0)},${y(0)} ${pts} ${x(1)},${y(0)}`} fill="rgba(111,211,154,.12)" />
      <polyline points={pts} fill="none" stroke="var(--green)" strokeWidth="2.5" strokeLinejoin="round" />
      <circle cx={x(last.x)} cy={y(last.pct)} r="4" fill="var(--green)" />
      {[0, 0.5, 1].map((v) => <text key={v} x={x(v)} y={H - 8} fill="var(--faint)" fontSize="11" textAnchor={v === 0 ? "start" : v === 1 ? "end" : "middle"}>{v === 0 ? "upload" : v === 1 ? "window closes" : "halfway"}</text>)}
    </svg>
  );
}

export default function Reports() {
  const { data, error, loading } = usePoll<Rep>("/api/reports", 30_000);
  const runs = data?.runs || [];
  const guests = runs.reduce((a, r) => a + r.guests, 0);
  const replied = runs.reduce((a, r) => a + r.replied, 0);
  const fill = runs.length ? runs.reduce((a, r) => a + Math.min(1, r.seats / r.capacity), 0) / runs.length : 0;
  const lo = (runs.length / 3) * 40000, hi = (runs.length / 3) * 60000;
  const inr = (v: number) => (v >= 100000 ? `₹${(v / 100000).toFixed(1)} lakh` : `₹${Math.round(v / 1000)}k`);
  const parts = [...(data?.dietary || []).map((d) => ({ label: d.category, value: d.n, color: DIET_COLORS[d.category] || "#9fb2a5" })), { label: "None stated", value: data?.noneStated || 0, color: DIET_COLORS["None stated"] }];
  return (
    <>
      <h1>Reports</h1>
      <div className="muted">{runs.length} event{runs.length === 1 ? "" : "s"} closed</div>
      {error && <ErrorBox msg={error} />}
      <div className="card glow section">
        <div className="grid g2">
          <div><div className="eyebrow" style={{ color: "var(--brass)" }}>Estimated over-ordering avoided</div>
            <div className="serif" style={{ fontSize: "clamp(34px,5vw,50px)", color: "var(--brass)" }}>{runs.length ? `${inr(lo)}–${inr(hi)}` : "—"}</div>
            <div className="muted small">Estimate, not a measurement. Before the desk, about 1 event in 3 had a wrong headcount, costing ₹40,000–60,000 each. {runs.length} event{runs.length === 1 ? "" : "s"} closed, {data?.overCapacity ?? 0} over capacity.</div></div>
          <div className="grid g2" style={{ gap: 10 }}>
            <div className="stat"><div className="n">{guests ? Math.round((100 * replied) / guests) : 0}%</div><div className="muted small">average reply rate</div></div>
            <div className="stat"><div className="n">{Math.round(fill * 100)}%</div><div className="muted small">average seat fill</div></div>
            <div className="stat"><div className="n">{replied}</div><div className="muted small">guests who replied</div></div>
            <div className="stat"><div className="n">0</div><div className="muted small">guests chased by the team</div></div>
          </div>
        </div>
      </div>
      <div className="grid g-main section">
        <div className="card"><div className="row between"><h2 style={{ margin: 0 }}>How fast guests reply</h2><span className="muted small">average across closed events</span></div>
          {runs.length === 0 ? <div className="empty">{loading ? "Loading…" : "The chart appears once an event closes."}</div> : <ReplyCurve curve={data!.curve} marks={data!.reminderMarks} />}
          {runs.length > 0 && <div className="muted small">Share of guests who had replied by each point of the RSVP window. Reminder lines use the latest event&apos;s timing.</div>}
        </div>
        <div className="card"><h2>Dietary mix</h2>
          {!data?.seatsTotal ? <p className="muted small">{loading ? "Loading…" : "Appears once an event closes with attending guests."}</p> : (
            <div className="row" style={{ gap: 18 }}>
              <Donut parts={parts} center={<div><div className="big" style={{ fontSize: 28 }}>{data.seatsTotal}</div><div className="muted small">meals</div></div>} />
              <div className="small" style={{ flex: 1, minWidth: 140 }}>{parts.filter((p) => p.value > 0).map((p) => <div key={p.label} className="row between" style={{ margin: "5px 0" }}><span><i style={{ display: "inline-block", width: 10, height: 10, borderRadius: 3, background: p.color, marginRight: 6 }} />{p.label}</span><b>{Math.round((100 * p.value) / data.seatsTotal)}%</b></div>)}</div>
            </div>)}
        </div>
      </div>
      <div className="grid g-main section">
        <div className="card"><div className="row between"><h2 style={{ margin: 0 }}>Headcount vs capacity</h2><span className="legend" style={{ margin: 0 }}><span><i style={{ background: "var(--green)" }} />Seats filled</span><span><i style={{ background: "var(--brass)" }} />Full house</span></span></div>
          {runs.length === 0 ? <div className="empty">{loading ? "Loading…" : "Appears once an event closes."}</div> : (
            <div className="bars section" role="img" aria-label="Headcount versus capacity per closed event">{runs.slice(0, 12).reverse().map((r) => (
              <div key={r.runId} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 4, height: "100%", justifyContent: "flex-end" }}>
                <div className={`b ${r.seats >= r.capacity ? "full" : ""}`} title={`${r.eventId}: ${r.seats}/${r.capacity}`} style={{ height: `${Math.max(3, (100 * Math.min(r.seats, r.capacity)) / r.capacity)}%`, width: "100%" }} />
                <div className="mono" style={{ fontSize: 10, color: "var(--faint)" }}>{r.eventId}</div><div className="small muted">{r.seats}/{r.capacity}</div></div>))}</div>)}
        </div>
        <div className="card"><h2>Report archive</h2>
          {runs.length === 0 && <p className="muted small">No reports yet.</p>}
          {runs.slice(0, 12).map((r) => <div key={r.runId} className="row between" style={{ padding: "8px 0", borderBottom: "1px solid var(--line)" }}>
            <Link href={`/events/${r.runId}`} style={{ textDecoration: "none" }}><b>{r.eventName || r.eventId}</b><div className="muted small">{r.eventId} · {ist(r.closedAt, true)}</div></Link>
            <a className="btn" href={`/api/events/${r.runId}/csv`} download={`${r.eventId}-headcount.csv`} aria-label={`Download CSV for ${r.eventId}`}>{r.seats}/{r.capacity} · ⤓ CSV</a></div>)}
        </div>
      </div>
    </>
  );
}
