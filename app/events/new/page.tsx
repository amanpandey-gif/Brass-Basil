"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Stepper } from "../../ui";

type FileError = { sheet: string; row: number | null; field: string | null; message: string; fix: string; guestId?: string };
type Rejected = { status: "rejected"; errors: FileError[]; warnings: string[]; checks?: { label: string; ok: boolean }[]; hostEmailed: boolean };

const why = (e: FileError) =>
  e.field === "host_email" ? "There's nowhere to send the headcount or VIP escalations."
  : e.field === "email" && /twice/.test(e.message) ? "Replies couldn't be matched to the right person."
  : e.field === "email" ? "Guests can only be reached by email."
  : e.field === "guest_id" ? "Each guest needs a unique ID so replies match the right person."
  : e.sheet === "File" ? "The desk can only read the Basil & Brass Excel template."
  : /Sheet/.test(e.message) ? "The desk needs both the Guests and the Event sheet."
  : /empty/.test(e.message) ? "There's no one to invite."
  : e.field ? "The desk needs this to schedule reminders, seat guests and close on time." : "";

export default function NewEvent() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [rej, setRej] = useState<Rejected | null>(null);
  const [err, setErr] = useState("");

  async function upload(f: File | undefined | null) {
    if (!f || busy) return;
    setBusy(true); setRej(null); setErr(""); setName(f.name);
    try {
      const fd = new FormData();
      fd.append("file", f, f.name);
      const r = await fetch("/api/events", { method: "POST", body: fd });
      const j = await r.json().catch(() => null);
      if (r.status === 201 && j?.runId) { router.push(`/events/${j.runId}?new=1`); return; }
      if (j?.status === "rejected") setRej(j);
      else if (j?.status === "unavailable") setErr(j.error);
      else setErr(j?.error || `The desk couldn't take this file (HTTP ${r.status}). Nothing was sent. Please try again.`);
    } catch {
      setErr("Couldn't reach the desk. Nothing was sent. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const picker = <input ref={input} type="file" accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />;

  return (
    <>
      <Link href="/" className="back">← Home</Link>
      <h1>Create a new event</h1>
      <p className="muted" style={{ marginTop: 0 }}>{name && rej ? name : "Drop in the guest list. The desk invites everyone by name, answers every reply, and hands you the final number."}</p>
      <div className="section"><Stepper current={rej ? 1 : busy ? 2 : 0} bad={rej ? 1 : undefined} /></div>

      {rej ? (
        <>
          <div className="call coral section" style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
            <div style={{ flex: 1, minWidth: 240 }}>
              <div className="serif" style={{ fontSize: 28, color: "var(--ink)" }}>Paused before anything went out</div>
              <div className="muted">0 guests were emailed. Fix {rej.errors.length} thing{rej.errors.length > 1 ? "s" : ""} in your file and upload it again.{rej.hostEmailed ? " This list was emailed to the host too." : " There's no valid host email, so this list is shown here only."}</div>
            </div>
            <button className="btn gold" onClick={() => input.current?.click()} disabled={busy}>⇪ Upload fixed file</button>
          </div>
          <div className="grid g-main section">
            <div className="stack">
              {rej.errors.map((e, i) => (
                <div key={i} className="card row" style={{ alignItems: "flex-start", gap: 16 }}>
                  <div className="dot" style={{ border: "1.5px solid var(--coral)", color: "var(--coral)", background: "transparent" }}>{i + 1}</div>
                  <div style={{ flex: 1, minWidth: 200 }}>
                    <div className="small muted">{e.sheet} sheet{e.row ? ` · row ${e.row}` : ""}{e.guestId ? ` · ${e.guestId}` : ""} {e.field && <span className="mono" style={{ color: "var(--brass)" }}>{e.field}</span>}</div>
                    <div className="serif" style={{ fontSize: 20 }}>{e.message}</div>
                    <div className="muted small">{why(e)}</div>
                  </div>
                  <div style={{ background: "#0f1d16", borderRadius: 12, padding: "10px 14px", minWidth: 200, flex: "0 1 280px" }}>
                    <div className="eyebrow" style={{ color: "var(--green)" }}>Fix</div><div className="small">{e.fix}</div>
                  </div>
                </div>
              ))}
            </div>
            <div className="card">
              <h2>File health</h2>
              <div className="muted small" style={{ marginBottom: 8 }}>{(rej.checks || []).filter((c) => c.ok).length}/{(rej.checks || []).length} checks passed</div>
              {(rej.checks || []).map((c) => (
                <div key={c.label} className="check"><span className={`ic ${c.ok ? "ok" : "no"}`}>{c.ok ? "✓" : "✕"}</span>{c.label}</div>
              ))}
              {rej.warnings.length > 0 && <div className="small muted section">{rej.warnings.map((w, i) => <div key={i}>• {w}</div>)}</div>}
              <a href="/api/template" className="small" style={{ color: "var(--brass)", display: "inline-block", marginTop: 12 }}>Download the template</a>
            </div>
          </div>
        </>
      ) : (
        <div className="grid g-main section">
          <div className="card">
            <div className={`drop ${over ? "over" : ""}`} role="button" tabIndex={0} aria-label="Upload guest list"
              onClick={() => input.current?.click()} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && input.current?.click()}
              onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
              onDrop={(e) => { e.preventDefault(); setOver(false); upload(e.dataTransfer.files?.[0]); }}>
              <div style={{ fontSize: 34 }}>⇪</div>
              <div className="serif" style={{ fontSize: 22 }}>{busy ? `Checking ${name}…` : "Drop the event's Excel file here"}</div>
              <div className="muted small">or click to choose · .xlsx with a <b>Guests</b> and an <b>Event</b> sheet · up to 5 MB, 1,000 guests</div>
            </div>
            {err && <div className="call coral section"><h3>Couldn&apos;t upload</h3><div className="muted small">{err}</div></div>}
            <p className="muted small" style={{ marginBottom: 0 }}>A valid file starts straight away: invitations go out within a minute. A file with problems is paused before anything goes out.</p>
          </div>
          <div className="card">
            <h2>How the desk works</h2>
            <div className="stack small">
              <div>1. Every guest gets an invite by name, asking if they&apos;re coming, bringing anyone, and any dietary needs.</div>
              <div>2. Every reply gets an answer. A &ldquo;maybe&rdquo; gets one clarifying question. Non-repliers get up to 2 reminders.</div>
              <div>3. Declined or &ldquo;stop emailing me&rdquo; guests are never emailed again.</div>
              <div>4. When RSVPs close: VIPs are seated first, then everyone by reply time, never over capacity. The waitlist is told.</div>
              <div>5. You get one <span className="mono" style={{ color: "var(--brass)" }}>[EVENT] Final headcount</span> email, plus an ESCALATION for any silent VIP. The caterer is never contacted. You pass the number on.</div>
            </div>
            <a href="/api/template" className="btn outline-gold" style={{ marginTop: 14 }}>Download the template</a>
          </div>
        </div>
      )}
      {picker}
    </>
  );
}
