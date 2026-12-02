"use client";

import Link from "next/link";
import { useState } from "react";
import { ErrorBox, fmtLeft, ist, useNow, usePoll } from "../ui";

type Check = { id: string; label: string; status: "pass" | "fail" | "pending"; detail: string };
type Rep = { runId: string; status: string; overall: "pass" | "fail" | "running"; startedAt: string; closesAt: string; closedAt: string | null; checks: Check[]; expectedReport: string; report: string | null; timeline: { at: string; type: string; guestId: string | null; detail: string }[] };

const ICON = { pass: ["✓", "var(--green)"], fail: ["✕", "var(--coral)"], pending: ["…", "var(--brass)"] } as const;

export default function SelfTest() {
  const [runId, setRunId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const { data } = usePoll<Rep>(`/api/selftest${runId ? `?runId=${runId}` : ""}`, 8000);
  const now = useNow();

  async function start() {
    setBusy(true); setErr("");
    try {
      const r = await fetch("/api/selftest", { method: "POST" });
      const j = await r.json();
      if (!r.ok) setErr(j.error || "Couldn't start the test.");
      else setRunId(j.runId);
    } catch { setErr("Couldn't reach the desk."); }
    finally { setBusy(false); }
  }
  const rep = data && (!runId || data.runId === runId) ? data : null;
  const passed = rep?.checks.filter((c) => c.status === "pass").length ?? 0;

  return (
    <>
      <h1>Live end-to-end test</h1>
      <p className="muted" style={{ maxWidth: 820 }}>
        Runs a real 5-minute event over Gmail. The guests are aliases of the desk&apos;s own Gmail address (like <span className="mono">name+st2@gmail.com</span>), so nobody else is emailed.
        It sends real invitations, two guest replies by real email in the invite threads, and one answer through the RSVP page.
        Then the normal scheduler has to read the replies from the inbox, answer them, send reminders, close on time and email the final headcount.
      </p>
      <div className="row section">
        <button className="btn gold" onClick={start} disabled={busy || rep?.status === "active"}>{busy ? "Starting… (sending real emails)" : rep?.status === "active" ? "Test running" : "Run live test"}</button>
        {rep && <Link className="btn" href={`/events/${rep.runId}`}>Open the test event</Link>}
        {rep && <span className={`pill ${rep.overall === "pass" ? "p-green" : rep.overall === "fail" ? "p-coral" : "p-brass"}`}>{rep.overall === "pass" ? "All checks passed" : rep.overall === "fail" ? "Some checks failed" : `Running · ${passed}/${rep.checks.length} passed`}</span>}
        {rep?.status === "active" && <span className="muted small">closes in {fmtLeft(+new Date(rep.closesAt) - now)} (at {ist(rep.closesAt)} IST)</span>}
      </div>
      {err && <ErrorBox msg={err} />}
      {rep && (
        <div className="grid g-main section">
          <div className="card">
            <h2>Checks</h2>
            {rep.checks.map((c) => (
              <div key={c.id} className="check" style={{ alignItems: "flex-start", padding: "8px 0", borderBottom: "1px solid var(--line)" }}>
                <span className="ic" style={{ color: ICON[c.status][1], borderColor: ICON[c.status][1] }}>{ICON[c.status][0]}</span>
                <div><div>{c.label}</div><div className="muted small" style={{ whiteSpace: "pre-wrap" }}>{c.detail}</div></div>
              </div>
            ))}
          </div>
          <div className="stack">
            <div className="card"><h2>Expected final headcount</h2><pre className="mail">{rep.expectedReport}</pre>
              {rep.report && <p className="small" style={{ color: rep.report === rep.expectedReport ? "var(--green)" : "var(--coral)" }}>{rep.report === rep.expectedReport ? "✓ The email sent matches exactly." : "✕ The email sent differs."}</p>}</div>
            <div className="card feed"><h2>Timeline</h2><ul>{[...rep.timeline].reverse().map((t, i) => <li key={i}><span className="t">{ist(t.at)}</span><span>{t.detail}</span></li>)}</ul></div>
          </div>
        </div>
      )}
    </>
  );
}
