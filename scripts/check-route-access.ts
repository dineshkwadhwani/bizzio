import { readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { isPublicPath } from "../src/lib/route-access";

// Sections that must always require a login.
const PRIVATE_PREFIXES = [
  "/app", "/admin", "/superadmin", "/help", "/payslip", "/print",
  "/api/app", "/api/admin", "/api/superadmin", "/api/support", "/api/notifications",
];

const appDir = join(process.cwd(), "src", "app");
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });

const routes = walk(appDir)
  .filter((file) => /(^|[\\/])(page\.tsx|route\.ts)$/.test(file))
  .map((file) => "/" + relative(appDir, file).split(sep).slice(0, -1).join("/"));

const publicRoutes = routes.filter(isPublicPath).sort();
const exposed = publicRoutes.filter((route) => PRIVATE_PREFIXES.some((prefix) => route === prefix || route.startsWith(prefix + "/")));

console.log(`${routes.length} routes; ${publicRoutes.length} reachable without a login:\n` + publicRoutes.map((route) => `  ${route}`).join("\n"));
if (exposed.length) {
  console.error("\nPrivate routes that are publicly reachable:\n" + exposed.map((route) => `  ${route}`).join("\n"));
  process.exit(1);
}
console.log("\nNo private route is publicly reachable.");
