import { SupportTicketManager } from "@/components/support/SupportTicketManager";

export const revalidate = 0;

export default function SuperadminSupportPage() {
  return (
    <div>
      <h1 className="text-2xl font-bold text-ink-900">Support Tickets</h1>
      <p className="mt-1 text-sm text-ink-500">Bugs and enhancement requests from all companies. Select a ticket to update its status.</p>
      <div className="mt-6"><SupportTicketManager /></div>
    </div>
  );
}
