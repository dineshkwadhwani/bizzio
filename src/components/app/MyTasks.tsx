import Link from "next/link";
import { ArrowUpRight, CheckCircle2, ListTodo } from "lucide-react";
import type { MyTask } from "@/lib/my-tasks";

export function MyTasks({ tasks }: { tasks: MyTask[] }) {
  return (
    <section className="card mt-6" aria-labelledby="my-tasks-heading">
      <div className="flex items-center justify-between gap-3">
        <h2 id="my-tasks-heading" className="flex items-center gap-2 text-lg font-semibold text-ink-900">
          <ListTodo size={20} className="text-brand-500" /> My Tasks
        </h2>
        {tasks.length > 0 && <span className="badge bg-amber-100 text-amber-800">{tasks.length} pending</span>}
      </div>
      {tasks.length === 0 ? (
        <p className="mt-3 flex items-center gap-2 text-sm text-ink-500">
          <CheckCircle2 size={18} className="text-green-600" /> You&apos;re all caught up.
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-ink-100">
          {tasks.map((task) => (
            <li key={task.id}>
              <Link href={task.href} className="group flex items-center justify-between gap-3 py-3">
                <span>
                  <span className="block font-medium text-ink-900">{task.title}</span>
                  <span className={`block text-sm ${task.urgent ? "font-medium text-red-600" : "text-ink-500"}`}>{task.detail}</span>
                </span>
                <ArrowUpRight size={18} className="shrink-0 text-ink-300 transition group-hover:text-orange-500" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
