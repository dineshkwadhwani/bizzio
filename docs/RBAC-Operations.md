# RBAC operating rules

The access model has three independent layers:

1. The company's active subscription plan enables modules (`hr`, `expense`,
   `finance`, `timesheets`, and `dcr`).
2. Employee capability flags identify functional membership: HR, Finance,
   Operations, Sales, Support, or Software Engineer.
3. The employee's permission template and individual overrides grant specific
   actions and reports.

## Package/module catalog

| Package | Modules (besides the always-on ones) |
|---|---|
| Basic | HRMS, Time Reporting, Expense, Sales |
| Advanced | Basic + Operations + Payroll |
| Pro | Advanced + Finance + Travel Expenses (reserved, not built yet) + custom email domain |
| ProMax | Everything, including features added later (currently the same as Pro) |

Platform, Insights, Notifications and Support are in every plan and are not
stored in the bundle. The matrix lives in `src/lib/plans.ts` (`PLAN_MODULES`);
`npm run check:plans` verifies that `20261118_plan_modules.sql` carries the same
bundles. Bundle keys are `hrms`, `time_reporting`, `expense`, `sales`,
`operations`, `payroll`, `finance`, `travel_expenses`; `moduleEnabled` still
understands the old keys (`hr`, `timesheets`, `dcr`) until the migration runs.
Deploy the code first, then run the migration.

Access requires an active company plan and an enabled module in its
`feature_bundle`; a deactivated plan does not grant access.

The platform admin manages plans at `/superadmin/plans` (Plan Configuration):
a matrix of plans against modules and the individual features (permissions)
inside them. Ticking a module includes it; unticking a feature stores its key in
the plan's `feature_bundle.excluded_features`. A feature is available when its
module is in the plan and it is not excluded (`featureEnabled` in
`src/lib/plans.ts`). Enforcement is layered: the Permission Templates screen
shows anything outside the plan disabled as "Not in your plan" and the template
API keeps those keys unchanged; the auth guards refuse an excluded permission;
and saving a plan switches excluded features off in the templates and employee
overrides of the companies on it. Saving a change that removes access from
companies already on a plan needs explicit confirmation and is written to
`plan_change_log`. Always-on modules (Platform, Insights, Notifications,
Support) are shown locked.

The platform admin moves a company between plans from its page
(`/superadmin/companies/[id]` → Change plan, `POST /api/superadmin/companies/[id]/plan`).
The first call lists what the company gains and loses; the change is made on
confirmation, written to the audit log, and features the new plan excludes are
switched off in that company's templates. A plan that is off sale cannot be chosen,
because every access check needs an active plan. Gained modules are available at
once, but only people whose template switches them on see them; permission
settings for modules a company loses are kept and work again if it moves back.

The shared approval endpoint (`/api/app/approvals/[stepId]/decide`) also checks the
plan for everyone who decides, company admins included: the step's module
(leave → HRMS, timesheet → Time Reporting, expense claim → Expense) must be in
an active plan, and the approval feature (`approve_leave`, `approve_expenses`)
must not be excluded (`approvalPlanError` in `src/lib/plans.ts`).

HRMS is removable from a plan, so its screens and APIs are gated like any other
module: the admin People screens (employees, departments, titles, holiday
calendar, leave types, approval settings), the app screens (attendance, leave,
directory, attendance and leave reports) and the HRMS APIs refuse a company whose
plan lacks it. My Profile stays available to everyone. Permission-guarded
actions (`mark_attendance`, `apply_leave`, `raise_expense`) also check the plan
through `assertEmployeePermission`. Company Admin Notification Settings lists
only the notification types of modules in the plan (`notificationInPlan`).

Ownership notes: Leads, DCR and Quotations follow the approved split (Leads and
DCR in Sales, Quotations in Operations). Payments on invoices, purchase orders
and bills belong to Operations (guard `requirePayments`); only standalone
payments, ad-hoc entries, bank import, account heads and the ledger need
Finance. Expense claim processing and Salary work without Finance through the
template switches `access_expense` and `access_payroll` (guards
`requireExpenseProcessing`, `requirePayroll`); finance staff keep working as
before. Sales and Purchase reports need Operations access plus the report
permission.

The hierarchy is separate from capabilities. `hierarchy_role` is the source
of truth and has exactly four values: `employee`, `manager`, `director`, and
`ceo`. Directors are managers for approval purposes. The CEO is the single
active root and does not require approval for their own leave or expenses.

The capability flags are `is_finance`, `is_operations`, `is_sales` and
`is_software_engineer`. They are derived from the employee's template switches by
database triggers, not set by hand (the HR and Support flags were removed). An
employee can have multiple capabilities. Hierarchy and capabilities are
separate; a capability flag never replaces the required module and permission
checks.

Permissions are catalogued in `src/lib/permissions.ts` and each one is owned by a
module in `PERMISSION_MODULES` (`src/lib/modules.ts`). The Permission Templates
screen lists them grouped by **module** (HRMS, Payroll, Time Reporting,
Operations, Finance, Insights), with the features everyone gets (Support, My
Tasks, All Reports, the notification inbox, directory and profile) shown
read-only as "Included for everyone". The older area names (HR & workflows,
Sales, Reports, Time, Support) are no longer used for grouping.

Each title points to one template; saving a title's template copies it to every
employee with that title, and a new employee takes it from their title. A title
is required for every employee.

