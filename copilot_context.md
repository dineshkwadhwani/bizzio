# Bizzio Online — Current Implementation Context

Last updated: 2026-11-30

Start here for the current state: `docs/Handoff-2026-11-30.md` (what changed, what is
applied, what is open) and `TODOs.md`. Access model: `docs/RBAC-Operations.md`.
For the full current handoff, also read `docs/00-Project-Context-and-Transfer-Guide.md`,
`docs/Module-08-Payroll.md`, `docs/Module-09-Sales-CRM-Leads-DCR.md`,
`docs/Module-10-Operations-Procurement.md`, `docs/Module-11-Email-Notifications-and-Audit.md`,
`docs/Module-12-Platform-Operations-Deployment.md`, and
`docs/Module-13-Current-Migration-Ledger.md`. This file retains the accounting
context below for compatibility with existing agent workflows.

## Product/accounting model

The finance module uses accrual accounting:

- Draft invoices do not post to the ledger.
- Issued invoices post revenue, GST, and customer receivable on the invoice date.
- Payments post only cash actually received, plus TDS receivable or discount where applicable.
- Advances are recorded as liabilities until applied to invoices.
- Accounts Receivable connects invoice sales to later settlements; the bank records only actual cash movement.

## Invoice workflow

Invoices have a separate `invoice_date` field, available in create/edit forms and invoice details/listing.

When an invoice is issued/finalized, the system creates one idempotent invoice-issued journal:

```text
Dr Customer Receivable       Gross invoice amount
    Cr Sales Income          Taxable/base amount
    Cr GST Payable           GST amount
```

The journal uses `invoice_date`, not the database creation date or payment date. Existing invoice-issued journal lines are synchronized to the invoice date when the invoice date changes.

Draft invoices can be edited, including line items, invoice date, and pending advance application. Issued invoices cannot have line items changed through the draft editor.

Sales invoices support multiple private supporting documents. Invoice details
display signed links to those documents, and receipt creation can carry a
payment/reference document.

Purchase invoices are a separate vendor-bill workflow. They can be created
manually or from a Purchase Order, edited from the list/detail flow, and carry
an optional supporting document. Editing recalculates line totals, GST, payable
total, status, and the linked purchase-invoice journal. Existing attachments
can be replaced or deleted. The edit is blocked if the revised total is below
payments already recorded. Purchase invoice payment documents are visible on
the invoice detail page and in the Transaction Report.

Purchase invoice posting is accrual-based:

```text
Dr Expense / Cost of Goods Sold       Base amount
Dr Paid GST                           Input GST, where applicable
    Cr Vendor Payable                 Gross amount
```

## Customer advances

Customer advances use one common liability account named `Customer Advances`, with customer-level tracking in `customer_advances.customer_id`. Separate liability accounts are not created for each customer.

When an advance is received:

```text
Dr Bank/Cash
    Cr Customer Advances
```

The advance receipt does not calculate GST, TDS, or sales income.

Advance applications are stored in `customer_advance_applications` and link an advance to a specific invoice:

```text
Dr Customer Advances
    Cr Customer Receivable
```

Pending applications on draft invoices have no journal and do not increase `applied_amount` until the invoice is issued. When the invoice leaves draft, the application is posted and the advance balance is updated.

Invoice details display advance applications, amount applied, and balance due. Draft applications can be changed or removed before a receipt is posted.

## Payment workflow

Payments can settle one or multiple invoices:

```text
Dr Bank/Cash                  Net amount received
Dr TDS Receivable             TDS withheld, if applicable
Dr Sales Discounts            Approved discount, if applicable
    Cr Customer Receivable    Gross amount settled
```

The bank entry is always the net cash received. TDS and discounts are separate debit components; TDS is not recorded when a customer advance is initially received.

One bank transfer covering multiple invoices remains one grouped receipt journal, with separate customer-receivable credit lines for each invoice. Partial and subsequent settlements are calculated against the remaining balance after advance applications and previous receipts.

Invoices are marked paid only after their total has been settled through advances, payments, TDS, and/or approved discounts.

