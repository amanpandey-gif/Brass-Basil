# Demo script: Basil & Brass Headcount Desk (about 3½ minutes)

**Before recording**
- Prepare a file with 5–6 guests whose emails are inboxes you control (plus-addresses like `you+g1@gmail.com` work).
- Set the host to your own email.
- Set `reminder_gap_minutes` = 2 and `rsvp_window_minutes` = 6, so the whole flow fits in the video.
- Have your inbox open in a second tab.

---

**1. The problem (0:00–0:25)** · *Home page*
"Basil & Brass runs about 15 client dinners a month. Today an executive emails the guest list, chases people, and decodes replies like 'will bring my wife' or 'maybe, let me check'. One event in three ends with a wrong headcount, and the caterer over-orders by ₹40–60 thousand each time. The Headcount Desk does the chasing, so nobody on the team has to."

**2. A broken file (0:25–0:50)** · *New event → drop a file with a missing host email and a duplicate guest ID*
"First, what happens with a bad file. The desk lists every problem at once, with the sheet, the row and how to fix it. And look: zero guests were emailed. Nothing goes out until the file is right. When the host email is valid, the host also gets this list by email."

**3. Upload (0:50–1:15)** · *Drop the good file*
"Now the real file. There's no Send button. A valid upload starts straight away and opens the live event. Every guest gets an invitation by name, asking if they're coming, whether they're bringing anyone, and any dietary needs. Every subject starts with the event ID, so threads are easy to find." *Show an invite arriving in the inbox.*

**4. Live replies and reverts (1:15–2:10)** · *Reply from the guest inboxes, then watch the event page*
- Guest 1: "Will bring my husband! Both vegetarian." → "Within a minute the desk reads it: attending, 2 seats, 2 vegetarian. And it answers in the same thread." *Show the answer in the inbox.*
- Guest 2: "maybe, let me check" → "A maybe gets exactly one clarifying question."
- Guest 3: "Please stop emailing me" → "That guest is never emailed again."
- "Gemini reads the free text. If it's ever unavailable, keyword rules take over, and anything unclear just gets a clarifying question, so a 'no' is never counted as a 'yes'."
- "Guests who don't reply get at most two reminders. The VIP who's still silent sits on the watch list."

**5. Close, report and escalation (2:10–2:50)** · *Wait for the countdown, then show the final page and the host inbox*
"When the window closes, the desk seats VIPs first, then everyone in the order they said yes. It never splits a party and never goes over capacity. Anyone who doesn't fit is told they're on the waitlist. The host gets one email, Final headcount: a line per guest, the total and the dietary counts. A VIP who never replied isn't counted, and the host gets a separate ESCALATION email, because that's the host's call."

**6. Why the host stays the human gate (2:50–3:15)** · *Point at "Copy for caterer"*
"The owner asked for the number to go straight to the caterer. The brief says the system talks only to guests and the host, so the host stays the checkpoint. One click copies the number and the dietary summary for the caterer."

**7. Under the hood (3:15–3:30)** · *Show `/api/health` and the GitHub repo*
"It's a Next.js app on Vercel with Supabase and Gmail. A scheduler ticks every minute. The same flow is an API for automated tests, and every push to GitHub is tested and deployed. This is the commit running live."
