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
