# Module 13 — Current Migration Ledger and Audit Notes

**Audit date:** 2026-11-04

This is a categorized index of the migration sequence currently present in the repository. The filename sequence is authoritative for ordering; live application status must be checked separately.

## Identity, registration and platform

- `20260915_company_admin_approvals.sql`
- `20260924_access_control_model.sql`, `20260924_hierarchy_roles.sql`, `20260924_operations_support_capabilities.sql`, `20260924_rbac_hardening.sql`, `20260925_rbac_p3_cleanup.sql`
- `20261013_company_branding_color.sql`
- `20261019_registration_coupons_and_checkout.sql`
- `20261101_registration_refunds.sql`

## Finance and accounting

- `20260916_double_entry_journals.sql`, `20260916_sales_accounting_workflow.sql`, `20260916_sales_cycle_and_customer_po.sql`, `20260916_purchase_cycle_and_payments.sql`
- `20260919_customer_advances.sql`, `20260920_customer_advance_applications.sql`, `20260919_invoice_payment_posting.sql`, `20260919_receipt_tax_breakdown.sql`, `20260919_receive_payment_payer.sql`
- `20260921_invoice_dates.sql`, `20260922_repair_invoice_accrual_postings.sql`, `20260923_transaction_events.sql`
- `20260924_purchase_invoices.sql` and payment attachment migrations
- `20260929_transaction_controls.sql`, `20260930_transaction_event_sync.sql`, `20261001_transaction_event_attachments.sql`
- `20261006` through `20261011` cleanup, email, atomic document/payment, and storage audit migrations
- `20261102` through `20261108` rounding, comments, partial payments, payment adjustments, and guarded lower-side rounding repair
- `20261109`, `20261110`, `20261111` date separation repairs for expense, purchase payment, and sales receipt journals
- `20261112` through `20261115` invoice advance receipt and edit flow

## HR, attendance, payroll and time

- Attendance/work-location and employee document migrations from `20260915`.
- Employee types, reimbursement, salary accounts, expense details, notes, and receipts from `20260916`–`20260919`.
- `20261016_timesheet_projects.sql` for the shared Projects master and timesheet project link.
- `20261021_payroll_module.sql`, `20261021_payroll_allowance_names.sql`, `20261021_backfill_salary_payments.sql`, `20261021_unpaid_leave_type.sql`.

## Sales CRM and DCR

- `20261023_dcr_lead_contact_details.sql`
- `20261028_sales_leads_dcr_permissions.sql`
- `20261029_lead_products.sql`
- `20261030_lead_projects.sql`
- `20261031_all_leads_permission.sql`

## Email, documents and notifications

- `20261002_quotation_attachments.sql`
- `20261007_notification_configuration.sql`, `20261007_quotation_email_notification.sql`, `20261007_tenant_resend_configuration.sql`, `20261007_custom_email_domain_plan_feature.sql`
- `20261009_document_email_notifications.sql`
- `20261017_outbound_email_logs.sql`

## Support

- `20261116_support_tickets.sql` — `support_tickets` and `support_ticket_history`, the status lifecycle trigger, and row-level security. Additive only; it does not touch existing data. **Not applied automatically: run it in the target Supabase project, then verify with a test ticket.**

## Plans and modules

- `20261118_plan_modules.sql` — replaces each plan's `feature_bundle` with the module keys in `src/lib/plans.ts`, activates the Pro plan, and adds the `access_expense` and `access_payroll` template switches (backfilled from what each template already grants). **Deploy the matching code first, then run this file.** Verify with the two read-only queries at the bottom of the file; `npm run check:plans` confirms the SQL matches the code.

- `20261119_plan_configuration.sql` — adds `description`, `sort_order` and `updated_at` to `subscription_plans` and creates `plan_change_log` (service role only). Additive; run it before using the Plan Configuration page. Feature-level choices are stored in each plan's `feature_bundle.excluded_features`.

## Database write rules

- `20261120_restrict_config_writes.sql` — before this, every tenant table had one policy that let any signed-in user of the company read and write it. This restricts writes to departments, titles, leave types, holidays, permission templates, account heads and projects to the company admin (and the platform admin); only a company admin can add or delete employees; an employee can change only their own phone, emergency contact and photo; a company admin can change only their company's branding, approval depth and email settings (plan, status and billing fields stay with the platform admin). Reads stay company-wide. Trigger functions that create account heads for vendors, customers and employees are made `security definer` so ordinary users saving a vendor still work. Reads on sensitive tables (salary, ledger, bank details) and writes on the remaining tenant tables are a separate, later step. Re-runnable.

