import { describe, it, expect } from 'vitest';
import { buildLedgerDetail } from './ledgerDetailViewModels';
import type { WalletLedgerItem } from '../../services/walletApi';

const baseItem: WalletLedgerItem = {
  id: 1,
  walletId: 'w1',
  txId: 'tx_abc123',
  asset: 'FIAT',
  amount: 1200,
  amountDisplay: 12,
  balanceAfter: 5000,
  balanceAfterDisplay: 50,
  currency: 'GBP',
  kind: 'SALE',
  refType: null,
  refId: null,
  anchorValueInInr: null,
  goldRateInrPerG: null,
  metadata: null,
  createdAt: '2026-10-24T18:30:00.000Z' };

const fmtAmount = (n: number, asset: string) => (asset === '1ZE' ? `${n.toFixed(3)} 1ZE` : `£${n.toFixed(2)}`);
const fmtDate = (iso: string) => `D:${iso.slice(0, 10)}`;

describe('buildLedgerDetail', () => {
  it('marks a positive amount as credit with a + prefix', () => {
    const d = buildLedgerDetail(baseItem, fmtAmount, fmtDate);
    expect(d.direction).toBe('credit');
    expect(d.signedAmountDisplay).toBe('+£12.00');
  });

  it('marks a negative amount as debit with a - prefix', () => {
    const d = buildLedgerDetail({ ...baseItem, amountDisplay: -12, amount: -1200 }, fmtAmount, fmtDate);
    expect(d.direction).toBe('debit');
    expect(d.signedAmountDisplay).toBe('-£12.00');
  });

  it('is posted for ordinary ledger kinds', () => {
    expect(buildLedgerDetail(baseItem, fmtAmount, fmtDate).status).toBe('posted');
  });

  it.each([
    ['WITHDRAWAL_RESERVED', 'reserved'],
    ['WITHDRAWAL_SETTLED', 'settled'],
    ['WITHDRAWAL_REVERSED', 'reversed'],
  ] as const)('states the %s withdrawal kind as %s rather than stamped posted', (kind, expected) => {
    const d = buildLedgerDetail({ ...baseItem, kind }, fmtAmount, fmtDate);
    expect(d.status).toBe(expected);
  });

  // G1 — the backend states the withdrawal's LIVE settlement state on the
  // reservation row (joined from the withdrawals row). When present it wins
  // over the frozen journal label, so the sheet and the list chip never
  // disagree about the same row.
  it.each([
    ['pending', 'pending'],
    ['complete', 'complete'],
    ['failed', 'failed'],
    ['canceled', 'canceled'],
  ] as const)('prefers the backend settlementStatus %s over the kind label', (settlementStatus, expected) => {
    const d = buildLedgerDetail(
      { ...baseItem, kind: 'WITHDRAWAL_RESERVED', refType: 'withdrawal', refId: 'wd_1', settlementStatus },
      fmtAmount,
      fmtDate,
    );
    expect(d.status).toBe(expected);
  });

  it('falls back to the journal label when the payload carries no settlementStatus', () => {
    // An older backend omits the field — the kind-derived state is the
    // honest fallback, never an invented settlement.
    const d = buildLedgerDetail({ ...baseItem, kind: 'WITHDRAWAL_RESERVED' }, fmtAmount, fmtDate);
    expect(d.status).toBe('reserved');
  });

  it('ignores a settlementStatus this build does not know', () => {
    const d = buildLedgerDetail(
      { ...baseItem, kind: 'WITHDRAWAL_RESERVED', settlementStatus: 'REVERSING_V2' as never },
      fmtAmount,
      fmtDate,
    );
    expect(d.status).toBe('reserved');
  });

  it('emits reference as a copyable row', () => {
    const d = buildLedgerDetail(baseItem, fmtAmount, fmtDate);
    const ref = d.rows.find((r) => r.key === 'reference');
    expect(ref?.copyable).toBe(true);
    expect(ref?.value).toBe('tx_abc123');
  });

  it('emits a related row only when refType and refId are both present', () => {
    expect(buildLedgerDetail(baseItem, fmtAmount, fmtDate).rows.find((r) => r.key === 'related')).toBeUndefined();
    const withRef = buildLedgerDetail({ ...baseItem, refType: 'order', refId: 'ord_9' }, fmtAmount, fmtDate);
    expect(withRef.rows.find((r) => r.key === 'related')?.value).toBe('order:ord_9');
  });

  it('emits a fee row only when metadata.fee is a number', () => {
    expect(buildLedgerDetail(baseItem, fmtAmount, fmtDate).rows.find((r) => r.key === 'fee')).toBeUndefined();
    const withFee = buildLedgerDetail({ ...baseItem, metadata: { fee: 0.3 } }, fmtAmount, fmtDate);
    expect(withFee.rows.find((r) => r.key === 'fee')?.value).toBe('£0.30');
  });

  it('omits anchor/rate rows when null', () => {
    const keys = buildLedgerDetail(baseItem, fmtAmount, fmtDate).rows.map((r) => r.key);
    expect(keys).not.toContain('anchor');
    expect(keys).not.toContain('rate');
  });

  it('includes anchor/rate rows when the entry was gold-anchored', () => {
    const keys = buildLedgerDetail({ ...baseItem, anchorValueInInr: 1040, goldRateInrPerG: 7250 }, fmtAmount, fmtDate).rows.map((r) => r.key);
    expect(keys).toContain('anchor');
    expect(keys).toContain('rate');
  });

  it('labels unknown kinds truthfully rather than dropping them', () => {
    const d = buildLedgerDetail({ ...baseItem, kind: 'SOME_NEW_KIND' }, fmtAmount, fmtDate);
    expect(d.kindLabelKey).toBeTruthy();
    expect(d.kindLabelKey).not.toBe('');
  });

  it('keeps the canonical row order: date, type, asset, amount, balanceAfter, reference first', () => {
    const d = buildLedgerDetail(baseItem, fmtAmount, fmtDate);
    expect(d.rows.slice(0, 6).map((r) => r.key)).toEqual(['date', 'type', 'asset', 'amount', 'balanceAfter', 'reference']);
  });
});
