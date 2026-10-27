/**
 * Ledger detail view model — the ordered rows a transaction detail sheet
 * renders. Every row is built from a field the ledger entry actually
 * carries; nothing is invented (a fee row exists only when the backend
 * recorded a fee, an anchor row only when the entry was gold-anchored).
 *
 * Reuses the canonical kind map from ledgerViewModels (same labels the list
 * rows, month rails and CSV export share) instead of a second taxonomy.
 */
import type { WalletLedgerItem } from '../../services/walletApi';
import { getLedgerKindMeta } from './ledgerViewModels';

export interface LedgerDetailRow {
  key: string;
  labelKey: string;
  value: string;
  copyable?: boolean;
}

export interface LedgerDetail {
  kindLabelKey: string;
  direction: 'credit' | 'debit';
  signedAmountDisplay: string;
  status: 'posted';
  rows: LedgerDetailRow[];
}

export function buildLedgerDetail(
  item: WalletLedgerItem,
  formatAmount: (n: number, asset: string) => string,
  formatDate: (iso: string) => string,
): LedgerDetail {
  const direction: LedgerDetail['direction'] = item.amountDisplay >= 0 ? 'credit' : 'debit';
  const signedAmountDisplay = `${direction === 'credit' ? '+' : '-'}${formatAmount(
    Math.abs(item.amountDisplay),
    item.asset,
  )}`;

  const rows: LedgerDetailRow[] = [
    { key: 'date', labelKey: 'date', value: formatDate(item.createdAt) },
    { key: 'type', labelKey: 'type', value: item.kind },
    { key: 'asset', labelKey: 'asset', value: item.currency ?? item.asset },
    { key: 'amount', labelKey: 'amount', value: signedAmountDisplay },
    {
      key: 'balanceAfter',
      labelKey: 'balanceAfter',
      value: formatAmount(item.balanceAfterDisplay, item.asset) },
    { key: 'reference', labelKey: 'reference', value: item.txId, copyable: true }];

  if (item.refType !== null && item.refId !== null) {
    rows.push({ key: 'related', labelKey: 'related', value: `${item.refType}:${item.refId}` });
  }

  // Fee is rendered only when the ledger actually records one — a composed
  // "looks right" fee would be a lie in a financial record.
  if (item.metadata && typeof (item.metadata as { fee?: unknown }).fee === 'number') {
    rows.push({
      key: 'fee',
      labelKey: 'fee',
      value: formatAmount((item.metadata as { fee: number }).fee, item.asset) });
  }

  if (item.anchorValueInInr !== null) {
    rows.push({ key: 'anchor', labelKey: 'anchor', value: String(item.anchorValueInInr) });
  }
  if (item.goldRateInrPerG !== null) {
    rows.push({ key: 'rate', labelKey: 'rate', value: String(item.goldRateInrPerG) });
  }

  return {
    kindLabelKey: getLedgerKindMeta(item.kind).label,
    direction,
    signedAmountDisplay,
    status: 'posted',
    rows };
}
