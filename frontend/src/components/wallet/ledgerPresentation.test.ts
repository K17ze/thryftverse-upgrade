/**
 * ledgerPresentation.test.ts
 *
 * The reconciling-ledger grammar pins:
 *
 *   1. The amount column's tone comes from the same fail-closed settlement
 *      gate as the chip — an unsettled amount never wears a settled tone
 *      (pending recedes, failed alarms, canceled goes quiet).
 *   2. The running-balance line has ONE formatter shared by both list
 *      paths (the Activity FlashList and the month list) so one ledger
 *      reads with one grammar; a row with no settled balance shows "—".
 *   3. The send-money surface states transfer status through the tone
 *      resolver — every server state has an honest tone, unknown states
 *      fail closed to quiet-neutral.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import {
  formatLedgerBalanceText,
  resolveLedgerAmountTone,
  resolveLedgerSettlement } from './ledgerViewModels';
import { resolveTransferStatusTone } from './sendTransferViewModels';

const source = (relative: string) =>
  readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');

describe('an unsettled amount never wears a settled tone', () => {
  it.each([
    ['pending', 'textSecondary'],
    ['failed', 'dangerText'],
    ['canceled', 'textMuted'],
  ] as const)('a %s settlement overrides the direction tone with %s, credit or debit alike', (status, tone) => {
    const settlement = resolveLedgerSettlement(status);
    expect(settlement).not.toBeNull();
    expect(resolveLedgerAmountTone(settlement, 'successText')).toBe(tone);
    expect(resolveLedgerAmountTone(settlement, 'textPrimary')).toBe(tone);
  });

  it('a complete settlement keeps the direction tone', () => {
    const settlement = resolveLedgerSettlement('complete');
    expect(resolveLedgerAmountTone(settlement, 'successText')).toBe('successText');
    expect(resolveLedgerAmountTone(settlement, 'textPrimary')).toBe('textPrimary');
  });

  it('no settlement stated is the settled default — never an inferred state', () => {
    expect(resolveLedgerAmountTone(null, 'successText')).toBe('successText');
    expect(resolveLedgerAmountTone(null, 'textPrimary')).toBe('textPrimary');
  });
});

describe('the running-balance line has one formatter for both list paths', () => {
  const fmtFiat = (n: number) => `£${n.toFixed(2)}`;

  it('shows an em dash when the payload carries no settled balance', () => {
    expect(formatLedgerBalanceText(
      { asset: 'FIAT', currency: 'GBP', balanceAfterDisplay: Number.NaN },
      fmtFiat)).toBe('—');
  });

  it('formats a 1ZE row at the ledger 3-decimal precision through the shared formatter', () => {
    // formatCoOwnIze writes its own denomination and minus handling.
    expect(formatLedgerBalanceText(
      { asset: '1ZE', currency: null, balanceAfterDisplay: 12.5 },
      fmtFiat)).toBe('12.500 1ZE');
    expect(formatLedgerBalanceText(
      { asset: '1ZE', currency: null, balanceAfterDisplay: -3 },
      fmtFiat)).toBe('−3.000 1ZE');
  });

  it('formats a fiat row in the row\'s own currency, falling back to GBP for unsupported codes', () => {
    expect(formatLedgerBalanceText(
      { asset: 'FIAT', currency: 'GBP', balanceAfterDisplay: 50 },
      fmtFiat)).toBe('£50.00');
    expect(formatLedgerBalanceText(
      { asset: 'FIAT', currency: 'NOT_A_CURRENCY', balanceAfterDisplay: 50 },
      fmtFiat)).toBe('£50.00');
  });

  for (const rel of [
    './LedgerRow.tsx',
    './WalletTransactionHistory.tsx',
  ]) {
    it(`${rel} reads the balance line and the amount tone through the shared view models`, () => {
      const text = source(rel);
      expect(text).toContain('formatLedgerBalanceText');
      expect(text).toContain('resolveLedgerAmountTone');
      // A second local formatter or a raw settlement === check would let the
      // two list paths disagree about what the same row says.
      expect(text).not.toMatch(/balanceAfterDisplay\s*\.toFixed/);
      expect(text).not.toMatch(/item\.settlementStatus\s*===\s*'/);
    });
  }
});

describe('the send surface states transfer status, not a concatenated sentence', () => {
  // Every server transfer state (transfersApi) has an honest tone: in-flight
  // is amber, completed-the-pipeline is green, wrong is red, ended-quietly
  // is quiet. Same tone family as the ledger settlement chips.
  it.each([
    ['QUOTE', 'warningText'],
    ['AWAITING_FUNDS', 'warningText'],
    ['FUNDED', 'warningText'],
    ['PROCESSING', 'warningText'],
    ['CONVERTED', 'successText'],
    ['PAID_OUT', 'successText'],
    ['DELIVERED', 'successText'],
    ['BOUNCED', 'dangerText'],
    ['FAILED', 'dangerText'],
    ['CANCELLED', 'textMuted'],
    ['REFUNDED', 'textMuted'],
  ] as const)('states %s at tone %s', (state, tone) => {
    expect(resolveTransferStatusTone(state)).toBe(tone);
  });

  it('a state this build does not know fails closed to quiet-neutral', () => {
    for (const state of ['', 'SETTLED_V2', 'quote']) {
      expect(resolveTransferStatusTone(state)).toBe('textSecondary');
    }
  });

  it('WalletSendScreen renders status through the tone resolver', () => {
    const text = source('../../screens/WalletSendScreen.tsx');
    expect(text).toContain('resolveTransferStatusTone');
    // The receipt is a row with a stated status object again, not a bare
    // alert string that buries the state mid-sentence.
    expect(text).toContain('transferRow');
  });
});