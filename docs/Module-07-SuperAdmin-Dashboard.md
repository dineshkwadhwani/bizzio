# Module 7 — SuperAdmin Dashboard
**Detailed Functional Spec** | Companion to: SME-Platform-Requirements-Spec-v1.md, Module-01 through Module-06

---

## 1. Companies List

- Table of all companies: Company Name, Status (Pending / Payment Pending / Active / Suspended / Deactivated / Rejected), Plan, Employee Count, Submitted/Activated Date
- Search/filter by name, status, plan
- Click into a company → **Company Drill-Down** (§2)

---

## 2. Company Drill-Down

Clicking a company opens a detail view with:

### 2.1 Company Details
- Full registration info (name, address, city, contact person, phone, email)
- Status, with actions available depending on current state:
  - **Pending** → Approve / Reject (Module 1 §4.5) — Reject is the pre-activation, terminal decision
  - **Active** → **Suspend** or **Deactivate**
  - **Suspended** → **Reactivate** (back to Active)
  - **Deactivated** → **Reactivate** (back to Active)
- Plan assignment, with ability to change the company's plan directly from here (**Change plan**, §2.5)

**Suspended vs Deactivated — both block all logins for the company's users and retain all data untouched, but differ in intent:**
- **Suspend** — a temporary, arbitrary-reason hold initiated by SuperAdmin (e.g., a policy issue being investigated, a support hold). Meant to be short-lived and reversed once resolved.
- **Deactivate** — typically used when a company's paid subscription has lapsed (didn't renew/pay). Data is fully retained so the company can be reactivated later if they come back and settle payment. (Note: v1 has no automated recurring-billing/renewal-tracking system — Razorpay is only used for the one-time Pro payment at registration approval, per Module 1 §4.5. Deactivating for non-payment is therefore a **manual SuperAdmin action** for now, not a system-triggered auto-expiry. Flag if you want renewal tracking/reminders built out as a future module.)

Both statuses show distinctly in the Companies List (§1) so SuperAdmin can tell at a glance why a company is inaccessible.

### 2.2 Licensed modules (this company)
- Shows the company's assigned package and which sellable modules it includes
  (HRMS, Time Reporting, Expense, Sales, Operations, Payroll, Finance, Travel
  Expenses). The package catalog is defined on the Plan Configuration page (§4);
  the starting catalog is Basic (HRMS, Time Reporting, Expense, Sales), Advanced
  (+ Operations, Payroll), Pro (+ Finance, Travel Expenses, custom email domain)
  and Max Pro (everything, currently the same as Pro).
- Platform, Insights, Notifications and Support are in every plan.
- The application requires the assigned plan to be active before module access
  is granted. Per-company feature overrides are not used for module access.

