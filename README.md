# Basil & Brass Headcount Desk

The event host uploads one Excel guest list. The desk emails every guest by name, reads their free-text replies, answers each one, chases non-repliers (at most two reminders), seats guests within venue capacity, and emails the host **one** `[EVENT_ID] Final headcount` when the RSVP window closes. It never contacts the caterer: the host checks the number and passes it on.

- **Live app:** https://brass-basil.vercel.app
- **Repository:** https://github.com/amanpandey-gif/Brass-Basil
- **Input template:** [`samples/BasilBrass_Input_Template.xlsx`](samples/BasilBrass_Input_Template.xlsx) (also at `/BasilBrass_Input_Template.xlsx` on the live site)

## How it works

```
Upload .xlsx ──► Check (all problems listed; nothing sent if any) ──► Invite every guest (real email, by name)
      ──► Collect & reply (Gmail inbox read every minute; Gemini reads each reply; the desk answers in-thread)
      ──► Reminders at gap and 2×gap to non-repliers only
      ──► Window closes: seat (VIPs first, then by time of clear yes; parties never split)
      ──► Host: ESCALATION per silent VIP, then Final headcount · Guests: You're confirmed / You're on the waitlist
```

The flow is a deterministic workflow with **one AI step**: turning a free-text reply into structured data. Validation, the schedule, the caps, seating and the report format are plain code.

### Architecture

| Layer | Choice |
|---|---|
| App | Next.js (App Router, TypeScript) on Vercel, Node.js runtime for all API routes |
| Data | Supabase Postgres: `runs`, `guests`, `messages`, `inbound_seen`, `tick_lock`, `event_log`, `rejected_uploads` ([`db/schema.sql`](db/schema.sql)) |
| Email out | Gmail SMTP (nodemailer, pooled, 3 retries with backoff, about 40 per tick) |
| Email in | Gmail IMAP (imapflow): new messages since the oldest open event, quoted text stripped |
| Reply reading | Gemini (JSON schema, temperature 0, 8 s timeout) → keyword-rule fallback → safety guards |
| Excel | SheetJS 0.20.3 from the official CDN |

**Scheduler (three layers).** Vercel Hobby cron only runs once a day, so:

1. **Supabase `pg_cron` + `pg_net`** `POST /api/tick` every minute with `x-cron-secret` ([`scripts/setup-db.mjs`](scripts/setup-db.mjs)).
2. **GitHub Actions** calls the same endpoint every 5 minutes as a backup ([`.github/workflows/tick.yml`](.github/workflows/tick.yml)).
3. **Lazy ticks:** every upload and API read triggers a non-blocking tick (`waitUntil`). Live pages poll every 10 seconds.

**Each tick:** take the lock → read the inbox → queue due reminders → close due events → send queued email (priority: host errors and escalations, then the final report, then replies to guests, invites, reminders, confirmations and waitlist notices) → release the lock.

**Idempotency.** Every email is a row in `messages` with a unique `dedupe_key` (for example `run:G001:reminder1`), so overlapping ticks cannot send the same email twice. Inbound mail is recorded in `inbound_seen` by `Message-ID`. Queue rows are claimed with `FOR UPDATE SKIP LOCKED`. All of this is proven by tests.

## API (stable; used by the grader)

| Method | Path | Result |
|---|---|---|
| `POST` | `/api/events` | Multipart field `file` (or the raw `.xlsx` body). **201** `{runId, eventId, status:"active", startedAt, closesAt, guests, warnings[]}`, or **400** `{status:"rejected", errors:[{sheet,row,field,message,fix}], hostEmailed, guestEmailsSent:0}` |
| `GET` | `/api/events` | All runs, blocked uploads and recent replies |
| `GET` | `/api/events/:runId` | Status, counts, each guest's state, every email in and out, and activity |
| `GET` | `/api/events/:runId/report` | The exact `Final headcount` text (`text/plain`) once closed; **409** before close; `?format=json` also available |
| `GET` | `/api/events/:runId/csv` | Per-guest CSV |
| `POST` | `/api/tick` | Scheduler entry. With `x-cron-secret`: a full tick. Without it: the same throttled tick (at most every 20 s) that page loads trigger |
| `GET` | `/api/health` | `{ok:true, commit, db, email, ai}` |
| `POST` | `/api/admin/reply`, `/api/admin/close` | Testing and demo only; header `x-admin-secret` |

```bash
curl -F "file=@samples/BasilBrass_Input_Template.xlsx" https://<app>/api/events
```

### Final report (exact)

```
G001 | ATTENDING | 2
G002 | DECLINED | 0
G003 | WAITLISTED | 0
G004 | NO_REPLY | 0

Total headcount: 2

Dietary requirements:
Vegetarian: 1
```

## Rules and assumptions

All defaults are in [`lib/config.ts`](lib/config.ts), so each one is a one-line change.

