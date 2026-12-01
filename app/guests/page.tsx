"use client";

import { useState } from "react";
import { ErrorBox, usePoll } from "../ui";

type G = { email: string; name: string; vip: boolean; events: number; attended: number; latest: string; dietary: { category: string; count: number }[] | null; opted_out: boolean; last_reply: string | null };

export default function Guests() {
  const { data, error, loading } = usePoll<{ guests: G[] }>("/api/guests", 20_000);
  const [q, setQ] = useState("");
  const [f, setF] = useState("all");
  const all = data?.guests || [];
  const list = all.filter((g) => (!q || `${g.name} ${g.email}`.toLowerCase().includes(q.toLowerCase()))
    && (f === "all" || (f === "vip" && g.vip) || (f === "diet" && (g.dietary || []).length) || (f === "out" && g.opted_out) || (f === "repeat" && g.events > 1)));
  return (
    <>
      <div className="row between"><div><h1>Guests</h1><div className="muted">Everyone you&apos;ve invited, how they reply and what they eat</div></div>
        <input className="search" placeholder="Name or email" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search guests" /></div>
      {error && <ErrorBox msg={error} />}
      <div className="chips section">{[["all", `All ${all.length}`], ["vip", `VIPs ${all.filter((g) => g.vip).length}`], ["repeat", `Repeat guests ${all.filter((g) => g.events > 1).length}`], ["diet", `Dietary needs ${all.filter((g) => (g.dietary || []).length).length}`], ["out", `Opted out ${all.filter((g) => g.opted_out).length}`]].map(([k, l]) => <button key={k} className={`chip ${f === k ? "on" : ""}`} onClick={() => setF(k)}>{l}</button>)}</div>
      <div className="card section">
        {list.length === 0 ? <div className="empty">{loading ? "Loading…" : "No guests yet. They appear here once you upload an event."}</div> : (
          <div className="tablewrap"><table><thead><tr><th>Guest</th><th>Events</th><th>Latest</th><th>Dietary</th><th>Last said</th></tr></thead>
            <tbody>{list.map((g) => <tr key={g.email}><td><b>{g.name || "—"}</b>{g.vip && <span className="pill p-brass" style={{ marginLeft: 6 }}>♛ VIP</span>}<div className="muted small">{g.email}</div></td>
              <td>{g.events}<div className="muted small">{g.attended} attended</div></td><td className="small">{g.opted_out ? <span className="pill p-grey">Opted out</span> : g.latest}</td>
              <td className="small">{(g.dietary || []).map((d) => d.category).join(", ") || "—"}</td><td className="small muted">{g.last_reply ? `“${g.last_reply.slice(0, 70)}”` : "—"}</td></tr>)}</tbody></table></div>)}
      </div>
    </>
  );
}
