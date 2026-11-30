import type { ModuleKey } from "./permissions";
import { MODULE_KEYS, moduleEnabled } from "./permissions";
import { MODULES, MODULE_ORDER, PERMISSION_MODULES, MODULE_ACCESS_MODULES, BASELINE_FEATURES, permissionMatrix, type ModuleId } from "./modules";

/** Modules every company has regardless of plan. */
export const ALWAYS_ON_MODULES: readonly ModuleId[] = ["platform", "insights", "notifications", "support"];

export type PlanName = "Basic" | "Advanced" | "Pro" | "ProMax";

const BASIC: ModuleKey[] = ["hrms", "time_reporting", "expense", "sales"];
const ADVANCED: ModuleKey[] = [...BASIC, "payroll", "operations"];
const PRO: ModuleKey[] = [...ADVANCED, "finance", "travel_expenses"];
const PROMAX: ModuleKey[] = [...PRO];

/**
 * What each plan includes. Pro is Advanced plus Finance and Travel Expenses (reserved,
 * not built yet); Max Pro is everything, including features added later. The `subscription_plans`
 * feature bundles in the database must match this (see 20261118_plan_modules.sql).
 */
export const PLAN_MODULES: Record<PlanName, readonly ModuleKey[]> = {
  Basic: BASIC,
  Advanced: ADVANCED,
  Pro: PRO,
  ProMax: PROMAX,
};

/** Plan features that are not modules. */
export const PLAN_FEATURES: Record<PlanName, readonly string[]> = {
  Basic: [],
  Advanced: [],
  Pro: ["custom_email_domain"],
  ProMax: ["custom_email_domain"],
};

/** The `feature_bundle` stored on a plan: one boolean per module and feature. */
export function bundleForPlan(plan: PlanName): Record<string, boolean> {
  const bundle: Record<string, boolean> = {};
  for (const key of MODULE_KEYS) bundle[key] = PLAN_MODULES[plan].includes(key);
  bundle.custom_email_domain = PLAN_FEATURES[plan].includes("custom_email_domain");
  return bundle;
}

/** Every sellable module with its display name, for admin screens. */
export const SELLABLE_MODULES: readonly { key: ModuleKey; label: string }[] = MODULE_KEYS.map((key) => ({ key, label: MODULES[key].label }));

/** Plain-language lines for the pricing and landing pages. */
const MODULE_MARKETING: Record<ModuleKey, string> = {
  hrms: "HRMS: employees, attendance and leave",
  time_reporting: "Project timesheets",
  expense: "Expense claims and reimbursement",
  sales: "Leads and daily call reports (DCR)",
  payroll: "Payroll and payslips",
  operations: "Quotations, sales and purchase documents, customers and vendors",
  finance: "Finance: chart of accounts, bank import and reports",
  travel_expenses: "Travel expense management (coming soon)",
};

const PERMISSION_LABELS = new Map<string, string>(permissionMatrix().flatMap((group) => group.permissions.map(({ key, label }) => [key, label] as [string, string])));

/** The sellable module that owns a permission or template switch, or null for always-on modules. */
function sellableModuleOf(key: string): ModuleKey | null {
  const owner = (PERMISSION_MODULES as Record<string, ModuleId>)[key] ?? (MODULE_ACCESS_MODULES as Record<string, ModuleId>)[key];
  return owner && (MODULE_KEYS as readonly string[]).includes(owner) ? (owner as ModuleKey) : null;
}

/** Individual features a plan has switched off inside a module it otherwise includes. */
export function excludedFeatures(bundle: Record<string, any> | null | undefined): string[] {
  const list = bundle?.excluded_features;
  return Array.isArray(list) ? list.filter((key): key is string => typeof key === "string") : [];
}

/** Whether a plan includes a permission: its module is in the plan and the feature was not switched off. */
export function featureEnabled(bundle: Record<string, any> | null | undefined, permission: string): boolean {
  const module = sellableModuleOf(permission);
  if (module && !moduleEnabled(bundle, module)) return false;
  return !excludedFeatures(bundle).includes(permission);
}

