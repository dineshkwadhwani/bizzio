import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { nextPurchasePaymentAmounts, purchasePaymentRounding } from "../src/lib/purchase-payment-rounding.ts";
import { calculatePurchaseInvoiceLine, purchaseInvoiceTotals } from "../src/lib/purchase-invoice-amounts.ts";

assert.deepEqual(nextPurchasePaymentAmounts(67744.99, []), {
  amount: "67745.00", roundingOffAmount: "0.01",
});
assert.deepEqual(nextPurchasePaymentAmounts(100.01, []), {
  amount: "101.00", roundingOffAmount: "0.99",
});
assert.deepEqual(nextPurchasePaymentAmounts(67745, []), {
  amount: "67745.00", roundingOffAmount: "0.00",
});
assert.deepEqual(nextPurchasePaymentAmounts(77744.99, [
  { amount: "10000", roundingOffAmount: "0" },
]), { amount: "67745.00", roundingOffAmount: "0.01" });
assert.deepEqual(nextPurchasePaymentAmounts(77744.99, [
  { amount: "77745", roundingOffAmount: "0.01" },
]), { amount: "", roundingOffAmount: "0" });
assert.deepEqual(nextPurchasePaymentAmounts(0.1 + 0.2, []), {
  amount: "1.00", roundingOffAmount: "0.70",
});
console.log("PASS next-rupee defaults, exact rupees, partial drafts and settled balances");
assert.equal(purchasePaymentRounding(67745, 67744.99), "0.01");
assert.equal(purchasePaymentRounding(67746, 67744.99), "1.01");
assert.equal(purchasePaymentRounding(67744.99, 67744.99), "0.00");
assert.equal(purchasePaymentRounding(10000, 67744.99), "0.00");
assert.equal(purchasePaymentRounding(67744, 67744.99), "-0.99");
console.log("PASS actual amount produces separate upper/lower rounding, exact and partial settlement");
const splitGstTotals = purchaseInvoiceTotals([
  calculatePurchaseInvoiceLine({qty:1,rate:65885.59,gst_percent:18,gst_type:"cgst_sgst"}),
]);
assert.deepEqual(splitGstTotals, {base:65885.59,gst:11859.4,total:77744.99});
assert.equal(purchasePaymentRounding(67745, splitGstTotals.total - 10000), "0.01");
console.log("PASS invoice edit and API share split-GST totals for the exact one-paise incident");

