"use client";

import { useEffect, useState } from "react";
import { BackButton } from "@/components/layout/BackButton";
import { completePermissionSet, MODULE_ACCESS, PERMISSION_GROUPS } from "@/lib/permissions";
import { PermissionMatrix } from "@/components/admin/PermissionMatrix";

const PERMISSION_LABELS: Record<string, string> = Object.fromEntries([
  ...MODULE_ACCESS.map(({ key, label }) => [key, label]),
  ...PERMISSION_GROUPS.flatMap((group) => group.permissions.map(([key, label]) => [key, label])),
]);

export default function PermissionTemplatesPage() {
  const [templates, setTemplates] = useState<any[]>([]);
  const [locked, setLocked] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [toggles, setToggles] = useState<Record<string, boolean>>(() => completePermissionSet({}));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editToggles, setEditToggles] = useState<Record<string, boolean>>({});
  const [editError, setEditError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  async function load() {
    const response = await fetch("/api/admin/permission-templates", { cache: "no-store" });
    const result = await response.json();
    if (!response.ok) {
      setLoadError(result.error ?? "Could not load permission templates.");
      return;
    }
    setLoadError(null);
    setTemplates(result.templates ?? []);
    setLocked(result.locked ?? []);
  }
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    const response = await fetch("/api/admin/permission-templates", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: name.trim(), toggles })
    });
    const result = await response.json();
    if (!response.ok) {
      setSaveError(result.error ?? "Could not create the template.");
      return;
    }
    setSaveError(null);
    setName("");
    setToggles(completePermissionSet({}));
    await load();
  }

  function startEdit(template: any) {
    setEditingId(template.id);
    setEditName(template.name);
    setEditToggles(completePermissionSet(template.toggles ?? {}));
    setEditError(null);
  }

  async function saveEdit(templateId: string) {
    if (!editName.trim()) {
      setEditError("Template name is required.");
      return;
    }
    const response = await fetch("/api/admin/permission-templates", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: templateId, name: editName.trim(), toggles: editToggles })
    });
    const result = await response.json();
    if (!response.ok) {
      setEditError(result.error ?? "Could not save the permission template.");
      return;
    }
    setEditingId(null);
    load();
  }

  return (
    <div>
      <BackButton href="/admin/dashboard" label="Back to Dashboard" />
      <h1 className="text-2xl font-bold text-ink-900">Permission Templates</h1>
      <p className="mt-1 text-sm text-ink-500">
        Each title uses one template. Switch a module on to give everyone with that title access to it, then choose what they can do inside it. Anything marked &quot;Not in your plan&quot; is part of a package you have not subscribed to.
      </p>
      {loadError && <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">Could not load permission templates: {loadError}</p>}

      <form onSubmit={add} className="card mt-6 space-y-4">
        <div>
          <label className="label">Template Name</label>
          <input className="input max-w-xs" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <PermissionMatrix toggles={toggles} onChange={(key, enabled) => setToggles((prev) => ({ ...prev, [key]: enabled }))} columns="sm:grid-cols-3" locked={locked} />
        {saveError && <p className="text-sm text-red-600">Could not create the template: {saveError}</p>}
        <button className="btn-primary">Save Template</button>
      </form>

      <div className="mt-6 grid gap-4">
        {templates.map((t) => (
          <div key={t.id} className="card">
            {editingId === t.id ? (
              <div className="space-y-4">
                <div>
                  <label className="label" htmlFor={`edit-template-name-${t.id}`}>Template Name</label>
                  <input id={`edit-template-name-${t.id}`} className="input" value={editName} onChange={(e) => setEditName(e.target.value)} />
                </div>
                <PermissionMatrix toggles={editToggles} onChange={(key, enabled) => setEditToggles((prev) => ({ ...prev, [key]: enabled }))} locked={locked} />
                {editError && <p className="text-sm text-red-600">{editError}</p>}
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn-primary" onClick={() => void saveEdit(t.id)}>Save Changes</button>
                  <button type="button" className="btn-secondary" onClick={() => setEditingId(null)}>Cancel</button>
                </div>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <h3 className="font-semibold text-ink-900">{t.name}</h3>
                  <button type="button" className="btn-secondary px-3 py-1.5 text-sm" onClick={() => startEdit(t)}>Edit</button>
                </div>
                <div className="mt-2 flex flex-wrap gap-1">
                  {Object.entries(t.toggles ?? {}).filter(([, v]) => v).map(([k]) => (
                    <span key={k} className="badge bg-ink-100 text-ink-600">{PERMISSION_LABELS[k] ?? k}</span>
                  ))}
                </div>
              </>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
