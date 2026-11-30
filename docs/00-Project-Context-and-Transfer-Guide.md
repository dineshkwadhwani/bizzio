# Bizzio Online — Project Context and Transfer Guide

**Audit date:** 2026-11-04 (Asia/Kolkata)  
**Repository:** `bizzio`  
**Application:** Bizzio.online, a multi-tenant Indian SME operations and finance SaaS

## Purpose of this document

This is the handoff document for moving the repository to another machine, VS Code workspace, or maintainer. It describes the current source tree, security boundaries, data model, workflows, integrations, migration discipline, and known verification requirements.

## Current technology

- Next.js 14.2.15 App Router, React 18, TypeScript 5.5, Tailwind CSS 3.
- Supabase: Postgres, Auth, Storage, RLS, SQL functions/triggers.
- Resend: platform and tenant-configured transactional email.
- Razorpay: registration subscription checkout/payment links and rejection refunds.
- XLSX: DCR bulk-upload parsing.
- Zod/react-hook-form/date-fns/lucide-react for validation, forms, dates, and UI.
- Deployment target: Vercel; production domain is configured through `NEXT_PUBLIC_APP_URL`.

## Source-of-truth order

1. The actual TypeScript/SQL source in `src/` and `supabase/`.
2. The latest migration files, in filename order.
3. The current docs in this folder.
4. Older product/spec documents, which may describe the original scope and can contain historical “scaffolded” statements.

The repository contains migration filenames through `20261125` (the access-hardening migrations `20261120`–`20261124` and their rollbacks are described in `RBAC-Operations.md`; the current state is in `Handoff-2026-11-30.md`). Those filenames are the project’s migration sequence; they are not proof that every migration has been applied to a particular Supabase project. Before production work, compare the repository sequence with Supabase’s migration/deployment history.

## Application surfaces

- Public: landing, pricing, about, contact, terms, privacy, login, registration, password recovery, health check.
- SuperAdmin: platform dashboard, companies, approval/rejection/suspension, plans, coupons, notifications, audit log, and optional company-admin impersonation/manage mode.
- Company Admin: dashboard, profile, branding, email/notification settings, employees, departments, titles, projects, leave types, holidays, expense categories, permissions, approvals, payroll configuration, account heads, reports.
- Employee application: dashboard, profile, attendance, directory, leave, approvals, expenses, timesheets, leads/DCR, payroll/payslips, finance operations, reports, help, notifications.

## Security model

- Roles are only `superadmin`, `company_admin`, and `employee`.
- All tenant records use `company_id`; Supabase RLS is the isolation boundary.
- Employee access additionally depends on active employee status, company status, plan/module entitlement and feature exclusions, permission-template switches and toggles, employee overrides, and hierarchy scope. Since `20261120`–`20261124` the database enforces these too (row-level security), not only the app; new tenant tables need an explicit policy.
- Service-role access is server-only and is used for auth administration, cross-user notifications, email logging, and protected platform actions.
- Never expose `SUPABASE_SERVICE_ROLE_KEY`, Resend encryption keys, tenant Resend API keys, Razorpay secret keys, or Turnstile secret keys to the browser.
- UI navigation is not authorization. Every privileged API route must guard the request and every SQL function must validate company/actor scope.

## Accounting invariants

- INR only; money is `numeric(14,2)`.
- Journals must balance debit and credit totals.
- Draft sales invoices do not post; reviewed/issued invoices post on `invoice_date`.
- Sales receipts post on `received_at`; purchase payments post on `paid_at`; expense reimbursements post on their actual `paid_at` date.
- Customer/vendor/employee party accounts are company-specific and must never be reused across tenants.
- Customer advances initially credit the common company liability account `Customer Advances`; application to an invoice debits that liability and credits the customer receivable.
- Purchase input GST is posted to the company’s `Paid GST` asset account; sales GST is credited to `GST Payable` liability.
- Rounding adjustments use the company `Rounding Off` expense account and may be positive or negative according to the payment reconciliation rules.

## Current high-risk areas

- Dynamic repair migrations that rewrite `pg_proc.prosrc` are formatting-sensitive. Prefer explicit `create or replace function` definitions for future repairs.
- Any new SQL query involving PL/pgSQL variables with names such as `amount`, `journal_id`, or `rounding_off_amount` must qualify table columns with aliases.
- A document’s issue/accrual date and its later cash-settlement date are intentionally different.
- Email sender identity is tenant-specific only when the tenant Resend configuration is complete and verified. The email log records sender source and fallback reason.
- Existing production data may require data-repair migrations; do not edit historical rows manually in the dashboard without a guarded, idempotent migration.

## First-day transfer checklist

1. Clone/copy the repository including `supabase/`, `scripts/`, `docs/`, and lockfile.
2. Install Node.js 20+ and run `npm install` using the existing lockfile.
3. Copy `.env.example` to `.env.local`; obtain secrets from the approved secret manager, never from source control.
4. Confirm the Supabase URL/project, Auth redirect URLs, Storage buckets, RLS, and migration state.
5. Apply only unapplied migrations in filename order and record the result.
6. Run `npm run build`; run the application locally with `npm run dev`.
7. Verify `/health`, login, registration pending/approval, one employee, one attendance/leave path, one finance posting, one email test, and one permission boundary.
8. Deploy to the intended Vercel project and configure the same environment variables, webhook URLs, cron protection, and custom domain.

## Useful commands

```bash
npm install
npm run dev
npm run build
npm run start
npm run seed:superadmin
```

`npm run lint` is not a reliable non-interactive check in the current repository because Next.js may open its first-time ESLint configuration prompt. Treat a clean TypeScript/build run as the current repeatable verification until an ESLint config is added.

## What is not proven by a source-only audit

- Whether every migration in this repository is applied to production.
- Whether production environment variables contain valid/current credentials.
- Whether Resend domains, Razorpay webhooks, Turnstile, Vercel cron, and Supabase Auth redirect URLs are currently configured correctly.
- Whether the live database contains all expected seeded accounts, plans, permission-template updates, or historical repair rows.

Use the deployment and live-verification procedures in `Module-12-Platform-Operations-Deployment.md` before declaring a transfer complete.
