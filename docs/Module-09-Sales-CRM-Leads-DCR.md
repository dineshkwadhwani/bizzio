# Module 9 — Sales CRM, Leads, DCR and Pipeline

## Product model

The Sales workspace separates master lead management from interaction reporting:

- **Leads** stores prospects/customers, contact person/phone, product, project, status, and next follow-up date.
- **DCR (Daily Call Report)** records one or more interactions for a day against leads.
- **Pipeline/follow-up reports** expose lead follow-up dates and interaction history.
- Product and Project values are company masters; a lead may reference an active product and project.

## Routes

- Leads: `/app/leads`.
- DCR: `/app/dcr/create`, `/app/dcr/daily`, `/app/dcr/range`, `/app/dcr/[leadId]`, `/app/dcr/bulk-upload`, `/app/dcr`.
- Reports: `/app/reports/dcr`, `/app/reports/dcr/[employeeId]`, `/app/reports/dcr/[employeeId]/[date]`, `/app/reports/follow-up`.
- Company Admin projects: `/admin/projects`.

## APIs

- `/api/app/dcr`, `/api/app/dcr/create`, `/api/app/dcr/range`.
- `/api/app/dcr/[leadId]`, `/api/app/dcr/[leadId]/interactions`.
- `/api/app/dcr/bulk-upload`.
- `/api/admin/projects`.

## Access

- Company must have the `dcr` module.
- Employee must have `is_sales = true`.
- `manage_leads` controls the Leads menu and lead CRUD.
- `view_all_leads` is a separate permission for company-wide lead visibility; without it, the user sees the permitted personal scope.
- `submit_dcr` controls DCR creation.
- `view_dcr_reports` and `view_follow_up_reports` control reports.
- Sales Manager templates are seeded with company-wide lead visibility by migration `20261031_all_leads_permission.sql`; verify title/template synchronization in live data.

## Lead creation and bulk upload

Single lead creation captures the prospect/customer name plus optional contact person and phone, and requires/selects an active product when product master data is configured. Project selection uses the existing company Projects master; do not create a second project table.

The bulk-upload template intentionally contains lead fields only. Interaction fields such as call date, status, next follow-up, and DCR details do not belong in the lead import template. DCR is created separately through the DCR workflow.

## Project workflow

Company Admin creates projects with name, customer or internal-company flag, start date, optional end date, and optional project manager. Employees select projects in timesheets and leads can reference projects. Project rows are editable from the Projects page.

## DCR workflow

The user selects the project first, then a lead belonging to that project, then records the interaction details and follow-up date. Multiple interactions can be added to one DCR day. Bulk upload creates DCR rows from the template through the dedicated upload page.

## Data and migration history

- `20261016_timesheet_projects.sql` created Projects and `timesheet_entries.project_id`.
- `20261023_dcr_lead_contact_details.sql` added lead contact details.
- `20261028_sales_leads_dcr_permissions.sql` separated Leads/DCR permissions.
- `20261029_lead_products.sql` added product master and `dcr_leads.product_id`.
- `20261030_lead_projects.sql` linked leads to the existing Projects master.
- `20261031_all_leads_permission.sql` added `view_all_leads` defaults for Sales Managers.

## Verification checklist

- Confirm a Sales Executive sees only Leads/DCR allowed by toggles.
- Confirm a Sales Manager with `view_all_leads` sees all company leads.
- Confirm project filtering limits the lead dropdown to that project.
- Confirm follow-up date appears in pipeline filters/report.
- Confirm bulk lead upload does not create interactions.
