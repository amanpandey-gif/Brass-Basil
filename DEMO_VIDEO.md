# Demo video: prompt for Claude Design + transcript

Paste the **Prompt** section into Claude Design. The **Transcript** is the narration and on-screen captions, timed to the scenes. Read it aloud over the video; the rubric asks for the demo to be explained in your own voice.

---

## Prompt

Create a 3-minute product demo video (16:9, 1920×1080, 30 fps) for **Basil & Brass Headcount Desk**, a web dashboard that collects RSVPs for an events agency in Pune. Make it an animated walkthrough of the real screens described below, with smooth cursor movements, gentle zooms on the area being explained, and burned-in captions taken from the transcript I provide. No stock footage or people. Use only the names and numbers given here.

**Brand and style ("Candlelight")**
- Dashboard: dark basil background `#0B1711`, cards `#12221A`, card borders `#22382A`, ivory text `#F3EEE2`, brass accent `#E0B867`, green `#6FD39A`, coral `#F08A63`, blue `#8FB4E8`.
- Display font: Fraunces (serif). Body font: Inter.
- Guest emails and the RSVP page are light: cream background `#F6F1E7`, white card with a green left border `#2F5D3A`, brass header line `#8A6417`, serif event title in green.
- Captions: Inter 600, ivory on a dark translucent pill at the bottom centre, at most two lines.
- Transitions: 300 ms cross-fades. Before each click, show a small brass ring where the cursor will click.
- Logo text "BASIL & BRASS" in brass, letter-spaced, top left. Top navigation: Home · Events · Guests · Reports, with a "+ New event" button.

**Scenes** (durations in brackets)

1. **Title (0:00–0:10).** Dark basil background. "Basil & Brass" in brass serif, then "Headcount Desk". Subtitle: "Upload a guest list. Get a headcount you can trust."
2. **The problem (0:10–0:25).** Three cards fade in: "15 events a month · 40–120 guests each", "1 in 3 headcounts wrong", "₹40,000–60,000 over-ordered each time". End on: "Nobody on the team should chase a single guest."
3. **Home dashboard (0:25–0:40).** Headline "Good evening. The desk is chasing 2 guests so you don't have to." Below it:
   - Left: "Closing next" card for EV-01 "Annual Client Dinner", with a brass ring "2 of 3 seats" and a large countdown "17:42".
   - Right: "Needs your call", with a brass card "♛ VIP silent · Annual Client Dinner" and a coral card "⚠ File blocked · Diwali Partner Night".
   - A row of three stat tiles with small trend lines: Headcounts delivered, Guests replied, Over-orders this month = 0.
4. **Blocked file (0:40–0:58).** Click "+ New event" and drop a file. The stepper shows Upload ✓ and Check ✕ in coral.
   - Coral banner: "Paused before anything went out. 0 guests were emailed."
   - Three numbered problem cards, each with a green "FIX" box: "The host email is empty", "Row 7: G006 has no email", "G011 is used twice (rows 12 and 19)".
   - Right panel "File health 4/7" with a checklist of ticks and crosses.
5. **Good file, automatic start (0:58–1:12).** Drop a corrected file. There is no Send button: the page goes straight to the live event.
   - Stepper: Upload ✓ Check ✓ Invite ✓ Collect & reply (current).
   - "File health 7 of 7 passed" card, and a "What Neha received" card showing the invite subject "[EV-01] You're invited: Annual Client Dinner".
6. **The guest's email (1:12–1:35).** Cut to a phone frame showing the light email card:
   - Header line "BASIL & BRASS EVENTS · YOU'RE INVITED", the title "Annual Client Dinner", and rows "Replies close: today at 10:58 pm (IST)" and "Reference: EV-01".
   - "Dear Neha," then "Will you be joining us?" with a green "Yes, I'll be there" button and a white "Sorry, I can't make it" button.
   - An "Also tell us" box: plus-ones question and dietary chips (Vegetarian, Vegan, Jain, Gluten-free, Dairy-free, Nut allergy, Halal, Other).
   - Tap "Yes, I'll be there".
7. **RSVP page (1:35–1:55).** A light page opens with "Yes" selected.
   - Tap "+" once: "+1 guest". Tap the Vegetarian chip and set its count to 2.
   - Press the full-width green "Send reply". It changes to "Thank you, Neha! Your reply has been sent."
   - The phone then shows the acknowledgement email: "Thanks Neha! Noted: 2 seats, 2 Vegetarian."
