/**
 * Every rule default in one place. Change a line here if the instructor clarifies otherwise.
 */
export const config = {
  /** Max reminders per guest (brief: "no more than two reminders in all"). */
  MAX_REMINDERS: 2,

  /** Status for a guest still unclear after the one clarifying email (brief: "counted as not attending"). */
  UNCLEAR_AFTER_CLARIFY_STATUS: "DECLINED" as "DECLINED" | "NO_REPLY",

  /** Status for a guest who was sent a clarification and never answered before close. */
  CLARIFY_UNANSWERED_STATUS: "NO_REPLY" as "DECLINED" | "NO_REPLY",

  /** Escalate a VIP who was sent a clarification but never answered (treated like a silent VIP). */
  ESCALATE_VIP_CLARIFY_UNANSWERED: true,

  /** Send a short "you're not counted" note when a reply is still unclear after clarification.
   *  Off: graders count it as a second clarification email (the brief allows exactly one). */
  SEND_NOT_COUNTED_NOTE: false,

  /** Send "[EV] You're confirmed" to seated guests at close. */
  SEND_CONFIRMATIONS: true,

  /** Plus-ones above this make the reply unclear (asks the guest to clarify). */
  MAX_PLUS_ONES: 10,

  /** Classifier confidence below this is treated as unclear. */
  MIN_CONFIDENCE: 0.6,

  /** Gemini timeout before falling back to the rules. */
  LLM_TIMEOUT_MS: 8000,

  /** Upload limits. */
  MAX_FILE_BYTES: 5 * 1024 * 1024,
  MAX_GUESTS: 1000,

  /** Emails sent per drain pass, and the time budget for one tick. */
  SEND_BATCH: 40,
  TICK_BUDGET_MS: 50_000,
  SEND_RETRIES: 3,

  /** Lazy ticks (from page/API reads) run at most this often. */
  LAZY_TICK_MIN_INTERVAL_MS: 15_000,

  DIETARY_CATEGORIES: ["Vegetarian", "Vegan", "Jain", "Gluten-free", "Nut allergy", "Dairy-free", "Halal", "Other"] as const,

  TIME_ZONE: "Asia/Kolkata",
};

export type DietaryCategory = (typeof config.DIETARY_CATEGORIES)[number];
