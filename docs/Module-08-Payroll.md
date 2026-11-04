# Module 8 — Payroll and Payslips

## Scope

Payroll is a separate company module (`payroll`) with Company Admin configuration and employee-facing calculation/payslip views. It uses employee salary fields, attendance, approved paid leave, enabled earning/deduction components, and the existing company/employee accounting model.

## Routes and APIs

- Admin: `/admin/payroll` and `/api/admin/payroll/config`.
- Employee: `/app/payroll` and `/app/payroll/print`.
- General printable payslip: `/payslip/print`.
- Finance salary workflows: `/app/finance/salary` and `/api/app/finance/salary`.

## Configuration

`company_payroll_settings` controls whether Basic, HRA, Bonus, Special Allowance, Other Allowance, Tax Deduction, Professional Tax, Other Deductions, and TDS are included. The employee row stores the corresponding salary component values.

## Calculation model

`calculatePayroll()` normalizes a selected month, loads employee salary, attendance, payroll settings, and approved leave, then calculates:

- calendar days in the month;
- present days (`present` = 1, `half_day` = 0.5);
- paid leave days from approved paid leave types;
- paid days capped at calendar days;
- prorated gross earnings;
- prorated enabled deductions;
- net calculated amount and TDS amount.

An employee with no salary record returns no payroll calculation. Payroll is not a statutory payroll engine; statutory compliance, payslip approval, and payment posting must be validated with the current product requirements before extension.

## Accounting and payment

Salary payment rows and journals use the employee salary party/account setup. Payment date is the settlement date for the cash/bank journal. Attachments and transaction-event grouping are supported by the finance layer.

## Permissions and visibility

- Payroll is plan-gated by the company’s feature bundle.
- `finance_salary` controls salary payment actions.
- `view_payroll_reports` controls payroll reports; current permission defaults preserve payroll report visibility unless explicitly disabled.
- Company Admin configures payroll; employee pages show only the employee’s own payroll/payslip data unless a report scope grants broader access.

## Verification checklist

- Configure each payroll toggle and confirm a component appears/disappears.
- Test present, half-day, unpaid leave, and paid leave proration.
- Test month boundaries and an employee with no salary.
- Confirm salary payment date and journal date are the payment date, not the payroll period start.
- Confirm a user without payroll entitlement or permission cannot access the page/API.
