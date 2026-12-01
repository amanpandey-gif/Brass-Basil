"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

export const TZ = "Asia/Kolkata";
export const ist = (d: string | Date | null | undefined, withDate = false) =>
  d ? new Date(d).toLocaleString("en-IN", { timeZone: TZ, hour: "numeric", minute: "2-digit", hour12: true, ...(withDate ? { day: "numeric", month: "short" } : {}) }).replace(/\s?(am|pm)/i, (m) => " " + m.trim().toLowerCase()) : "—";

export function Nav() {
  const p = usePathname() || "/";
  const on = (h: string) => ((h === "/" ? p === "/" : p.startsWith(h) && !p.startsWith("/events/new")) ? "on" : "");
  return (
    <nav className="nav">
      <Link href="/" className="brand">BASIL &amp; BRASS</Link>
      <div className="tabs">
        <Link href="/" className={on("/")}>Home</Link>
        <Link href="/events" className={on("/events")}>Events</Link>
        <Link href="/guests" className={on("/guests")}>Guests</Link>
        <Link href="/reports" className={on("/reports")}>Reports</Link>
      </div>
      <Link href="/events/new" className="newbtn">＋ New event</Link>
    </nav>
  );
}

/** Polls a JSON endpoint (default every 10 s). */
export function usePoll<T>(url: string | null, ms = 10_000) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    if (!url) return;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const r = await fetch(url, { cache: "no-store" });
        const j = await r.json();
        if (!alive.current) return;
        if (!r.ok) setError(j?.error || `Error ${r.status}`);
        else { setData(j); setError(null); }
      } catch {
        if (alive.current) setError("Can't reach the desk right now. Retrying…");
      } finally {
        if (alive.current) { setLoading(false); timer = setTimeout(load, ms); }
      }
    };
    load();
    return () => { alive.current = false; clearTimeout(timer); };
  }, [url, ms]);
  return { data, error, loading };
}

export function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

export function fmtLeft(msLeft: number) {
  if (msLeft <= 0) return "0:00";
  const s = Math.floor(msLeft / 1000);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
}

export function Ring({ value, max, label, size = 160, color = "var(--brass)", children }: { value: number; max: number; label?: string; size?: number; color?: string; children?: React.ReactNode }) {
  const r = size / 2 - 12, c = 2 * Math.PI * r;
  const frac = max > 0 ? Math.min(1, value / max) : 0;
  return (
    <div style={{ position: "relative", width: size, height: size, flex: "none" }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${value} of ${max}`}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#1d3226" strokeWidth="14" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth="14" strokeLinecap="round"
          strokeDasharray={`${c * frac} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </svg>
      <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", textAlign: "center" }}>
        {children ?? (<div><div className="big">{value}</div><div className="muted small">{label ?? `of ${max} seats`}</div></div>)}
      </div>
    </div>
  );
}

const STEPS = ["Upload", "Check", "Invite", "Collect & reply", "Seat", "Report"];
/** current = index of the step in progress; done = all before it. bad = index that failed. */
export function Stepper({ current, bad }: { current: number; bad?: number }) {
  return (
    <div className="card stepper" aria-label="Progress">
      {STEPS.map((s, i) => (
        <div key={s} style={{ display: "contents" }}>
          {i > 0 && <div className={`bar ${i <= current && bad === undefined ? "done" : i < (bad ?? 99) && i <= current ? "done" : ""}`} />}
          <div className={`step ${bad === i ? "bad" : i < current ? "done" : i === current ? "now" : ""}`}>
            <div className="dot">{bad === i ? "✕" : i < current ? "✓" : i + 1}</div>
            <span>{s}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

export const STATE_PILL: Record<string, [string, string]> = {
  attending: ["Attending", "p-green"], awaiting: ["Awaiting", "p-coral"], clarifying: ["Clarifying", "p-blue"],
  declined: ["Declined", "p-grey"], unclear: ["Unclear", "p-grey"], optedout: ["Opted out", "p-grey"],
  ATTENDING: ["Attending", "p-green"], DECLINED: ["Declined", "p-grey"], WAITLISTED: ["Waitlisted", "p-brass"], NO_REPLY: ["No reply", "p-coral"],
};
export function StatePill({ s }: { s: string }) {
  const [label, cls] = STATE_PILL[s] || [s, "p-grey"];
  return <span className={`pill ${cls}`}>{label}</span>;
}

export function ErrorBox({ msg }: { msg: string }) {
  return <div className="call coral section" role="alert"><h3>Heads up</h3><div className="muted">{msg}</div></div>;
}
