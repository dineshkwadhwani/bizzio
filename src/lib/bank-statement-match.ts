type StatementAmounts = {
  withdrawal: number | string | null;
  deposit: number | string | null;
};

export function statementAmount(row: StatementAmounts) {
  return Number((Number(row.deposit || 0) || Number(row.withdrawal || 0)).toFixed(2));
}

type StatementReference = StatementAmounts & { row_date: string | null; ref_no: string | null };

export function matchesPostedRow(row: StatementReference, posted: StatementReference) {
  const ref = row.ref_no?.trim();
  const amount = statementAmount(row);
  return Boolean(row.row_date && ref && amount && row.row_date === posted.row_date &&
    ref === posted.ref_no?.trim() && amount === statementAmount(posted));
}
