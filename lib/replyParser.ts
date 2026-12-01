import type { Intent, ParsedReply } from "./types";

/**
 * Rule-based interpreter for free-text RSVP replies.
 * Deterministic and dependency-free so that the same reply always gives the same headcount.
 */

const NUM_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, single: 1, two: 2, couple: 2, pair: 2, three: 3, four: 4, five: 5,
  six: 6, seven: 7, eight: 8, nine: 9, ten: 10, both: 2,
};
const NUM = "(\\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|couple of|pair of)";

function toNum(s: string | undefined): number | null {
  if (!s) return null;
  const t = s.trim().toLowerCase().replace(/ of$/, "");
  if (/^\d+$/.test(t)) return parseInt(t, 10);
  return NUM_WORDS[t] ?? null;
}

const SINGULAR_COMPANIONS = [
  "wife", "husband", "spouse", "partner", "fiance", "fiancé", "fiancee", "fiancée", "girlfriend", "boyfriend",
  "friend", "colleague", "coworker", "co-worker", "son", "daughter", "kid", "child", "mother", "father",
  "mom", "mum", "dad", "brother", "sister", "guest", "plus one", "plus-one", "+1", "assistant", "boss",
  "manager", "cousin", "nephew", "niece", "parent", "sibling", "associate", "family member", "teammate",
  "date", "companion", "someone", "somebody", "person", "other half", "better half", "mother-in-law", "father-in-law",
];
const PLURAL_COMPANIONS = [
  "kids", "children", "sons", "daughters", "friends", "colleagues", "coworkers", "co-workers", "parents",
  "guests", "people", "others", "brothers", "sisters", "siblings", "cousins", "associates", "teammates",
  "family members", "persons", "in-laws", "folks",
];

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const SING_RE = SINGULAR_COMPANIONS.map(esc).sort((a, b) => b.length - a.length).join("|");
const PLUR_RE = PLURAL_COMPANIONS.map(esc).sort((a, b) => b.length - a.length).join("|");

/** Canonical dietary label -> patterns. Order matters only for display. */
const DIETARY: [string, RegExp][] = [
  ["Vegan", /\bvegan\b/],
  ["Jain", /\bjain\b/],
  ["Vegetarian", /\b(vegetarian|veggie|veg)\b/],
  ["Pescatarian", /\bpesc[ae]tarian\b/],
  ["Eggless", /\b(eggless|egg[- ]free|no eggs?|egg allergy|allergic to eggs?)\b/],
  ["Gluten-free", /\b(gluten[- ]?free|celiac|coeliac|no gluten|gluten intolerant|gluten allergy)\b/],
  ["Nut allergy", /\b(nut[- ]?free|nut allergy|nuts? allergy|allergic to (pea)?nuts?|peanut allergy|tree nut|no nuts)\b/],
  ["Dairy-free", /\b(dairy[- ]?free|lactose|no dairy|dairy allergy|allergic to dairy)\b/],
  ["Seafood allergy", /\b(shellfish|seafood allergy|allergic to (sea ?food|shellfish|fish)|no seafood|fish allergy)\b/],
  ["Halal", /\bhalal\b/],
  ["Kosher", /\bkosher\b/],
  ["No pork", /\bno pork\b/],
  ["No beef", /\bno beef\b/],
  ["Diabetic", /\b(diabetic|sugar[- ]free|no sugar)\b/],
];

