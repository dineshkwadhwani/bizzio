type PurchaseLineAmounts = {
  qty: number;
  rate: number;
  gst_percent: number;
  gst_type: string;
};

export function calculatePurchaseInvoiceLine<T extends PurchaseLineAmounts>(line: T) {
  const base = Number((line.qty * line.rate).toFixed(2));
  const gst = Number((base * line.gst_percent / 100).toFixed(2));
  const split = line.gst_type === "cgst_sgst" ? Number((gst / 2).toFixed(2)) : 0;
  return {
    ...line,
    cgst_amount: split,
    sgst_amount: split,
    igst_amount: line.gst_type === "igst" ? gst : 0,
    line_total: Number((base + gst).toFixed(2)),
  };
}

export function purchaseInvoiceTotals(
  lines: ReturnType<typeof calculatePurchaseInvoiceLine>[],
) {
  const base = Number(lines.reduce((sum, line) => sum + line.qty * line.rate, 0).toFixed(2));
  const gst = Number(lines.reduce((sum, line) =>
    sum + line.cgst_amount + line.sgst_amount + line.igst_amount, 0).toFixed(2));
  return { base, gst, total: Number((base + gst).toFixed(2)) };
}
