export type Guest = {
  guest_id: string;
  name: string;
  email: string;
  vip: boolean;
  row: number; // 1-based Excel row, for error messages
};

export type EventInfo = {
  event_id: string;
  event_name: string;
  venue_capacity: number;
  host_email: string;
  reminder_gap_minutes: number;
  rsvp_window_minutes: number;
};

/** A reply received from a guest, `minute` minutes after the first email went out. */
export type GuestReply = {
  guest_id?: string;
  email?: string;
  minute: number;
  text: string;
};

export type Intent = "YES" | "NO" | "MAYBE" | "UNCLEAR";

export type ParsedReply = {
  intent: Intent;
  optOut: boolean;
  plusOnes: number;
  dietary: Record<string, number>;
};

export type EmailKind =
  | "INVITE"
  | "REMINDER"
  | "CLARIFICATION"
  | "WAITLIST"
  | "ESCALATION"
  | "FINAL_HEADCOUNT"
  | "INPUT_ERROR";

export type Email = {
  minute: number;
  to: string;
  subject: string;
  body: string;
  kind: EmailKind;
  guest_id?: string;
};

export type FinalStatus = "ATTENDING" | "DECLINED" | "WAITLISTED" | "NO_REPLY";

export type GuestResult = {
  guest_id: string;
  name: string;
  email: string;
  vip: boolean;
  status: FinalStatus;
  seats: number;
  requested_seats: number;
  plus_ones: number;
  dietary: Record<string, number>;
  opted_out: boolean;
  reminders_sent: number;
  clarification_sent: boolean;
  escalated: boolean;
  note: string;
  replies: { minute: number; text: string; interpreted: string }[];
};

export type RunResult =
  | {
      ok: true;
      status: "COMPLETED";
      event: EventInfo;
      guests: GuestResult[];
      total_headcount: number;
      venue_capacity: number;
      dietary_summary: Record<string, number>;
      escalations: string[];
      final_headcount_email: Email;
      final_report: string;
      emails: Email[];
      warnings: string[];
    }
  | {
      ok: false;
      status: "INVALID_INPUT";
      errors: string[];
      warnings: string[];
      host_email: string | null;
      emails: Email[];
      guest_emails_sent: 0;
    };
