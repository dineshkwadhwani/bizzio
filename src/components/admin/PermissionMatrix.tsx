"use client";

import { permissionMatrix } from "@/lib/modules";

const MATRIX = permissionMatrix();

/** The permission checkboxes, grouped by module with the features everyone gets listed read-only. */
export function PermissionMatrix({
  toggles,
  onChange,
  columns = "sm:grid-cols-2",
  locked = [],
}: {
  toggles: Record<string, boolean>;
  onChange: (key: string, enabled: boolean) => void;
  columns?: string;
  /** Keys the company's plan does not include: shown disabled. */
  locked?: string[];
}) {
  const lockedSet = new Set(locked);
  const notInPlan = <span className="ml-1 rounded bg-ink-100 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-ink-500">Not in your plan</span>;
  return (
    <div className="space-y-4 text-sm">
      {MATRIX.map((group) => (
        <fieldset key={group.id} className="rounded-lg border border-ink-100 p-3">
          <legend className="px-1 font-semibold text-ink-800">
            {group.label}
            {group.access.length > 0 && group.access.every((item) => lockedSet.has(item.key)) && notInPlan}
          </legend>
          <p className="text-xs text-ink-400">{group.description}</p>
          {group.access.length > 0 && (
            <div className="mt-2 space-y-2 rounded-lg bg-brand-50/50 p-2">
              {group.access.map((item) => (
                <label key={item.key} className={`flex items-start gap-2 font-medium text-ink-800 ${lockedSet.has(item.key) ? "opacity-60" : ""}`}>
                  <input type="checkbox" disabled={lockedSet.has(item.key)} checked={!!toggles[item.key]} onChange={(event) => onChange(item.key, event.target.checked)} />
                  <span>{item.label}{lockedSet.has(item.key) && notInPlan}</span>
                </label>
              ))}
              <p className="text-xs font-normal text-ink-500">Everyone with a title that uses this template gets this access. The permissions below only take effect when it is on.</p>
            </div>
          )}
          {group.permissions.length > 0 && (
            <div className={`mt-2 grid grid-cols-1 gap-2 ${columns}`}>
              {group.permissions.map((permission) => (
                <label key={permission.key} className={`flex items-start gap-2 ${lockedSet.has(permission.key) ? "opacity-60" : ""}`}>
                  <input type="checkbox" disabled={lockedSet.has(permission.key)} checked={!!toggles[permission.key]} onChange={(event) => onChange(permission.key, event.target.checked)} />
                  <span>{permission.label}{lockedSet.has(permission.key) && notInPlan}</span>
                </label>
              ))}
            </div>
          )}
          {group.baseline.length > 0 && (
            <p className="mt-3 text-xs text-ink-500">
              <span className="font-medium text-ink-600">Included for everyone:</span> {group.baseline.join(" · ")}
            </p>
          )}
        </fieldset>
      ))}
    </div>
  );
}
