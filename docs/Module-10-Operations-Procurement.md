# Module 10 — Operations, Procurement and Document Cycles

## Operations masters

- Vendors: `/app/finance/vendors`, `/new`, `/[id]`, `/[id]/edit`.
- Customers: `/app/finance/customers`, `/new`, `/[id]`, `/[id]/edit`.
- Projects: `/admin/projects`.
- Account heads and expense categories: Company Admin configuration.

Vendors and customers automatically receive company-specific party accounts. A party account must never cross company boundaries. Employee party/salary accounts are also company-scoped.

## Purchase cycle

1. Purchase Order: `/app/finance/po`, `/new`, `/[id]`; create/edit and vendor email preview/send.
2. Purchase Invoice: `/app/finance/purchase-invoices`, `/new`, `/[id]`, `/[id]/edit`.
3. Payments: purchase invoice and purchase order payment routes; partial/multiple payments, comments, reference, date, payment mode, attachment, and rounding off.

Purchase orders can be created independently or used as a source for purchase invoices. Supplier quotation/invoice attachments are stored in the appropriate private storage bucket.

## Sales cycle

1. Quotation: `/app/finance/quotations`, `/new`, `/[id]`; vendor/customer mail preview/send as implemented.
2. Sales Order: `/app/finance/sales-orders`, `/new`, `/[id]`.
3. Sales Invoice: `/app/finance/invoices`, `/new`, `/[id]`, `/[id]/edit`.
4. Delivery Challan: `/app/finance/invoices/[id]/delivery-challan` and print route `/print/delivery-challan/[id]`. It uses the invoice number without the `INV-` prefix in the challan label and shows customer/items/quantities without amounts.

Sales invoices may be created without a quotation or sales order. Generated document numbers are editable only while a document is draft; once saved/issued according to the document workflow, the number is immutable.

## Accounting dates

- Purchase/sales invoice issue journals use the invoice date.
- Vendor payment journals use the payment’s paid date.
- Customer receipt journals use the receipt’s received date.
- Expense reimbursement journals use the reimbursement paid date.

This separation is essential for correct accrual accounting and cash-bank reporting.

## Purchase payment rules

Purchase invoice payments support multiple payment lines. The settlement amount is the payment amount less rounding adjustment. Rounding off is restricted to the final settlement and uses `Rounding Off`; the payment history and bank/cash journal preserve each actual payment as a separate transaction.

Current payment-related migrations include `20261102` through `20261107`, plus the guarded historical correction `20261108_fix_pin_2026_0016_lower_rounding.sql`.

## Permissions

Operations access requires the Operations capability and Finance module entitlement. Relevant toggles are `operations_vendors`, `operations_customers`, `operations_purchase_orders`, `operations_purchase_invoices`, `operations_sales_orders`, `operations_sales_invoices`, `edit_invoices`, and finance payment/report permissions where applicable.

## Verification checklist

- Create each document in draft, edit its number, save, and confirm it cannot be changed after the lock point.
- Test quotation → sales order → invoice and invoice without a source document.
- Test invoice date versus later receipt date in Transaction Report.
- Test two purchase payments and a final lower-side/higher-side rounding adjustment.
- Test vendor/customer account isolation across two companies.
