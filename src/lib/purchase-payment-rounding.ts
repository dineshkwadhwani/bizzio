export function purchasePaymentRounding(amount: number, balance: number) {
  const amountPaise = Math.round(amount * 100);
  const balancePaise = Math.max(0, Math.round(balance * 100));
  const difference = amountPaise - balancePaise;
  return amountPaise > 0 && (difference > 0 || (difference < 0 && difference >= -1000))
    ? (difference / 100).toFixed(2)
    : "0.00";
}

export function nextPurchasePaymentAmounts(
  balance: number,
  drafts: { amount: string; roundingOffAmount: string }[],
) {
  const settledPaise = drafts.reduce(
    (sum, line) =>
      sum + Math.round(Number(line.amount || 0) * 100)
      - Math.round(Number(line.roundingOffAmount || 0) * 100),
    0,
  );
  const remainingPaise = Math.max(0, Math.round(balance * 100) - settledPaise);
  if (remainingPaise === 0) return { amount: "", roundingOffAmount: "0" };
  const paidPaise = Math.ceil(remainingPaise / 100) * 100;
  return {
    amount: (paidPaise / 100).toFixed(2),
    roundingOffAmount: ((paidPaise - remainingPaise) / 100).toFixed(2),
  };
}
