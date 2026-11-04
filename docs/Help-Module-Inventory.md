# Help module inventory

This is the planned context-sensitive help coverage for Bizzio. Each module will have a module help page, and each screen will link to its relevant page section through the info icon in the screen header.

1. Landing, Login & Registration — public pages, authentication, company registration and subscription payment.
2. Company Admin & Setup — company settings, employees, permissions, approvals, leave configuration and Chart of Accounts.
3. Attendance & Leave — attendance actions, leave requests, balances and approval outcomes.
4. Timesheet & DCR — timesheets, customer/lead interactions and activity reporting.
5. Expense Reimbursement — employee expense claims, receipts, approvals and reimbursement status.
6. Finance & Accounting — customers, vendors, sales and purchase cycles, payments, ledger entries, imports and reports. **First module implemented.**
7. Payroll — salary configuration, monthly calculation, salary payment and payslip review.
8. Sales CRM, Leads & DCR — lead masters, product/project selection, interactions, bulk upload and follow-up reporting.
9. Operations & Procurement — vendors, customers, projects, quotations, orders, invoices, payments and delivery challans.
10. Email, Notifications & Documents — tenant Resend, document mail, email logs, notifications and attachment hygiene.
11. SuperAdmin & Platform Operations — approval lifecycle, plans, coupons, refunds, health, deployment and migration operations.
12. Shared Workspace — dashboard, profile, directory, notifications and cross-module approvals.

The current Finance help covers the live `/app/finance/*` route families, including list, create, detail, edit, payment, import and report workflows. The current help implementation also exposes payroll, leads/DCR, and platform topics through route-aware help content. Future screens should follow the same pattern: shared info button, route-aware help context, field descriptions, action explanations and workflow notes.
