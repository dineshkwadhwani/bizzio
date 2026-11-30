# Copilot Instructions — Bizzio Online

You are working in the Bizzio Online codebase — a multi-tenant SaaS platform
for Indian SMEs covering Attendance, Leave, Timesheet/DCR, Expense
Reimbursement, and Accounting (GST-ready invoicing/PO), plus SuperAdmin and
Company Admin consoles.

**Before writing code for any feature, read the matching spec file in `/docs`.**
These are the actual, negotiated requirements — not aspirational docs. Do not
invent behavior that contradicts them. If something is ambiguous, check
`/docs/Database-Schema-v1.md` and `/docs/Page-Route-Inventory-v1.md` first —
they're the most implementation-ready references.

## Doc map (read the relevant one before touching a module)

| Area | File |
|---|---|
| Product overview, roles, tech stack | `docs/SME-Platform-Requirements-Spec-v1.md` |
| Landing/Login/Registration/Approval | `docs/Module-01-Landing-Login-Registration.md` |
| Company Admin setup, employees, permission templates | `docs/Module-02-Company-Admin-Setup.md` |
| Attendance & Leave | `docs/Module-03-Attendance-Leave.md` |
| Timesheet & DCR | `docs/Module-04-Timesheet-DCR.md` |
| Expense Reimbursement | `docs/Module-05-Expense-Reimbursement.md` |
| Accounting (Vendor/Customer, PO, Quotation→SO→Invoice, GST, Bank Import) | `docs/Module-06-Accounting.md` |
| SuperAdmin Dashboard, plans, plan changes | `docs/Module-07-SuperAdmin-Dashboard.md` |
| Payroll, Sales/CRM, Operations, Email/Audit, Deployment, migrations | `docs/Module-08-Payroll.md` … `docs/Module-13-Current-Migration-Ledger.md` |
| Access model (modules, plans, templates, guards, row-level security) | `docs/RBAC-Operations.md` |
| Where things stand right now | `docs/Handoff-2026-11-30.md`, `TODOs.md` |
| Every table, column, RLS policy | `docs/Database-Schema-v1.md` |
| Every route across all 3 app surfaces | `docs/Page-Route-Inventory-v1.md` |

## Architecture rules — don't violate these

1. **Multi-tenancy**: every tenant-scoped table has `company_id`. RLS enforces
   tenant isolation **and** intra-tenant access for the tables hardened in
   `20261120`–`20261124` (a Manager sees their hierarchy's data, finance tables need
   the finance/operations capability, and so on); the app layer applies the same
   rules. See rule 9 and `docs/RBAC-Operations.md`.
2. **Roles are `superadmin` / `company_admin` / `employee`** — that's it.
   Everything else is hierarchy (`employees.hierarchy_role`) or access derived
   from the employee's title and Permission Template, not a separate role.
   Never add a new `role` enum value. The capability flags on `employees`
   (`is_finance`, `is_operations`, `is_sales`, `is_software_engineer`) are set by
   database triggers from template switches; do not edit them by hand. There is
   no HR or Support flag any more.
3. **Shared Approval Engine**: Leave, Timesheet, and Expense approvals all
   write to the single `approval_steps` table (polymorphic on `entity_type`).
   Don't create per-module approval tables. See
   `src/app/api/app/approvals/[stepId]/decide/route.ts` for the working
   pattern (Leave is fully wired; extend the switch for Timesheet/Expense).
4. **`account_heads` is the Chart of Accounts, Expense Categories, AND
   Vendor/Customer Party Accounts** — one table, filtered by `type` /
   `is_party_account`. Don't create separate tables for these.
5. **Passwords are never set by an admin or emailed in plain text.** Every
   "give someone access" flow (company approval, employee invite, password
   reset) uses `supabase.auth.admin.generateLink()` + Resend. See
   `src/lib/resend.ts` and the `approve` / `mark-left` / `reset-password`
   API routes for the pattern.
6. **Razorpay is scoped only to the Pro-plan subscription payment at company
   approval.** Never wire it into expense payments, vendor payments, or
   invoice receipts — those are always manual (Payment Mode + reference
   number fields), per `Module-06-Accounting.md`.
7. **Money fields are `numeric(14,2)`, single currency (INR).** No currency
   column anywhere.
8. **Plans gate modules and features.** A company's access comes from its
   active plan (`feature_bundle`: module keys plus `excluded_features`), managed on
   `/superadmin/plans`. Use `moduleEnabled` / `featureEnabled` from
   `src/lib/permissions.ts` and `src/lib/plans.ts`; `company_feature_overrides`
   is no longer used for module access. Every page and API route must belong to
   exactly one module in `src/lib/modules.ts` (`npm run check:modules`).