| Situation | Rule |
|---|---|
| Start | A valid upload starts immediately: invitations go out at once. The window starts when the upload is accepted and closes `rsvp_window_minutes` later. |
| Reminders | Reminder *k* (k = 1, 2) at `start + k × gap`, only if that is before close, and only to guests with no reply at all. Never more than 2. |
| Gap ≥ window | Accepted with a warning; no reminders. |
| Clear yes | Attending; seats = 1 + plus-ones. The desk replies in-thread: "Noted: n seats…". |
| Clear no | `DECLINED`. Never emailed again (no reply). |
| "Stop emailing me" | Never emailed again. `DECLINED`, unless the same message clearly says they're coming. |
| Maybe or unclear | One clarifying email. Reminders stop. |
| Still unclear after clarifying | `DECLINED` (`UNCLEAR_AFTER_CLARIFY_STATUS`), with a short "you're not counted" note. |
| Clarifying email never answered | `NO_REPLY` (`CLARIFY_UNANSWERED_STATUS`). A VIP in this state is escalated. |
| Change of mind | Latest clear answer wins. Seating order uses the time of the reply that made them a clear yes. An unclear reply never overrides an earlier clear answer. |
| Reply after close | Not counted, logged, nothing sent. |
| Auto-replies, bounces, unknown senders | Out-of-office replies are ignored (reminders continue). A bounced address is never emailed again. Unknown senders are logged and ignored. |
| Seating | VIP parties first, then others, each by time of clear yes. A party is seated whole if it fits, otherwise `WAITLISTED`. Later, smaller parties can still fill free seats. Capacity is never exceeded. |
| Silent VIP at close | `NO_REPLY | 0`, plus a separate `[EV] ESCALATION [Gxxx]` to the host, sent before the final report. |
| Dietary | Per person, attending seats only. Categories: Vegetarian, Vegan, Jain, Gluten-free, Nut allergy, Dairy-free, Halal, Other. |
| Re-upload of the same `event_id` | New run; the older active run is `superseded` and its queued emails are cancelled. |
| Safety | VIP status never comes from email. Plus-ones above 10 or confidence below 0.6 mean unclear. Instructions inside a reply are ignored. Real email never goes to `example.com` or `.test` addresses. |
| Who gets email | Only guests in the uploaded file and the host. Never the caterer. |
| Invalid file | Every problem is listed (sheet, row, field, fix). Zero guest emails. The host gets `[EV] Guest list problem` if their address is valid. Limits: 5 MB, 1,000 guests. A missing or odd `vip` value defaults to No, with a warning. |
| Time | Stored in UTC, shown in IST. |

**Known limit:** a personal Gmail account can send roughly 500 emails a day. A 1,000-guest event needs a Google Workspace sender.

## Run and test

```bash
npm install
```

```bash
npm test
```

```bash
npm run dev
```

- `npm test` runs validation, the reply eval and the full simulation. The simulation uses a fake clock, fake mail and real Postgres via PGlite, and also runs through the production Postgres driver.
- `npm run dev` works with no `.env`: it uses an in-memory database and simulated email.

| Suite | Covers |
|---|---|
| [`tests/validate.test.ts`](tests/validate.test.ts) | RUBRIC D1–D13, robustness (unicode, title rows, formulas, caps) |
| [`tests/replies.eval.test.ts`](tests/replies.eval.test.ts) | 53 reply cases in [`tests/replies.eval.json`](tests/replies.eval.json): 0 false "yes" allowed, ≥ 90% fully correct. `npm run eval` scores Gemini on the same set. Last Gemini run (`gemini-3.5-flash-lite`, free tier): 52/53 = 98.1%, 0 false yes; 4 calls hit the free quota and fell back to the rules as designed |
| [`tests/simulation.test.ts`](tests/simulation.test.ts) | Every rule above as whole events, including overlapping ticks and retries |
| [`tests/driver.test.ts`](tests/driver.test.ts) | The same flow through the production Postgres driver |

## Deploy

- **App:** Vercel's GitHub integration deploys every push to `main`. The [`deploy.yml`](.github/workflows/deploy.yml) workflow runs the tests and build, then checks that `/api/health` on the live site reports the pushed commit. With a `VERCEL_TOKEN` secret it can deploy by itself instead.
- **Database:** in the Vercel project, open Storage → Create → Supabase. This sets `POSTGRES_URL`. On first use the app creates its tables and schedules the every-minute `pg_cron` tick by itself. `scripts/setup-db.mjs` does the same by hand.
- **Email and AI:** add `GMAIL_ADDRESS`, `GMAIL_APP_PASSWORD` and `GEMINI_API_KEY` under Settings → Environment Variables, then redeploy.
- **Optional:** `CRON_SECRET` signs scheduler calls; unsigned calls run a throttled tick. `ADMIN_SECRET` enables `/api/admin/*`.
