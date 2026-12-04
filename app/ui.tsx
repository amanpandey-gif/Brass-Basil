"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

export const TZ = "Asia/Kolkata";
export const ist = (d: string | Date | null | undefined, withDate = false) =>
  d ? new Date(d).toLocaleString("en-IN", { timeZone: TZ, hour: "numeric", minute: "2-digit", hour12: true, ...(withDate ? { day: "numeric", month: "short" } : {}) }).replace(/\s?(am|pm)/i, (m) => " " + m.trim().toLowerCase()) : "—";

export function Nav() {
  const p = usePathname() || "/";
  if (p.startsWith("/r/")) return null; // the guest RSVP page has its own layout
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

/**
 * Live JSON data: refreshes every `ms` while the tab is visible, at once when you come back to it,
 * and slows to every 30 s in the background. Keeps showing the last data while refreshing (no flicker).
 */
export function usePoll<T>(url: string | null, ms = 3_000) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!url) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let inFlight = false;
    const schedule = () => {
      clearTimeout(timer);
      if (alive) timer = setTimeout(load, typeof document !== "undefined" && document.hidden ? 30_000 : ms);
    };
    const load = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const r = await fetch(url, { cache: "no-store" });
        const j = await r.json();
        if (!alive) return;
        if (!r.ok) setError(j?.error || `Error ${r.status}`);
        else { setData(j); setError(null); }
      } catch {
        if (alive) setError("Can't reach the desk right now. Retrying…");
      } finally {
        inFlight = false;
        if (alive) { setLoading(false); schedule(); }
      }
    };
    const onVisible = () => { if (!document.hidden) load(); };
    load();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      alive = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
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

/** Tiny trend line; values plotted left→right. */
export function Spark({ values, color = "var(--brass)", w = 160, h = 44, label }: { values: number[]; color?: string; w?: number; h?: number; label: string }) {
  if (values.length < 2) return <svg width={w} height={h} role="img" aria-label={`${label}: not enough data yet`}><line x1="4" x2={w - 4} y1={h - 6} y2={h - 6} stroke="var(--line)" strokeWidth="2" strokeDasharray="4 4" /></svg>;
  const max = Math.max(...values), min = Math.min(...values), span = max - min || 1;
  const pts = values.map((v, i) => [4 + (i * (w - 8)) / (values.length - 1), h - 6 - ((v - min) / span) * (h - 12)]);
  const last = pts[pts.length - 1];
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`${label}: ${values.join(", ")}`}>
      <polyline points={pts.map((p) => p.join(",")).join(" ")} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={last[0]} cy={last[1]} r="3" fill={color} />
    </svg>
  );
}

export const DIET_COLORS: Record<string, string> = { Vegetarian: "#6fd39a", Vegan: "#8fb4e8", Jain: "#3f9a6a", "Gluten-free": "#e0b867", "Nut allergy": "#f08a63", "Dairy-free": "#c9a3e6", Halal: "#d7c49e", Other: "#9fb2a5", "None stated": "#2c4636" };

export function Donut({ parts, size = 150, center }: { parts: { label: string; value: number; color: string }[]; size?: number; center: React.ReactNode }) {
  const total = parts.reduce((a, p) => a + p.value, 0);
  const r = size / 2 - 14, c = 2 * Math.PI * r;
  let off = 0;
  return (
    <div style={{ position: "relative", width: size, height: size, flex: "none" }}>
      <svg width={size} height={size} role="img" aria-label={parts.map((p) => `${p.label} ${p.value}`).join(", ")}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#1d3226" strokeWidth="18" />
        {total > 0 && parts.filter((p) => p.value > 0).map((p) => {
          const len = (c * p.value) / total;
          const el = <circle key={p.label} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={p.color} strokeWidth="18" strokeDasharray={`${Math.max(0, len - 2)} ${c}`} strokeDashoffset={-off} transform={`rotate(-90 ${size / 2} ${size / 2})`} />;
          off += len;
          return el;
        })}
      </svg>
      <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", textAlign: "center" }}>{center}</div>
    </div>
  );
}

/** Decorative candle-lit table, tinted per event so lists are easy to scan. */
export function Thumb({ seed, size = 64 }: { seed: string; size?: number }) {
  const hues = ["#1f3a2a", "#2a2440", "#3a2a1f", "#1f2f3a", "#33301c"];
  const bg = hues[[...seed].reduce((a, ch) => a + ch.charCodeAt(0), 0) % hues.length];
  return (
    <svg width={size} height={size * 0.78} viewBox="0 0 64 50" aria-hidden="true" style={{ borderRadius: 10, flex: "none" }}>
      <rect width="64" height="50" fill={bg} />
      <circle cx="12" cy="10" r="1" fill="#e0b867" opacity=".7" /><circle cx="52" cy="8" r="1" fill="#e0b867" opacity=".6" /><circle cx="44" cy="16" r=".8" fill="#e0b867" opacity=".5" />
      <ellipse cx="32" cy="38" rx="25" ry="8" fill="#efe8d6" />
      <rect x="31" y="18" width="2" height="14" fill="#efe8d6" /><ellipse cx="32" cy="16" rx="2.2" ry="3.2" fill="#e0b867" />
      <circle cx="21" cy="38" r="3.2" fill="#fff" stroke="#d8cfb8" strokeWidth=".6" /><circle cx="32" cy="40" r="3.2" fill="#fff" stroke="#d8cfb8" strokeWidth=".6" /><circle cx="43" cy="38" r="3.2" fill="#fff" stroke="#d8cfb8" strokeWidth=".6" />
    </svg>
  );
}

/** Groups closed runs into the last `days` IST days and returns one number per day. */
export function perDay<T>(items: T[], at: (t: T) => string | null | undefined, val: (ts: T[]) => number, days = 8): number[] {
  const key = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: TZ });
  const out: number[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const k = key(new Date(Date.now() - i * 86400_000));
    out.push(val(items.filter((t) => { const a = at(t); return a && key(new Date(a)) === k; })));
  }
  return out;
}
