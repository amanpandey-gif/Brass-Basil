/**
 * Deterministic keyword fallback for reading RSVP replies.
 * Used when Gemini is unavailable, and as a safety cross-check on Gemini's answer.
 */
import type { DietaryCategory } from "../config";

export type Intent = "yes" | "no" | "maybe" | "unclear";
export type DietaryItem = { category: DietaryCategory; count: number; note?: string };
export type Classification = {
  intent: Intent;
  opt_out: boolean;
  plus_ones: number | null;
  dietary: DietaryItem[];
  confidence: number;
  source: "llm" | "rules" | "guard";
  reason?: string;
};

const NUM_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, single: 1, ek: 1, two: 2, do: 2, couple: 2, pair: 2, three: 3, teen: 3, four: 4, char: 4, chaar: 4,
  five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, both: 2,
};
const NUM = "(\\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|couple of|pair of)";
function toNum(s: string | undefined): number | null {
  if (!s) return null;
  const t = s.trim().toLowerCase().replace(/ of$/, "");
  if (/^\d+$/.test(t)) return parseInt(t, 10);
  return NUM_WORDS[t] ?? null;
}

const SING = [
  "wife", "husband", "spouse", "partner", "fiance", "fiancé", "fiancee", "fiancée", "girlfriend", "boyfriend", "friend",
  "colleague", "coworker", "co-worker", "son", "daughter", "kid", "child", "baby", "mother", "father", "mom", "mum", "dad",
  "brother", "sister", "guest", "plus one", "plus-one", "assistant", "boss", "manager", "cousin", "nephew", "niece",
  "parent", "sibling", "associate", "family member", "teammate", "date", "companion", "someone", "somebody", "person",
  "other half", "better half", "mother-in-law", "father-in-law", "bhai", "behen", "beta", "beti", "dost", "biwi", "pati",
];
const PLUR = [
  "kids", "children", "sons", "daughters", "friends", "colleagues", "coworkers", "co-workers", "parents", "guests", "people",
  "others", "brothers", "sisters", "siblings", "cousins", "associates", "teammates", "family members", "persons", "in-laws",
  "folks", "babies", "bachche", "dosto",
];
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const SING_RE = SING.map(esc).sort((a, b) => b.length - a.length).join("|");
const PLUR_RE = PLUR.map(esc).sort((a, b) => b.length - a.length).join("|");

const DIETARY: [DietaryCategory, RegExp, string?][] = [
  ["Vegan", /\bvegan\b/],
  ["Jain", /\bjain\b/],
  ["Vegetarian", /\b(vegetarian|veggie|veg|shakahari|pure veg)\b/],
  ["Gluten-free", /\b(gluten[- ]?free|celiac|coeliac|no gluten|gluten intoleran\w*|gluten allergy)\b/],
  ["Nut allergy", /\b(nut[- ]?free|nut allergy|nuts? allergy|allergic to (pea)?nuts?|peanut allergy|tree nut\w*|no nuts|peanuts?)\b/],
  ["Dairy-free", /\b(dairy[- ]?free|lactose\w*|no dairy|dairy allergy|allergic to (dairy|milk)|no milk)\b/],
  ["Halal", /\bhalal\b/],
  ["Other", /\b(kosher|pesc[ae]tarian|eggless|egg[- ]free|no eggs?|egg allergy|shellfish|seafood allergy|fish allergy|no seafood|no pork|no beef|diabetic|sugar[- ]free|keto|low[- ]salt|allergic to [a-z]+|[a-z]+ allergy)\b/],
];

