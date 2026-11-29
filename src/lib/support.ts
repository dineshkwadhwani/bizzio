export const TICKET_TYPES = ["bug", "enhancement"] as const;
export type TicketType = (typeof TICKET_TYPES)[number];

export const TICKET_TYPE_LABELS: Record<TicketType, string> = {
  bug: "Bug",
  enhancement: "Enhancement",
};

export const TICKET_STATUSES = ["open", "triaged", "in_progress", "resolved", "closed", "reopened", "wont_fix"] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const STATUS_LABELS: Record<TicketStatus, string> = {
  open: "Open",
  triaged: "Triaged",
  in_progress: "In Progress",
  resolved: "Resolved",
  closed: "Closed",
  reopened: "Reopened",
  wont_fix: "Won't Fix",
};

export const STATUS_BADGES: Record<TicketStatus, string> = {
  open: "bg-blue-100 text-blue-800",
  triaged: "bg-purple-100 text-purple-800",
  in_progress: "bg-amber-100 text-amber-800",
  resolved: "bg-green-100 text-green-800",
  closed: "bg-ink-100 text-ink-600",
  reopened: "bg-red-100 text-red-800",
  wont_fix: "bg-ink-100 text-ink-600",
};

/** Mirrors support_ticket_transition_allowed() in the database, which enforces it. */
export const STATUS_TRANSITIONS: Record<TicketStatus, TicketStatus[]> = {
  open: ["triaged", "wont_fix"],
  triaged: ["in_progress", "wont_fix"],
  in_progress: ["resolved", "triaged", "wont_fix"],
  resolved: ["closed", "reopened"],
  closed: ["reopened"],
  reopened: ["triaged", "in_progress", "wont_fix"],
  wont_fix: ["reopened"],
};

export function formatTicketNumber(ticketNumber: number | string) {
  return `SUP-${String(ticketNumber).padStart(4, "0")}`;
}
