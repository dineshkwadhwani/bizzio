import Link from "next/link";
import { visibleInsightReports } from "@/lib/insights";
import { loadInsightContext } from "@/lib/insights-access";
import { MODULES, MODULE_ORDER } from "@/lib/modules";

export const revalidate = 0;

export default async function InsightsPage() {
  const context = await loadInsightContext();
  if (!context) return <div className="card p-6 text-sm text-ink-500">Please sign in to view reports.</div>;

  const reports = visibleInsightReports(context);
  const groups = MODULE_ORDER
    .map((id) => ({ id, reports: reports.filter((report) => report.module === id) }))
    .filter((group) => group.reports.length);

  return (
    <div>
      <h1 className="text-2xl font-bold text-ink-900">Insights</h1>
      <p className="mt-1 text-sm text-ink-500">Every report available to you, grouped by the module that owns it.</p>
      <div className="mt-6 space-y-8">
        {groups.map((group) => (
          <section key={group.id}>
            <h2 className="text-xs font-semibold uppercase tracking-wide text-ink-400">{MODULES[group.id].label}</h2>
            <div className="mt-3 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {group.reports.map((report) => (
                <Link key={report.href} href={report.href} className="card hover:border-brand-300">
                  <p className="font-semibold text-ink-900">{report.label}</p>
                  <p className="mt-1 text-sm text-ink-500">{report.description}</p>
                </Link>
              ))}
            </div>
          </section>
        ))}
        {!groups.length && <div className="card text-sm text-ink-500">No reports are available to you. Ask your administrator to enable report permissions.</div>}
      </div>
    </div>
  );
}
