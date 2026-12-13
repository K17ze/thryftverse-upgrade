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
import { getLedgerKindMeta, resolveLedgerSettlement } from './ledgerViewModels';

export interface LedgerDetailRow {
  key: string;
  labelKey: string;
  value: string;
  copyable?: boolean;
}

/**
 * The state a ledger entry is in, stated rather than assumed.
 *
 * Robinhood's shipped ledger models cash movement as a pending→settled
 * machine where reserved-withdrawal, settled and reversed are distinct
 * states (.flagship/references/evidence/robinhood.md — "reserved-withdrawal,
 * settled and reversed are distinct ledger states, surfaced in
 * cash/transaction/ui"). Thryftverse's wallet_ledger carries the same
 * three withdrawal kinds (migration 363), so the detail sheet must say
 * which one it is looking at instead of stamping every entry "posted".
 * Everything else on this ledger is a committed double-entry row — 'posted'
 * is the honest label for it.
 *
 * The reservation row additionally carries the backend's LIVE settlement
 * state (settlementStatus, joined from the withdrawals row): when present it
 * wins over the frozen journal label, so the sheet and the list chip never
 * disagree about the same row (G1). The journal vocabulary stays the
 * fail-closed fallback for payloads from older backends.
 */
export type LedgerEntryStatus =
  | 'posted'
  | 'reserved'
  | 'settled'
  | 'reversed'
  | 'pending'
  | 'complete'
  | 'failed'
  | 'canceled';

const KIND_STATUS: Record<string, LedgerEntryStatus> = {
  WITHDRAWAL_RESERVED: 'reserved',
  WITHDRAWAL_SETTLED: 'settled',
  WITHDRAWAL_REVERSED: 'reversed',
};

export function ledgerEntryStatus(kind: string): LedgerEntryStatus {
  return KIND_STATUS[kind] ?? 'posted';
}

export interface LedgerDetail {
  kindLabelKey: string;
  direction: 'credit' | 'debit';
  signedAmountDisplay: string;
  status: LedgerEntryStatus;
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
    // The backend's live settlement state wins when it states one; the
    // journal label from the kind is the fallback (older payloads).
    status: resolveLedgerSettlement(item.settlementStatus)?.status ?? ledgerEntryStatus(item.kind),
    rows };
}
