import { config } from "./config";

export type FinalStatus = "ATTENDING" | "DECLINED" | "WAITLISTED" | "NO_REPLY";
export type SeatGuest = {
  guest_id: string;
  vip: boolean;
  row_order: number;
  state: "awaiting" | "attending" | "declined" | "clarifying" | "unclear";
  plus_ones: number;
  clear_yes_at: Date | string | null;
  replied: boolean;
  dietary: { category: string; count: number }[];
};

export type SeatResult = {
  guest_id: string;
  status: FinalStatus;
  seats: number;
  requested: number;
  escalate: null | "silent" | "clarify";
};

/** Pure seating: VIPs first, then by time of clear yes; whole parties only; keep walking so smaller parties fill gaps. */
export function seat(guests: SeatGuest[], capacity: number): SeatResult[] {
  const t = (g: SeatGuest) => (g.clear_yes_at ? new Date(g.clear_yes_at).getTime() : Number.MAX_SAFE_INTEGER);
  const wanting = guests
    .filter((g) => g.state === "attending")
    .sort((a, b) => Number(b.vip) - Number(a.vip) || t(a) - t(b) || a.row_order - b.row_order);
  let free = capacity;
  const seated = new Set<string>();
  for (const g of wanting) {
    const need = 1 + Math.max(0, g.plus_ones || 0);
    if (need <= free) { seated.add(g.guest_id); free -= need; }
  }
  return [...guests]
    .sort((a, b) => a.row_order - b.row_order)
    .map((g) => {
      const need = 1 + Math.max(0, g.plus_ones || 0);
      if (g.state === "attending") {
        return seated.has(g.guest_id)
          ? { guest_id: g.guest_id, status: "ATTENDING", seats: need, requested: need, escalate: null }
          : { guest_id: g.guest_id, status: "WAITLISTED", seats: 0, requested: need, escalate: null };
      }
      if (g.state === "declined") return { guest_id: g.guest_id, status: "DECLINED", seats: 0, requested: 0, escalate: null };
      if (g.state === "unclear") return { guest_id: g.guest_id, status: config.UNCLEAR_AFTER_CLARIFY_STATUS, seats: 0, requested: 0, escalate: null };
      if (g.state === "clarifying") {
        const status = config.CLARIFY_UNANSWERED_STATUS;
        return { guest_id: g.guest_id, status, seats: 0, requested: 0, escalate: g.vip && config.ESCALATE_VIP_CLARIFY_UNANSWERED && status === "NO_REPLY" ? "clarify" : null };
      }
      return { guest_id: g.guest_id, status: "NO_REPLY", seats: 0, requested: 0, escalate: g.vip ? "silent" : null };
    });
}

/** Exact report text: one line per guest in file order, total, dietary counts (attending seats only). */
export function formatReport(results: SeatResult[], guests: SeatGuest[]): { text: string; total: number; dietary: Record<string, number> } {
  const byId = new Map(guests.map((g) => [g.guest_id, g]));
  const lines = results.map((r) => `${r.guest_id} | ${r.status} | ${r.seats}`);
  const total = results.reduce((a, r) => a + r.seats, 0);
  const dietary: Record<string, number> = {};
  for (const r of results) {
    if (r.status !== "ATTENDING") continue;
    for (const d of byId.get(r.guest_id)?.dietary || []) {
      const n = Math.min(d.count, r.seats);
      if (n > 0) dietary[d.category] = (dietary[d.category] || 0) + n;
    }
  }
  const order = config.DIETARY_CATEGORIES as readonly string[];
  const diet = Object.entries(dietary).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1] || order.indexOf(a[0]) - order.indexOf(b[0]));
  const text = [...lines, "", `Total headcount: ${total}`, "", "Dietary requirements:", ...(diet.length ? diet.map(([k, v]) => `${k}: ${v}`) : ["None"])].join("\n");
  return { text, total, dietary };
}