9. **Authorization has four layers and RLS is the real boundary.** Plan →
   Permission Template (module switches and permissions) → guards in
   `src/lib/auth-guard.ts` → row-level security. The browser and the server both
   query as the signed-in user, so never rely on a hidden page. **Every new tenant
   table needs an explicit policy** (the original generic one lets the whole
   company read and write); see `docs/RBAC-Operations.md`, "Database-level access".
   Sensitive data (salary, bank details) lives in `employee_compensation`.
10. **Server-only transitions.** Approvals, leave balances, expense claim lines,
    payments and status changes are written by server routes (often with
    `createAdminClient()` after a guard); employees may write only their own draft
    rows. Check the plan too in shared endpoints (`approvalPlanError`).
11. **Migrations are applied by hand.** The agent cannot run DDL: write
    additive, re-runnable migrations with a header saying whether to run before or
    after the code deploy, test them on a throwaway Postgres (PGlite) when they
    change policies, and put rollback scripts in `supabase/rollbacks/`, not in
    `supabase/migrations/`.

## Code conventions already established

- Next.js 14 App Router, TypeScript, Tailwind. No other UI library.
- `src/lib/supabase/client.ts` (browser) vs `server.ts` (Server Components/Route
  Handlers) vs `createAdminClient()` (service role — server-only, bypasses RLS,
  used for admin actions like creating auth users). Never import the admin
  client into a client component.
- `src/lib/auth-guard.ts`'s `requireRole()` — call this first in every
  privileged API route.
- `src/components/layout/DashboardShell.tsx` is the one shell reused by
  SuperAdmin, Company Admin, and the Employee app — pass it a `navItems` array,
  don't build a new sidebar per section.
- Simple config CRUD screens (Departments, Titles, Leave Types, Holiday
  Calendar, Expense Categories) use the **browser** Supabase client directly;
  since `20261120` RLS limits their writes to the company admin. Money-moving or
  auth-touching actions (create employee, approve company, decide an approval,
  mark paid) go through a **server API route** using `requireRole()` +
  sometimes the admin client — follow whichever pattern the nearest existing
  file uses.
- Tailwind theme: `brand-*` = orange accent (CTAs/active states only, not
  backgrounds), `pastel-*` = icon-tile backgrounds, `ink-*` = the neutral
  slate scale used for almost everything else. This is corporate software —
  keep orange as an accent, not a wash.
- `.card`, `.btn-primary`, `.btn-secondary`, `.input`, `.label`, `.badge` are
  defined once in `globals.css` — use them, don't re-derive Tailwind classes
  for the same patterns.

## Working agreement with the product owner (Dinesh)

- **Never commit or push.** Dinesh commits only from GitHub Desktop, outside the
  editor. Summarise the changes instead.
- Ask clarifying questions as short, structured choices before large changes, and
  decide in phases (read-only checks against live data first, then build, then verify).
- Never run anything that sends real notifications or changes production data
  without asking; the Supabase project in `.env.local` is production.
- Verify with `npx tsc --noEmit`, `npm run build`, `npm run check:modules`,
  `npm run check:access` and `npm run check:plans`; update the matching docs in the
  same change.

## What's fully wired vs historical scaffolded notes

**Fully working** (study these as the reference pattern before building anything new):
- Auth: login, forgot/reset password, registration with live plan selection
- Company approval → activation loop, incl. Razorpay Pro-plan payment link + webhook
- SuperAdmin: companies list/drill-down/approve/reject/suspend/deactivate, plans toggle
- Company Admin: employee create (with invite email) / mark-left / reset-password,
  departments, titles, leave types, holiday calendar, expense categories,
  chart of accounts + account-head-request approval, permission templates
- Employee: attendance check-in/out, leave apply + manager approval (full
  shared-engine flow with dates→attendance→balance side effects), directory,
  self-service profile, expense claim submission (multi-line-item, category-driven approval depth)
- Health check page hitting Supabase/Resend/Razorpay live

The list above is the historical baseline and should not be used to conclude
that current modules are empty. Timesheet, DCR, Payroll, Leads, Projects,
Finance document cycles, payments, advances, reports, email logging, and
delivery challans now have routes and data/API implementations. Read the
current module documents and source before classifying a screen as scaffolded.

When picking up any remaining incomplete behavior, copy the nearest current
implementation pattern and update the corresponding module document in the
same change.

## Current state

`docs/Handoff-2026-11-30.md` is the up-to-date summary (what is applied, what is
open); `TODOs.md` is the working list.

## Current audit reference

The authoritative transfer snapshot is `docs/00-Project-Context-and-Transfer-Guide.md`.
The current module map is `docs/Module-08-Payroll.md` through
`docs/Module-13-Current-Migration-Ledger.md`. The repository’s migration files
are source artifacts; verify applied state in the destination Supabase project.
