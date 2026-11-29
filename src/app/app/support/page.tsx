import { MyTickets } from "@/components/support/MyTickets";

export const revalidate = 0;

export default function EmployeeSupportPage() {
  return (
    <div className="max-w-3xl">
      <h1 className="text-2xl font-bold text-ink-900">Support</h1>
      <p className="mt-1 text-sm text-ink-500">Report a bug or request an enhancement. You can follow the progress of your tickets below.</p>
      <div className="mt-6"><MyTickets /></div>
    </div>
  );
}
