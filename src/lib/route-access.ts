/**
 * Route access rules used by the session middleware (src/middleware.ts).
 * Kept free of framework imports so the rules can be tested directly.
 *
 * Pages: logged-out visitors go to the login page; /superadmin is for the
 * SuperAdmin and /admin for company admins and the SuperAdmin.
 * APIs: logged-out callers get a 401 JSON error. Each API handler still applies
 * its own role, module and permission checks — the middleware is the first gate,
 * not the only one.
 */

/** Pages that never require a login. */
export const PUBLIC_PAGE_PREFIXES = [
  "/pricing", "/about-us", "/contact-us", "/terms", "/privacy",
  "/login", "/forgot-password", "/reset-password", "/auth/callback",
  "/register", "/health",
];

/** APIs reachable without a login: registration, password reset, health, webhooks, and cron (which authenticates with CRON_SECRET). */
export const PUBLIC_API_PREFIXES = [
  "/api/auth/reset-password", "/api/register", "/api/health", "/api/webhooks", "/api/cron",
];

function inside(pathname: string, prefix: string) {
  return pathname === prefix || pathname.startsWith(prefix + "/");
}

export function isPublicPath(pathname: string) {
  if (pathname === "/") return true;
  return [...PUBLIC_PAGE_PREFIXES, ...PUBLIC_API_PREFIXES].some((prefix) => inside(pathname, prefix));
}

export type AccessDecision =
  | { action: "allow" }
  | { action: "redirect"; location: string }
  | { action: "deny"; status: 401 | 403; error: string };

export function decideAccess(input: {
  pathname: string;
  signedIn: boolean;
  profile: { role: string; status: string } | null;
}): AccessDecision {
  const { pathname, signedIn, profile } = input;
  if (isPublicPath(pathname)) return { action: "allow" };

  const isApi = pathname.startsWith("/api/");
  if (!signedIn) {
    return isApi
      ? { action: "deny", status: 401, error: "Unauthorized" }
      : { action: "redirect", location: `/login?redirectTo=${encodeURIComponent(pathname)}` };
  }

  if (!profile || profile.status === "disabled") {
    return isApi
      ? { action: "deny", status: 403, error: "This account has been disabled." }
      : { action: "redirect", location: "/login?disabled=1" };
  }

  // API handlers enforce their own roles; only pages are role-gated here.
  if (isApi) return { action: "allow" };

  if (inside(pathname, "/superadmin") && profile.role !== "superadmin") {
    return { action: "redirect", location: "/app/dashboard" };
  }
  if (inside(pathname, "/admin") && !["company_admin", "superadmin"].includes(profile.role)) {
    return { action: "redirect", location: "/app/dashboard" };
  }
  return { action: "allow" };
}
