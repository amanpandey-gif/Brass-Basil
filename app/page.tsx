"use client";

import Link from "next/link";
import { ErrorBox, fmtLeft, ist, perDay, Ring, Spark, Thumb, useNow, usePoll } from "./ui";

type RunSummary = { runId: string; eventId: string; eventName: string; status: string; startedAt: string; closesAt: string; closedAt: string | null; capacity: number; guests: number; attendingSeats: number; finalSeats: number | null; replied: number; vipSilent: number };
type Overview = {
  runs: RunSummary[];
  rejected: { id: string; eventId: string | null; eventName: string | null; fileName: string | null; errors: { message: string }[]; createdAt: string }[];
  recent: { at: string; runId: string; eventId: string; guestId: string; name: string; text: string; reply: string | null; kind: string | null }[];
  totals: { invited: number; replied: number; delivered: number };
};

function greeting() {
  const h = Number(new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", hour12: false }));
  return h < 12 ? "Good morning." : h < 17 ? "Good afternoon." : "Good evening.";
}

export default function Home() {
  const { data, error, loading } = usePoll<Overview>("/api/events", 4_000);
  const { data: health } = usePoll<{ db: string; email: string }>("/api/health", 60_000);
  const setupGaps = health ? [health.email !== "gmail" && "emails are simulated, not delivered (Gmail not connected)", health.db !== "ok" && "data is kept in temporary memory (database not connected)"].filter(Boolean) : [];
  const now = useNow();
  const live = (data?.runs || []).filter((r) => r.status === "active").sort((a, b) => +new Date(a.closesAt) - +new Date(b.closesAt));
  const chasing = live.reduce((a, r) => a + (r.guests - r.replied), 0);
  const next = live[0];
  const recentBlocked = (data?.rejected || []).filter((x) => now - +new Date(x.createdAt) < 24 * 3600_000).slice(0, 3);
  const closed = (data?.runs || []).filter((r) => r.status === "closed");
  const replyRate = data?.totals?.invited ? Math.round((100 * data.totals.replied) / data.totals.invited) : 0;
  const month = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7);
  const overThisMonth = closed.filter((r) => r.closedAt && new Date(r.closedAt).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).startsWith(month) && (r.finalSeats ?? 0) > r.capacity).length;
  const calls = [
    ...live.filter((r) => r.vipSilent > 0).map((r) => ({ key: r.runId, kind: "vip" as const, r })),
    ...recentBlocked.map((x) => ({ key: x.id, kind: "blocked" as const, x })),
  ];

  return (
    <>
      <h1>{greeting()}<br />
        {live.length ? <span className="soft">The desk is chasing <span className="gold">{chasing} guest{chasing === 1 ? "" : "s"}</span> so you don&apos;t have to.</span>
          : <span className="soft">Drop in a guest list and the desk does the chasing.</span>}
      </h1>
      {error && <ErrorBox msg={error} />}
      {setupGaps.length > 0 && <div className="call brass section" role="status"><h3>Setup in progress</h3><div className="muted small">Right now {setupGaps.join(", and ")}.</div></div>}

      <div className="grid g-main section">
        {next ? (
          <Link href={`/events/${next.runId}`} className="card glow" style={{ textDecoration: "none" }}>
            <div className="row between"><span className="pill p-green">● Closing next</span><span className="mono small" style={{ color: "var(--brass)" }}>{next.eventId}</span></div>
            <div className="row" style={{ gap: 28, marginTop: 14, alignItems: "center" }}>
              <Ring value={next.attendingSeats} max={next.capacity} label={next.attendingSeats > next.capacity ? `requested · ${next.capacity} seats` : undefined} />
              <div>
                <div className="serif" style={{ fontSize: 34, lineHeight: 1.1 }}>{next.eventName || next.eventId}</div>
                <div className="eyebrow" style={{ marginTop: 14 }}>Window closes in</div>
                <div className="countdown">{fmtLeft(+new Date(next.closesAt) - now)}</div>
                <div className="muted small">at {ist(next.closesAt)} IST</div>
              </div>
            </div>
            <div className="row" style={{ marginTop: 16 }}>
              <span className="pill p-green">{next.attendingSeats} seats requested</span>
              <span className="pill p-coral">{next.guests - next.replied} awaiting{next.vipSilent ? ` · ${next.vipSilent} VIP` : ""}</span>
              <span className="pill p-blue">{next.replied} of {next.guests} replied</span>
            </div>
          </Link>
        ) : (
          <div className="card glow empty">
            <div className="serif" style={{ fontSize: 26, color: "var(--ink)" }}>{loading ? "Loading…" : "No live events"}</div>
            <p>Upload one event&apos;s Excel file. Invitations go out straight away, and you get one Final headcount email when RSVPs close.</p>
            <Link href="/events/new" className="btn gold">＋ New event</Link>
          </div>
        )}

        <div>
          <div className="eyebrow" style={{ color: "var(--brass)", marginBottom: 10 }}>Needs your call · {calls.length}</div>
          <div className="stack">
            {calls.length === 0 && <div className="card muted small">Nothing needs you right now. Silent VIPs and blocked files show up here.</div>}
            {calls.map((c) => c.kind === "vip" ? (
              <div key={c.key} className="call brass">
                <h3>♛ VIP silent · {c.r.eventName || c.r.eventId}</h3>
                <div className="muted small">{c.r.vipSilent} VIP{c.r.vipSilent > 1 ? "s haven't" : " hasn't"} replied. If still silent at {ist(c.r.closesAt)}, you get an escalation email.</div>
                <Link href={`/events/${c.r.runId}`} className="btn outline-gold" style={{ marginTop: 10 }}>Open event →</Link>
              </div>
            ) : (
              <div key={c.key} className="call coral">
                <h3>⚠ File blocked · {c.x.eventName || c.x.eventId || c.x.fileName}</h3>
                <div className="muted small">{c.x.errors[0]?.message}{c.x.errors.length > 1 ? ` (+${c.x.errors.length - 1} more)` : ""} No guest was emailed.</div>
                <Link href="/events/new" className="btn outline-coral" style={{ marginTop: 10 }}>Fix file →</Link>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="grid g3 section">
        <div className="stat row between"><div><div className="eyebrow">Headcounts delivered</div><div className="n">{closed.length}</div></div>
          <Spark label="Headcounts delivered per day, last 8 days" values={perDay(closed, (r) => r.closedAt, (rs) => rs.length)} /></div>
        <div className="stat row between"><div><div className="eyebrow">Guests replied</div><div className="n">{replyRate}%</div></div>
          <Spark label="Reply rate per day, last 8 days" color="var(--green)" values={perDay(closed, (r) => r.closedAt, (rs) => { const g = rs.reduce((a, r) => a + r.guests, 0); return g ? Math.round((100 * rs.reduce((a, r) => a + r.replied, 0)) / g) : 0; })} /></div>
        <div className="stat row between"><div><div className="eyebrow">Over-orders this month</div><div className="n">{overThisMonth}</div><div className="muted small">events over capacity</div></div>
          <Spark label="Events over capacity per day, last 8 days" color="var(--coral)" values={perDay(closed, (r) => r.closedAt, (rs) => rs.filter((r) => (r.finalSeats ?? 0) > r.capacity).length)} /></div>
      </div>

      <div className="grid g-main section">
        <div>
          <h2>Also live</h2>
          <div className="stack">
            {live.slice(1).length === 0 && <div className="card muted small">No other live events.</div>}
            {live.slice(1).map((r) => (
              <Link key={r.runId} href={`/events/${r.runId}`} className="card" style={{ display: "block", textDecoration: "none" }}>
                <div className="row between">
                  <Thumb seed={r.eventId} />
                  <div style={{ flex: 1 }}><span className="mono small" style={{ color: "var(--brass)" }}>{r.eventId}</span>{r.vipSilent ? <span className="small" style={{ color: "var(--brass)" }}> · {r.vipSilent} VIP silent</span> : null}
                    <div className="serif" style={{ fontSize: 20 }}>{r.eventName}</div></div>
                  <div style={{ textAlign: "right" }}><div className="serif" style={{ fontSize: 22 }}>{fmtLeft(+new Date(r.closesAt) - now)}</div><div className="muted small">{r.attendingSeats}/{r.capacity} seats</div></div>
                </div>
              </Link>
            ))}
          </div>
        </div>
        <div className="card">
          <div className="row between"><h2 style={{ margin: 0 }}>Every reply gets an answer</h2><span className="pill p-green">live</span></div>
          {(data?.recent || []).length === 0 && <p className="muted small">Guest replies and the desk&apos;s answers appear here as they happen.</p>}
          {(data?.recent || []).slice(0, 4).map((x, i) => (
            <div key={i}>
              <div className="meta">{x.name || x.guestId} · {x.guestId} · {ist(x.at)}</div>
              <div className="bubble them">“{x.text.slice(0, 160)}”</div>
              {x.reply && (<><div className="meta r">The desk</div><div className="bubble us">{x.reply.split("\n\nWarm regards")[0].slice(0, 220)}</div></>)}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
