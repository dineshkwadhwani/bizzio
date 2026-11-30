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
4. Confirm RLS/policies and storage policies for every new table/bucket. A new tenant table must ship with an explicit policy (see `RBAC-Operations.md`, "Database-level access"); the original generic policy lets everyone in the company read and write.
   Some migrations must run before their code is deployed and some after; the header of each says which (for example `20261123`/`20261124` salary details, `20261125` legacy flags). Rollback scripts for the two largest access migrations are in `supabase/rollbacks/`.
5. Run `npm run build` locally and in CI.
6. Configure Vercel environment variables for the target environment.
7. Update Supabase Auth redirect URLs and Razorpay webhook URL after domain changes.
8. Smoke-test login, pending registration, approval, one tenant email, one finance journal, and one RLS boundary.

## Operational checks

- `/health` and `/api/health` check integration availability.
- Cron routes: `/api/cron/dcr-reminders` and `/api/cron/timesheet-reminders` require `Authorization: Bearer $CRON_SECRET` (set `CRON_SECRET` in the deployment platform; Vercel sends it automatically). They only act for companies that switched the matching reminder on in Notification Settings.
- `scripts/seed-superadmin.ts` is a one-time administrative bootstrap, not a normal deployment migration.
- Use Supabase SQL to verify active plans, company statuses, account-head seeds, permission templates, migration-created columns/functions, and outbound email logs.

## Route guard (`src/middleware.ts`)

The middleware must live in `src/` because the project uses `src/app`; a root-level `middleware.ts` is silently ignored by Next.js (check `.next/server/middleware-manifest.json` is not `"middleware": {}`, or that `next build` prints `ƒ Middleware`).

- Logged-out visitors are redirected to `/login?redirectTo=…` from pages and receive a `401` JSON error from APIs.
- Disabled users are redirected to `/login?disabled=1` (pages) or receive `403` (APIs).
- `/superadmin/*` is SuperAdmin-only; `/admin/*` is company admin and SuperAdmin only. API handlers still apply their own role, module and permission checks.
- The public list is `PUBLIC_PAGE_PREFIXES` / `PUBLIC_API_PREFIXES` in `src/lib/route-access.ts`. `npm run check:access` prints every route reachable without a login and fails if a private section is exposed; run it whenever a route is added.

### Access smoke test (run on a preview deployment before promoting)

| Signed in as | Do this | Expect |
|---|---|---|
| Nobody | Open `/app/dashboard`, `/admin/employees`, `/superadmin/companies`, `/help` | Redirected to the login page |
| Nobody | Open `/`, `/pricing`, `/register`, `/forgot-password`; submit the registration form | All work |
| Employee | Log in; open `/admin/employees` and `/superadmin/companies` | Sent to the dashboard |
| Employee | Use attendance, leave, a report | Works as before |
| Company admin | Log in; open Employees, Departments, Notification Settings | Works |
| Company admin | Open `/superadmin/companies` | Sent to the dashboard |
| SuperAdmin | Open Companies, Plans, Support Tickets | Works |
| SuperAdmin | Open `/admin/employees` | Works (manage as admin) |
| Disabled user | Try to sign in or reload a page | Sent to login with the disabled message |
| Anyone | Log in after being redirected from a private link | Returned to the page requested |

### Per-plan smoke test (after changing plans or modules)

Check one company per plan, signed in as the roles shown. "Expect missing" means the item is absent from the sidebar, the dashboard and Insights, and its URL shows "not part of your plan" or an error.

| Plan | As | Expect present | Expect missing |
|---|---|---|---|
| Basic | Employee | Attendance, Leave, Timesheet, Expenses, My Tasks, Support | Operations, Payroll, Finance items |
| Basic | Sales user | Leads, DCR | Quotations, invoices, payments |
| Basic | Company admin | People screens, Projects, Expense Categories, Permission Templates ("Not in your plan" on Operations, Payroll, Finance) | Configure Salary, Chart of Accounts |
| Advanced | Operations user | Customers, vendors, quotations, sales and purchase documents, Make/Receive Payments, Sales and Purchase reports | Finance reports, Chart of Accounts, Bank Import, standalone payment option |
| Advanced | Payroll user (Payroll switch, no Finance) | Salary, payroll | Finance screens |
| Advanced | Expense processor (Expense switch, no Finance) | Review, approve and pay claims | Finance screens |
| Pro and Max Pro | Finance user | Finance reports (journal, transactions, balance sheet), Chart of Accounts, Bank Import, Ad-hoc entries, standalone payments | Travel Expenses (not built yet) |
| Any | Manager | Approvals for leave, timesheets and claims of their reports | Other teams' data |
| Any | Employee | Only their own attendance, leave, timesheets, claims, documents | Colleagues' data; salary or bank details of others |
| Any | Company admin | Everything in the company that their plan includes | Plan, status and billing fields (platform admin only) |

After a plan or module change also check: an approval for a module the company no longer has cannot be decided; the Notification Settings page lists only notification types of included modules; a template cannot switch on anything marked "Not in your plan".

## Recovery principles

- Prefer an additive, idempotent migration over editing applied migration files.
- Guard company-specific data repairs by company ID, document number, expected totals, and “already fixed” checks.
- Never use destructive broad deletes in production.
- Preserve ledger balance and transaction-event links when repairing dates or rounding entries.
