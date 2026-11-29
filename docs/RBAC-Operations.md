# RBAC operating rules

The access model has three independent layers:

1. The company's active subscription plan enables modules (`hr`, `expense`,
   `finance`, `timesheets`, and `dcr`).
2. Employee capability flags identify functional membership: HR, Finance,
   Operations, Sales, Support, or Software Engineer.
3. The employee's permission template and individual overrides grant specific
   actions and reports.

## Package/module catalog

| Package | Modules |
|---|---|
| Basic | HR |
| Advanced | HR, Expense |
| Pro | HR, Expense, Finance, Timesheets, DCR |
| ProMax | HR, Expense, Finance, Timesheets, DCR (same bundle as Pro for now) |

Access requires an active company plan and an enabled module in its
`feature_bundle`; a deactivated plan does not grant access. The current company
is assigned ProMax.

The hierarchy is separate from capabilities. `hierarchy_role` is the source
of truth and has exactly four values: `employee`, `manager`, `director`, and
`ceo`. Directors are managers for approval purposes. The CEO is the single
active root and does not require approval for their own leave or expenses.

Capabilities are independent checkboxes: `is_hr`, `is_finance`,
`is_operations`, `is_sales`, `is_support`, and `is_software_engineer`. An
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

A template also carries four **module switches** (`access_finance`,
`access_operations`, `access_sales`, `access_time_reporting`) that replace the
old per-employee capability checkboxes. Database triggers
(`20261117_template_module_access.sql`) copy them onto `employees.is_finance`,
`is_operations`, `is_sales` and `is_software_engineer`, because SQL functions and
the guards read those columns. The HR and Support flags no longer exist as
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