8. **Live event (1:55–2:20).** Back to the dashboard live event page:
   - Countdown in brass. "Replies so far" ring at 67%. "The desk is on it" card: "Reminder 2 in 2:42", "Declined and opted-out guests never emailed again".
   - "Watch list" with "♛ Rohan Mehta · G004 · VIP · silent after reminder 1".
   - A conversation panel: guest "maybe, let me check" → the desk's clarifying question.
   - A guests table with columns Guest, Status (Attending / Clarifying / Awaiting / Opted out pills), Seats, Dietary, In their words, Our reply.
   - An Activity feed with new lines sliding in.
9. **Final headcount (2:20–2:45).** The countdown hits 0:00 and the stepper completes.
   - Big brass ring "2 of 3 seats", title "Headcount ready", buttons "Copy for caterer" and "Download CSV".
   - Brass banner: "Your call: Rohan Mehta (VIP, G004) never replied · Escalation sent: [EV-01] ESCALATION [G004]".
   - A monospace card "The email you received · [EV-01] Final headcount" with exactly:
     ```
     G001 | ATTENDING | 2
     G002 | DECLINED | 0
     G003 | WAITLISTED | 0
     G004 | NO_REPLY | 0

     Total headcount: 2

     Dietary requirements:
     Vegetarian: 2
     ```
   - A "Waitlist" card listing G003, "each told by email".
10. **Human gate and close (2:45–3:00).** Click "Copy for caterer"; a toast says "Copied. Paste it to the caterer." Final card: "The desk talks to guests and the host only. The host checks the number, then passes it on." End slate: "brass-basil.vercel.app".

Keep every on-screen number consistent with the scenes above. Export as MP4 with the captions burned in, and also as a version without captions, so I can record my own voiceover.

---

## Transcript (narration and captions)

| Time | Scene | Narration / caption |
|---|---|---|
| 0:00 | Title | Basil and Brass runs client dinners in Pune. This is the Headcount Desk. |
| 0:10 | Problem | Fifteen events a month, up to 120 guests each. One headcount in three comes out wrong, and every time the caterer over-orders by forty to sixty thousand rupees. |
| 0:20 | Problem | The goal: nobody on the team chases a single guest. |
| 0:25 | Home | The home screen shows only what needs the host: the next event to close, silent VIPs, and any file that was blocked. |
| 0:40 | Blocked file | Upload a file with mistakes, and the desk stops before anything goes out. Zero guests are emailed. |
| 0:48 | Blocked file | Every problem is listed at once, with the sheet, the row and how to fix it. The host gets the same list by email. |
| 0:58 | Auto start | Upload the corrected file. There's no send button: a valid file starts straight away. |
| 1:05 | Auto start | Every guest gets an invitation by name, and every subject starts with the event ID. |
| 1:12 | Guest email | This is what the guest sees: when replies close, one simple question, and the options for guests and dietary needs. |
| 1:28 | Guest email | Tapping an option opens a short page. Or they can just reply in their own words. |
| 1:35 | RSVP page | Neha says yes, adds one guest, marks two vegetarian, and presses Send. |
| 1:48 | RSVP page | Every reply gets an answer in the same email thread, within a minute. |
| 1:55 | Live event | Meanwhile the desk keeps working. Free-text replies are read by AI, with rules as a backup. A "maybe" gets exactly one clarifying question. |
| 2:07 | Live event | People who haven't replied get at most two reminders. Anyone who declines or says "stop emailing me" never hears from us again. |
| 2:15 | Live event | A silent VIP stays on the watch list. |
| 2:20 | Final | When the window closes, VIPs are seated first, then everyone in the order they said yes. Parties are never split, and capacity is never exceeded. |
| 2:30 | Final | The host gets one Final headcount email: a line per guest, the total, and the dietary counts. The silent VIP isn't counted, and the host gets a separate escalation. Anyone who didn't fit is told they're on the waitlist. |
| 2:45 | Human gate | The desk never contacts the caterer. The host checks the number and copies it across in one click. |
| 2:55 | End | Basil and Brass Headcount Desk. Live at brass-basil dot vercel dot app. |
