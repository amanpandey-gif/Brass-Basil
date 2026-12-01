# Basil & Brass – Headcount automation

Upload one event's guest list (Excel). The app emails every guest, sends reminders and clarifications, handles opt-outs, VIP priority, plus-ones and the waitlist. When the RSVP window closes, the host gets **one** `Final headcount` email with a line per guest, the total headcount and a dietary summary. The caterer is never contacted.

## Use it

- **Web UI** (`/`): drop the `.xlsx`, or click *Run sample*. You can type guest replies ("maybe, let me check", "will bring my wife") with a minute stamp and the whole timeline replays.
- **API** (`POST /api/run`): for automated tests. `GET /api/run` returns the usage docs.

```bash
curl -F "file=@BasilBrass_Input_Template.xlsx" https://<app>/api/run
```

```bash
curl -F "file=@event.xlsx" -F 'replies=[{"guest_id":"G001","minute":10,"text":"Yes, will bring my wife"}]' "https://<app>/api/run?format=text"
```

The API also accepts the raw `.xlsx` bytes as the body, or JSON `{ "file_base64": "...", "replies": [...] }`.

| Response | Meaning |
|---|---|
| `200` `{ ok: true, status: "COMPLETED", final_headcount_email, final_report, total_headcount, dietary_summary, escalations, guests, emails, warnings }` | Processed |
| `400` `{ ok: false, status: "INVALID_INPUT", errors, emails, guest_emails_sent: 0 }` | Bad file. The host is told what's wrong; nothing goes to guests |

`?format=text` returns just the final email body:

```
G001 | ATTENDING | 2
G002 | DECLINED | 0
G003 | WAITLISTED | 0
G004 | NO_REPLY | 0

Total headcount: 2

Dietary requirements:
Vegetarian: 1
```

## Input format

- **Guests** sheet: `guest_id, name, email, vip` (vip = Yes/No)
- **Event** sheet (one row): `event_id, event_name, venue_capacity, host_email, reminder_gap_minutes, rsvp_window_minutes`
- **Replies** sheet (optional, for simulation): `guest_id, minute, reply`. `minute` is the number of minutes after the first email.

## Rules implemented

- Every guest is invited at minute 0. A guest who hasn't replied gets a reminder `reminder_gap_minutes` after the last email, at most 2 reminders, only before the window closes.
- Declined guests and guests who ask not to be contacted are never emailed again.
- A "maybe" or unclear reply gets **one** clarification email. If the answer is still unclear, or never comes, the guest is counted as not attending (`DECLINED`).
- Plus-ones take seats. Capacity is never exceeded. VIPs are seated first, then the others in the order their attendance was confirmed. Parties are seated whole. A party that doesn't fit is waitlisted, and a later, smaller party can still take the remaining seats. Waitlisted guests get a clear waitlist email.
- A VIP with no reply when the window closes is not counted. The host gets a separate `[EV-ID] ESCALATION [Gxxx]` email straight away.
- Every subject starts with `[EVENT_ID]`. Replies after the window closes are ignored.
- Validation covers: unreadable file, missing sheet or columns, empty guest list, guest without a valid email, duplicate guest IDs or emails, invalid VIP value, missing or invalid host email, and non-positive capacity, gap or window. Any of these sends only an input-error email to the host (when one is known).

Replies are read by a deterministic rule-based parser in `lib/replyParser.ts`. It picks out intent, plus-ones, dietary needs and opt-outs, so the same input always gives the same headcount. Emails are simulated: they are returned by the API and shown in the UI, not delivered.

## Develop

```bash
npm install
```

```bash
npm run dev
```

```bash
npm test
```

## Deploy

Import this repo on [Vercel](https://vercel.com/new). No environment variables are needed.
