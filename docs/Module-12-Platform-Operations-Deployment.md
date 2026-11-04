# Module 12 — Platform Operations, Registration Approval and Deployment

## Company registration lifecycle

Registration creates a company in a non-active state. The user must not gain normal company access until platform approval/activation. The platform flow includes pending approval messaging, optional paid-plan checkout, Razorpay webhook verification, activation, and recovery/invite-link delivery.

Relevant pages/APIs:

- `/register`, `/register/pending`, `/register/payment/success`.
- `/superadmin/companies`, `/superadmin/companies/[id]`.
- `/api/register`, `/api/register/coupon`, `/api/register/payment/verify`, `/api/webhooks/razorpay`.
- SuperAdmin approve/reject/status routes under `/api/admin/companies/[id]/...`.

Pending users should receive the professional message: **“Your registration approval is pending. Please check again in 24 hours.”** The application guard rejects non-active company accounts; verify both login messaging and API rejection when testing.

## Payment and rejection refund

Razorpay is used for registration/subscription payment only. A rejected paid registration may be refunded through the registration refund flow (`20261101_registration_refunds.sql` and `refundRegistrationPayment()`), with the rejection reason and refund result recorded according to the current implementation. Terms and Conditions must describe the approval dependency and refund policy in user-facing language.

## Environment variables

See `.env.example` for the full list. Required families:

- app URL/name;
- Cloudflare Turnstile site/secret keys;
- Supabase URL, anon key, service role key;
- Resend platform key/from identity and encryption key;
- Razorpay public/secret keys and webhook secret;
- VAPID public/private/subject;
- one-time SuperAdmin seed credentials.

## Deploying safely

1. Back up/verify Supabase before migration work.
2. Apply migrations in filename order; do not skip repair migrations merely because the underlying feature appears to work.
3. Check function signatures after `create or replace function` migrations.
4. Confirm RLS/policies and storage policies for every new table/bucket.
5. Run `npm run build` locally and in CI.
6. Configure Vercel environment variables for the target environment.
7. Update Supabase Auth redirect URLs and Razorpay webhook URL after domain changes.
8. Smoke-test login, pending registration, approval, one tenant email, one finance journal, and one RLS boundary.

## Operational checks

- `/health` and `/api/health` check integration availability.
- Cron routes: `/api/cron/dcr-reminders` and `/api/cron/timesheet-reminders`; protect and schedule them in the deployment platform.
- `scripts/seed-superadmin.ts` is a one-time administrative bootstrap, not a normal deployment migration.
- Use Supabase SQL to verify active plans, company statuses, account-head seeds, permission templates, migration-created columns/functions, and outbound email logs.

## Recovery principles

- Prefer an additive, idempotent migration over editing applied migration files.
- Guard company-specific data repairs by company ID, document number, expected totals, and “already fixed” checks.
- Never use destructive broad deletes in production.
- Preserve ledger balance and transaction-event links when repairing dates or rounding entries.
