"use client";

import { useCallback, useEffect, useState } from "react";
import { formatDate, formatDateTime } from "@/lib/utils";
import {
  STATUS_BADGES,
  STATUS_LABELS,
  TICKET_TYPES,
  TICKET_TYPE_LABELS,
  formatTicketNumber,
  type TicketStatus,
  type TicketType,
} from "@/lib/support";

type Ticket = {
  id: string;
  ticket_number: number;
  ticket_type: TicketType;
  title: string;
  description: string;
  status: TicketStatus;
  status_note: string | null;
  created_at: string;
};

type HistoryRow = { id: string; from_status: TicketStatus | null; to_status: TicketStatus; note: string | null; created_at: string };

export function MyTickets() {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<{ ticket_type: TicketType; title: string; description: string }>({ ticket_type: "bug", title: "", description: "" });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [history, setHistory] = useState<Record<string, HistoryRow[]>>({});

  const load = useCallback(async () => {
    const response = await fetch("/api/support/tickets", { cache: "no-store" });
    const result = await response.json().catch(() => ({}));
    if (response.ok) setTickets(result.tickets ?? []);
    else setError(typeof result.error === "string" ? result.error : "Could not load your tickets.");
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    const response = await fetch("/api/support/tickets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    const result = await response.json().catch(() => ({}));
    setSubmitting(false);
    if (!response.ok) {
      setError(typeof result.error === "string" ? result.error : "Could not create the ticket.");
      return;
    }
    setNotice(`Ticket ${formatTicketNumber(result.ticket.ticket_number)} created.`);
    setForm({ ticket_type: form.ticket_type, title: "", description: "" });
    void load();
  }

  async function toggle(ticket: Ticket) {
    if (expanded === ticket.id) { setExpanded(null); return; }
    setExpanded(ticket.id);
    if (history[ticket.id]) return;
    const response = await fetch(`/api/support/tickets/${ticket.id}`, { cache: "no-store" });
    const result = await response.json().catch(() => ({}));
    if (response.ok) setHistory((current) => ({ ...current, [ticket.id]: result.ticket.support_ticket_history ?? [] }));
  }

  return (
    <div className="space-y-8">
      <form onSubmit={submit} className="card space-y-4">
        <h2 className="text-lg font-semibold text-ink-900">Raise a ticket</h2>
        <div>
          <span className="label">Type</span>
          <div className="mt-1 flex gap-2">
            {TICKET_TYPES.map((type) => (
              <button key={type} type="button" onClick={() => setForm({ ...form, ticket_type: type })} className={form.ticket_type === type ? "btn-primary" : "btn-secondary"}>
                {TICKET_TYPE_LABELS[type]}
              </button>
            ))}
          </div>
        </div>
        <label className="block">
          <span className="label">Title</span>
          <input className="input mt-1 w-full" value={form.title} maxLength={200} required onChange={(event) => setForm({ ...form, title: event.target.value })} placeholder="Short summary" />
        </label>
        <label className="block">
          <span className="label">Description</span>
          <textarea className="input mt-1 min-h-32 w-full" value={form.description} maxLength={5000} required onChange={(event) => setForm({ ...form, description: event.target.value })} placeholder={form.ticket_type === "bug" ? "What happened, what you expected, and the steps to reproduce it." : "What would you like added or improved, and why?"} />
        </label>
        {error && <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
        {notice && <p className="rounded-lg bg-green-50 px-4 py-3 text-sm text-green-700">{notice}</p>}
        <button type="submit" className="btn-primary" disabled={submitting}>{submitting ? "Submitting…" : "Submit ticket"}</button>
      </form>

      <section>
        <h2 className="text-lg font-semibold text-ink-900">My tickets</h2>
        <div className="mt-3 space-y-3">
          {loading && <div className="card text-sm text-ink-500">Loading…</div>}
          {!loading && !tickets.length && <div className="card text-sm text-ink-500">You have not raised any tickets yet.</div>}
          {tickets.map((ticket) => (
            <div key={ticket.id} className="card">
              <button type="button" onClick={() => void toggle(ticket)} className="flex w-full flex-wrap items-start justify-between gap-3 text-left">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-ink-400">{formatTicketNumber(ticket.ticket_number)} · {TICKET_TYPE_LABELS[ticket.ticket_type]} · {formatDate(ticket.created_at)}</p>
                  <p className="mt-1 font-semibold text-ink-900">{ticket.title}</p>
                </div>
                <span className={`badge ${STATUS_BADGES[ticket.status]}`}>{STATUS_LABELS[ticket.status]}</span>
              </button>
              {ticket.status_note && <p className="mt-2 rounded-lg bg-ink-50 px-3 py-2 text-sm text-ink-600">Latest update: {ticket.status_note}</p>}
              {expanded === ticket.id && (
                <div className="mt-4 space-y-3 border-t border-ink-100 pt-4">
                  <p className="whitespace-pre-wrap text-sm text-ink-700">{ticket.description}</p>
                  <ol className="space-y-1 text-xs text-ink-500">
                    {(history[ticket.id] ?? []).map((row) => (
                      <li key={row.id}>
                        {formatDateTime(row.created_at)} UTC — {row.from_status ? `${STATUS_LABELS[row.from_status]} → ` : ""}{STATUS_LABELS[row.to_status]}{row.note ? ` (${row.note})` : ""}
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
