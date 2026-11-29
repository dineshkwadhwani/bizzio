"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import { formatDate } from "@/lib/utils";
import {
  STATUS_BADGES,
  STATUS_LABELS,
  STATUS_TRANSITIONS,
  TICKET_STATUSES,
  TICKET_TYPES,
  TICKET_TYPE_LABELS,
  formatTicketNumber,
  type TicketStatus,
  type TicketType,
} from "@/lib/support";

type AdminTicket = {
  id: string;
  ticket_number: number;
  ticket_type: TicketType;
  title: string;
  description: string;
  status: TicketStatus;
  status_note: string | null;
  created_at: string;
  companies: { name: string } | null;
  creator: { email: string } | null;
};

export function SupportTicketManager() {
  const [tickets, setTickets] = useState<AdminTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [nextStatus, setNextStatus] = useState<TicketStatus | "">("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const params = new URLSearchParams();
    if (statusFilter) params.set("status", statusFilter);
    if (typeFilter) params.set("type", typeFilter);
    const response = await fetch(`/api/superadmin/support/tickets?${params}`, { cache: "no-store" });
    const result = await response.json().catch(() => ({}));
    if (response.ok) { setTickets(result.tickets ?? []); setError(null); }
    else setError(typeof result.error === "string" ? result.error : "Could not load tickets.");
    setLoading(false);
  }, [statusFilter, typeFilter]);

  useEffect(() => { void load(); }, [load]);

  function open(ticket: AdminTicket) {
    setOpenId(openId === ticket.id ? null : ticket.id);
    setNextStatus("");
    setNote("");
    setError(null);
  }

  async function update(ticket: AdminTicket) {
    if (!nextStatus) return;
    setSaving(true);
    setError(null);
    const response = await fetch(`/api/superadmin/support/tickets/${ticket.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: nextStatus, note: note.trim() || undefined }),
    });
    const result = await response.json().catch(() => ({}));
    setSaving(false);
    if (!response.ok) { setError(typeof result.error === "string" ? result.error : "Could not update the ticket."); return; }
    setOpenId(null);
    void load();
  }

  return (
    <div>
      <div className="flex flex-wrap gap-3">
        <select className="input" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} aria-label="Filter by status">
          <option value="">All statuses</option>
          {TICKET_STATUSES.map((status) => <option key={status} value={status}>{STATUS_LABELS[status]}</option>)}
        </select>
        <select className="input" value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)} aria-label="Filter by type">
          <option value="">All types</option>
          {TICKET_TYPES.map((type) => <option key={type} value={type}>{TICKET_TYPE_LABELS[type]}</option>)}
        </select>
      </div>
      {error && <p role="alert" className="mt-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      <div className="card mt-4 overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="border-b border-ink-100 text-left text-ink-500">
            <tr>
              <th className="px-4 py-3">Ticket</th>
              <th className="px-4 py-3">Type</th>
              <th className="px-4 py-3">Company</th>
              <th className="px-4 py-3">Raised by</th>
              <th className="px-4 py-3">Raised</th>
              <th className="px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody>
            {tickets.map((ticket) => (
              <Fragment key={ticket.id}>
                <tr onClick={() => open(ticket)} className="cursor-pointer border-b border-ink-50 hover:bg-ink-50/60">
                  <td className="px-4 py-3"><span className="text-xs font-semibold text-ink-400">{formatTicketNumber(ticket.ticket_number)}</span><br /><span className="font-medium text-ink-900">{ticket.title}</span></td>
                  <td className="px-4 py-3">{TICKET_TYPE_LABELS[ticket.ticket_type]}</td>
                  <td className="px-4 py-3">{ticket.companies?.name ?? "—"}</td>
                  <td className="px-4 py-3 break-all">{ticket.creator?.email ?? "—"}</td>
                  <td className="px-4 py-3 text-ink-500">{formatDate(ticket.created_at)}</td>
                  <td className="px-4 py-3"><span className={`badge ${STATUS_BADGES[ticket.status]}`}>{STATUS_LABELS[ticket.status]}</span></td>
                </tr>
                {openId === ticket.id && (
                  <tr className="border-b border-ink-50 bg-ink-50/40">
                    <td colSpan={6} className="px-4 py-4">
                      <p className="whitespace-pre-wrap text-sm text-ink-700">{ticket.description}</p>
                      {ticket.status_note && <p className="mt-2 text-sm text-ink-500">Latest note: {ticket.status_note}</p>}
                      <div className="mt-4 flex flex-wrap items-end gap-3">
                        <label>
                          <span className="label">Move to</span>
                          <select className="input mt-1" value={nextStatus} onChange={(event) => setNextStatus(event.target.value as TicketStatus)}>
                            <option value="">Select status</option>
                            {STATUS_TRANSITIONS[ticket.status].map((status) => <option key={status} value={status}>{STATUS_LABELS[status]}</option>)}
                          </select>
                        </label>
                        <label className="min-w-64 flex-1">
                          <span className="label">Note {nextStatus === "wont_fix" ? "(required)" : "(optional, visible to the submitter)"}</span>
                          <input className="input mt-1 w-full" value={note} maxLength={2000} onChange={(event) => setNote(event.target.value)} />
                        </label>
                        <button type="button" className="btn-primary" disabled={!nextStatus || saving || (nextStatus === "wont_fix" && !note.trim())} onClick={() => void update(ticket)}>{saving ? "Saving…" : "Update status"}</button>
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
            {!loading && !tickets.length && <tr><td colSpan={6} className="px-4 py-8 text-center text-ink-400">No tickets found.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
