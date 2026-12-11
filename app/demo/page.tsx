export const metadata = { title: "Demo video · Basil & Brass Headcount Desk" };

export default function Demo() {
  return (
    <>
      <h1>Demo video</h1>
      <p className="muted">Basil &amp; Brass Headcount Desk: upload, blocked file, automatic start, guest email, RSVP page, live desk, final headcount, escalation and waitlist.</p>
      <div className="card section" style={{ padding: 12 }}>
        <video controls preload="metadata" playsInline style={{ width: "100%", borderRadius: 12, display: "block", background: "#000" }} src="/basil-brass-demo.mp4">
          Your browser can&apos;t play this video. <a href="/basil-brass-demo.mp4">Download it</a>.
        </video>
      </div>
      <p className="muted small"><a href="/basil-brass-demo.mp4" download>Download the MP4</a> · 3 min 27 s · 1280×720</p>
    </>
  );
}