/** Permission keys and template switches a company on this plan cannot use. */
export function lockedKeys(bundle: Record<string, any> | null | undefined): string[] {
  const keys = [...Object.keys(PERMISSION_MODULES), ...Object.keys(MODULE_ACCESS_MODULES)];
  return keys.filter((key) => {
    const module = sellableModuleOf(key);
    if (module && !moduleEnabled(bundle, module)) return true;
    return excludedFeatures(bundle).includes(key);
  });
}

/** The permissions a company's templates may not turn on, forced to the given values (default off). */
export function clampToPlan<T extends Record<string, any>>(toggles: T, bundle: Record<string, any> | null | undefined, keep: Record<string, any> = {}): T {
  const result: Record<string, any> = { ...toggles };
  for (const key of lockedKeys(bundle)) result[key] = keep[key] === true;
  return result as T;
}

export type PlanDraft = {
  modules: readonly ModuleKey[];
  excludedFeatures: readonly string[];
  customEmailDomain: boolean;
};

/** Builds the stored bundle from what the platform admin ticked. Unknown keys and features of absent modules are dropped. */
export function bundleFromDraft(draft: PlanDraft): Record<string, any> {
  const bundle: Record<string, any> = {};
  for (const key of MODULE_KEYS) bundle[key] = draft.modules.includes(key);
  bundle.custom_email_domain = draft.customEmailDomain === true;
  bundle.excluded_features = [...new Set(draft.excludedFeatures)]
    .filter((key) => PERMISSION_LABELS.has(key) && sellableModuleOf(key) !== null && draft.modules.includes(sellableModuleOf(key) as ModuleKey))
    .sort();
  return bundle;
}

export function draftFromBundle(bundle: Record<string, any> | null | undefined): PlanDraft {
  return {
    modules: MODULE_KEYS.filter((key) => moduleEnabled(bundle, key)),
    excludedFeatures: excludedFeatures(bundle),
    customEmailDomain: bundle?.custom_email_domain === true,
  };
}

export type PlanChange = {
  modulesLost: ModuleKey[];
  modulesGained: ModuleKey[];
  featuresLost: string[];
  featuresGained: string[];
  emailDomainLost: boolean;
  emailDomainGained: boolean;
};

/** What changes for companies on a plan when its bundle goes from `before` to `after`. */
export function diffBundles(before: Record<string, any> | null | undefined, after: Record<string, any> | null | undefined): PlanChange {
  const had = (bundle: Record<string, any> | null | undefined, key: string) => featureEnabled(bundle, key);
  const permissionKeys = Object.keys(PERMISSION_MODULES).filter((key) => sellableModuleOf(key) !== null);
  const lostModules = MODULE_KEYS.filter((key) => moduleEnabled(before, key) && !moduleEnabled(after, key));
  return {
    modulesLost: lostModules,
    modulesGained: MODULE_KEYS.filter((key) => !moduleEnabled(before, key) && moduleEnabled(after, key)),
    // A feature of a lost module is covered by the module itself.
    featuresLost: permissionKeys.filter((key) => had(before, key) && !had(after, key) && !lostModules.includes(sellableModuleOf(key) as ModuleKey)),
    featuresGained: permissionKeys.filter((key) => !had(before, key) && had(after, key) && moduleEnabled(before, sellableModuleOf(key) as ModuleKey)),
    emailDomainLost: before?.custom_email_domain === true && after?.custom_email_domain !== true,
    emailDomainGained: before?.custom_email_domain !== true && after?.custom_email_domain === true,
  };
}

/** A plan change in words, for the platform admin to confirm. */
export function describePlanChange(change: PlanChange) {
  return {
    gains: [
      ...change.modulesGained.map(moduleLabel),
      ...change.featuresGained.map(featureLabel),
      ...(change.emailDomainGained ? ["Custom email domain"] : []),
    ],
    losses: [
      ...change.modulesLost.map(moduleLabel),
      ...change.featuresLost.map(featureLabel),
      ...(change.emailDomainLost ? ["Custom email domain"] : []),
    ],
  };
}

export const hasLoss = (change: PlanChange) => change.modulesLost.length > 0 || change.featuresLost.length > 0 || change.emailDomainLost;

