"use client";

import { useParams, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

type View = { guestName: string; eventId: string; eventName: string; closesAt: string; open: boolean; superseded: boolean; state: string; plusOnes: number; dietary: { category: string; count: number }[]; categories: string[]; maxPlusOnes: number };

const C = { page: "#f6f1e7", card: "#ffffff", line: "#e9e2d3", green: "#2f5d3a", greenSoft: "#eef3ec", brass: "#8a6417", ink: "#1f2a22", muted: "#5d665f", red: "#a3412a" };
const SERIF = "Georgia,'Times New Roman',serif";
const ist = (d: string) => new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true, day: "numeric", month: "short" });

export default function Rsvp() {
  const { token } = useParams<{ token: string }>();
  const q = useSearchParams();
  const [v, setV] = useState<View | null>(null);
  const [err, setErr] = useState("");
  const [attending, setAttending] = useState<"yes" | "no" | null>(q?.get("a") === "yes" ? "yes" : q?.get("a") === "no" ? "no" : null);
  const [plus, setPlus] = useState(0);
  const [diet, setDiet] = useState<Record<string, number>>(() => { const d = q?.get("d"); return d ? { [d]: 1 } : {}; });
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/rsvp/${token}`, { cache: "no-store" }).then(async (r) => {
      const j = await r.json();
      if (!r.ok) { setErr(j.error || "This link isn't valid."); return; }
      setV(j);
      if (j.state === "attending" && !q?.get("a")) { setAttending("yes"); setPlus(j.plusOnes); setDiet(Object.fromEntries(j.dietary.map((d: { category: string; count: number }) => [d.category, d.count]))); }
    }).catch(() => setErr("Couldn't load your invitation. Please check your connection and try again."));
  }, [token, q]);

  const party = plus + 1;
  useEffect(() => { setDiet((d) => Object.fromEntries(Object.entries(d).map(([k, n]) => [k, Math.min(n, party)]))); }, [party]);

  async function send() {
    if (!attending) { setErr("Please choose whether you're coming."); return; }
    setBusy(true); setErr("");
    try {
      const r = await fetch(`/api/rsvp/${token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ attending, plusOnes: attending === "yes" ? plus : 0, dietary: attending === "yes" ? diet : {}, note }) });
      const j = await r.json();
      if (!r.ok) setErr(j.error || "Couldn't send your reply. Please try again.");
      else setDone(j.summary);
    } catch { setErr("Couldn't send your reply. Please check your connection and try again."); }
    finally { setBusy(false); }
  }

  const btn = (on: boolean, primary: boolean): React.CSSProperties => ({ flex: 1, padding: "15px 10px", borderRadius: 10, fontWeight: 600, fontSize: 17, cursor: "pointer", border: `2px solid ${on ? C.green : C.line}`, background: on ? (primary ? C.green : C.greenSoft) : "#fff", color: on && primary ? "#fff" : on ? C.green : C.muted });
  const chip = (on: boolean): React.CSSProperties => ({ display: "inline-flex", alignItems: "center", gap: 8, margin: "0 6px 8px 0", padding: "7px 14px", borderRadius: 999, fontSize: 15, cursor: "pointer", border: `1.5px solid ${on ? C.green : "#cfdccb"}`, background: on ? C.green : "#fff", color: on ? "#fff" : C.ink });
  const step: React.CSSProperties = { width: 40, height: 40, borderRadius: 10, border: `1px solid ${C.line}`, background: "#fff", fontSize: 22, cursor: "pointer", color: C.ink };

  return (
    <div style={{ position: "fixed", inset: 0, overflowY: "auto", background: C.page, color: C.ink, fontFamily: "-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif", zIndex: 50, colorScheme: "light" }}>
      <div style={{ maxWidth: 560, margin: "0 auto", padding: "24px 16px 48px" }}>
        <div style={{ background: C.card, border: `1px solid ${C.line}`, borderLeft: `5px solid ${C.green}`, borderRadius: 14, padding: "28px 24px" }}>
          <div style={{ fontWeight: 700, fontSize: 13, letterSpacing: ".14em", textTransform: "uppercase", color: C.brass }}>Basil &amp; Brass Events · RSVP</div>
          <div style={{ fontFamily: SERIF, fontSize: 32, lineHeight: 1.15, color: C.green, margin: "8px 0 16px" }}>{v?.eventName || "Your invitation"}</div>
          {!v && !err && <p>Loading…</p>}
          {err && !v && <p role="alert" style={{ color: C.red }}>{err}</p>}
          {v && done && (
            <div role="status">
              <p style={{ fontSize: 18 }}><b>Thank you{v.guestName ? `, ${v.guestName.split(" ")[0]}` : ""}!</b> Your reply has been sent.</p>
              <p style={{ background: C.greenSoft, borderRadius: 10, padding: 14 }}>{done}</p>
              <p style={{ color: C.muted }}>{attending === "yes" ? `We'll email you to confirm your seat${party > 1 ? "s" : ""} when replies close at ${ist(v.closesAt)} (IST).` : "We're sorry you can't make it. We won't email you about this event again."} Plans changed? Open this page again or reply to the email before replies close.</p>
            </div>
          )}
          {v && !done && (!v.open ? (
            <p role="alert" style={{ color: C.red }}>{v.superseded ? "This invitation was replaced by a newer one. Please use the link in your latest email." : `Replies for this event closed at ${ist(v.closesAt)} (IST), so we can't take your answer now.`}</p>
          ) : (
            <>
              <p style={{ fontSize: 16 }}>Dear {v.guestName ? v.guestName.split(" ")[0] : "guest"}, choose your answers below and press <b>Send reply</b>. Replies close {ist(v.closesAt)} (IST) · Ref {v.eventId}</p>
              <p style={{ fontWeight: 700, fontSize: 19, margin: "18px 0 10px" }}>Will you be joining us?</p>
              <div style={{ display: "flex", gap: 10 }} role="radiogroup" aria-label="Will you be joining us?">
                <button role="radio" aria-checked={attending === "yes"} style={btn(attending === "yes", true)} onClick={() => setAttending("yes")}>Yes, I&apos;ll be there</button>
                <button role="radio" aria-checked={attending === "no"} style={btn(attending === "no", false)} onClick={() => setAttending("no")}>Sorry, I can&apos;t make it</button>
              </div>
              {attending === "yes" && (
                <div style={{ background: C.greenSoft, border: "1px solid #d8e3d4", borderRadius: 12, padding: 18, marginTop: 18 }}>
                  <div style={{ fontWeight: 600, fontSize: 12, letterSpacing: ".14em", textTransform: "uppercase", color: C.green, marginBottom: 10 }}>Also tell us</div>
                  <p style={{ margin: "0 0 10px" }}><b>Is anyone coming with you?</b> We already have you down, so this is just the extra guests.</p>
                  <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 18 }}>
                    <button aria-label="One fewer guest" style={step} onClick={() => setPlus((n) => Math.max(0, n - 1))}>−</button>
                    <div style={{ minWidth: 120, textAlign: "center", fontSize: 18, fontWeight: 600 }} aria-live="polite">{plus === 0 ? "Just me" : `+${plus} guest${plus > 1 ? "s" : ""}`}</div>
                    <button aria-label="One more guest" style={step} onClick={() => setPlus((n) => Math.min(v.maxPlusOnes, n + 1))}>+</button>
                  </div>
                  <p style={{ margin: "0 0 10px" }}><b>Any dietary requirements</b> for anyone in your party? Tap all that apply{party > 1 ? " and set how many people" : ""}.</p>
                  <div>
                    {v.categories.map((c) => {
                      const on = c in diet;
                      return (
                        <span key={c} style={chip(on)}>
                          <button aria-pressed={on} onClick={() => setDiet((d) => { const n = { ...d }; if (on) delete n[c]; else n[c] = 1; return n; })} style={{ all: "unset", cursor: "pointer" }}>{on ? "✓ " : ""}{c}</button>
                          {on && party > 1 && (
                            <select aria-label={`${c}: how many people`} value={diet[c]} onChange={(e) => setDiet((d) => ({ ...d, [c]: Number(e.target.value) }))} style={{ border: 0, borderRadius: 6, padding: "1px 4px", fontSize: 14, background: "#fff", color: C.ink }}>
                              {Array.from({ length: party }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
                            </select>
                          )}
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}
              <p style={{ margin: "18px 0 6px", fontWeight: 600 }}>Anything else? <span style={{ fontWeight: 400, color: C.muted }}>(optional)</span></p>
              <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} style={{ width: "100%", boxSizing: "border-box", border: `1px solid ${C.line}`, borderRadius: 10, padding: 10, font: "inherit", background: "#fff", color: C.ink }} placeholder="e.g. arriving a little late" />
              {err && <p role="alert" style={{ color: C.red }}>{err}</p>}
              <button onClick={send} disabled={busy || !attending} style={{ width: "100%", marginTop: 16, padding: "16px", borderRadius: 10, border: 0, background: attending ? C.green : "#b9c4b9", color: "#fff", fontWeight: 700, fontSize: 18, cursor: attending ? "pointer" : "default" }}>{busy ? "Sending…" : "Send reply"}</button>
              <p style={{ color: C.muted, fontSize: 13, marginTop: 12 }}>Opening this page doesn&apos;t change anything; only Send reply does. You can also just reply to the email in your own words.</p>
            </>
          ))}
          <div style={{ marginTop: 22, fontFamily: SERIF, fontSize: 20, color: C.green }}>With warm regards,<br /><b>Basil &amp; Brass Events</b></div>
        </div>
      </div>
    </div>
  );
}