const OPT_OUT = [
  /\bunsubscribe\b/, /\bstop (emailing|e-mailing|mailing|messaging|contacting|sending|writing|spamming)\b/,
  /\b(do not|don't|dont|pls don't|please don't) (email|e-mail|mail|contact|message|write to) me\b/,
  /\bno more (emails|mails|messages|reminders)\b/, /\bleave me alone\b/, /\bremove me\b/,
  /\btake me off\b/, /\bstop (the )?(reminders|emails)\b/, /\bdon'?t (send|bother)\b/, /\bopt(ing)? out\b/,
];

const MAYBE = [
  /\bmaybe\b/, /\bmight\b/, /\bnot (sure|certain)\b/, /\bunsure\b/, /\buncertain\b/, /\blet me check\b/,
  /\b(will|i'll|i will|let me) (check|see|confirm later|get back|let you know)\b/, /\btentative(ly)?\b/,
  /\bpossibly\b/, /\bperhaps\b/, /\bdepends\b/, /\bdepending\b/, /\bif i can\b/, /\btry (to|and)\b/,
  /\b(tbc|tbd)\b/, /\bnot yet (sure|decided)\b/, /\bhaven'?t decided\b/, /\bcan'?t (say|confirm) (yet|now|right now)\b/,
  /\bfifty[- ]fifty\b/, /\b50[- ]50\b/, /\bprobably\b/, /\bhopefully\b/, /\bcheck my (calendar|schedule|diary)\b/,
];

const NO = [
  /\b(can ?not|can'?t|cant|won'?t|wont|will not|unable to|not able to|couldn'?t|could not|shan'?t) (make it|make|come|attend|join|be there|be able|go|do it|turn up)\b/,
  /\bnot (coming|attending|joining|going|available|able to (come|attend|make it))\b/, /\bdecline\b/, /\bdeclining\b/,
  /\b(regret|regrets|regretfully)\b/, /\bcount me out\b/, /\bi'?ll (have to )?pass\b/, /\bgive it a miss\b/,
  /\bno,? (thanks|thank you)\b/, /^\s*no\b/, /\bnope\b/, /\bsadly,? (no|not)\b/, /\bwill be (away|travelling|traveling|out of (town|station|the country))\b/,
  /\bskip(ping)? (this|it)\b/, /\bmiss(ing)? (this|it)\b/, /\bnot (be )?(there|making it)\b/,
  /\bunavailable\b/, /\bwon'?t be (there|attending|coming|joining)\b/, /\bcan'?t\b.*\b(come|make|attend|join)\b/,
];

const YES = [
  /^\s*(yes|yeah|yep|yup|ya|sure|ok|okay|absolutely|definitely|of course|certainly|count me in|i'?m in|accept(ed)?|confirmed?)\b/,
  /\byes\b/, /\byeah\b/, /\byep\b/, /\bcount (me|us) in\b/, /\b(will|i'?ll|we'?ll|i will|we will|shall) (be there|attend|come|join|make it|be attending|be coming|be joining|definitely come)\b/,
  /\b(i'?m|i am|we'?re|we are) (coming|attending|joining|in|going|there)\b/, /\bsee you (there|then|soon)\b/,
  /\blooking forward\b/, /\bhappy to (come|attend|join|be there)\b/, /\bwouldn'?t miss\b/, /\baccept\b/,
  /\bconfirm(ing|ed)? (my )?(attendance|presence|rsvp|spot|seat)\b/, /\bi confirm\b/, /\bdelighted\b/,
  /\bglad to (come|attend|join)\b/, /\bcan (make it|come|attend|join)\b/, /\bcoming\b/, /\battending\b/,
  /\b(will|i'?ll|we'?ll) (bring|be bringing)\b/, /\bbringing\b/, /\bplus one\b/, /\+\s*\d\b/, /\bsounds (good|great|lovely)\b/,
  /\bin for (it|this|dinner)\b/, /\brsvp:? yes\b/, /\b(we|i) (both |all )?(will|'ll) (be )?(there|come|attend)\b/,
];

function stripNeutralNegations(t: string): string {
  return t
    .replace(/\bno (dietary|diet|food|special|allerg|restriction|preference|requirement|plus|guest|one else|companion)[a-z\- ]*/g, " ")
    .replace(/\bnone\b/g, " ")
    .replace(/\bnon[- ]?veg(etarian)?\b/g, " ")
    .replace(/\bnot (bringing|bring) (anyone|anybody|a guest|a plus[- ]one|someone|any guests?)\b/g, " ")
    .replace(/\bno (worries|problem|issues?)\b/g, " ")
    .replace(/\bcan'?t wait\b/g, " looking forward ")
    .replace(/\bwouldn'?t miss\b/g, " looking forward ");
}

function countPlusOnes(t: string): number {
  // Explicit "alone" signals.
  if (/\b(alone|just me|only me|by myself|myself only|solo|on my own|just myself|no plus[- ]?ones?|without (a )?(guest|plus[- ]?one|anyone))\b/.test(t) ||
      /\bnot (bringing|bring) (anyone|anybody|a guest|a plus[- ]one|someone|any guests?)\b/.test(t) ||
      /\bnobody (else|with me)\b/.test(t)) {
    // still allow an explicit +N to override
    const m = t.match(/\+\s*(\d+)/);
    return m ? parseInt(m[1], 10) : 0;
  }

  // Total party size: "party of 3", "3 of us", "we are 3", "table for 4", "we'll be 3 people".
  const total =
    t.match(new RegExp(`\\b(?:party|group|table) (?:of|for) ${NUM}\\b`)) ||
    t.match(new RegExp(`\\b${NUM} of us\\b`)) ||
    t.match(new RegExp(`\\b(?:we|we'?ll|we will) (?:are|be|will be) ${NUM}(?: people| persons| guests| in total| total| of us)?\\b`)) ||
    t.match(new RegExp(`\\b(?:total|in all|altogether|all together)(?: of)? ${NUM}\\b`)) ||
    t.match(new RegExp(`\\b${NUM} (?:people|persons|pax|seats|heads) (?:in total|total|altogether|including me|incl\\.? me)\\b`));
  if (total) {
    const n = toNum(total[1]);
    if (n !== null && n >= 1) return n - 1;
  }

  // "+2", "plus 2", "plus two (guests)"
  const plus = t.match(new RegExp(`(?:\\+\\s*|\\bplus )${NUM}\\b`));
  if (plus) {
    const n = toNum(plus[1]);
    if (n !== null) return n;
  }

  // "2 guests", "bringing 3 people", "two colleagues"
  let count = 0;
  const used: [number, number][] = [];
  const mark = (m: RegExpMatchArray) => used.push([m.index!, m.index! + m[0].length]);
  const overlaps = (m: RegExpMatchArray) => used.some(([a, b]) => m.index! < b && m.index! + m[0].length > a);

  const bringContext = /\b(bring|bringing|brings|with|accompan|along|and i|and me|me and|join(ing)? me|come with|plus|taking|tag(ging)? along|\+)/.test(t);

  if (bringContext) {
    for (const m of t.matchAll(new RegExp(`\\b${NUM} (?:more |other |extra |additional |of my |little |young |small )?(${PLUR_RE}|${SING_RE})\\b`, "g"))) {
      const n = toNum(m[1]);
      if (n !== null && !overlaps(m)) { count += n; mark(m); }
    }
    for (const m of t.matchAll(new RegExp(`\\b(?:my|our|his|her|the|a|an) (?:\\w+ )?(${PLUR_RE})\\b`, "g"))) {
      if (!overlaps(m)) { count += 2; mark(m); }
    }
    for (const m of t.matchAll(new RegExp(`(?:\\b(?:my|our|a|an|one|the|with|bring|bringing|and)\\b (?:\\w+ )?)(${SING_RE})(?![\\w-])`, "g"))) {
      if (!overlaps(m)) { count += 1; mark(m); }
    }
    for (const m of t.matchAll(/\+\s*1\b/g)) {
      if (!overlaps(m)) { count += 1; mark(m); }
    }
  }
  return count;
}

function partySizeWord(t: string, partySize: number): number | null {
  if (/\b(both|all of us|we are all|we're all|everyone|all of them|the whole party|each of us)\b/.test(t)) return partySize;
  return null;
}

function parseDietary(t: string, partySize: number): Record<string, number> {
  const out: Record<string, number> = {};
  if (/\bno (dietary|diet|food|special|allerg|restriction|preference|requirement)/.test(t) && !DIETARY.some(([, re]) => re.test(t.replace(/\bno (dietary|diet|food|special|allerg|restriction|preference|requirement)[a-z\- ]*/g, " ")))) {
    return out;
  }
  const clean = t.replace(/\bnon[- ]?veg(etarian)?\b/g, " ").replace(/\bno (dietary|diet|food|special|allerg|restriction|preference|requirement)[a-z\- ]*/g, " ");
  const everyone = partySizeWord(clean, partySize);
  for (const [label, re] of DIETARY) {
    const m = clean.match(re);
    if (!m) continue;
    if (label === "Vegetarian" && (/\bvegan\b/.test(clean) || /\bjain\b/.test(clean)) && !/\bvegetarian\b|\bveg\b/.test(clean.replace(/\bvegan\b/g, ""))) continue;
    // Look for a number just before the match: "2 vegetarian", "two veg meals"
    const before = clean.slice(Math.max(0, m.index! - 25), m.index!);
    const nm = before.match(new RegExp(`${NUM}\\s+(?:x\\s+)?(?:\\w+\\s+)?$`));
    let n = nm ? toNum(nm[1]) : null;
    if (n === null || n < 1) n = everyone ?? 1;
    out[label] = Math.min(n, Math.max(partySize, 1));
  }
  return out;
}

export function parseReply(raw: string): ParsedReply {
  const t0 = (raw || "")
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .trim();

  const optOut = OPT_OUT.some((re) => re.test(t0));
  const t = stripNeutralNegations(t0);

  const maybe = MAYBE.some((re) => re.test(t));
  const no = NO.some((re) => re.test(t));
  const yes = YES.some((re) => re.test(t));

  let intent: Intent;
  if (!t0) intent = "UNCLEAR";
  else if (maybe) intent = "MAYBE";
  else if (no && !yes) intent = "NO";
  else if (yes && !no) intent = "YES";
  else if (yes && no) {
    // e.g. "Yes, but my wife can't come" -> yes; "Sorry, I can't make it. Yes, I saw the invite" is rare.
    const firstYes = Math.min(...YES.map((re) => t.search(re)).filter((i) => i >= 0));
    const firstNo = Math.min(...NO.map((re) => t.search(re)).filter((i) => i >= 0));
    intent = firstYes < firstNo ? "YES" : "NO";
  } else if (optOut) intent = "NO";
  else intent = "UNCLEAR";

  let plusOnes = 0;
  let dietary: Record<string, number> = {};
  if (intent === "YES") {
    // Remove companions who are explicitly not coming: "my wife can't come"
    const tp = t.replace(new RegExp(`\\b(?:my|our) (?:\\w+ )?(${SING_RE}|${PLUR_RE}) (?:can'?t|cannot|won'?t|will not|isn'?t|is not|aren'?t|are not)[^.,;!]*`, "g"), " ");
    plusOnes = countPlusOnes(tp);
    dietary = parseDietary(t0, plusOnes + 1);
  }
  return { intent, optOut, plusOnes, dietary };
}

export function describeParsed(p: ParsedReply): string {
  const parts: string[] = [p.intent];
  if (p.intent === "YES") parts.push(`party of ${p.plusOnes + 1}`);
  const d = Object.entries(p.dietary).map(([k, v]) => `${k}×${v}`);
  if (d.length) parts.push(d.join(", "));
  if (p.optOut) parts.push("asked not to be emailed");
  return parts.join(" · ");
}
