"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { ErrorBox, fmtLeft, ist, Ring, StatePill, Stepper, useNow, usePoll } from "../../ui";

type Guest = { guestId: string; name: string; email: string; vip: boolean; state: string; plusOnes: number; dietary: { category: string; count: number }[]; doNotContact: boolean; muted: boolean; replied: boolean; lastReply: string | null; lastReplyAt: string | null; clarifySentAt: string | null; clearYesAt: string | null; remindersSent: number; bounced: boolean; finalStatus: string | null; finalSeats: number | null };
type Msg = { id: string; guestId: string | null; direction: "in" | "out"; kind: string; to: string; from: string; subject: string; body: string; status: string; error: string | null; createdAt: string; sentAt: string | null; parsed: { intent?: string; plus_ones?: number | null; dietary?: { category: string; count: number }[]; reason?: string; cleaned?: string } | null };
type Detail = {
  runId: string; eventId: string; eventName: string; status: string; capacity: number; hostEmail: string; gapMinutes: number; windowMinutes: number;
  startedAt: string; closesAt: string; closedAt: string | null; warnings: string[]; fileName: string | null; report: string | null;
  counts: { total: number; attending: number; awaiting: number; clarifying: number; out: number; replied: number; seatsRequested: number; vipSilent: string[]; emailsSent: number; emailsQueued: number; repliesAnswered: number };
  nextReminder: { k: number; at: string } | null; guests: Guest[]; messages: Msg[]; activity: { at: string; type: string; detail: string; guest_id: string | null }[];
};

const KIND_LABEL: Record<string, string> = { invite: "Invite", reminder1: "Reminder 1", reminder2: "Reminder 2", ack: "Acknowledged", clarify: "Clarifying question", note: "Not-counted note", confirm: "Confirmed", waitlist: "Waitlist notice" };
const signoff = (b: string) => b.split("\n\nWarm regards")[0];

function ourReply(g: Guest, msgs: Msg[]) {
  const out = msgs.filter((m) => m.guestId === g.guestId && m.direction === "out" && !["escalation", "final"].includes(m.kind));
  const last = out[out.length - 1];
  if (g.doNotContact) return "None · contact stopped";
  if (g.state === "declined") return "None · declined guests aren't emailed again";
  if (!last) return "—";
  const r = out.filter((m) => /^reminder/.test(m.kind)).length;
  if (last.kind === "invite" || /^reminder/.test(last.kind)) return `Invite${r ? ` + ${r} reminder${r > 1 ? "s" : ""}` : ""}${last.status !== "sent" ? " (sending…)" : ""}`;
  return `${KIND_LABEL[last.kind] || last.kind} · ${ist(last.sentAt || last.createdAt)}${last.status === "cancelled" ? " (cancelled)" : last.status !== "sent" ? " (sending…)" : ""}`;
}

function SeatMap({ guests, capacity, final }: { guests: Guest[]; capacity: number; final: boolean }) {
  const seated = guests.filter((g) => (final ? g.finalStatus === "ATTENDING" : g.state === "attending"));
  const cells: string[] = [];
  for (const g of [...seated].sort((a, b) => Number(b.vip) - Number(a.vip))) {
    const n = final ? g.finalSeats || 0 : 1 + g.plusOnes;
    for (let i = 0; i < n; i++) cells.push(g.vip ? "vip" : i === 0 ? "guest" : "plus");
  }
  const shown = Math.max(capacity, Math.min(cells.length, capacity + 40));
  const over = !final && cells.length > capacity;
  const cnt = (k: string) => cells.slice(0, capacity).filter((c) => c === k).length;
  return (
    <>
      <div className="seats" aria-label={`${Math.min(cells.length, capacity)} of ${capacity} seats`}>
        {Array.from({ length: Math.min(shown, 400) }, (_, i) => <div key={i} className={`seat ${cells[i] || ""}`} style={i >= capacity ? { opacity: 0.35, outline: "1px dashed var(--coral)" } : undefined} />)}
      </div>
      <div className="legend">
        <span><i style={{ background: "var(--brass)" }} />VIP seats {cnt("vip")}</span>
        <span><i style={{ background: "var(--green)" }} />Guests {cnt("guest")}</span>
        <span><i style={{ background: "#3c6a50" }} />Plus-ones {cnt("plus")}</span>
        <span><i style={{ border: "1px solid #355241" }} />Free {Math.max(0, capacity - cells.length)}</span>
        {over && <span style={{ color: "var(--coral)" }}>{cells.length - capacity} over: seating at close puts VIPs first, the rest go on the waitlist</span>}
      </div>
    </>
  );
}