const root = new URL("../", import.meta.url);
const prevention = await readFile(new URL("supabase/migrations/20261215_atomic_purchase_payment_report_edit.sql", root), "utf8");
const repair = await readFile(new URL("supabase/migrations/20261215_repair_pin_2026_0019_payment.sql", root), "utf8");
const correction = await readFile(new URL("supabase/migrations/20261215_correct_pin_2026_0019_cash_rounding.sql", root), "utf8");
const sync = await readFile(new URL("supabase/migrations/20260930_transaction_event_sync.sql", root), "utf8");
const db = new PGlite();
const company = "13416c65-a6a2-4ddd-a931-16c28d3c20bd";
const invoice = "e8eff4ee-4382-4136-9ae8-9abea1541269";
const payment = "8013a527-6e6c-4e34-b21a-9c6850f4c8fb";
const journal = "365023ef-78bd-4753-b03e-a45e0924dcb6";
const event = "857933f1-e48e-43d6-9794-9f344627d6c9";
const actor = "00000000-0000-0000-0000-000000000001";
await db.exec(`
create schema auth;
create function auth.uid() returns uuid language sql as $$ select '${actor}'::uuid $$;
create role authenticated;
create type purchase_invoice_status as enum ('draft','received','partially_paid','paid','cancelled');
create type ledger_entry_type as enum ('debit','credit');
create type ledger_source_type as enum ('purchase_invoice_payment');
create table permission_templates(id uuid primary key,toggles jsonb);
create table employees(id uuid primary key,company_id uuid,user_id uuid,status text,left_at timestamptz,is_finance boolean,permission_overrides jsonb,permission_template_id uuid);
create table vendors(id uuid primary key,company_id uuid,party_account_head_id uuid);
create table account_heads(id uuid primary key,company_id uuid,name text,type text,is_active boolean);
create table purchase_invoices(id uuid primary key,company_id uuid,invoice_number text,vendor_id uuid,status purchase_invoice_status,total_amount numeric(14,2));
create table transaction_events(id uuid primary key,company_id uuid,source_type text,source_id uuid,event_date date,description text,reference_number text,primary_journal_id uuid);
create table purchase_invoice_payments(id uuid primary key,company_id uuid,purchase_invoice_id uuid,amount numeric(14,2),rounding_off_amount numeric(14,2),paid_at date,journal_id uuid,transaction_event_id uuid references transaction_events(id),reference_number text,attachment_path text,attachment_name text);
create table ledger_entries(id uuid primary key,company_id uuid,journal_id uuid,source_type ledger_source_type,source_id uuid,transaction_event_id uuid references transaction_events(id),entry_date date,entry_type ledger_entry_type,amount numeric(14,2),journal_line text,account_head_id uuid,reference_number text,description text,notes text,attachment_path text,attachment_name text);
alter table ledger_entries add column is_accountable boolean default true,
  add column payment_mode text, add column created_by uuid;
insert into account_heads values('9a15878c-7eea-471a-8274-77055fc1ef44','${company}','Rounding Off','expense',true);
insert into permission_templates values('${actor}','{"edit_transactions":true}');
insert into employees values('${actor}','${company}','${actor}','active',null,true,'{}','${actor}');
insert into vendors values('11dc9002-2b15-4277-b38a-aa5c2b539311','${company}','8bd43081-6174-41cd-a6ad-12bb781adf21');
insert into purchase_invoices values('${invoice}','${company}','PIN-2026-0019','11dc9002-2b15-4277-b38a-aa5c2b539311','paid',77744.99);
insert into transaction_events(id,company_id,source_id,event_date,primary_journal_id) values('${event}','${company}','${payment}','2026-12-02','${journal}');
insert into purchase_invoice_payments(id,company_id,purchase_invoice_id,amount,rounding_off_amount,paid_at,journal_id,transaction_event_id) values
('${payment}','${company}','${invoice}',67744.99,0.01,'2026-12-02','${journal}','${event}'),
('acc6771c-8bd2-42fd-82fe-2df90f2e29f2','${company}','${invoice}',10000,0,'2026-12-01',null,null);
insert into ledger_entries(id,company_id,journal_id,source_type,source_id,transaction_event_id,entry_date,entry_type,amount,journal_line,account_head_id) values
('837ebe69-bea2-43bb-89d7-5d36c46b061d','${company}','${journal}','purchase_invoice_payment','${payment}','${event}','2026-12-02','debit',67744.99,'Vendor Payable','8bd43081-6174-41cd-a6ad-12bb781adf21'),
('7285714c-eedc-420d-9544-ffc2aab1ea5a','${company}','${journal}','purchase_invoice_payment','${payment}','${event}','2026-12-02','debit',67744.99,'Rounding Off','9a15878c-7eea-471a-8274-77055fc1ef44'),
('c80162dd-efa9-4728-809d-4cfceb22c132','${company}','${journal}','purchase_invoice_payment','${payment}','${event}','2026-12-02','credit',67744.99,'Bank/Cash','adebf915-c9be-48dc-bace-78ae33cb60f7');
`);
await db.exec(sync);
await db.exec(prevention);
await db.exec(prevention);
const scalar = async (sql) => Object.values((await db.query(sql)).rows[0])[0];
const snapshot = async () => JSON.stringify((await db.query(`
select jsonb_build_object(
 'ledger',(select jsonb_agg(t order by id) from ledger_entries t),
 'payments',(select jsonb_agg(t order by id) from purchase_invoice_payments t),
 'events',(select jsonb_agg(t order by id) from transaction_events t),
 'invoice',(select to_jsonb(t) from purchase_invoices t)) as state`)).rows);
