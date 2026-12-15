/**
 * walletLedgerSettlementParity.test.ts — the reconciling-ledger grammar
 * (native components/wallet/ledgerViewModels.ts + LedgerRow.tsx, G1).
 *
 * The backend states the settlement state of a withdrawal-linked ledger
 * row from the live withdrawals row it joins
 * (GET /wallet/1ze/:userId/ledger → settlementStatus). The web reads it
 * through ONE fail-closed gate — resolveLedgerSettlement — and both list
 * paths plus the detail sheet take their status word AND their amount
 * tone from that same gate: pending money recedes and says so, failed
 * alarms, canceled goes quiet, and only a settled row wears the
 * direction tone. A "Pending" chip beside a green settled-tone amount is
 * the ledger contradicting itself on one row.
 *
 * Pinned here:
 *   1. The fail-closed gate — anything outside the closed set (null,
 *      absent on older backends, an unknown state word) states nothing.
 *   2. The tone grammar per state.
 *   3. The entry-level gate — a fixture/session row still 'pending' on
 *      its own status states the same pending settlement (its amount
 *      never wears a settled tone).
 *   4. The wire carry-through — the service type and liveEntry keep
 *      settlementStatus without loss.
 *   5. Both list paths and the detail sheet read through the gate (the
 *      wallet-home preview and the history surface share LedgerRow, and
 *      all three source files route through the resolver).
 */

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  liveEntry,
  resolveEntrySettlement,
  resolveLedgerAmountTone,
  resolveLedgerSettlement,
  type WalletLedgerTransaction,
} from '@/components/wallet/ledger/ledgerModel';

const read = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf-8');

const LEDGER_LIST_SRC = read('../components/wallet/LedgerList.tsx');
const DRAWER_SRC = read('../components/wallet/TransactionDetailDrawer.tsx');
const SERVICE_SRC = read('../lib/api/services/walletLedger.ts');
const BACKEND_SRC = read('../../../backend/api/src/index.ts');

describe('resolveLedgerSettlement — the fail-closed gate', () => {
  it('states nothing for null, absent, or unknown state words', () => {
    expect(resolveLedgerSettlement(null)).toBeNull();
    expect(resolveLedgerSettlement(undefined)).toBeNull();
    expect(resolveLedgerSettlement('settled')).toBeNull();
    expect(resolveLedgerSettlement('PENDING')).toBeNull();
    expect(resolveLedgerSettlement('')).toBeNull();
  });

  it('states the closed set with its tone', () => {
    expect(resolveLedgerSettlement('pending')).toMatchObject({
      status: 'pending',
      className: 'text-warning-text',
    });
    expect(resolveLedgerSettlement('complete')).toMatchObject({
      status: 'complete',
      className: 'text-success-text',
    });
    expect(resolveLedgerSettlement('failed')).toMatchObject({
      status: 'failed',
      className: 'text-danger-text',
    });
    expect(resolveLedgerSettlement('canceled')).toMatchObject({
      status: 'canceled',
      className: 'text-text-muted',
    });
  });
});

describe('resolveEntrySettlement — every unsettled row recedes', () => {
  it('the wire settlement is the authoritative gate', () => {
    expect(
      resolveEntrySettlement({ settlementStatus: 'complete', status: 'completed' }),
    ).toMatchObject({ status: 'complete' });
  });

  it('a row still pending on its own status states pending — no settled tone', () => {
    expect(
      resolveEntrySettlement({ settlementStatus: null, status: 'pending' }),
    ).toMatchObject({ status: 'pending', className: 'text-warning-text' });
  });

  it('a settled row with no settlement states nothing (settled default)', () => {
    expect(
      resolveEntrySettlement({ settlementStatus: null, status: 'completed' }),
    ).toBeNull();
  });
});

describe('resolveLedgerAmountTone — one gate, one tone', () => {
  const direction = 'text-coown-up';

  it('a null settlement is the settled default, never an inferred state', () => {
    expect(resolveLedgerAmountTone(null, direction)).toBe(direction);
  });

  it('unsettled money never wears the direction tone', () => {
    expect(
      resolveLedgerAmountTone(resolveLedgerSettlement('pending'), direction),
    ).toBe('text-text-secondary');
    expect(
      resolveLedgerAmountTone(resolveLedgerSettlement('failed'), direction),
    ).toBe('text-danger-text');
    expect(
      resolveLedgerAmountTone(resolveLedgerSettlement('canceled'), direction),
    ).toBe('text-text-muted');
    expect(
      resolveLedgerAmountTone(resolveLedgerSettlement('complete'), direction),
    ).toBe(direction);
  });
});

describe('wire carry-through', () => {
  const wire = {
    id: '7',
    sourceType: 'withdrawal',
    lineType: 'WITHDRAWAL_RESERVED',
    sourceId: 'w-1',
    amount: 60,
    currency: 'GBP',
    direction: 'debit',
    status: 'posted',
    createdAt: '2026-12-14T09:00:00.000Z',
    description: null,
    kind: 'WITHDRAWAL_RESERVED',
    asset: 'FIAT',
    balanceAfter: 140,
    settlementStatus: 'pending',
  } satisfies WalletLedgerTransaction;

  it('liveEntry keeps the settlement state without loss', () => {
    expect(liveEntry(wire).settlementStatus).toBe('pending');
    expect(liveEntry({ ...wire, settlementStatus: null }).settlementStatus).toBeNull();
  });

  it('the service wire type declares the field (mirrors native walletApi)', () => {
    expect(SERVICE_SRC).toMatch(/settlementStatus\?:/);
  });

  it('the backend states it from the joined withdrawals row', () => {
    expect(BACKEND_SRC).toMatch(/resolveWalletLedgerSettlementStatus/);
  });
});

describe('both list paths read through the gate', () => {
  it('LedgerRow takes status word and amount tone from the resolver', () => {
    expect(LEDGER_LIST_SRC).toMatch(/resolveEntrySettlement\(entry\)/);
    expect(LEDGER_LIST_SRC).toMatch(/resolveLedgerAmountTone\(/);
    // The pre-gate treatment is gone: no pulsing dot beside a
    // status-tinted amount that could still wear the direction tone.
    expect(LEDGER_LIST_SRC).not.toMatch(/animate-pulse/);
  });

  it('the detail sheet reads the same gate', () => {
    expect(DRAWER_SRC).toMatch(/resolveEntrySettlement\(entry\)/);
    expect(DRAWER_SRC).toMatch(/resolveLedgerAmountTone\(/);
  });
});