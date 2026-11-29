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

## Migration discipline

The current source includes several “repair” migrations that rewrite deployed SQL functions. Before applying one, inspect the target function signature with `to_regprocedure()`/`pg_get_functiondef()`. After applying it, test the exact user flow that originally failed. New repairs should prefer explicit function recreation over text replacement when practical.