const edit = (amount = 67745.00, date = "2026-12-03", targetCompany = company) => db.query(
  "select edit_purchase_invoice_payment_atomic($1,$2,$3,$4::jsonb)",
  [targetCompany,actor,journal,JSON.stringify({amount,entry_date:date,reference_number:"test"})],
);
const rejectsUnchanged = async (fn, regex) => {
  const before = await snapshot();
  await assert.rejects(fn, regex);
  assert.equal(await snapshot(), before);
};
await rejectsUnchanged(() => edit(), /inconsistent/);
await db.exec(repair);
assert.equal(await scalar("select sum(case when entry_type='debit' then amount else -amount end) from ledger_entries"), "0.00");
assert.equal(await scalar(`select rounding_off_amount from purchase_invoice_payments where id='${payment}'`), "0.00");
assert.equal(await scalar("select count(*) from ledger_entries"), 2);
const repaired = await snapshot();
await db.exec(repair);
assert.equal(await snapshot(), repaired);
console.log("PASS initial incident repair reproduces applied production state; rerun unchanged");

await db.exec(`
create function fail_correction() returns trigger language plpgsql as $$ begin raise exception 'injected correction failure'; end $$;
create trigger fail_correction before update on purchase_invoice_payments for each row execute function fail_correction();
`);
const beforeCorrection = await snapshot();
await assert.rejects(() => db.exec(correction), /injected correction failure/);
await db.exec("rollback");
assert.equal(await snapshot(), beforeCorrection);
await db.exec("drop trigger fail_correction on purchase_invoice_payments");
console.log("PASS follow-up correction failure rolls back bank and rounding changes");
await db.exec(correction);
assert.deepEqual((await db.query("select journal_line,entry_type,amount from ledger_entries order by journal_line")).rows, [
  { journal_line: "Bank/Cash", entry_type: "credit", amount: "67745.00" },
  { journal_line: "Rounding Off", entry_type: "debit", amount: "0.01" },
  { journal_line: "Vendor Payable", entry_type: "debit", amount: "67744.99" },
]);
assert.equal(await scalar(`select amount from purchase_invoice_payments where id='${payment}'`), "67745.00");
assert.equal(await scalar(`select rounding_off_amount from purchase_invoice_payments where id='${payment}'`), "0.01");
assert.equal(await scalar(`select paid_at::text from purchase_invoice_payments where id='${payment}'`), "2026-12-02");
const corrected = await snapshot();
await db.exec(correction);
assert.equal(await snapshot(), corrected);
console.log("PASS follow-up restores actual cash 67745.00 and rounding 0.01; rerun unchanged");

await edit();
assert.equal(await scalar("select amount from ledger_entries where journal_line='Rounding Off'"), "0.01");
assert.equal(await scalar(`select paid_at::text from purchase_invoice_payments where id='${payment}'`), "2026-12-03");
assert.equal(await scalar(`select event_date::text from transaction_events where id='${event}'`), "2026-12-03");
assert.equal(await scalar("select count(distinct entry_date) from ledger_entries"), 1);
await rejectsUnchanged(() => edit(80000), /exceeds/);
await rejectsUnchanged(() => edit(0), /positive/);
await rejectsUnchanged(() => edit(67744.99,"2026-12-03","00000000-0000-0000-0000-000000000099"), /authorized/);
await db.exec(`update employees set permission_overrides='{"edit_transactions":false}'`);
await rejectsUnchanged(() => edit(), /authorized/);
await db.exec(`update employees set permission_overrides='{}'`);
console.log("PASS atomic date edit; overpayment, zero, cross-tenant, explicit permission denial rejected");

await db.exec(`
delete from ledger_entries where journal_line='Rounding Off';
update purchase_invoice_payments set amount=67744.99,rounding_off_amount=0 where id='${payment}';
update ledger_entries set amount=67744.99;
`);
await edit(60000);
assert.equal(await scalar("select status::text from purchase_invoices"), "partially_paid");
assert.equal(await scalar("select sum(case when entry_type='debit' then amount else -amount end) from ledger_entries"), "0.00");
console.log("PASS amount correction updates both lines and invoice status");

