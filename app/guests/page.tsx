"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ErrorBox, ist, StatePill, usePoll } from "../ui";

type G = { email: string; name: string; vip: boolean; events: number; attended: number; latest: string; dietary: { category: string; count: number }[] | null; opted_out: boolean; last_reply: string | null };
type Detail = {
  email: string; name: string; vip: boolean; invited: number; attended: number; avgReplyMinutes: number | null; usualPlusOnes: number;
  dietary: { category: string; count: number }[]; optedOut: boolean;
  history: { runId: string; eventId: string; eventName: string; startedAt: string; runStatus: string; state: string; finalStatus: string | null; seats: number }[];
  thread: { direction: string; kind: string; text: string; at: string; status: string }[];
};

const initials = (n: string, e: string) => (n || e).split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((x) => x[0]!.toUpperCase()).join("");

function Panel({ email, seed }: { email: string; seed?: G }) {
  const { data: fetched, error } = usePoll<Detail>(`/api/guests?email=${encodeURIComponent(email)}`, 5_000);
  // Draw at once from the list row; history and the thread fill in when the detail arrives.
  const d: Detail | null = fetched && fetched.email === email ? fetched : seed ? {
    email: seed.email, name: seed.name, vip: seed.vip, invited: seed.events, attended: seed.attended, avgReplyMinutes: null,
    usualPlusOnes: 0, dietary: seed.dietary || [], optedOut: seed.opted_out, history: [], thread: [],
  } : null;
  const partial = !(fetched && fetched.email === email);
  if (error && !d) return <div className="card"><ErrorBox msg={error} /></div>;
  if (!d) return <div className="card muted small">Select a guest.</div>;
  const lastIn = [...d.thread].reverse().find((m) => m.direction === "in");
  const lastOut = lastIn ? d.thread.find((m) => m.direction === "out" && ["ack", "clarify", "note"].includes(m.kind) && +new Date(m.at) >= +new Date(lastIn.at)) : null;
  return (
    <div className="card" style={{ position: "sticky", top: 12 }}>
      <div className="row">
        <div className="dot" style={{ width: 48, height: 48, background: "var(--brass)", color: "#1a1408", fontSize: 16 }}>{initials(d.name, d.email)}</div>
        <div><div className="serif" style={{ fontSize: 22 }}>{d.name || d.email}</div><div className="muted small">{d.email}</div></div>
      </div>
      <div className="row" style={{ marginTop: 10 }}>
        {d.vip && <span className="pill p-brass">♛ VIP</span>}
        {d.dietary.map((x) => <span key={x.category} className="pill p-green">{x.category}</span>)}
        {d.usualPlusOnes > 0 && <span className="pill p-blue">Usually +{d.usualPlusOnes}</span>}
        {d.optedOut && <span className="pill p-grey">Opted out</span>}
      </div>
      <div className="grid g3" style={{ gap: 8, marginTop: 14 }}>
        <div className="stat" style={{ padding: 10 }}><div className="n" style={{ fontSize: 26 }}>{d.invited}</div><div className="muted small">invited</div></div>
        <div className="stat" style={{ padding: 10 }}><div className="n" style={{ fontSize: 26 }}>{d.attended}</div><div className="muted small">attended</div></div>
        <div className="stat" style={{ padding: 10 }}><div className="n" style={{ fontSize: 26 }}>{d.avgReplyMinutes === null ? "—" : `${d.avgReplyMinutes}m`}</div><div className="muted small">avg reply</div></div>
      </div>
      <div className="eyebrow section">History</div>
      {partial && <div className="muted small">Fetching history…</div>}
      {d.history.map((h) => (
        <Link key={h.runId} href={`/events/${h.runId}`} className="row between" style={{ padding: "8px 0", borderBottom: "1px solid var(--line)", textDecoration: "none" }}>
          <div><div>{h.eventName || h.eventId}</div><div className="muted small">{h.eventId} · {ist(h.startedAt, true)}</div></div>
          {h.finalStatus ? <span className="small">{h.finalStatus === "ATTENDING" ? `${h.seats} seat${h.seats > 1 ? "s" : ""}` : <StatePill s={h.finalStatus} />}</span> : <StatePill s={h.state} />}
        </Link>
      ))}
      <div className="eyebrow section">Latest thread</div>
      {lastIn ? (<>
        <div className="meta">{d.name?.split(" ")[0] || d.email} · {ist(lastIn.at)}</div>
        <div className="bubble them">“{lastIn.text.slice(0, 200)}”</div>
        {lastOut && (<><div className="meta r">The desk · {ist(lastOut.at)}</div><div className="bubble us">{lastOut.text.split("\n\nWarm regards")[0].slice(0, 220)}</div></>)}
      </>) : <p className="muted small">No reply yet.</p>}
    </div>
  );
}