Make Payment supports Purchase Invoice, Purchase Order, and standalone
payments. Purchase invoice payments can be partial and post Vendor Payable to
Bank/Cash. Receive Payments supports invoice settlement, customer advances,
and standalone receipts, including payment mode, reference, received date,
TDS/discount handling, and supporting documents where applicable.

## Reports and statements

The Transaction Report and account statements use ledger entry dates. Expected entries include:

- One invoice-issued transaction per issued invoice.
- Customer advance receipt transactions.
- Customer advance application transactions.
- Grouped payment transactions for actual bank receipts.
- TDS Receivable and GST Payable lines where applicable.

Sales Income and GST Payable show one credit entry per issued invoice. Customer Receivable shows the invoice debit and later settlement credits. The bank account shows only cash received.

The Transaction Report groups related ledger rows by business transaction event,
so accrual and settlement journals are not double-counted as separate business
transactions. It supports date/source/search filters, debit and credit account
columns, separate total debits and total credits with a difference indicator,
signed attachment links, and edit links for supported source types. Supported
metadata edits include date, reference, description, notes, and attachments;
core accounting amounts/accounts remain protected for source types whose
journals must remain balanced. Purchase invoice, payment, sales invoice, and
expense documents are included where available.

Account statements support print/save-PDF. Print styling hides application navigation and constrains long reference columns to prevent unnecessary horizontal overflow.

## Modules, plans and access (current model)

Product features are organised into twelve **modules** (`src/lib/modules.ts` is the
registry: every page and API route belongs to exactly one; `npm run check:modules`
enforces it): Platform, HRMS, Payroll, Time Reporting, Expense, Sales, Operations,
Finance, Travel Expenses, Insights, Notifications and Support. Platform, Insights,
Notifications and Support are in every plan; the other eight are sellable.

Access is four independent layers:

1. **Plan** — the company's active plan (`subscription_plans.feature_bundle`) includes the
   module (`hrms`, `time_reporting`, `expense`, `sales`, `operations`, `payroll`,
   `finance`, `travel_expenses`) and has not excluded the individual feature
   (`excluded_features`). The matrix is defined in `src/lib/plans.ts` and managed by the
   platform admin on `/superadmin/plans` (Plan Configuration). Companies are moved between
   plans from `/superadmin/companies/[id]` (Change plan). Starting catalog: Basic = HRMS,
   Time Reporting, Expense, Sales; Advanced = + Operations, Payroll; Pro = + Finance,
   Travel Expenses (reserved), custom email domain; Max Pro = everything (same as Pro today).
   Old bundle keys (`hr`, `timesheets`, `dcr`) are still understood by `moduleEnabled`.
2. **Template** — each title uses one Permission Template. A template carries module
   switches (`access_finance`, `access_operations`, `access_sales`, `access_time_reporting`,
   `access_expense`, `access_payroll`) and individual permissions/reports. Database triggers
   copy four switches onto `employees.is_finance/is_operations/is_sales/is_software_engineer`
   (SQL functions read them). There are no per-employee capability checkboxes; `is_hr`,
   `is_support` and `hr_screens` are removed.
3. **Guards** — `src/lib/auth-guard.ts` (`requireRole`, `requireFinance`, `requireOperations`,
   `requireSales`, `requirePayments`, `requireExpenseProcessing`, `requirePayroll`,
   `assertGuardModule`, `assertEmployeePermission`) check employee status, plan, module,
   capability or switch, permission and plan feature exclusions. Navigation only hides links.
4. **Row-level security** — the browser and server talk to the database as the signed-in
   user, so RLS is the real boundary. Writes to configuration are company-admin only;
   finance/operations tables need the matching capability; employee data follows the report
   scope (self, reports, everyone for directors/CEO/company admin); employees write only their
   own draft rows; salary and bank details are in `employee_compensation`. A new tenant table
   must ship with an explicit policy. See `docs/RBAC-Operations.md`.

The hierarchy is separate. `employees.hierarchy_role` is the source of truth
(`employee`, `manager`, `director`, `ceo`); directors act as managers for approvals; there is
one active CEO/root per company whose own leave and expense requests are auto-approved.
Shared approval decisions go through `/api/app/approvals/[stepId]/decide`, which also checks the plan.

