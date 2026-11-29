# Module 11 — Email, Notifications, Attachments and Auditability

## Email channels

`src/lib/resend.ts` provides two sender paths:

- **Platform email:** uses `RESEND_API_KEY`, `RESEND_FROM_NAME`, and `RESEND_FROM_EMAIL` (default `contact@bizzio.online`). Used for registration, approval, password/recovery, and platform lifecycle messages.
- **Tenant email:** decrypts the company’s stored Resend API key and sends from the configured company sender when enabled, complete, and domain-verified. If configuration is incomplete, document mail may fall back to the platform sender and the reason is recorded.

Tenant email configuration is managed at `/admin/email-settings`; status/test APIs are `/api/app/settings/email` and `/api/app/settings/email/status`.

## Document mail

Quotation, Purchase Order, and Sales Invoice mail paths generate the HTML document and attach a PDF where implemented. They use `sendLoggedTenantEmail()` so every attempt is recorded in `outbound_email_logs` with recipient, subject, sender, sender source, provider message ID, status, error, notification type, and fallback metadata.

Relevant APIs:

- `/api/app/finance/quotations/[id]/send-email`
- `/api/app/finance/po/[id]/send-email`
- `/api/app/finance/invoices/[id]/send-email`

## Notifications

`src/lib/notifications.ts` writes in-app notifications and optionally sends Web Push using VAPID keys. Delivery is controlled by notification catalog, global settings, company settings, and user push subscriptions. Missing `web-push` or VAPID configuration does not block the notification row; push is skipped.

### Reminders are opt-in

The four reminder types (`dcr_daily_reminder`, `dcr_manager_reminder`, `timesheet_month_end_reminder`, `timesheet_manager_reminder`) are listed in `OPT_IN_NOTIFICATION_TYPES`. They are **off** for a company until its admin switches them on in **Admin → Notification Settings**; every other notification stays on until switched off. A company's explicit setting always wins, and a SuperAdmin global disable still overrides it.

- `/api/cron/dcr-reminders` (daily) and `/api/cron/timesheet-reminders` (daily, acts on the last day of the month, IST) only process companies that have the matching reminder on and whose plan includes the module. Both require `Authorization: Bearer $CRON_SECRET`.
- Employee and manager reminders are switched independently. Managers receive one summary per run, not one message per employee.
- Regardless of the setting, the employee dashboard shows a **My Tasks** tile (`src/lib/my-tasks.ts`): this month's timesheet while it is unsubmitted, and today's DCR until an interaction is logged. Only the current month is shown because the submit API only handles the current month.

## Storage and cleanup

Private document buckets include transaction documents, expense receipts, quotation/order documents, and employee/company files. Attachments are referenced from source tables, ledger rows, and transaction-event attachments. `audit_orphaned_finance_storage(...)` is read-only and returns candidates; deletion must be reviewed and performed through the Storage API, not SQL.

## Security requirements

- Never email passwords or store plaintext passwords.
- Never expose tenant Resend keys or service-role credentials.
- Validate recipient/document company ownership before rendering or sending.
- Keep email logs tenant-scoped and do not treat an email provider response as proof of business-state mutation unless the database operation succeeded.

## Verification checklist

- Test incomplete tenant email config and confirm sender/fallback metadata.
- Test complete tenant Resend config with a verified domain.
- Review outbound log entries after quotation, Purchase Order, and Sales Invoice sends.
- Confirm failed sends are visible with an error reason.
- Run the orphan audit with a finance manager actor and review bucket/path pairs before cleanup.
