import { readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { MODULES, MODULE_ORDER, ROUTE_RULES, moduleForRoute, ruleForRoute, type ModuleId } from "../src/lib/modules";
import { INSIGHT_REPORTS } from "../src/lib/insights";

const appDir = join(process.cwd(), "src", "app");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

const routes = walk(appDir)
  .filter((file) => /(^|[\\/])(page\.tsx|route\.ts)$/.test(file))
  .map((file) => {
    const parts = relative(appDir, file).split(sep).slice(0, -1).filter((part) => !/^\(.*\)$/.test(part));
    return { path: "/" + parts.join("/"), kind: file.endsWith("route.ts") ? "api" : "page" };
  });

const unassigned = routes.filter((route) => !moduleForRoute(route.path));
const usedRules = new Set(routes.map((route) => ruleForRoute(route.path)).filter(Boolean));
const deadRules = ROUTE_RULES.filter((rule) => !usedRules.has(rule));

const reportMismatches = INSIGHT_REPORTS.filter((report) => {
  const owner = moduleForRoute(report.href);
  return !owner || owner !== report.module;
});

const counts = new Map<ModuleId, { page: number; api: number }>();
for (const route of routes) {
  const id = moduleForRoute(route.path);
  if (!id) continue;
  const entry = counts.get(id) ?? { page: 0, api: 0 };
  entry[route.kind as "page" | "api"] += 1;
  counts.set(id, entry);
}

console.log("Module".padEnd(18) + "Pages".padStart(7) + "APIs".padStart(7));
for (const id of MODULE_ORDER) {
  const entry = counts.get(id) ?? { page: 0, api: 0 };
  console.log(MODULES[id].label.padEnd(18) + String(entry.page).padStart(7) + String(entry.api).padStart(7));
}
console.log(`\n${routes.length} routes checked.`);

let failed = false;
if (unassigned.length) {
  failed = true;
  console.error("\nRoutes with no module:\n" + unassigned.map((route) => `  ${route.kind}  ${route.path}`).join("\n"));
}
if (deadRules.length) {
  failed = true;
  console.error("\nRules that match no route:\n" + deadRules.map((rule) => `  ${rule.path}`).join("\n"));
}
if (reportMismatches.length) {
  failed = true;
  console.error("\nReports whose module differs from their route's module:\n" + reportMismatches.map((report) => `  ${report.href} (${report.module} vs ${moduleForRoute(report.href) ?? "none"})`).join("\n"));
}
if (failed) process.exit(1);
console.log("Every route belongs to exactly one module.");