Other behaviour to know: expense claim processing and payroll work without the Finance module
(switches `access_expense`, `access_payroll`); payments on invoices, purchase orders and bills are
Operations; standalone payments, bank import, chart of accounts and finance reports are Finance.
Reminder crons (`/api/cron/*`) need `CRON_SECRET` and run only for companies that switched the
reminder on. `src/middleware.ts` guards routes (`npm run check:access`).

## Database migrations

Relevant migrations:

- `20260919_customer_advances.sql` — common Customer Advances liability account and advance table.
- `20260920_customer_advance_applications.sql` — invoice-linked advance applications.
- `20260921_invoice_dates.sql` — adds and backfills `invoices.invoice_date`.
- `20260922_repair_invoice_accrual_postings.sql` — corrects known HMH invoice dates, backfills missing invoice-issued journals, and synchronizes existing invoice journal dates without changing cash receipt dates.
- `20260923_transaction_events.sql` — groups related journals into business transaction events for reporting and backfills existing ledger rows.
- `20260919_invoice_attachments.sql` — supports multiple private supporting documents on sales invoices.
- `20260919_invoice_payment_posting.sql` and `20260919_receipt_tax_breakdown.sql` — support invoice settlement posting, TDS, discounts, and receipt tax allocation.
- `20260924_purchase_invoices.sql` — adds vendor purchase invoices, line items, partial payments, purchase-invoice journal sources, and RLS.
- `20260924_purchase_invoice_payment_attachments.sql` — adds supporting-document metadata to purchase-invoice payments.
- `20260924_access_control_model.sql` — adds capability flags, canonical package catalog, granular permission keys, and hierarchy-aware approval grants.
- `20260924_hierarchy_roles.sql` — establishes the four-level hierarchy, CEO/root constraints, and CEO auto-approval behavior.
- `20260924_operations_support_capabilities.sql` — separates Operations, Sales, Finance, Time, Support, and Reports permission groups and migrates existing grants.
- `20260924_rbac_hardening.sql` — hardens report permissions, approval-step tenancy, attachment/payment RLS, and cross-company authorization paths.
- `20260925_rbac_p3_cleanup.sql` — synchronizes hierarchy display flags, removes remaining legacy permission keys, and adds RBAC query indexes.
- `20261116_support_tickets.sql` — Support module tables and RLS.
- `20261117_template_module_access.sql` — template module switches and employee capability triggers.
- `20261118_plan_modules.sql` / `20261119_plan_configuration.sql` — new plan bundles, `access_expense`/`access_payroll` switches, plan description/order columns and `plan_change_log`.
- `20261120_restrict_config_writes.sql`, `20261121_restrict_finance_operations_access.sql`, `20261122_restrict_employee_data_access.sql` — database access hardening (rollbacks for the last two in `supabase/rollbacks/`).
- `20261123_employee_compensation.sql` and `20261124_drop_employee_compensation_columns.sql` — salary and bank details move to `employee_compensation`.
- `20261125_remove_legacy_flags.sql` — drops `is_hr`, `is_support`, `hr_screens` and the unused `finance_reports` override (written; run after deploying the matching code).
- `20261126_fix_advance_application_ambiguity.sql` — fixes ambiguous variable/column names in `replace_customer_advance_application_atomic`; receipts now post pending advance applications first (`postPendingAdvanceApplications` in `src/lib/finance-ledger.ts`).
- `20261127_invoice_paid_status_with_advances.sql` — invoice paid status = receipts + posted advance applications (patched in `post_atomic_finance_operation`).

Known HMH repair data:

- INV-2026-0001: 08 June 2026.
- INV-2026-0002: 08 June 2026.
- INV-2026-0003: 24 June 2026.
- INV-2026-0004: 24 June 2026.

The first two dates were inferred from their “8th June” invoice titles and should be verified if the historical dates differ.

## Current implementation files