export default function EventPage() {
  const { runId } = useParams<{ runId: string }>();
  const justUploaded = useSearchParams()?.get("new") === "1";
  const { data: d, error, loading } = usePoll<Detail>(`/api/events/${runId}`, 10_000);
  const now = useNow();
  const [filter, setFilter] = useState("all");
  const [convo, setConvo] = useState<string | null>(null);
  const [toast, setToast] = useState("");

  const guests = d?.guests ?? [];
  const msgs = d?.messages ?? [];
  const final = d?.status === "closed";
  const lastReplier = useMemo(() => [...msgs].reverse().find((m) => m.direction === "in" && m.guestId)?.guestId ?? guests[0]?.guestId ?? null, [msgs, guests]);
  const cg = guests.find((g) => g.guestId === (convo || lastReplier));

  if (loading && !d) return <div className="empty section">Loading the event…</div>;
  if (!d) return (<><Link href="/" className="back">← Home</Link>{error && <ErrorBox msg={error} />}<div className="empty"><Link className="btn gold" href="/events">See all events</Link></div></>);

  const left = +new Date(d.closesAt) - now;
  const c = d.counts;
  const total = final ? guests.reduce((a, g) => a + (g.finalSeats || 0), 0) : c.seatsRequested;
  const diet: Record<string, number> = {};
  for (const g of guests) if (final ? g.finalStatus === "ATTENDING" : g.state === "attending") for (const x of g.dietary || []) diet[x.category] = (diet[x.category] || 0) + x.count;
  const dietRows = Object.entries(diet).sort((a, b) => b[1] - a[1]);
  const escalations = msgs.filter((m) => m.kind === "escalation");
  const finalMail = msgs.find((m) => m.kind === "final");
  const waitlist = guests.filter((g) => g.finalStatus === "WAITLISTED").sort((a, b) => +new Date(a.clearYesAt || 0) - +new Date(b.clearYesAt || 0));
  const outcome = (s: string) => guests.filter((g) => g.finalStatus === s).length;
  const chip = (g: Guest) => final ? g.finalStatus || "" : g.doNotContact ? "optedout" : g.state;
  const filtered = guests.filter((g) => filter === "all" || (filter === "out" ? ["declined", "unclear"].includes(g.state) : g.state === filter));
  const copyCaterer = async () => {
    const text = `${d.eventName || d.eventId} (${d.eventId})\nHeadcount: ${total}\nDietary: ${dietRows.length ? dietRows.map(([k, v]) => `${k} ${v}`).join(", ") : "none"}`;
    try { await navigator.clipboard.writeText(text); setToast("Copied. Paste it to the caterer."); } catch { setToast("Couldn't copy automatically. Select the report text instead."); }
    setTimeout(() => setToast(""), 2500);
  };

  return (
    <>
      <Link href="/events" className="back">← Events</Link>
      {error && <ErrorBox msg={error} />}

      {final ? (
        <div className="card glow section row" style={{ gap: 28, alignItems: "center" }}>
          <Ring value={total} max={d.capacity} size={190} />
          <div style={{ flex: 1, minWidth: 240 }}>
            <div className="row"><span className="mono small" style={{ color: "var(--brass)" }}>{d.eventId}</span><span className="pill p-grey">Closed {ist(d.closedAt)}</span></div>
            <div className="serif" style={{ fontSize: "clamp(32px,5vw,52px)", lineHeight: 1.1, margin: "6px 0" }}>Headcount ready</div>
            <div className="muted">{d.eventName} · {outcome("ATTENDING")} guests + {total - outcome("ATTENDING")} plus-ones. Emailed to {d.hostEmail}. Check it, then pass it to the caterer.</div>
            <div className="row" style={{ marginTop: 14 }}>
              <button className="btn gold" onClick={copyCaterer}>⧉ Copy for caterer</button>
              <a className="btn" href={`/api/events/${d.runId}/csv`}>⤓ Download CSV</a>
              <a className="btn" href={`/api/events/${d.runId}/report`} target="_blank" rel="noreferrer">Report text</a>
            </div>
          </div>
        </div>
      ) : (
        <div className="row between section" style={{ alignItems: "flex-end" }}>
          <div>
            <div className="row"><span className="mono small" style={{ color: "var(--brass)" }}>{d.eventId}</span>
              <span className={`pill ${d.status === "active" ? "p-green" : "p-grey"}`}>{d.status === "active" ? "● Collecting RSVPs" : "Superseded by a newer upload"}</span></div>
            <div className="serif" style={{ fontSize: "clamp(30px,5vw,48px)", lineHeight: 1.1 }}>{d.eventName || d.eventId}</div>
            <div className="muted small">Started {ist(d.startedAt, true)} · {d.capacity} seats · reminder every {d.gapMinutes} min · report to {d.hostEmail}</div>
          </div>
          {d.status === "active" && <div style={{ textAlign: "right" }}><div className="eyebrow">Window closes in</div><div className="countdown">{fmtLeft(left)}</div><div className="muted small">at {ist(d.closesAt)} IST</div></div>}
        </div>
      )}

      <div className="section"><Stepper current={final ? 6 : d.status === "active" ? (c.emailsSent > 0 ? 3 : 2) : 3} /></div>
      {d.warnings?.length > 0 && <div className="call brass section"><h3>Notes on this file</h3>{d.warnings.map((w, i) => <div key={i} className="muted small">• {w}</div>)}</div>}

      {d.status === "active" && (justUploaded || c.replied === 0) && (() => {
        const checks = [
          ["Guests and Event sheets found", true], [`${c.total} guest${c.total === 1 ? "" : "s"} on the list`, true], ["Every email is valid and unique", true],
          ["Every guest ID is unique", true], ["Host email is valid", true], ["Capacity is a positive number", true],
          ["Reminder gap shorter than the window", d.gapMinutes < d.windowMinutes],
        ] as const;
        const first = guests[0];
        const inv = msgs.find((m) => m.kind === "invite" && m.guestId === first?.guestId);
        return (
          <div className="grid g2 section">
            <div className="card">
              <div className="row between"><h2 style={{ margin: 0 }}>File health</h2><span className={`pill ${checks.every((x) => x[1]) ? "p-green" : "p-brass"}`}>{checks.filter((x) => x[1]).length} of {checks.length} passed</span></div>
              <div className="muted small" style={{ margin: "6px 0 8px" }}>{d.fileName || "Uploaded file"} · checked and started automatically</div>
              <div className="grid g2" style={{ gap: 0 }}>{checks.map(([l, ok]) => <div key={l} className="check small"><span className={`ic ${ok ? "ok" : "no"}`}>{ok ? "✓" : "!"}</span>{l}</div>)}</div>
              <div className="muted small" style={{ marginTop: 8 }}>Every subject starts <span className="mono" style={{ color: "var(--brass)" }}>[{d.eventId}]</span> · caterer never contacted</div>
            </div>
            <div className="card">
              <h2>What {first?.name?.split(" ")[0] || "each guest"} received</h2>
              {inv ? (<>
                <div className="mono small" style={{ color: "var(--brass)" }}>{inv.subject}</div>
                <div className="bubble us" style={{ margin: "10px 0 0", maxWidth: "100%" }}>{signoff(inv.body)}</div>
                <div className="muted small" style={{ marginTop: 8 }}>{inv.status === "sent" ? `Sent ${ist(inv.sentAt)}` : inv.status === "skipped" ? "Not sent: example/test address" : "Sending…"} · every guest is greeted by name and gets a reply to whatever they write back.</div>
              </>) : <p className="muted small">Preparing invitations…</p>}
            </div>
          </div>
        );
      })()}

      {final && escalations.map((e) => {
        const gid = e.subject.match(/\[(G[^\]]*|[^\]]+)\]$/)?.[1];
        const g = guests.find((x) => x.guestId === gid);
        return (
          <div key={e.id} className="call brass section row between">
            <div><h3>♛ Your call: {g?.name || gid} (VIP, {gid}) never {g?.clarifySentAt ? "answered our question" : "replied"}</h3>
              <div className="muted small">Not in the {total}. Escalation {e.status === "sent" ? `sent at ${ist(e.sentAt)}` : "sending"}: <span className="mono" style={{ color: "var(--brass)" }}>{e.subject}</span></div></div>
          </div>
        );
      })}

      {final ? (
        <div className="grid g3 section">
          <div className="card">
            <h2>What the desk did</h2>
            <div className="grid g2" style={{ gap: 10 }}>
              <div className="stat"><div className="n">{msgs.filter((m) => m.kind === "invite" && m.status === "sent").length}</div><div className="muted small">invitations, by name</div></div>
              <div className="stat"><div className="n">{c.repliesAnswered}</div><div className="muted small">replies answered</div></div>
              <div className="stat"><div className="n">{msgs.filter((m) => ["confirm", "waitlist"].includes(m.kind) && m.status === "sent").length}</div><div className="muted small">seat or waitlist notes</div></div>
              <div className="stat"><div className="n">0</div><div className="muted small">guests chased by the team</div></div>
            </div>
            <p className="muted small">Declined and opted-out guests got nothing further.</p>
          </div>
          <div className="card"><h2>Seat plan</h2><SeatMap guests={guests} capacity={d.capacity} final /></div>
          <div className="card">
            <h2>Dietary · {total} people</h2>
            {dietRows.length === 0 && <p className="muted small">No dietary requirements stated.</p>}
            {dietRows.map(([k, v]) => (
              <div key={k} className="row" style={{ gap: 12, margin: "8px 0" }}>
                <span style={{ width: 100 }}>{k}</span>
                <div style={{ flex: 1, height: 8, background: "#1d3226", borderRadius: 9 }}><div style={{ width: `${(100 * v) / Math.max(1, total)}%`, height: 8, background: "var(--green)", borderRadius: 9 }} /></div>
                <b>{v}</b>
              </div>
            ))}
            <div className="section"><b className="small">Guest outcomes · {guests.length}</b>
              <div className="muted small">{outcome("ATTENDING")} attending · {outcome("WAITLISTED")} waitlisted · {outcome("DECLINED")} declined · {outcome("NO_REPLY")} no reply</div></div>
          </div>
        </div>
      ) : (
        <div className="grid g3 section">
          <div className="card">
            <h2>Replies so far</h2>
            <div className="row" style={{ gap: 18 }}>
              <Ring value={c.replied} max={c.total} size={140} color="var(--green)"><div><div className="big" style={{ fontSize: 30 }}>{c.total ? Math.round((100 * c.replied) / c.total) : 0}%</div><div className="muted small">{c.replied} of {c.total}</div></div></Ring>
              <div className="small" style={{ flex: 1 }}>
                {[["Attending", c.attending, "var(--green)"], ["Awaiting", c.awaiting, "var(--coral)"], ["Clarifying", c.clarifying, "var(--blue)"], ["Declined / out", c.out, "var(--muted)"]].map(([l, n, col]) => (
                  <div key={l as string} className="row between" style={{ margin: "6px 0" }}><span><span style={{ color: col as string }}>●</span> {l}</span><b>{n as number}</b></div>
                ))}
              </div>
            </div>
          </div>
          <div className="card glow">
            <div className="row between"><h2 style={{ margin: 0 }}>The desk is on it</h2><span className="pill p-green">{d.status === "active" ? "running" : "stopped"}</span></div>
            <div style={{ background: "#0f1d16", borderRadius: 12, padding: 14, margin: "12px 0" }}>
              {c.emailsQueued > 0 ? <><div className="muted small">Sending now</div><div className="serif" style={{ fontSize: 24 }}>{c.emailsQueued} email{c.emailsQueued > 1 ? "s" : ""} in the queue</div></>
                : d.nextReminder ? <><div className="muted small">Reminder {d.nextReminder.k} to guests who haven&apos;t replied</div><div className="serif" style={{ fontSize: 28 }}>in {fmtLeft(+new Date(d.nextReminder.at) - now)}</div></>
                : <><div className="muted small">Next step</div><div className="serif" style={{ fontSize: 24 }}>Seat & report at {ist(d.closesAt)}</div></>}
            </div>
            <div className="check"><span className="ic ok">✓</span>{c.emailsSent} emails sent, every subject starts [{d.eventId}]</div>
            <div className="check"><span className="ic ok">✓</span>{c.repliesAnswered} replies answered</div>
            <div className="check"><span className="ic ok">✓</span>Declined and opted-out guests never emailed again</div>
          </div>
          <div className="card">
            <h2>Watch list</h2>
            {guests.filter((g) => g.vip && ["awaiting", "clarifying"].includes(g.state)).length === 0 && <p className="muted small">No silent VIPs.</p>}
            <div className="stack">
              {guests.filter((g) => g.vip && ["awaiting", "clarifying"].includes(g.state)).map((g) => (
                <div key={g.guestId} className="call brass" style={{ padding: "10px 14px" }}>
                  <b>♛ {g.name || g.guestId} · {g.guestId}</b>
                  <div className="muted small">VIP · {g.state === "clarifying" ? "hasn't answered our question" : g.remindersSent ? `silent after reminder ${g.remindersSent}` : "silent so far"}</div>
                </div>
              ))}
            </div>
            <p className="muted small">Silent VIPs aren&apos;t counted. You get an escalation email the moment the window closes.</p>
          </div>
        </div>
      )}

      <div className="grid g2 section">
        {final ? (
          <div className="card">
            <div className="row between"><h2 style={{ margin: 0 }}>The email you received</h2>{finalMail && <span className={`pill ${finalMail.status === "sent" ? "p-green" : "p-brass"}`}>{finalMail.status === "sent" ? `delivered ${ist(finalMail.sentAt)}` : finalMail.status}</span>}</div>
            <div className="small muted" style={{ margin: "10px 0" }}>Subject <span className="mono" style={{ color: "var(--brass)" }}>[{d.eventId}] Final headcount</span> · to {d.hostEmail}</div>
            <pre className="mail">{d.report}</pre>
          </div>
        ) : (
          <div className="card">
            <div className="row between"><h2 style={{ margin: 0 }}>Conversation · {cg?.name || cg?.guestId || "—"}</h2>
              <select aria-label="Choose guest" value={cg?.guestId || ""} onChange={(e) => setConvo(e.target.value)} style={{ background: "var(--card-2)", color: "var(--ink)", border: "1px solid var(--line)", borderRadius: 8, padding: "4px 8px" }}>
                {guests.map((g) => <option key={g.guestId} value={g.guestId}>{g.guestId} {g.name}</option>)}
              </select></div>
            {cg && msgs.filter((m) => m.guestId === cg.guestId && m.kind !== "escalation").map((m) => m.direction === "in" ? (
              <div key={m.id}>
                <div className="meta">{cg.name || cg.guestId} · {cg.email} · {ist(m.createdAt)}</div>
                <div className="bubble them">“{(m.parsed?.cleaned ?? m.body).slice(0, 400)}”</div>
                {m.parsed?.intent && <div className="small" style={{ textAlign: "center", margin: "8px 0" }}><span className="pill p-green" style={{ border: "1px dashed var(--green)", background: "transparent" }}>understood: {m.parsed.intent === "yes" ? `attending · ${1 + (m.parsed.plus_ones || 0)} seat${m.parsed.plus_ones ? "s" : ""}${m.parsed.dietary?.length ? " · " + m.parsed.dietary.map((x) => `${x.count} ${x.category}`).join(", ") : ""}` : m.status === "ignored" ? "ignored" : m.parsed.intent}</span></div>}
              </div>
            ) : (
              <div key={m.id}>
                <div className="meta r">The desk · {KIND_LABEL[m.kind] || m.kind} · {m.status === "sent" ? ist(m.sentAt) : m.status}</div>
                <div className="bubble us">{signoff(m.body).slice(0, 500)}</div>
              </div>
            ))}
          </div>
        )}
        {final ? (
          <div className="card">
            <div className="row between"><h2 style={{ margin: 0 }}>Waitlist</h2><span className="muted small">each told by email</span></div>
            {waitlist.length === 0 ? <p className="muted small">Nobody was waitlisted. Everyone who said yes got a seat.</p> : (
              <div className="tablewrap"><table><thead><tr><th>#</th><th>Guest</th><th>Party</th><th>Said yes</th></tr></thead>
                <tbody>{waitlist.map((g, i) => <tr key={g.guestId}><td className="serif" style={{ color: "var(--brass)" }}>{i + 1}</td><td>{g.name || g.guestId}</td><td>{1 + g.plusOnes}</td><td>{ist(g.clearYesAt)}</td></tr>)}</tbody></table></div>
            )}
          </div>
        ) : (
          <div className="card"><div className="row between"><h2 style={{ margin: 0 }}>Seats · {Math.min(total, d.capacity)} of {d.capacity} requested</h2><span className={`pill ${total <= d.capacity ? "p-green" : "p-coral"}`}>{total <= d.capacity ? "within capacity" : "oversubscribed"}</span></div>
            <div className="section"><SeatMap guests={guests} capacity={d.capacity} final={false} /></div></div>
        )}
      </div>

      <div className="card section">
        <div className="row between"><h2 style={{ margin: 0 }}>Guests</h2>
          {!final && <div className="chips">{[["all", `All ${c.total}`], ["attending", `Attending ${c.attending}`], ["awaiting", `Awaiting ${c.awaiting}`], ["clarifying", `Clarifying ${c.clarifying}`], ["out", `Out ${c.out}`]].map(([k, l]) => <button key={k} className={`chip ${filter === k ? "on" : ""}`} onClick={() => setFilter(k)}>{l}</button>)}</div>}</div>
        <div className="tablewrap section"><table>
          <thead><tr><th>Guest</th><th>Status</th><th>Seats</th><th>Dietary</th><th>In their words</th><th>Our reply</th></tr></thead>
          <tbody>
            {filtered.map((g) => (
              <tr key={g.guestId} className={g.vip && ["awaiting", "clarifying"].includes(g.state) ? "hl" : ""} onClick={() => setConvo(g.guestId)} style={{ cursor: "pointer" }}>
                <td><b>{g.name || "—"}</b>{g.vip && <span className="pill p-brass" style={{ marginLeft: 6 }}>♛ VIP</span>}<div className="gid">{g.guestId}</div></td>
                <td><StatePill s={chip(g)} />{g.bounced && <div className="small" style={{ color: "var(--coral)" }}>bounced</div>}</td>
                <td>{final ? g.finalSeats ?? 0 : g.state === "attending" ? 1 + g.plusOnes : 0}</td>
                <td className="small">{(g.dietary || []).length ? g.dietary.map((x) => `${x.category}${x.count > 1 ? ` ×${x.count}` : ""}`).join(", ") : "—"}</td>
                <td className="small">{g.lastReply ? `“${g.lastReply.slice(0, 90)}”` : <span className="muted">No reply yet</span>}</td>
                <td className="small muted">{ourReply(g, msgs)}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
        <div className="muted small">Max 1 invite + 2 reminders each · every email goes to the guest&apos;s own address · the caterer is never contacted</div>
      </div>

      <div className="card section feed">
        <h2>Activity</h2>
        <ul>{d.activity.map((a, i) => <li key={i}><span className="t">{ist(a.at)}</span><span>{a.detail}</span></li>)}</ul>
      </div>
      {toast && <div className="toast" role="status">{toast}</div>}
    </>
  );
}
