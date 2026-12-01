// Records a captioned walkthrough of the app.
// Usage: node scripts/record-demo.js <base-url> <output-dir>
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const BASE = process.argv[2] || "http://localhost:3000";
const OUT = process.argv[3] || "demo-out";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, recordVideo: { dir: OUT, size: { width: 1280, height: 720 } } });
  const page = await ctx.newPage();

  const caption = async (text, ms = 4000) => {
    await page.evaluate((t) => {
      let el = document.getElementById("demo-caption");
      if (!el) {
        el = document.createElement("div");
        el.id = "demo-caption";
        el.style.cssText = "position:fixed;left:50%;bottom:24px;transform:translateX(-50%);max-width:1000px;background:rgba(20,24,21,.92);color:#fff;font:600 18px/1.35 system-ui,sans-serif;padding:14px 22px;border-radius:12px;z-index:99999;text-align:center;box-shadow:0 6px 24px rgba(0,0,0,.3)";
        document.body.appendChild(el);
      }
      el.textContent = t;
    }, text);
    await wait(ms);
  };
  const clear = () => page.evaluate(() => document.getElementById("demo-caption")?.remove());
  const scrollTo = async (sel) => {
    await clear();
    await page.locator(sel).first().scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollBy(0, -80));
    await wait(600);
  };

  await page.goto(BASE);
  await wait(1200);
  await caption("Basil & Brass: upload one event's guest list and get a reliable headcount, with nobody chasing guests.", 5000);
  await caption("Input: an Excel file with a Guests sheet and an Event sheet (capacity, host email, reminder gap, RSVP window).", 5000);

  await clear();
  await page.click("text=Run sample with replies");
  await page.waitForSelector("text=Host email: Final headcount");
  await wait(800);
  await caption("Every guest is invited at minute 0, chased with up to 2 reminders, and asked one clarifying question if unclear.", 5000);
  await caption("Final headcount email to the host: one line per guest, total including plus-ones, dietary counts.", 5500);
  await caption("Capacity is 6 and never exceeded: VIPs are seated first, then guests in reply order.", 4500);
  await caption("Vikram (VIP) never replied, so he is not counted and the host gets a separate ESCALATION email.", 5000);

  await scrollTo("text=Guests ·");
  await caption("Free-text replies are interpreted: 'will bring my wife' = 2 seats; 'maybe' triggers one clarification.", 5500);
  await caption("Priya said 'maybe', confirmed later, but the venue was full, so she is WAITLISTED and told so.", 5000);

  await scrollTo("text=Outbox");
  await caption("Outbox: every email sent. Every subject starts with [EV-01]. The caterer is never contacted.", 5000);
  await page.click("text=REMINDER (");
  await caption("Reminders only go to guests who haven't replied, and never more than two.", 4000);
  await page.click("text=ALL (");

  await scrollTo("text=Simulate a guest reply");
  await page.selectOption("select[aria-label=Guest]", "G004");
  await page.fill("input[aria-label=Minute]", "10");
  await page.fill("textarea", "Yes, coming with my husband, both vegan");
  await caption("Simulate a late VIP reply: Vikram says yes with his husband, both vegan.", 3500);
  await clear();
  await page.click("button:has-text('Add')");
  await wait(1500);
  await scrollTo("text=Host email: Final headcount");
  await caption("The timeline replays: the escalation is gone, the VIP is seated and the waitlist is recalculated.", 6000);

  await clear();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.click("text=Try a broken file");
  await page.waitForSelector("text=can't be processed");
  await wait(600);
  await caption("Invalid input (a guest with no email): the host is told exactly what's wrong and nothing goes to guests.", 6000);

  await page.goto(BASE + "/api/run");
  await caption("The same engine is an API for automated testing: POST the .xlsx to /api/run.", 5000);

  await ctx.close();
  await browser.close();
  const webm = fs.readdirSync(OUT).filter((f) => f.endsWith(".webm")).map((f) => path.join(OUT, f))[0];
  console.log(webm);
})();