- `20261121_restrict_finance_operations_access.sql` — finance and operations tables (ledger, bank statements, salary and expense payments, vendors, customers, quotations, orders, invoices, purchase invoices, receipts, advances, payments on documents, document numbering) are readable and writable only by active employees holding Finance, Operations (or Sales for quotations, customers and numbering) or the Expense/Payroll switches; company admins can read but not write; employees keep read access to their own salary payments and the payment on their own claim. Audit logs and platform payments become read-only for company admins; company feature overrides are writable only by the platform admin. A rollback script is in `supabase/rollbacks/`, outside the migrations folder on purpose. Re-runnable.

- `20261122_restrict_employee_data_access.sql` — attendance, leave, timesheets, expense claims and lines, approval steps, employee documents and leads: read only yourself, your reports (managers), everyone (directors and the CEO) or the whole company (company admin) — the same scope as the report screens; claim processors read claims, payroll users read everyone's attendance and leave, "view all leads" holders read leads; documents are own plus company admin only. Employees write only their own rows while drafts or open; approvals, status changes, leave balances and claim lines are written by the server. Rollback in `supabase/rollbacks/`. Deploy the matching code first (timesheet, leave and expense routes).
- `20261123_employee_compensation.sql` then `20261124_drop_employee_compensation_columns.sql` — salary, salary breakdown and bank details move from `employees` to `employee_compensation` (own row, payroll/finance users, company admin, platform admin). Part 1 creates and copies; deploy the code; check payroll, Salary, Add and Edit Employee; then run part 2, which drops the columns from `employees` and keeps a service-role-only backup table.

- `20261125_remove_legacy_flags.sql` — drops `employees.is_hr`, `is_support` and `hr_screens` (display-only; a small backup of flagged employees is kept in `employee_legacy_flags_backup_20261125`) and deletes the unused `finance_reports` feature override rows. Deploy the matching code first; one-shot.
- `20261126_fix_advance_application_ambiguity.sql` — repairs `replace_customer_advance_application_atomic` ("column reference amount is ambiguous" when an advance is applied to an issued invoice). Independent of the code deploy; re-runnable.
- `20261127_invoice_paid_status_with_advances.sql` — receipts now count posted advance applications when deciding an invoice is `paid` (patches `post_atomic_finance_operation`; also corrects invoices left on `sent`). Independent of the code deploy; re-runnable.
- `20261214_edit_invoice_with_advances.sql` — atomically edits invoice lines and releases any excess applied advance back to the customer's available balance. Apply before deploying the matching code; re-runnable.
- `20261215_post_pending_invoice_advances.sql` — posts pending advances when drafts are issued and repairs pending applications on issued invoices. It stops without changes if an invoice journal is missing or balances are inconsistent; resolve those cases before retrying. Re-runnable.
- `20261215_atomic_purchase_payment_report_edit.sql` — apply **before deploying the matching code**. Installs an atomic Transaction Report purchase-payment edit RPC that preserves separate payable/cash/rounding amounts, rejects overpayments and inconsistent journals, and synchronizes the payment, ledger, event and invoice status in one transaction. Re-runnable; changes no existing data. Rollback is in `supabase/rollbacks/`.
- `20261215_repair_pin_2026_0019_payment.sql` — initial manual incident repair, already observed applied in production. Removes the corrupted rounding debit caused by the old report handler. Its initial cash/rounding assumption was subsequently corrected by the owner; **follow with `20261215_correct_pin_2026_0019_cash_rounding.sql`**. Retained unchanged as applied history.
- `20261215_correct_pin_2026_0019_cash_rounding.sql` — run manually **after the initial repair above**; no code-deploy dependency. Owner clarified actual second cash payment is 67,745.00. Restores Dr Rounding Off 0.01, corrects Cr Bank/Cash and payment amount to 67,745.00, and retains Dr Vendor Payable 67,744.99. Preserves dates and references. Guarded to the verified invoice/payment/journal; re-runnable; refuses unexpected data. Take a backup before applying.
- `20261215_purchase_invoice_edit_rounding.sql` — apply **before deploying the matching invoice-edit form/API**. Replaces the old gross-cash overpayment check with net settlement validation, includes unsubmitted payments in totals, preserves unchanged payment journals, and posts signed rounding separately from actual cash. Invoice, lines, event and payment journals update atomically. Re-runnable function replacement; changes no existing financial records by itself.

## Migration discipline

The current source includes several “repair” migrations that rewrite deployed SQL functions. Before applying one, inspect the target function signature with `to_regprocedure()`/`pg_get_functiondef()`. After applying it, test the exact user flow that originally failed. New repairs should prefer explicit function recreation over text replacement when practical.
