# Demo video script (about 3 minutes)

Read this aloud over the screen recording. Each section matches one scene in the video.

**1. Problem (0:00–0:20)**
"Basil & Brass runs about 15 events a month. Guest replies like 'maybe' or 'will bring my wife' make the headcount wrong for one event in three, and that costs ₹40–60k each time. This app takes the guest list and returns a reliable headcount and dietary summary to the host. Nobody has to chase guests, and the caterer is never contacted."

**2. Input (0:20–0:40)**
"The input is one Excel file per event. The Guests sheet has the ID, name, email and VIP flag. The Event sheet has the capacity, host email, reminder gap and RSVP window. I can also add a Replies sheet to simulate what guests write back."

**3. Run it (0:40–1:30)**
"I upload the file. Every guest gets an invite at minute zero, and every subject starts with the event ID. Neha is a VIP, says she'll bring her wife and that her wife is vegetarian, so that's 2 seats and 1 vegetarian. Rohan declines and is never emailed again. Priya said 'maybe', so she got exactly one clarification email. She confirmed later, but the venue was already full, so she is waitlisted and gets a clear waitlist email. Vikram is a VIP who never replied. He got two reminders, and when the window closed the host got a separate ESCALATION email. He is not counted."

**4. Output (1:30–2:00)**
"This is the Final headcount email to the host: one line per guest with the status and seats, the total including plus-ones, and a count of each dietary requirement. The headcount never goes over the venue capacity."

**5. Live reply (2:00–2:20)**
"I can type a new reply, for example Vikram at minute 10: 'Yes, coming with my husband, both vegan'. The timeline replays. The escalation disappears and the headcount updates."

**6. Bad input (2:20–2:45)**
"If the file is broken, for example a guest with no email or a missing sheet, the host is told exactly what's wrong, and zero emails go to guests."

**7. Close (2:45–3:00)**
"The same thing works as an API for automated testing: POST the file to /api/run. The code is on GitHub and deployed on Vercel from that repository."
