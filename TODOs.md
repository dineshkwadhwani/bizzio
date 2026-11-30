# Bizzio Online — TODOs

Last updated: 2026-11-30. Kept by hand; the working list also lives in the agent session database. Owner of commits: Dinesh, from GitHub Desktop only (agents never commit or push).

## Do next (operations)

- [ ] **Commit and deploy** the uncommitted work (plan changer, legacy-flag removal, approval-inbox error, docs). Files: see `git status`.
- [x] **Run `supabase/migrations/20261125_remove_legacy_flags.sql`** (done 2026-11-30) in the Supabase SQL editor **after** the deploy. It drops `employees.is_hr`, `is_support`, `hr_screens` (backup of the 2 flagged employees, EMP-0001 and EMP-0019, goes to `employee_legacy_flags_backup_20261125`) and deletes the unused `finance_reports` override row. One-shot.
- [ ] **Test the flows that save data** (not exercised in this session, because they write to production): add and edit an employee with a salary, pay salary / run payroll for one person, add a timesheet entry, apply for leave, submit and approve an expense claim (as employee and manager), and the **Confirm change** step of Change plan on a low-risk company.
- [ ] **Drop the backups once satisfied:** `drop table employee_compensation_backup_20261124;` and later `drop table employee_legacy_flags_backup_20261125;`.
- [ ] **Set `CRON_SECRET`** in Vercel (reminder cron routes return 503 until it is set). Reminders only run for companies that switch them on.
- [ ] **Upgrade Next.js** (`npm audit`: 8 vulnerabilities including a critical one in 14.2.15). Needs its own testing.

## Security follow-ups

- [ ] **Policies for the remaining tenant tables** (`platform-rls-remaining-tables`): subteams, account_head_requests, products, outbound_email_logs, company_payroll_settings and other tables still on the generic "everyone in the company" policy. Add explicit policies; make "new tenant tables ship with a policy" the rule.
- [ ] **Storage bucket policies**: employee documents (Aadhaar, PAN), expense receipts, invoice/purchase attachments have not been reviewed.
- [ ] Hierarchy checks in RLS (`auth_can_see_employee`, `is_subordinate_of`) run per row: fine now, revisit if a company grows to thousands of employees.

## Product work decided but not built

- [ ] **Stage C — admin screens through templates** (`tpl-stage-c-admin-keys`): template permissions for Employees, Departments, Titles, Leave types, Holidays, Approval settings, Payroll config, Projects, Chart of accounts, Expense categories, so HR or finance staff can do admin work without being company admin. Changes the admin routes, the browser-side writes and their RLS. Largest open item.
- [ ] **HR-flagged employees** (`platform-hr-admin-screens`): EMP-0001 and EMP-0019 lost `/admin` access when the route guard went live. Stage C is how to give it back.
- [ ] **Travel Expenses** module (reserved in Pro and Max Pro; no features built).
- [ ] **Plan deletion** (plans can only be taken off sale) and a per-company feature-override UI (not needed today).

## Smaller items

- [ ] **Email template catalogue** (`notif-templates`): templates are hard-coded in `src/lib/resend.ts`; build a registry (template, module, trigger, configuration).
- [ ] **Support notifications** (`support-notify-wire`): notify the platform admin of new tickets and submitters of status changes (register types in `notification_catalog`).
- [ ] **Finance report pages check** (`fin-report-pages`): confirm journal, transactions, balance-sheet and account report pages are each gated by the Finance module, `is_finance` and their report permission, then close.
- [ ] **Register `/admin/approvals`** (`fin-account-head-requests`): it is the company admin's shared approval inbox, owned by Platform; make the module registry say so.
- [ ] Reviewing the Director, Manager and Sales Executive templates: they have the Finance switch on from the earlier majority rule; confirm that is intended.

## Deferred on purpose

- [ ] **Automated test suite** (`platform-automated-tests`): waits for a separate Supabase test project. Plan: logic tests for access rules and plan gates, route-level tests, and the SQL access tests used in this session (throwaway Postgres via PGlite) turned into a repeatable script.
- The DCR reminder cron runs at 23:30 IST: accepted.
- The department "Head of Department" field exists but is unused: left as is.

## Closed this session (for reference)

Module registry and module-driven navigation; Insights catalog; Support module; cron auth and opt-in reminders; route guard (`src/middleware.ts`); template module switches; plan matrix and Plan Configuration page; template "Not in your plan" lock; approvals plan checks and filtered lists; HRMS gates; notification settings filtered by plan; Change plan for a company; database access hardening (migrations `20261120` to `20261124`); salary and bank details moved to `employee_compensation`; legacy HR/Support flags and the `finance_reports` override removed from code; docs and per-plan smoke test.