for (const rounding of [0.01,-0.01]) {
  const amount = 67744.99 + rounding;
  await db.exec(`
  update purchase_invoice_payments set amount=${amount},rounding_off_amount=${rounding} where id='${payment}';
  update ledger_entries set amount=case when journal_line='Bank/Cash' then ${amount} else 67744.99 end;
  insert into ledger_entries(id,company_id,journal_id,source_type,source_id,transaction_event_id,entry_date,entry_type,amount,journal_line,account_head_id) values
  ('7285714c-eedc-420d-9544-ffc2aab1ea5a','${company}','${journal}','purchase_invoice_payment','${payment}','${event}','2026-12-03','${rounding > 0 ? "debit" : "credit"}',0.01,'Rounding Off','9a15878c-7eea-471a-8274-77055fc1ef44');
  `);
  const beforeAmounts = (await db.query("select journal_line,amount from ledger_entries order by id")).rows;
  await edit(amount,"2026-12-04");
  assert.deepEqual((await db.query("select journal_line,amount from ledger_entries order by id")).rows, beforeAmounts);
  assert.equal(await scalar("select sum(case when entry_type='debit' then amount else -amount end) from ledger_entries"), "0.00");
  await rejectsUnchanged(() => edit(50000), /final payment/);
  await db.exec("delete from ledger_entries where journal_line='Rounding Off'");
}
console.log("PASS positive/negative rounding preserved on date edits; invalid rounded partial rejected");

await db.exec(`
update purchase_invoice_payments set amount=67744.99,rounding_off_amount=0 where id='${payment}';
update ledger_entries set amount=67744.99;
create function fail_payment_update() returns trigger language plpgsql as $$ begin raise exception 'injected payment failure'; end $$;
create trigger fail_payment before update on purchase_invoice_payments for each row execute function fail_payment_update();
`);
await rejectsUnchanged(() => edit(60000,"2026-12-05"), /injected payment failure/);
await db.exec("drop trigger fail_payment on purchase_invoice_payments");
console.log("PASS failure after ledger write rolls back ledger, event trigger, payment and invoice");

await db.exec(`
update purchase_invoice_payments set paid_at='2026-12-02' where id='${payment}';
update ledger_entries set entry_date='2026-12-02';
update ledger_entries set amount=12 where journal_line='Bank/Cash';
`);
await assert.rejects(() => db.exec(repair), /no longer matches/);
await db.exec("rollback");
console.log("PASS repair refuses unexpected changed data");
await assert.rejects(() => db.exec(correction), /does not match/);
await db.exec("rollback");
console.log("PASS follow-up correction refuses unexpected changed data");