### 2.3 User List (this company)
- Searchable list of all employees in this company (name, email, role/flags, status Active/Left)
- **SuperAdmin can trigger a password reset for any user** — sends the same secure Resend reset-link email used in the standard Forgot Password flow (Module 1 §3); SuperAdmin never sets or sees a password directly
- (Cross-reference: Company Admin gets this same "reset a user's password" action for their own company's employees — added to Module 2)

### 2.5 Change plan (upgrade or downgrade)
- On the company page, choose a plan and press **Review change**: the platform
  admin sees what the company gains and loses, and confirms. The change is
  written to the Audit Log (from, to, gained, lost).
- A plan that is off sale cannot be chosen (every access check needs an active
  plan, so the company would lose access).
- Gained modules are available at once, but only people whose permission
  template turns them on use them; the company admin adjusts templates.
  Template settings for modules a company loses are kept and work again if it
  moves back; features the new plan excludes are switched off in its templates.

### 2.4 "Manage as Admin" Mode
- SuperAdmin can enter a company's admin area with the **same configuration capabilities as that company's own Company Admin** — departments, employees, permission templates, expense categories, holiday calendar, chart of accounts, etc. (all of Module 2 and Module 6's admin-facing screens)
- Intended for support/onboarding-assistance use cases (e.g., helping a company get set up, fixing a misconfiguration) — not a hidden/silent impersonation
- **Every action taken in this mode is logged to an Audit Trail** (§8) — attributable to the specific SuperAdmin user, not anonymous

---

## 3. Package and module access

### 3.1 Plan-Level Bundle
- Each Subscription Plan defines the modules available to companies on that
  plan, and may switch off individual features (permissions) inside a module it
  includes. The canonical module keys are `hrms`, `time_reporting`, `expense`,
  `sales`, `operations`, `payroll`, `finance` and `travel_expenses`; feature
  exclusions are stored as `excluded_features`. Old keys (`hr`, `timesheets`,
  `dcr`) are still understood until a plan is saved from the Plan Configuration
  page. See `RBAC-Operations.md` for the full model.

### 3.2 Employee-level access
Within an enabled module, a Permission Template decides who uses it: module
switches (Finance, Operations, Sales, Time Reporting, Expense processing,
Payroll) plus individual permissions and reports. Each title uses one template.
The Finance, Operations, Sales and Time Reporting switches are copied onto the
employee's capability flags by the database, because SQL functions read them.
Navigation is only a display convenience; API/page guards and the database's
row-level security enforce the same checks.

---

## 4. Subscription Plan Management

- The **Plan Configuration** page (`/superadmin/plans`) is one matrix of plans against modules and individual features. The platform admin can **create and edit** plans, set name, description, offer and original price, tick modules, untick individual features, switch the custom email domain, and put a plan on or off sale. Plans cannot be deleted; take them off sale instead.
- Always-on modules (Platform, Insights, Notifications, Support) are shown locked.
- A change that takes access away from companies already on a plan lists the effect and needs confirmation; every change is recorded in a change history on the page (`plan_change_log`).
- Each plan has: Name, Description, Offer Price, Original/Strikethrough Price, included modules and features (§3), and an **On sale** switch
- **The Active toggle controls both availability and access** — plans marked
  Active show a live select/purchase option; inactive plans may appear as
  "Coming Soon", but companies assigned to an inactive plan cannot use its
  modules until an active plan is assigned.

---

## 5. Platform Analytics (SuperAdmin scope)

Kept intentionally focused on **platform growth**, not deep per-company usage — that level of detail belongs on the Company Admin's own dashboard (§6), since it's more actionable to them than to SuperAdmin:
- **New Companies per Month** — growth chart (registrations, approvals, rejections trend)
- Companies by status breakdown (Pending / Active / Suspended / Rejected) and by plan (Basic vs Pro split)
- Total active employees across the platform

---

## 6. Company Admin Home Dashboard (new addition — please confirm)

Since deep usage data is more meaningful to the Company Admin than to SuperAdmin, I'd suggest giving Company Admin a home-screen dashboard with at-a-glance KPIs for their own company, e.g.:
- Today's attendance snapshot (Present / Absent / On Leave counts)
- Pending approvals awaiting action (Leave, Expense) — company-wide count
- Expense claims in "Ready for Payment" queue
- Headcount trend (Module 2 §8's Headcount Report, summarized)
- Unpaid Invoices total (if Accounting/Pro is enabled)

This wasn't explicitly scoped before now — flag if you want this simpler (e.g., just links to the existing reports, no dashboard widgets) or want specific KPIs different from the above.

---

## 7. Audit Trail (Manage as Admin and RBAC actions)

- Every action SuperAdmin performs while in "Manage as Admin" mode (§2.4) for a company is logged: timestamp, SuperAdmin identity, company, action type (e.g., "Created employee," "Changed approval hierarchy depth," "Deactivated department"), and the entity affected
- Viewable by SuperAdmin in a dedicated **Audit Log** screen, filterable by company, date range, and action type
- Not visible to Company Admin/employees in v1 — it's a SuperAdmin-facing accountability record, not a company-facing activity feed (flag if you'd want the company to see when SuperAdmin acted on their behalf)
- Permission-template creation/updates and employee access changes (including
  hierarchy, capability flags, mark-left, and password reset actions) are also
  recorded as RBAC audit events. The existing `audit_logs.superadmin_id`
  column stores the actor user reference for these events.

---

## 8. Confirmed Decisions Log

1. **Three distinct company states beyond Pending/Rejected**: Active, Suspended (temporary, arbitrary-reason, reversible), and Deactivated (typically for lapsed/non-renewed subscription, data retained, reversible if they return and settle payment).
2. **Inactive plans show as grayed-out "Coming Soon"** on the registration/pricing pages, not hidden.
3. **Company Admin Home Dashboard stays in scope** — KPIs as proposed in §6 (attendance snapshot, pending approvals, unpaid invoices, headcount trend).
4. **Audit trail is maintained** for all SuperAdmin "Manage as Admin" actions, visible to SuperAdmin only.
5. **Plans are configured by the platform admin** on one matrix (modules and features), with confirmation and history; **plan changes for a company** are made from its page and audited.

---

**Next step:** This closes out functional scoping for all modules. We move to **database schema design (Supabase tables + RLS policies) and the full page/route inventory**, then build.