export const featureLabel = (key: string) => PERMISSION_LABELS.get(key) ?? key;
export const moduleLabel = (key: string) => (key in MODULES ? MODULES[key as ModuleId].label : key);

/** Everything the platform admin can place in a plan, grouped by module, for the plan configuration screen. */
export function planCatalog() {
  const matrix = new Map(permissionMatrix().map((group) => [group.id, group]));
  return MODULE_ORDER.map((id) => {
    const group = matrix.get(id);
    return {
      id,
      label: MODULES[id].label,
      description: MODULES[id].description,
      sellable: (MODULE_KEYS as readonly string[]).includes(id),
      features: (group?.permissions ?? []).map(({ key, label }) => ({ key, label })),
      baseline: BASELINE_FEATURES[id] ?? [],
    };
  });
}

/** What a plan includes, in words, for the pricing and landing pages. Works for old and new bundles. */
export function planFeatureLabels(bundle: Record<string, any> | null | undefined): string[] {
  const excluded = new Set(excludedFeatures(bundle));
  const labels = SELLABLE_MODULES
    .filter(({ key }) => moduleEnabled(bundle, key))
    .map(({ key }) => {
      const missing = Object.keys(PERMISSION_MODULES).filter((p) => sellableModuleOf(p) === key && excluded.has(p)).map(featureLabel);
      return missing.length ? `${MODULE_MARKETING[key]} (without ${missing.join(", ").toLowerCase()})` : MODULE_MARKETING[key];
    });
  if (bundle?.custom_email_domain === true) labels.push("Custom email domain");
  return labels;
}

/** The module each kind of approval belongs to. An unlisted type cannot be decided. */
export const APPROVAL_MODULES: Record<string, ModuleKey> = {
  leave_request: "hrms",
  leave_cancellation: "hrms",
  timesheet: "time_reporting",
  expense_claim: "expense",
};

/**
 * Why a company's plan stops an approval from being decided, or null when it is
 * allowed. Applies to everyone who decides, company admins included.
 */
export function approvalPlanError(
  entityType: string,
  plan: { isActive: boolean; bundle: Record<string, any> } | null,
  requiredPermission: string | null,
): { status: number; message: string } | null {
  const module = APPROVAL_MODULES[entityType];
  if (!module) return { status: 400, message: "This kind of approval cannot be decided here." };
  if (!plan?.isActive || !moduleEnabled(plan.bundle, module)) {
    return { status: 403, message: "This company's plan does not include the module this approval belongs to." };
  }
  if (requiredPermission && !featureEnabled(plan.bundle, requiredPermission)) {
    return { status: 403, message: "Approving this is not part of the company's plan." };
  }
  return null;
}

/** The approval permission a kind of approval needs, if any. */
export const approvalPermission = (entityType: string): string | null =>
  entityType === "leave_request" ? "approve_leave" : entityType === "expense_claim" ? "approve_expenses" : null;

/** The approval types a company's plan lets people see and decide. */
export function allowedApprovalTypes(plan: { isActive: boolean; bundle: Record<string, any> } | null): string[] {
  return Object.keys(APPROVAL_MODULES).filter((type) => approvalPlanError(type, plan, approvalPermission(type)) === null);
}

/** The module that owns each notification type. A type not listed here belongs to no module and is always offered. */
const NOTIFICATION_MODULES: Record<string, ModuleKey> = {
  leave_request_submitted: "hrms",
  timesheet_submitted: "time_reporting",
  timesheet_approval: "time_reporting",
  timesheet_month_end_reminder: "time_reporting",
  timesheet_manager_reminder: "time_reporting",
  expense_claim_submitted: "expense",
  expense_claim_decision: "expense",
  dcr_daily_reminder: "sales",
  dcr_manager_reminder: "sales",
  quotation_email_send: "operations",
  sales_invoice_email_send: "operations",
  purchase_order_email_send: "operations",
};

/** Whether a notification type belongs on the Notification Settings page of a company with this plan. */
export function notificationInPlan(notificationType: string, bundle: Record<string, any> | null | undefined): boolean {
  const module = NOTIFICATION_MODULES[notificationType];
  return !module || moduleEnabled(bundle, module);
}
