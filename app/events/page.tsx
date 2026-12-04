"use client";

import Link from "next/link";
import { useState } from "react";
import { ErrorBox, fmtLeft, ist, Thumb, useNow, usePoll } from "../ui";

type R = { runId: string; eventId: string; eventName: string; status: string; startedAt: string; closesAt: string; closedAt: string | null; capacity: number; guests: number; attendingSeats: number; finalSeats: number | null; replied: number; vipSilent: number };
type O = { runs: R[]; rejected: { id: string; eventId: string | null; eventName: string | null; fileName: string | null; errors: { message: string }[]; createdAt: string }[] };

export default function Events() {
  const { data, error, loading } = usePoll<O>("/api/events", 5_000);
  const now = useNow();
  const [f, setF] = useState("all");
  const [q, setQ] = useState("");
  const runs = (data?.runs || []).filter((r) => !q || `${r.eventId} ${r.eventName}`.toLowerCase().includes(q.toLowerCase()));
  const live = runs.filter((r) => r.status === "active");
  const closed = runs.filter((r) => r.status === "closed");
  const other = runs.filter((r) => r.status === "superseded");
  const needs = live.filter((r) => r.vipSilent > 0);
  const row = (r: R) => (
    <tr key={r.runId}>
      <td><Link href={`/events/${r.runId}`} style={{ textDecoration: "none", display: "flex", gap: 12, alignItems: "center" }}><Thumb seed={r.eventId} size={56} /><div><div className="gid">{r.eventId}</div><div className="serif" style={{ fontSize: 18 }}>{r.eventName || r.eventId}</div><div className="muted small">{ist(r.startedAt, true)}</div></div></Link></td>
      <td>{r.status === "active" ? <><span className="pill p-green">● Live</span> <span className="pill p-brass">closes {fmtLeft(+new Date(r.closesAt) - now)}</span>{r.vipSilent ? <> <span className="pill p-brass">♛ {r.vipSilent} VIP silent</span></> : null}</>
        : r.status === "closed" ? <><span className="pill p-grey">Closed</span> <span className="pill p-green">report sent</span></> : <span className="pill p-grey">Superseded</span>}</td>
      <td style={{ minWidth: 140 }}><div style={{ height: 6, background: "#1d3226", borderRadius: 6 }}><div style={{ width: `${r.guests ? (100 * r.replied) / r.guests : 0}%`, height: 6, background: "var(--green)", borderRadius: 6 }} /></div><div className="muted small">{r.replied}/{r.guests} replied</div></td>
      <td className="serif" style={{ fontSize: 20 }}>{r.status === "closed" ? r.finalSeats ?? 0 : r.attendingSeats}<span className="muted small">/{r.capacity}</span></td>
      <td className="muted small">{ist(r.closedAt || r.closesAt, true)}</td>
    </tr>
  );
  const show = f === "live" ? live : f === "needs" ? needs : f === "closed" ? closed : runs;
  return (
    <>
      <div className="row between"><div><h1>Events</h1><div className="muted">{live.length} collecting RSVPs right now</div></div>
        <div className="row"><Link className="btn outline-gold" href="/selftest">Run live test</Link><input className="search" placeholder="Search events" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search events" /></div></div>
      {error && <ErrorBox msg={error} />}
      <div className="grid g3 section" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))" }}>
        <div className="stat"><div className="n" style={{ color: "var(--green)" }}>{live.length}</div><div className="muted small">collecting RSVPs</div></div>
        <div className="stat"><div className="n" style={{ color: "var(--brass)" }}>{needs.length + (data?.rejected.length ? 1 : 0)}</div><div className="muted small">need your call</div></div>
        <div className="stat"><div className="n">{closed.length}</div><div className="muted small">headcounts delivered</div></div>
        <div className="stat"><div className="n" style={{ color: "var(--coral)" }}>{closed.filter((r) => (r.finalSeats ?? 0) > r.capacity).length}</div><div className="muted small">over capacity</div></div>
      </div>
      <div className="chips section">{[["all", `All ${runs.length}`], ["live", `Live ${live.length}`], ["needs", `Needs you ${needs.length}`], ["closed", `Closed ${closed.length}`]].map(([k, l]) => <button key={k} className={`chip ${f === k ? "on" : ""}`} onClick={() => setF(k)}>{l}</button>)}</div>
      <div className="card section">
        {show.length === 0 ? <div className="empty">{loading ? "Loading…" : <>No events yet. <Link href="/events/new" style={{ color: "var(--brass)" }}>Upload a guest list</Link> to start one.</>}</div> : (
          <div className="tablewrap"><table><thead><tr><th>Event</th><th>Status</th><th>Replies</th><th>Headcount</th><th>Updated</th></tr></thead>
            <tbody>{show.map(row)}{f === "all" && other.length > 0 && null}</tbody></table></div>)}
      </div>
      {(data?.rejected.length || 0) > 0 && (
        <div className="card section"><h2>Blocked uploads</h2>
          {data!.rejected.map((x) => <div key={x.id} className="row between" style={{ padding: "8px 0", borderBottom: "1px solid var(--line)" }}><div><span className="pill p-coral">File blocked · {x.errors.length} fix{x.errors.length > 1 ? "es" : ""}</span> <b>{x.eventName || x.eventId || x.fileName}</b><div className="muted small">{x.errors[0]?.message} · 0 guests emailed</div></div><span className="muted small">{ist(x.createdAt, true)}</span></div>)}
        </div>)}
    </>
  );
}