A template also carries six **module switches** (`access_finance`,
`access_operations`, `access_sales`, `access_time_reporting`, `access_expense`,
`access_payroll`) that replace the
old per-employee capability checkboxes. Database triggers
(`20261117_template_module_access.sql`) copy them onto `employees.is_finance`,
`is_operations`, `is_sales` and `is_software_engineer`, because SQL functions and
the guards read those columns (`access_expense` and `access_payroll` have no
column; guards read them from the template). The HR and Support flags no longer exist as
switches: HR never controlled anything and Support is open to everyone. Run the
migration before deploying the matching code, and read its header first: it
applies a majority rule inside each title and lists the people who change.
`mark_attendance`, `apply_leave` and
`raise_expense` are enforced by the server (`requireEmployeePermission` /
`assertEmployeePermission` in `src/lib/auth-guard.ts`), not just hidden in the
navigation. `support_access`, `finance_journal_entries` and `record_other_income`
were retired because nothing ever checked them; Support tickets need no
permission.

Managers and Directors approve only when the relevant approval permission is
granted. Directors participate in the manager chain, while the CEO is the
single root and their own leave/expense requests are auto-approved.

## Module registry

Every product feature belongs to exactly one module: Platform, HRMS, Payroll,
Time Reporting, Operations (Sales and Purchase), Finance, Insights,
Notifications or Support. `src/lib/modules.ts` is the source of truth for the
module that owns each route, API, permission and capability, and
`src/lib/insights.ts` lists every report with its owning module.

- Run `npm run check:modules` after adding a page or API route. It fails if the
  route is not assigned to a module, a rule matches nothing, or a report's owner
  differs from its route.
- Adding a permission to `PERMISSION_GROUPS` does not compile until it is also
  assigned a module in `PERMISSION_MODULES`.
- Navigation sections are the module names. Support and Platform are available
  on every plan; the other modules are tied to packages in a later phase.
- Scheduled routes under `/api/cron` require `Authorization: Bearer $CRON_SECRET`
  and return 503 until `CRON_SECRET` is set.

When adding a permission:

- Add it to `PERMISSION_GROUPS` in `src/lib/permissions.ts`.
- Add the corresponding API guard before the route performs any read or write.
- Add navigation visibility only as a convenience; navigation is not a
  security boundary.
- Keep page guards and API guards aligned. APIs are the final authorization
  boundary and must re-check active employee status, company plan, capability,
  and the specific action/report permission.
- Add or update the migration that gives existing templates the intended
  initial value.
- Do not reuse removed legacy permission keys.
- Do not use the service-role client for an authorization decision unless the
  caller has already been authorized and every query is constrained by the
  caller's company and assigned entity.

RBAC migrations must not update ledger, invoice, payment, bank-import, or
other accounting values.

## Applied hardening migrations

- `20261118_plan_modules.sql`: new plan bundles and the `access_expense` /
  `access_payroll` template switches (run after deploying the matching code).
- `20260924_access_control_model.sql`: capability flags, package catalog, and
  granular permissions.
- `20260924_hierarchy_roles.sql`: four-level hierarchy and CEO/root rules.
- `20260924_operations_support_capabilities.sql`: Operations/Sales/Finance/
  Time/Support/Reports split and existing-grant conversion.
- `20260924_rbac_hardening.sql`: explicit reports, approval-step tenancy,
  attachment/payment RLS, and cross-company checks.
- `20260925_rbac_p3_cleanup.sql`: hierarchy synchronization, removal of legacy
  permission keys, and RBAC indexes.

The P3 cleanup makes the canonical catalog the only editable permission
vocabulary. New permissions must be added to `src/lib/permissions.ts`, enforced
in the relevant API/page guards, and seeded by a migration when existing
templates need a default.

## Current permission catalog audit — 2026-11-04

The current source catalog is the authoritative list. In addition to the
historical entries above, it includes `edit_invoices`, `manage_leads`,
`view_all_leads`, `submit_dcr`, `view_follow_up_reports`, and
`view_payroll_reports`. The complete current groups are HR & workflows,
Operations, Sales, Finance, Reports, Time, and Support; see
`src/lib/permissions.ts` rather than relying on screenshots or older docs.

Important distinction: “Edit invoices” is an Operations permission and is
separate from `edit_transactions`, which permits finance transaction metadata
and controlled journal edits. The invoice creator’s ownership rules and money-
posted lock are implemented in `src/lib/transaction-access.ts` and the invoice
API; a checkbox alone does not authorize a request.

When diagnosing a user’s missing action, check in this order: active company,
active plan/module, employee active status, capability (`is_operations`,
`is_sales`, or `is_finance`), title/default template, employee overrides, and
the API route guard. Navigation visibility is only the final presentation layer.

## Database-level access (row-level security)

The browser and the server both talk to the database as the signed-in user, so
the database must enforce access itself; hiding a screen is not enough. The
rules, added by migrations `20261120` to `20261124`:

- Configuration (departments, titles, leave types, holidays, permission
  templates, account heads, projects): everyone in the company reads, only the
  company admin writes. Only a company admin adds or removes employees and
  edits company settings (branding, approval depth, email); plan, status and
  billing stay with the platform admin. An employee can change only their own
  phone, emergency contact and photo.
- Finance and operations tables: only active employees holding the matching
  capability or switch (Finance, Operations, Sales for quotations and customers,
  Expense and Payroll switches); company admins read, platform admin all.
- Employee data: yourself, your reports (managers), everyone (directors, CEO),
  company admin; claim processors read claims, payroll users read attendance and
  leave; employee documents are own plus company admin only. Employees write only
  their own draft or open rows; approvals, status changes, leave balances and
  claim lines are server only.
- Salary and bank details live in `employee_compensation`, not on `employees`.

A new tenant table must get an explicit policy of the right kind (see
`supabase/schema.sql` for the old generic one, which allows everyone in the
company to read and write). Rollback scripts for the two largest steps are in
`supabase/rollbacks/`.