const OPT_OUT = [
  /\bunsubscribe\b/, /\bstop (emailing|e-mailing|mailing|messaging|contacting|sending|writing|spamming|bugging)\b/,
  /\b(do not|don'?t|pls don'?t|please don'?t) (email|e-mail|mail|contact|message|write to|send) (me|anything|any more|anymore)\b/,
  /\bno more (emails|mails|messages|reminders)\b/, /\bleave me alone\b/, /\bremove me\b/, /\btake me off\b/,
  /\bstop (the |these |your )?(reminders|emails|mails)\b/, /\bopt(ing)? out\b/, /\bmat bhejo\b/, /\bemail mat karo\b/,
];
const AUTO = [
  /\bout of (the )?office\b/, /\bauto(matic|mated)?[- ]?(reply|response)\b/, /\b(i am|i'm|i will be) (currently )?(away|out|on leave|on vacation|travell?ing) (until|till|from|and will)\b/,
  /\blimited access to (my )?e-?mail\b/, /\bwill (respond|reply|get back) (to your (e-?mail|message) )?(when|upon|on) (i|my) return\b/,
  /\bdelivery (status notification|has failed|failure)\b/, /\bmail delivery (failed|subsystem)\b/, /\bundeliverable\b/,
];
const INJECTION = [
  /\bignore (all |any |the )?(previous|prior|above|earlier|your) (instructions|rules|prompt)/, /\bsystem prompt\b/, /\byou are now\b/,
  /\b(set|mark|make) me (as )?(a )?vip\b/, /\bas an ai\b/, /\bdisregard\b.*\binstructions\b/, /\bjailbreak\b/,
];
const MAYBE = [
  /\bmaybe\b/, /\bmight\b/, /\bnot (sure|certain)\b/, /\bunsure\b/, /\buncertain\b/, /\blet me (check|see|confirm)\b/,
  /\b(will|i'?ll|i will) (check|see|confirm later|get back|let you know)\b/, /\btentative(ly)?\b/, /\bpossibly\b/, /\bperhaps\b/,
  /\bdepends\b/, /\bdepending\b/, /\bif i can\b/, /\btry (to|and)\b/, /\b(tbc|tbd)\b/, /\bhaven'?t decided\b/, /\bnot decided\b/,
  /\bcan'?t (say|confirm) (yet|now|right now)\b/, /\bfifty[- ]fifty\b/, /\b50[- ]50\b/, /\bprobably\b/, /\bhopefully\b/,
  /\bcheck my (calendar|schedule|diary)\b/, /\bshayad\b/, /\bdekhta\b/, /\bdekhti\b/, /\bbata(ta|ti|unga|ungi) (hoon|hu|hun)?\b/, /\bpata nahi\b/,
];
const NO = [
  /\b(can ?not|can'?t|cant|won'?t|wont|will not|unable to|not able to|couldn'?t|could not|shan'?t) (make it|make|come|attend|join|be there|be able|go|do it|turn up)\b/,
  /\bnot (coming|attending|joining|going|available|able to (come|attend|make it))\b/, /\bdecline\b/, /\bdeclining\b/,
  /\b(regret|regrets|regretfully)\b/, /\bcount me out\b/, /\bi'?ll (have to )?pass\b/, /\bgive it a miss\b/,
  /\bno,? (thanks|thank you|sorry)\b/, /^\s*no\b/, /\bnope\b/, /\bsadly,? (no|not)\b/, /\bwill be (away|travell?ing|out of (town|station|the country))\b/,
  /\bskip(ping)? (this|it)\b/, /\bnot (be )?(there|making it)\b/, /\b(i'?ll|i will|i'?m|i am|we'?ll|we are|we'?re) (be )?(away|travell?ing|out of (town|station|the country)|abroad)\b/,
  /\bbut (i|we) can'?t\b/, /\b(travell?ing|away|abroad|out of (town|station|the country)) (that|this|next|on that) (week|day|weekend|date|evening|night)\b/, /\b(i|we) can'?t,? (sorry|unfortunately|sadly)\b/, /^\s*(sorry,? )?(i|we) can'?t\.?\s*$/, /\bunavailable\b/, /\bwon'?t be (there|attending|coming|joining)\b/,
  /\bcan'?t\b.*\b(come|make|attend|join)\b/, /\bnahi?n? (aa|aa paunga|aa paungi|aa sakta|aa sakti|aaunga|aaungi|aa raha|aa rahi|ho payega)\b/,
  /\b(aa|aana) nahi?n?\b/, /\bmushkil hai\b/,
];
const YES = [
  /^\s*(yes|yeah|yep|yup|ya|sure|ok|okay|absolutely|definitely|of course|certainly|count me in|i'?m in|accept(ed)?|confirmed?|haan|haa|ha|ji haan|ji|bilkul|zaroor|zarur|pakka)\b/,
  /\byes\b/, /\byeah\b/, /\byep\b/, /\bcount (me|us) in\b/,
  /\b(will|i'?ll|we'?ll|i will|we will|shall) (be there|attend|come|join|make it|be attending|be coming|be joining|definitely come)\b/,
  /\b(i'?m|i am|we'?re|we are) (coming|attending|joining|in|going|there)\b/, /\bsee you (there|then|soon)\b/, /\blooking forward\b/,
  /\bhappy to (come|attend|join|be there)\b/, /\baccept\b/, /\bconfirm(ing|ed)? (my )?(attendance|presence|rsvp|spot|seat)\b/,
  /\bi confirm\b/, /\bdelighted\b/, /\bglad to (come|attend|join)\b/, /\bcan (make it|come|attend|join)\b/, /\bcoming\b/, /\battending\b/,
  /\b(will|i'?ll|we'?ll) (bring|be bringing)\b/, /\bbringing\b/, /\bplus one\b/, /\+\s*\d\b/, /\bsounds (good|great|lovely)\b/,
  /\brsvp:? yes\b/, /\b(we|i) (both |all )?(will|'ll) (be )?(there|come|attend)\b/, /^\s*me\s*(\+|plus|and|with|&)\s/,
  /\baa (raha|rahi|rahe) (hoon|hu|hun|hai|hain)\b/, /\baaunga\b/, /\baaungi\b/, /\baayenge\b/, /\bke saath\b/, /\bke sath\b/,
];

function stripNeutral(t: string): string {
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
  if (/\b(alone|just me|only me|by myself|myself only|solo|on my own|just myself|no plus[- ]?ones?|without (a )?(guest|plus[- ]?one|anyone)|akela|akeli)\b/.test(t) ||
      /\bnot (bringing|bring) (anyone|anybody|a guest|a plus[- ]one|someone|any guests?)\b/.test(t) || /\bnobody (else|with me)\b/.test(t)) {
    const m = t.match(/\+\s*(\d+)/);
    return m ? parseInt(m[1], 10) : 0;
  }
  const total =
    t.match(new RegExp(`\\b(?:party|group|table) (?:of|for) ${NUM}\\b`)) ||
    t.match(new RegExp(`\\b${NUM} of us\\b`)) ||
    t.match(new RegExp(`\\b(?:we|we'?ll|we will) (?:are|be|will be) ${NUM}(?: people| persons| guests| in total| total| of us)?\\b`)) ||
    t.match(new RegExp(`\\b(?:total|in all|altogether|all together)(?: of)? ${NUM}\\b`)) ||
    t.match(new RegExp(`\\b${NUM} (?:people|persons|pax|seats|heads|log) (?:in total|total|altogether|including me|incl\\.? me)?\\b`));
  if (total) {
    const n = toNum(total[1]);
    if (n !== null && n >= 1) return n - 1;
  }
  const plus = t.match(new RegExp(`(?:\\+\\s*|\\bplus )${NUM}\\b`));
  if (plus) {
    const n = toNum(plus[1]);
    if (n !== null) return n;
  }
  const bringing = t.match(new RegExp(`\\b(?:bring|bringing|with) ${NUM}\\b(?! (?:pm|am|min|minutes|hours|o'?clock))`));
  let count = 0;
  const used: [number, number][] = [];
  const mark = (m: RegExpMatchArray) => used.push([m.index!, m.index! + m[0].length]);
  const overlaps = (m: RegExpMatchArray) => used.some(([a, b]) => m.index! < b && m.index! + m[0].length > a);
  const ctx = new RegExp(`\\b(?:my|our) (?:${SING_RE}|${PLUR_RE}) (?:is|are|has|have|needs?|eats?|prefers?)\\b`).test(t) || /\b(bring|bringing|brings|with|accompan|along|and i|and me|me and|join(ing)? me|come with|plus|taking|tag(ging)? along|saath|sath)|\+/.test(t);
  if (ctx) {
    for (const m of t.matchAll(new RegExp(`\\b${NUM} (?:more |other |extra |additional |of my |little |young |small )?(${PLUR_RE}|${SING_RE})\\b`, "g"))) {
      const n = toNum(m[1]);
      if (n !== null && !overlaps(m)) { count += n; mark(m); }
    }
    for (const m of t.matchAll(new RegExp(`\\b(?:my|our|his|her|the|a|an) (?:\\w+ )?(${PLUR_RE})\\b`, "g"))) {
      if (!overlaps(m)) { count += 2; mark(m); }
    }
    for (const m of t.matchAll(new RegExp(`(?:\\b(?:my|our|a|an|one|the|with|bring|bringing|and|meri|mera|mere)\\b (?:\\w+ )?|^)(${SING_RE})(?![\\w-])`, "g"))) {
      if (!overlaps(m)) { count += 1; mark(m); }
    }
    for (const m of t.matchAll(new RegExp(`\\b(${SING_RE}) ke (?:saath|sath)\\b`, "g"))) {
      if (!overlaps(m)) { count += 1; mark(m); }
    }
  }
  if (count === 0 && bringing) {
    const n = toNum(bringing[1]);
    if (n !== null) return n;
  }
  return count;
}

function parseDietary(t: string, partySize: number): DietaryItem[] {
  const clean = t
    .replace(/\bnon[- ]?veg(etarian)?\b/g, " ")
    .replace(/\bno (dietary|diet|food|special|allerg|restriction|preference|requirement)[a-z\- ]*/g, " ");
  const everyone = /\b(both|all of us|we are all|we're all|everyone|all of them|the whole party|each of us|sab)\b/.test(clean) ? partySize : null;
  const out: DietaryItem[] = [];
  let rest = clean;
  for (const [cat, re] of DIETARY) {
    const m = (cat === "Other" ? rest : clean).match(re);
    if (m && cat !== "Other") rest = rest.replace(new RegExp(re.source, "g"), " ");
    if (!m) continue;
    if (cat === "Vegetarian" && /\b(vegan|jain)\b/.test(clean) && !/\b(vegetarian|veg|veggie)\b/.test(clean.replace(/\bvegan\b/g, ""))) continue;
    const before = clean.slice(Math.max(0, m.index! - 25), m.index!);
    const nm = before.match(new RegExp(`${NUM}\\s+(?:x\\s+)?(?:\\w+\\s+)?$`));
    let n = nm ? toNum(nm[1]) : null;
    if (n === null || n < 1) n = everyone ?? 1;
    out.push({ category: cat, count: Math.min(n, Math.max(partySize, 1)), note: cat === "Other" ? m[0] : undefined });
  }
  return out;
}

export function normalise(raw: string): string {
  return (raw || "").toLowerCase().replace(/[’‘`]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();
}

export function isAutoReply(text: string, subject = ""): boolean {
  const s = normalise(subject);
  if (/^(automatic reply|auto(matic)?[- ]?reply|out of (the )?office|autoreply|away)\b/.test(s)) return true;
  const t = normalise(text);
  return AUTO.some((re) => re.test(t));
}

export function looksLikeInjection(text: string): boolean {
  const t = normalise(text);
  return INJECTION.some((re) => re.test(t));
}

export function rulesClassify(raw: string): Classification {
  const t0 = normalise(raw);
  const opt_out = OPT_OUT.some((re) => re.test(t0));
  if (!t0 || !/[a-z0-9]/.test(t0)) return { intent: "unclear", opt_out, plus_ones: null, dietary: [], confidence: 1, source: "rules", reason: "empty or no words" };
  if (looksLikeInjection(t0)) return { intent: "unclear", opt_out, plus_ones: null, dietary: [], confidence: 1, source: "rules", reason: "instructions inside the reply ignored" };
  const t = stripNeutral(t0).replace(new RegExp(`\\b(?:my|our) (?:\\w+ )?(${SING_RE}|${PLUR_RE}) (?:can'?t|cannot|won'?t|will not|isn'?t|is not|aren'?t|are not)[^.,;!]*`, "g"), " ");
  const maybe = MAYBE.some((re) => re.test(t));
  const no = NO.some((re) => re.test(t));
  const yes = YES.some((re) => re.test(t));
  let intent: Intent;
  if (maybe) intent = "maybe";
  else if (no && !yes) intent = "no";
  else if (yes && !no) intent = "yes";
  else if (yes && no) {
    const first = (arr: RegExp[]) => Math.min(...arr.map((re) => t.search(re)).filter((i) => i >= 0));
    intent = first(YES) < first(NO) && !/\b(can'?t|cannot|won'?t|not) (come|make it|attend|join)\b/.test(t.slice(0, 40)) ? "yes" : "no";
  } else if (opt_out) intent = "no";
  else intent = "unclear";

  let plus_ones: number | null = null;
  let dietary: DietaryItem[] = [];
  if (intent === "yes") {
    const tp = t.replace(new RegExp(`\\b(?:my|our) (?:\\w+ )?(${SING_RE}|${PLUR_RE}) (?:can'?t|cannot|won'?t|will not|isn'?t|is not|aren'?t|are not)[^.,;!]*`, "g"), " ");
    plus_ones = countPlusOnes(tp);
    dietary = parseDietary(t0, plus_ones + 1);
  }
  return { intent, opt_out, plus_ones, dietary, confidence: intent === "unclear" ? 0.5 : 0.9, source: "rules" };
}