await db.exec(`
create type payment_mode as enum ('cash','cheque','bank_transfer');
create type gst_type as enum ('cgst_sgst','igst');
alter type ledger_source_type add value 'purchase_invoice_issued';
alter type ledger_source_type add value 'invoice_issued';
alter table ledger_entries alter column id set default gen_random_uuid();
alter table ledger_entries add column created_at timestamptz default now();
alter table purchase_invoice_payments add column payment_mode payment_mode default 'bank_transfer';
alter table transaction_events add column event_type text, add column created_by uuid;
alter table purchase_invoices add column purchase_order_id uuid, add column title text,
  add column vendor_invoice_number text, add column invoice_date date,
  add column due_date date, add column base_amount numeric(14,2), add column gst_amount numeric(14,2),
  add column attachment_path text, add column attachment_name text;
create table purchase_invoice_line_items (
  id uuid default gen_random_uuid(), purchase_invoice_id uuid, company_id uuid, account_head_id uuid,
  description text, qty numeric, rate numeric, gst_percent numeric, gst_type gst_type,
  cgst_amount numeric, sgst_amount numeric, igst_amount numeric, line_total numeric
);
insert into account_heads values('adebf915-c9be-48dc-bace-78ae33cb60f7','${company}','Bank Account','asset',true);
update ledger_entries set amount=67744.99;
update purchase_invoice_payments set reference_number='test' where id='${payment}';
`);
await db.exec(await readFile(new URL("supabase/migrations/20261009_atomic_invoice_documents.sql", root), "utf8"));
await db.exec(await readFile(new URL("supabase/migrations/20261013_fix_atomic_document_lookup.sql", root), "utf8"));
await db.exec(await readFile(new URL("supabase/migrations/20261015_fix_atomic_document_delete_journal_ambiguity.sql", root), "utf8"));
const documentEdit = await readFile(new URL("supabase/migrations/20261215_purchase_invoice_edit_rounding.sql", root), "utf8");
await db.exec(documentEdit);
await db.exec(documentEdit);
const editInvoicePayment = (amount, rounding, date = "2026-12-03") => db.query(
  "select post_atomic_purchase_invoice_edit_with_payments($1,$2,$3,$4::jsonb,$5::jsonb,$6::jsonb,$7::jsonb)",
  [company, actor, invoice,
    JSON.stringify({vendor_id:"11dc9002-2b15-4277-b38a-aa5c2b539311",total_amount:77744.99,title:"Edited invoice",invoice_date:"2026-12-02"}),
    JSON.stringify([{account_head_id:actor,description:"Purchase",qty:1,rate:77744.99,gst_percent:0,gst_type:"igst",cgst_amount:0,sgst_amount:0,igst_amount:0,line_total:77744.99}]),
    JSON.stringify([{source_type:"purchase_invoice_issued",event_type:"purchase_invoice",entry_date:"2026-12-02",description:"Edited invoice",lines:[
      {account_head_id:actor,entry_type:"debit",amount:77744.99,label:"Purchase"},
      {account_head_id:"8bd43081-6174-41cd-a6ad-12bb781adf21",entry_type:"credit",amount:77744.99,label:"Vendor Payable"},
    ]}]),
    JSON.stringify([{id:payment,amount,rounding_off_amount:rounding,paid_at:date,payment_mode:"bank_transfer",reference_number:"test"}]),
  ],
);
for (const [amount, rounding] of [[67746,1.01],[67745,0.01],[67744,-0.99],[67744.99,0]]) {
  await editInvoicePayment(amount,rounding);
  assert.equal(await scalar(`select amount from purchase_invoice_payments where id='${payment}'`), amount.toFixed(2));
  assert.equal(await scalar(`select rounding_off_amount from purchase_invoice_payments where id='${payment}'`), rounding.toFixed(2));
  assert.equal(await scalar(`select amount from ledger_entries where journal_id='${journal}' and journal_line='Vendor Payable'`), "67744.99");
  assert.equal(await scalar(`select amount from ledger_entries where journal_id='${journal}' and journal_line='Bank/Cash'`), amount.toFixed(2));
  assert.equal(await scalar("select sum(case when entry_type='debit' then amount else -amount end) from ledger_entries"), "0.00");
  assert.equal(await scalar("select status::text from purchase_invoices"), "paid");
}
console.log("PASS invoice edit accepts excess cash as rounding and posts balanced signed rounding journals");
await editInvoicePayment(67745,0.01);
const paymentLedger = async () => (await db.query(`select * from ledger_entries where journal_id='${journal}' order by id`)).rows;
const unchangedPayment = await paymentLedger();
await editInvoicePayment(67745,0.01);
assert.deepEqual(await paymentLedger(), unchangedPayment);
await rejectsUnchanged(() => editInvoicePayment(67745,0), /after rounding off cannot exceed/);
await rejectsUnchanged(() => editInvoicePayment(50000,0.01), /final payment/);
await db.exec(`
create trigger fail_payment before update on purchase_invoice_payments
for each row execute function fail_payment_update();
`);
await rejectsUnchanged(() => editInvoicePayment(67746,1.01), /injected payment failure/);
await db.exec("drop trigger fail_payment on purchase_invoice_payments");
await editInvoicePayment(60000,0);
assert.equal(await scalar("select status::text from purchase_invoices"), "partially_paid");
console.log("PASS invoice edit preserves unchanged payments, rejects excess settlement and rolls back failures");
await db.close();
