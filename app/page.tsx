"use client";

import { useRef, useState } from "react";
import type { EmailKind, GuestReply, RunResult } from "../lib/types";

const KINDS: EmailKind[] = ["INVITE", "REMINDER", "CLARIFICATION", "WAITLIST", "ESCALATION", "FINAL_HEADCOUNT", "INPUT_ERROR"];

export default function Home() {
  const [file, setFile] = useState<Blob | null>(null);
  const [fileName, setFileName] = useState("");
  const [extra, setExtra] = useState<GuestReply[]>([]);
  const [result, setResult] = useState<RunResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [netError, setNetError] = useState("");
  const [over, setOver] = useState(false);
  const [kindFilter, setKindFilter] = useState<EmailKind | "ALL">("ALL");
  const [rGuest, setRGuest] = useState("");
  const [rMinute, setRMinute] = useState("5");
  const [rText, setRText] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  async function run(f: Blob, replies: GuestReply[]) {
    setBusy(true);
    setNetError("");
    try {
      const fd = new FormData();
      fd.append("file", f, "event.xlsx");
      if (replies.length) fd.append("replies", JSON.stringify(replies));
      const res = await fetch("/api/run", { method: "POST", body: fd });
      const json = (await res.json()) as RunResult;
      setResult(json);
      if (json.ok && !rGuest && json.guests[0]) setRGuest(json.guests[0].guest_id);
    } catch (e) {
      setNetError(`Could not reach the server: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  function pick(f: File | null | undefined) {
    if (!f) return;
    setFile(f);
    setFileName(f.name);
    setExtra([]);
    setRGuest("");
    run(f, []);
  }

  async function loadSample(withReplies: boolean, broken = false) {
    const res = await fetch(`/api/template?replies=${withReplies ? 1 : 0}${broken ? "&broken=1" : ""}`);
    const blob = await res.blob();
    setFile(blob);
    setFileName(broken ? "Sample (broken: guest without email)" : withReplies ? "Sample (with replies)" : "Sample (no replies)");
    setExtra([]);
    setRGuest("");
    run(blob, []);
  }

  function addReply() {
    if (!file || !rGuest || !rText.trim()) return;
    const next = [...extra, { guest_id: rGuest, minute: Number(rMinute) || 0, text: rText.trim() }];
    setExtra(next);
    setRText("");
    run(file, next);
  }

  function removeReply(i: number) {
    if (!file) return;
    const next = extra.filter((_, j) => j !== i);
    setExtra(next);
    run(file, next);
  }

  const ok = result && result.ok ? result : null;
  const bad = result && !result.ok ? result : null;

  return (
    <main className="wrap">
      <header className="top">
        <div>
          <h1>Basil <span>&amp;</span> Brass · Headcount</h1>
          <p className="sub">Upload one event&apos;s guest list. Every guest is emailed, chased and counted. The host gets one Final headcount email.</p>
        </div>
        <div className="row small">
          <a className="btn" href="/api/template?replies=0">Download template</a>
          <a className="btn" href="/api/run" target="_blank" rel="noreferrer">API docs</a>
        </div>
      </header>

      <section className="panel">
        <div
          className={`drop ${over ? "over" : ""}`}
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files?.[0]); }}
        >
          <strong>{fileName ? `Loaded: ${fileName}` : "Drop the event workbook here, or click to choose"}</strong>
          <span className="muted small">.xlsx with a <code>Guests</code> sheet (guest_id, name, email, vip) and an <code>Event</code> sheet. Optional <code>Replies</code> sheet (guest_id, minute, reply) to simulate guest answers.</span>
          <input ref={inputRef} type="file" accept=".xlsx,.xls,.csv" hidden onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
        </div>
        <div className="row" style={{ marginTop: 12 }}>
          <span className="muted small">No file handy?</span>
          <button onClick={() => loadSample(true)} disabled={busy}>Run sample with replies</button>
          <button onClick={() => loadSample(false)} disabled={busy}>Run sample, nobody replies</button>
          <button onClick={() => loadSample(false, true)} disabled={busy}>Try a broken file</button>
          {busy && <span className="muted small">Processing…</span>}
        </div>
      </section>

      {netError && <div className="err"><h2>Something went wrong</h2>{netError}</div>}

      {bad && (
        <div className="err" role="alert">
          <h2>The file can&apos;t be processed. Nothing was sent to guests.</h2>
          <ul>{bad.errors.map((e, i) => <li key={i}>{e}</li>)}</ul>
          {bad.emails[0] ? (
            <>
              <div className="mailhead">Email sent to host <b>{bad.emails[0].to}</b> · Subject: <b>{bad.emails[0].subject}</b></div>
              <pre className="mail">{bad.emails[0].body}</pre>
            </>
          ) : (
            <p className="small">No valid host email in the file, so these errors are shown here only.</p>
          )}
        </div>
      )}

      {ok && (
        <>
          {ok.warnings.length > 0 && (
            <div className="warn"><b>Notes:</b><ul style={{ margin: "4px 0 0" }}>{ok.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul></div>
          )}

          <div className="stats" style={{ marginBottom: 16 }}>
            <div className="stat"><div className="n">{ok.total_headcount}<span className="muted" style={{ fontSize: 15 }}> / {ok.venue_capacity}</span></div><div className="l">Headcount / capacity</div></div>
            <div className="stat"><div className="n">{ok.guests.filter((g) => g.status === "ATTENDING").length}</div><div className="l">Guests attending</div></div>
            <div className="stat"><div className="n">{ok.guests.filter((g) => g.status === "WAITLISTED").length}</div><div className="l">Waitlisted</div></div>
            <div className="stat"><div className="n">{ok.guests.filter((g) => g.status === "DECLINED").length}</div><div className="l">Declined</div></div>
            <div className="stat"><div className="n">{ok.guests.filter((g) => g.status === "NO_REPLY").length}</div><div className="l">No reply</div></div>
            <div className="stat"><div className="n">{ok.emails.length}</div><div className="l">Emails sent</div></div>
          </div>

          <div className="grid2">
            <section className="panel">
              <h2>Host email: Final headcount</h2>
              <div className="mailhead">To <b>{ok.final_headcount_email.to}</b> · at minute {ok.final_headcount_email.minute} · Subject: <b>{ok.final_headcount_email.subject}</b></div>
              <pre className="mail">{ok.final_report}</pre>
            </section>
            <div>
              {ok.emails.filter((e) => e.kind === "ESCALATION").map((e, i) => (
                <section className="panel esc" key={i}>
                  <h2>VIP escalation</h2>
                  <div className="mailhead">To <b>{e.to}</b> · Subject: <b>{e.subject}</b></div>
                  <pre className="mail">{e.body}</pre>
                </section>
              ))}
              {ok.escalations.length === 0 && (
                <section className="panel"><h2>VIP escalations</h2><p className="muted small" style={{ margin: 0 }}>None. Every VIP replied before the window closed.</p></section>
              )}
              <section className="panel">
                <h2>Simulate a guest reply</h2>
                <p className="muted small" style={{ marginTop: 0 }}>Type what a guest wrote back and when (minutes after the invite). The whole timeline is replayed.</p>
                <div className="replyform">
                  <select value={rGuest} onChange={(e) => setRGuest(e.target.value)} aria-label="Guest">
                    {ok.guests.map((g) => <option key={g.guest_id} value={g.guest_id}>{g.guest_id} {g.name}</option>)}
                  </select>
                  <input type="number" min={0} value={rMinute} onChange={(e) => setRMinute(e.target.value)} aria-label="Minute" title="Minutes after the first email" />
                  <textarea rows={1} placeholder="Guest's reply, e.g. Yes, +1, vegan" value={rText} onChange={(e) => setRText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); addReply(); } }} />
                  <button className="primary" onClick={addReply} disabled={busy || !rText.trim()}>Add</button>
                </div>
                {extra.length > 0 && (
                  <ul className="small" style={{ paddingLeft: 18, marginBottom: 0 }}>
                    {extra.map((r, i) => (
                      <li key={i}>{r.guest_id} @ {r.minute}m: “{r.text}” <button style={{ padding: "0 6px", fontSize: 12 }} onClick={() => removeReply(i)}>remove</button></li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </div>

          <section className="panel">
            <h2>Guests · {ok.event.event_id} {ok.event.event_name}</h2>
            <div className="tablewrap">
              <table>
                <thead><tr><th>ID</th><th>Guest</th><th>Status</th><th>Seats</th><th>Dietary</th><th>Replies (minute: text → read as)</th><th>Note</th></tr></thead>
                <tbody>
                  {ok.guests.map((g) => (
                    <tr key={g.guest_id}>
                      <td><code>{g.guest_id}</code></td>
                      <td>{g.name}{g.vip && <span className="vip">VIP</span>}<div className="muted small">{g.email}</div></td>
                      <td><span className={`pill ${g.status}`}>{g.status}</span></td>
                      <td>{g.seats}</td>
                      <td className="small">{Object.entries(g.dietary).map(([k, v]) => `${k}×${v}`).join(", ") || <span className="muted">–</span>}</td>
                      <td className="small">{g.replies.length ? g.replies.map((r, i) => <div key={i}>{r.minute}m: “{r.text}” <span className="muted">→ {r.interpreted}</span></div>) : <span className="muted">–</span>}</td>
                      <td className="small muted">{g.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="panel">
            <h2>Outbox: every email the system sent</h2>
            <div className="filters">
              {(["ALL", ...KINDS] as const).filter((k) => k === "ALL" || ok.emails.some((e) => e.kind === k)).map((k) => (
                <button key={k} className={kindFilter === k ? "on" : ""} onClick={() => setKindFilter(k)}>
                  {k} ({k === "ALL" ? ok.emails.length : ok.emails.filter((e) => e.kind === k).length})
                </button>
              ))}
            </div>
            {ok.emails.filter((e) => kindFilter === "ALL" || e.kind === kindFilter).map((e, i) => (
              <details className="mailitem" key={i}>
                <summary>
                  <span className="t">{e.minute}m</span>
                  <span className={`pill k-${e.kind}`}>{e.kind}</span>
                  <span className="small">{e.to}</span>
                  <b className="small">{e.subject}</b>
                </summary>
                <pre className="mail">{e.body}</pre>
              </details>
            ))}
          </section>
        </>
      )}

      <p className="muted small">The caterer is never contacted. Every subject starts with the event ID. Emails are simulated and shown here, not delivered.</p>
    </main>
  );
}