export default function Guests() {
  const { data, error, loading } = usePoll<{ guests: G[] }>("/api/guests", 5_000);
  const [q, setQ] = useState("");
  const [f, setF] = useState("all");
  const [sel, setSel] = useState<string | null>(null);
  const all = data?.guests || [];
  const list = all.filter((g) => (!q || `${g.name} ${g.email}`.toLowerCase().includes(q.toLowerCase()))
    && (f === "all" || (f === "vip" && g.vip) || (f === "diet" && (g.dietary || []).length) || (f === "out" && g.opted_out) || (f === "repeat" && g.events > 1)));
  useEffect(() => { if (!sel && all[0]) setSel(all[0].email); }, [all, sel]);
  const latestState = (g: G) => {
    const [st, ev] = (g.latest || "").split(" · ");
    return { st, ev };
  };
  return (
    <>
      <div className="row between"><div><h1>Guests</h1><div className="muted">Everyone you&apos;ve invited, how they reply and what they eat</div></div>
        <input className="search" placeholder="Name, email" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search guests" /></div>
      {error && <ErrorBox msg={error} />}
      <div className="chips section">{[["all", `All ${all.length}`], ["vip", `VIPs ${all.filter((g) => g.vip).length}`], ["repeat", `Repeat guests ${all.filter((g) => g.events > 1).length}`], ["diet", `Dietary needs ${all.filter((g) => (g.dietary || []).length).length}`], ["out", `Opted out ${all.filter((g) => g.opted_out).length}`]].map(([k, l]) => <button key={k} className={`chip ${f === k ? "on" : ""}`} onClick={() => setF(k)}>{l}</button>)}</div>
      <div className="grid g-main section" style={{ alignItems: "start" }}>
        <div className="card">
          {list.length === 0 ? <div className="empty">{loading ? "Loading…" : "No guests yet. They appear here once you upload an event."}</div> : (
            <div className="tablewrap"><table><thead><tr><th>Guest</th><th>Events</th><th>Latest</th><th>Dietary</th></tr></thead>
              <tbody>{list.map((g) => { const l = latestState(g); return (
                <tr key={g.email} className={sel === g.email ? "hl" : ""} onClick={() => setSel(g.email)} style={{ cursor: "pointer" }} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && setSel(g.email)}>
                  <td><div className="row" style={{ gap: 10, flexWrap: "nowrap" }}><div className="dot" style={{ width: 32, height: 32, fontSize: 12, background: g.vip ? "var(--brass)" : "#2c4636", color: g.vip ? "#1a1408" : "var(--ink)" }}>{initials(g.name, g.email)}</div>
                    <div><b>{g.name || "—"}</b>{g.vip && <span className="pill p-brass" style={{ marginLeft: 6 }}>♛ VIP</span>}<div className="muted small">{g.email}</div></div></div></td>
                  <td>{g.events}<div className="muted small">{g.attended} attended</div></td>
                  <td className="small">{g.opted_out ? <span className="pill p-grey">Opted out</span> : <><StatePill s={l.st} /> <span className="muted">{l.ev}</span></>}</td>
                  <td className="small">{(g.dietary || []).map((d) => d.category).join(", ") || "—"}</td></tr>); })}</tbody></table></div>)}
        </div>
        {sel ? <Panel email={sel} seed={all.find((g) => g.email === sel)} /> : <div className="card muted small">Select a guest to see their history.</div>}
      </div>
    </>
  );
}
