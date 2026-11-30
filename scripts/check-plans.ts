import { readFileSync } from "node:fs";
import { join } from "node:path";
import { allowedApprovalTypes, approvalPlanError, describePlanChange, notificationInPlan, bundleForPlan, bundleFromDraft, clampToPlan, diffBundles, draftFromBundle, featureEnabled, hasLoss, lockedKeys, planFeatureLabels, PLAN_MODULES, type PlanName } from "../src/lib/plans";
import { moduleEnabled } from "../src/lib/permissions";

let failures = 0;
const check = (name: string, ok: boolean) => {
  if (!ok) failures += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}`);
};

// 1. The plan migration must carry exactly the bundles defined in plans.ts.
const sql = readFileSync(join(process.cwd(), "supabase", "migrations", "20261118_plan_modules.sql"), "utf8");
const sqlBundles = new Map<string, Record<string, boolean>>();
for (const match of sql.matchAll(/'(\{[^']*\})'::jsonb\s*where lower\(name\)\s*(?:=|in)\s*\(?'([^']+)'/g)) {
  sqlBundles.set(match[2].toLowerCase(), JSON.parse(match[1]));
}
const sameBundle = (a: Record<string, boolean> | undefined, b: Record<string, boolean>) =>
  !!a && Object.keys(b).length === Object.keys(a).length && Object.entries(b).every(([k, v]) => a[k] === v);
for (const [plan, sqlName] of [["Basic", "basic"], ["Advanced", "advanced"], ["Pro", "pro"], ["ProMax", "promax"]] as const) {
  check(`migration bundle matches plans.ts: ${plan}`, sameBundle(sqlBundles.get(sqlName), bundleForPlan(plan)));
}

// 2. Plans only ever grow, and Finance starts at Pro.
const order: PlanName[] = ["Basic", "Advanced", "Pro", "ProMax"];
for (let i = 1; i < order.length; i += 1) {
  check(`${order[i]} includes everything in ${order[i - 1]}`, PLAN_MODULES[order[i - 1]].every((m) => PLAN_MODULES[order[i]].includes(m)));
}
check("Finance starts at Pro", order.filter((p) => PLAN_MODULES[p].includes("finance")).join() === "Pro,ProMax");
check("Operations and Payroll start at Advanced", !PLAN_MODULES.Basic.includes("operations") && PLAN_MODULES.Advanced.includes("operations") && PLAN_MODULES.Advanced.includes("payroll"));

// 3. Old (unmigrated) and new bundles resolve to the same modules.
const legacyBasic = { hr: true, dcr: false, expense: false, finance: false, timesheets: false };
check("legacy Basic: HRMS only", moduleEnabled(legacyBasic, "hrms") && !moduleEnabled(legacyBasic, "sales") && !moduleEnabled(legacyBasic, "time_reporting"));
const legacyProMax = { hr: true, dcr: true, expense: true, finance: true, payroll: true, timesheets: true };
check("legacy ProMax keeps everything it had", (["hrms", "sales", "expense", "operations", "finance", "payroll", "time_reporting"] as const).every((m) => moduleEnabled(legacyProMax, m)));
check("new Basic has no Operations or Finance", !moduleEnabled(bundleForPlan("Basic"), "operations") && !moduleEnabled(bundleForPlan("Basic"), "finance"));

// 4. Plan labels.
check("Basic labels exclude Payroll", !planFeatureLabels(bundleForPlan("Basic")).some((l) => /payroll/i.test(l)));
check("Pro labels include custom email domain", planFeatureLabels(bundleForPlan("Pro")).includes("Custom email domain"));

// 5. Feature-level plan configuration.
const salesNoDcr = bundleFromDraft({ modules: ["hrms", "sales"], excludedFeatures: ["submit_dcr", "operations_vendors", "not_a_real_key"], customEmailDomain: false });
check("excluded features of absent modules and unknown keys are dropped", JSON.stringify(salesNoDcr.excluded_features) === JSON.stringify(["submit_dcr"]));
check("an excluded feature is off, its siblings stay on", !featureEnabled(salesNoDcr, "submit_dcr") && featureEnabled(salesNoDcr, "manage_leads"));
check("features of a module the plan lacks are off", !featureEnabled(salesNoDcr, "operations_vendors"));
check("a bundle without exclusions excludes nothing", featureEnabled(bundleForPlan("Advanced"), "operations_vendors"));
check("locked keys cover absent modules, their switches and excluded features", (() => {
  const locked = new Set(lockedKeys(salesNoDcr));
  return locked.has("access_finance") && locked.has("operations_vendors") && locked.has("submit_dcr") && !locked.has("manage_leads") && !locked.has("access_sales");
})());
check("clampToPlan forces locked keys off but keeps a stored value", (() => {
  const clamped = clampToPlan({ submit_dcr: true, manage_leads: true, operations_vendors: true }, salesNoDcr, { operations_vendors: true });
  return clamped.submit_dcr === false && clamped.manage_leads === true && clamped.operations_vendors === true;
})());
check("draft round-trips through the stored bundle", JSON.stringify(draftFromBundle(salesNoDcr)) === JSON.stringify({ modules: ["hrms", "sales"], excludedFeatures: ["submit_dcr"], customEmailDomain: false }));
check("removing a feature is a loss, adding one is not", (() => {
  const full = bundleForPlan("Basic");
  const loss = diffBundles(full, salesNoDcr);
  const gain = diffBundles(salesNoDcr, bundleForPlan("Basic"));
  return hasLoss(loss) && loss.featuresLost.includes("submit_dcr") && !hasLoss(gain) && gain.featuresGained.includes("submit_dcr");
})());
check("removing a module reports the module, not each of its features", (() => {
  const change = diffBundles(bundleForPlan("Advanced"), bundleForPlan("Basic"));
  return change.modulesLost.includes("operations") && change.modulesLost.includes("payroll") && !change.featuresLost.some((key) => key.startsWith("operations_"));
})());
check("an unchanged plan has no loss", !hasLoss(diffBundles(bundleForPlan("Pro"), bundleForPlan("Pro"))));
check("plan labels mention excluded features", planFeatureLabels(salesNoDcr).some((label) => /without/i.test(label)));

// 6. Approvals are refused when the plan does not cover them.
const planOf = (bundle: Record<string, any>, isActive = true) => ({ isActive, bundle });
const noTime = bundleFromDraft({ modules: ["hrms", "expense"], excludedFeatures: ["approve_expenses"], customEmailDomain: false });
check("approval allowed when the module is in the plan", approvalPlanError("leave_request", planOf(bundleForPlan("Basic")), "approve_leave") === null);
check("timesheet approval refused when Time Reporting is not in the plan", approvalPlanError("timesheet", planOf(noTime), null)?.status === 403);
check("expense approval refused when the approval feature is excluded", approvalPlanError("expense_claim", planOf(noTime), "approve_expenses")?.status === 403);
check("approval refused for an inactive plan or no plan", approvalPlanError("leave_request", planOf(bundleForPlan("Basic"), false), "approve_leave")?.status === 403 && approvalPlanError("leave_request", null, null)?.status === 403);
check("an unknown approval type is refused", approvalPlanError("something_else", planOf(bundleForPlan("ProMax")), null)?.status === 400);
check("the approval lists only offer types the plan covers", (() => {
  const types = allowedApprovalTypes(planOf(noTime)).sort().join();
  return types === "leave_cancellation,leave_request" && allowedApprovalTypes(null).length === 0;
})());

check("notification types follow the plan's modules", notificationInPlan("dcr_daily_reminder", bundleForPlan("Basic")) && !notificationInPlan("quotation_email_send", bundleForPlan("Basic")) && notificationInPlan("quotation_email_send", bundleForPlan("Advanced")) && notificationInPlan("some_future_type", bundleForPlan("Basic")) && !notificationInPlan("leave_request_submitted", bundleFromDraft({ modules: ["sales"], excludedFeatures: [], customEmailDomain: false })));

check("plan change in words: upgrade gains, downgrade loses", (() => {
  const up = describePlanChange(diffBundles(bundleForPlan("Basic"), bundleForPlan("Pro")));
  const down = describePlanChange(diffBundles(bundleForPlan("Pro"), bundleForPlan("Basic")));
  return up.gains.includes("Finance") && up.gains.includes("Operations") && up.gains.includes("Custom email domain") && up.losses.length === 0
    && down.losses.includes("Finance") && down.losses.includes("Custom email domain") && down.gains.length === 0;
})());
check("moving between identical plans changes nothing", (() => { const none = describePlanChange(diffBundles(bundleForPlan("Pro"), bundleForPlan("ProMax"))); return none.gains.length === 0 && none.losses.length === 0; })());

if (failures) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log("\nAll plan checks passed.");
