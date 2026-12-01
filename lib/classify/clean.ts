/** Strips quoted earlier emails and signatures, so only what the guest wrote is classified. */
export function cleanReplyText(text: string): string {
  let t = (text || "").replace(/\r\n/g, "\n");
  const cutters = [
    /\n[ \t]*On [^\n]{0,300}?(\n[^\n]{0,200})?wrote:\s*\n/i, // Gmail / Apple Mail (may wrap over 2 lines)
    /\n[ \t]*-{2,}\s*Original Message\s*-{2,}/i,
    /\n[ \t]*-{5,}\s*Forwarded message/i,
    /\n[ \t]*From:\s[^\n]+\n[ \t]*(Sent|Date):\s/i, // Outlook
    /\n[ \t]*_{10,}\s*\n/, // Outlook separator line
    /\n[ \t]*Sent from my (iPhone|iPad|Android|phone|mobile|Galaxy)[^\n]*/i,
    /\n-- ?\n/, // signature delimiter
  ];
  t = "\n" + t;
  for (const re of cutters) {
    const m = t.match(re);
    if (m && m.index !== undefined) t = t.slice(0, m.index);
  }
  return t
    .split("\n")
    .filter((l) => !/^\s*>/.test(l))
    .join("\n")
    .trim()
    .slice(0, 2000);
}
