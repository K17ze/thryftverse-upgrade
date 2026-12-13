/**
 * walletLedgerSettlementStatus.test.ts
 *
 * G1 — the ledger status chip's backend half. The wallet_ledger journal
 * carries no status column; the settlement state of a withdrawal exists only
 * on the live `withdrawals.status` row. GET /wallet/1ze/:userId/ledger must
 * join that row and state the settlement status per row, so the client chip
 * renders the outcome (pending → complete/failed/canceled) instead of a
 * frozen journal label — and must stay fail-closed everywhere else:
 *
 *   - only the WITHDRAWAL_RESERVED row is the ledger face of the withdrawal
 *     (it carries the amount; the SETTLED/REVERSED legs state their own kind);
 *   - an orphaned ref, a missing status or a state this build does not know
 *     projects null — the client renders no chip (AGENTS.md §37.5).
 *
 * Harness: unit tests on the pure projection helper (walletMoneyPath dialect)
 * plus whitespace-normalised source-slice asserts on index.ts
 * (moneyIntegrityFixes dialect). Runs without a DB.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { resolveWalletLedgerSettlementStatus } from '../lib/walletMoneyPath.js';

const reserved = { kind: 'WITHDRAWAL_RESERVED', refType: 'withdrawal' } as const;

describe('resolveWalletLedgerSettlementStatus states the live withdrawal outcome', () => {
  it.each([
    ['RESERVED', 'pending'],
    ['PAID_OUT', 'complete'],
    ['FAILED', 'failed'],
    ['REVERSED', 'canceled'],
  ] as const)('maps withdrawals.status %s to %s', (withdrawalStatus, expected) => {
    expect(
      resolveWalletLedgerSettlementStatus({ ...reserved, withdrawalStatus }),
    ).toBe(expected);
  });

  it('fails closed on a status this build does not know', () => {
    // A future withdrawals.status value is not licence to guess a chip.
    expect(
      resolveWalletLedgerSettlementStatus({ ...reserved, withdrawalStatus: 'REVERSING_V2' }),
    ).toBeNull();
  });

  it('fails closed when the joined withdrawal row is absent (orphaned ref)', () => {
    expect(
      resolveWalletLedgerSettlementStatus({ ...reserved, withdrawalStatus: null }),
    ).toBeNull();
  });

  it.each([
    ['WITHDRAWAL_SETTLED', 'withdrawal'],
    ['WITHDRAWAL_REVERSED', 'withdrawal'],
    ['WITHDRAWAL_FEE', 'withdrawal'],
    ['BUY_1ZE', '1ze_purchase'],
    ['SALE', null],
    ['MINT', null],
  ] as const)('projects null for %s — a committed leg has no lifecycle', (kind, refType) => {
    // Even a PAID_OUT withdrawal must not stamp its marker/refund legs: the
    // reservation row alone carries the chip.
    for (const withdrawalStatus of ['RESERVED', 'PAID_OUT', 'FAILED', 'REVERSED', null]) {
      expect(
        resolveWalletLedgerSettlementStatus({ kind, refType, withdrawalStatus }),
      ).toBeNull();
    }
  });

  it('projects null for a withdrawal-kind row whose ref is not a withdrawal', () => {
    expect(
      resolveWalletLedgerSettlementStatus({
        kind: 'WITHDRAWAL_RESERVED',
        refType: null,
        withdrawalStatus: 'PAID_OUT',
      }),
    ).toBeNull();
  });
});

describe('the ledger route projects the settlement status', () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const srcRoot = path.resolve(here, '..');
  const index = readFileSync(path.join(srcRoot, 'index.ts'), 'utf8').replace(/\s+/g, ' ');

  const ledgerSection = index.slice(
    index.indexOf("app.get('/wallet/1ze/:userId/ledger'"),
    index.indexOf("app.get('/wallet/1ze/:userId/transfers'"),
  );
  expect(ledgerSection.length, 'wallet ledger section must be locatable').toBeGreaterThan(0);

  it('joins the live withdrawals row for withdrawal-linked ledger rows', () => {
    expect(ledgerSection).toContain("LEFT JOIN withdrawals w ON wl.ref_type = 'withdrawal' AND w.id = wl.ref_id");
    expect(ledgerSection).toContain('w.status AS withdrawal_status');
  });

  it('emits settlementStatus through the shared projection helper', () => {
    // The mapping lives in walletMoneyPath exactly once — the serializer must
    // not grow a second copy of the status table.
    expect(index).toContain('settlementStatus: resolveWalletLedgerSettlementStatus(');
  });

  it('passes the joined withdrawal status into the shared projection', () => {
    // The resolver call must consume the JOINed column; without it every row
    // would silently project null and no chip would ever render.
    expect(index).toContain('withdrawalStatus: row.withdrawal_status');
  });
});