- Invoice APIs: `src/app/api/app/finance/invoices/route.ts` and `src/app/api/app/finance/invoices/[id]/route.ts`.
- Purchase Invoice APIs: `src/app/api/app/finance/purchase-invoices/`.
- Payment APIs: `src/app/api/app/finance/receive-payments/route.ts` and `src/app/api/app/finance/receipts/route.ts`.
- Make Payment APIs: `src/app/api/app/finance/purchase-invoices/[id]/payment/route.ts` and Purchase Order payment routes.
- Invoice UI: `src/app/app/finance/invoices/`.
- Purchase Invoice UI: `src/app/app/finance/purchase-invoices/`.
- Make Payment UI: `src/app/app/finance/payments/`.
- Receive Payments UI: `src/app/app/finance/receive-payments/page.tsx`.
- Ledger helper: `src/lib/finance-ledger.ts`.
- Transaction Report: `src/app/app/finance/reports/transactions/`.
- Account Statement: `src/app/app/finance/reports/account/[id]/page.tsx`.
- Module registry, route-to-module rules, navigation grouping: `src/lib/modules.ts`.
- Plan matrix, feature exclusions, plan changes: `src/lib/plans.ts`, `src/lib/plan-sync.ts`; plan UI `src/app/superadmin/plans/` and `src/components/superadmin/PlanConfigurator.tsx`, `CompanyPlanChanger.tsx`; APIs `src/app/api/superadmin/plans/` and `.../companies/[id]/plan/`.
- Insights catalog and report visibility: `src/lib/insights.ts`, `src/lib/insights-access.ts`.
- Route guard: `src/middleware.ts` with `src/lib/route-access.ts`.
- Salary and bank helpers: `src/lib/compensation.ts`.
- Support module: `src/lib/support.ts`, `src/app/app/support/`, `src/app/superadmin/support/`.
- Permission catalog: `src/lib/permissions.ts`.
- Authorization guards: `src/lib/auth-guard.ts`.
- Shared navigation and module visibility: `src/app/app/layout.tsx` and `src/components/layout/DashboardShell.tsx`.
- RBAC administration: `src/app/admin/permission-templates/` and employee create/edit screens.

Additional current surfaces:

- Payroll: `src/lib/payroll.ts`, `src/app/admin/payroll/`, `src/app/app/payroll/`, `src/app/api/admin/payroll/config/`, `src/app/api/app/finance/salary/`.
- Leads/DCR: `src/app/app/leads/`, `src/app/app/dcr/`, `src/app/api/app/dcr/`, `src/app/api/admin/projects/`.
- Tenant email and logs: `src/lib/resend.ts`, `src/lib/email-log.ts`, `src/app/admin/email-settings/`, `src/app/api/app/finance/*/send-email/`.
- Registration/payment/refund: `src/lib/razorpay.ts`, `src/lib/registration-payment.ts`, `src/app/api/register/`, `src/app/api/webhooks/razorpay/`, `src/app/api/admin/companies/`.
- Invoice advances: `src/app/api/app/finance/invoices/[id]/advance-payment/`, `src/app/app/finance/invoices/[id]/page.tsx`, migrations `20261112`–`20261115`.

## Authentication/sidebar identity

The shared `DashboardShell` receives the authenticated identity server-side for employee, root employee, company-admin, and superadmin layouts. This prevents the logged-in user card from disappearing while the client-side lookup is loading or restricted.

This fix is deployed.

## Verification and deployment status

Repeatable checks (run all before handing over): `npx tsc --noEmit`, `npm run build`,
`npm run check:modules` (every route has exactly one module), `npm run check:access`
(no private route is public), `npm run check:plans` (plan matrix, migration literals, feature
exclusions, approval and notification plan rules). There is no lint configuration and no
automated test suite yet (blocked on a separate Supabase test project).

State at 2026-11-30: migrations through `20261124` are applied to the production Supabase project;
`20261125` is written but not yet run (deploy the code first). The code through the plan changer
is on `localhost:3000`; commit and deploy status of the final changes is in
`docs/Handoff-2026-11-30.md`. Access rules were verified on production by signing in as an
ordinary employee, a finance user, a manager and a company admin and reading the tables; saving
flows (add/edit employee with salary, payroll, timesheet, leave, expense, plan change confirm)
still need a manual pass.

## Transfer note

The repository contains later migration files than this document’s original
2026-09-25 snapshot. Treat the migration ledger and transfer guide as the
current source for handoff. Confirm live Supabase migration state, environment
secrets, tenant email configuration, Razorpay webhook, and Vercel deployment
before making production claims.
