/**
 * walletLedgerTruth.test.ts
 *
 * Route-ledger audit guards for the wallet surfaces:
 *
 *   1. Every `kind` the backend wallet_ledger CHECK constraint admits
 *      (migration 363 list — the chain's effective constraint) has explicit
 *      display metadata. A missing entry would still render (fail-closed
 *      fallback) but would read as a raw enum to the user — this keeps the
 *      map honest and complete.
 *   2. Unknown kinds fail closed: a kind the backend adds tomorrow renders a
 *      humanized, neutral, generic row — never dropped, never mislabeled as
 *      a known transaction type.
 *   3. Both ledger list paths (the full history FlashList and LedgerRow)
 *      resolve kind metadata through the same getLedgerKindMeta map, so the
 *      two cannot drift.
 *   4. The convert quote steps format fiat in the currency the quote
 *      carries — a literal 'GBP' beside formatFromFiat(quote.*) would print
 *      a £ symbol on EUR/USD quotes.
 *   5. Post-mutation balances are server-derived: the convert submission
 *      hook must not recompute the spendable position locally.
 *   6. The convert flow shows no fabricated rate validity — the countdown
 *      renders only from the server's `conversion.expiresAt` contract
 *      (wave-4), never a client-invented validity window.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import {
  getLedgerKindMeta,
  humanizeLedgerKind,
  LEDGER_KIND_META,
} from '../components/wallet/ledgerViewModels';

const source = (relative: string) =>
  readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');

// Every kind the wallet_ledger CHECK admits after migration 363 — the list
// the backend can actually persist and therefore serialize to clients.
const BACKEND_LEDGER_KINDS = [
  'CREDIT',
  'DEBIT',
  'TRANSFER_SEND',
  'TRANSFER_RECEIVE',
  'MINT',
  'BURN',
  'WITHDRAWAL_RESERVED',
  'WITHDRAWAL_SETTLED',
  'WITHDRAWAL_REVERSED',
  'WITHDRAWAL_FEE',
  'SALE',
  'PURCHASE',
  'CO_OWN_TRADE',
  'CO_OWN_DRIP',
  'FEE',
  'REDEMPTION',
  'ONEZE_REFUND',
  'CONVERT_TO_FIAT',
  'CREATOR_EARNING_PAYOUT',
  'CONVERT_FROM_1ZE',
  'FX_CONVERT_DEBIT',
  'FX_CONVERT_CREDIT',
  'FX_FEE',
  'BUY_1ZE',
] as const;

describe('every ledger kind the backend can emit has honest display metadata', () => {
  it.each(BACKEND_LEDGER_KINDS)('%s has an explicit label, icon and direction', (kind) => {
    const meta = LEDGER_KIND_META[kind];
    expect(meta, `${kind} is missing from LEDGER_KIND_META`).toBeDefined();
    expect(meta.label.trim().length).toBeGreaterThan(2);
    expect(meta.icon.length).toBeGreaterThan(0);
    expect(['in', 'out', 'neutral']).toContain(meta.direction);
  });

  it.each(BACKEND_LEDGER_KINDS)(
    '%s does not fall through to the generic fallback',
    (kind) => {
      expect(getLedgerKindMeta(kind).icon).not.toBe('ellipse-outline');
    },
  );
});

describe('unknown ledger kinds fail closed instead of being dropped or mislabeled', () => {
  it('renders a humanized label rather than the raw enum or a wrong type', () => {
    const meta = getLedgerKindMeta('INTEREST_ACCRUAL_V2');
    expect(meta.label).toBe('Interest accrual v2');
    expect(meta.direction).toBe('neutral');
    expect(meta.icon).toBe('ellipse-outline');
  });

  it('never produces an empty label, even for a degenerate kind', () => {
    expect(humanizeLedgerKind('')).toBe('Wallet entry');
    expect(getLedgerKindMeta('').label).toBe('Wallet entry');
  });

  it('humanizeLedgerKind lowercases mid-words but preserves readability', () => {
    expect(humanizeLedgerKind('FX_CONVERT_DEBIT')).toBe('Fx convert debit');
  });
});

describe('both ledger list surfaces share the single kind map', () => {
  for (const rel of [
    '../components/wallet/WalletTransactionHistory.tsx',
    '../components/wallet/LedgerRow.tsx',
  ]) {
    it(`${rel} resolves metadata through getLedgerKindMeta`, () => {
      const text = source(rel);
      expect(text).toContain('getLedgerKindMeta');
      // A second hardcoded map would silently drift from the shared one.
      expect(text).not.toContain('KIND_LABELS');
      expect(text).not.toContain('LEDGER_KIND_META');
    });
  }
});

describe('convert quote amounts are formatted in the quoted currency, not a hardcoded one', () => {
  for (const rel of [
    '../components/wallet/ConvertAmountStep.tsx',
    '../components/wallet/ConvertReviewStep.tsx',
  ]) {
    it(`${rel} never pairs a quote amount with a literal fiat code`, () => {
      const text = source(rel);
      // The bug shape: formatFromFiat(quote.<field>, 'GBP' — a £ sign on
      // every quote regardless of the payload's fiatCurrency.
      expect(text.match(/formatFromFiat\(quote\.[A-Za-z]+,\s*'[A-Z]{3}'/g) ?? []).toEqual([]);
      expect(text).toContain('quoteCurrency');
    });
  }
});

describe('post-mutation balances come from the server, not client arithmetic', () => {
  it('useConvertSubmission performs no local balance subtraction', () => {
    const text = source('../hooks/wallet/useConvertSubmission.ts');
    expect(text).not.toMatch(/availableIze\s*-\s*conversion/);
    expect(text).not.toContain('setAvailableIze');
    expect(text).toContain('refreshBalance');
  });

  it('useWithdrawSubmission only writes a balance the payout response supplied', () => {
    const text = source('../hooks/withdraw/useWithdrawSubmission.ts');
    // The bug shape: Math.max(0, availableBalance - debitedAmountGbp) — a
    // client-side subtraction rendered as the post-withdrawal balance. The
    // spendable position is server-derived; when the response omits it the
    // hook must wait for reloadBalance, not invent the delta.
    expect(text).not.toMatch(/availableBalance\s*-\s*debitedAmount/);
    expect(text).toContain('sellerPayableAfterRequestGbp');
    expect(text).toContain('reloadBalance');
  });
});

describe('the convert flow shows no fabricated rate validity', () => {
  it('no useRateExpiry hook remains — the countdown runs on server truth', () => {
    const text = source('../hooks/wallet/index.ts');
    expect(text).not.toContain('useRateExpiry');
  });

  it('ConvertRateTimestamp invents no validity window of its own', () => {
    const text = source('../components/wallet/ConvertRateTimestamp.tsx');
    // The wave-4 contract emits conversion.expiresAt/observedAt — the
    // countdown label arrives via props from useRateTimestamp. The chrome
    // itself must keep no clock and mint no window: any Date.now /
    // setInterval in this file would be a fabricated validity.
    expect(text).not.toMatch(/Date\.now|setInterval|setTimeout/);
    expect(text).not.toContain('rateExpiryMs');
    expect(text).toContain('expiryLabel');
    expect(text).toContain('isQuoteExpired');
  });

  it('the review step discloses that final amounts settle at execution', () => {
    const text = source('../components/wallet/ConvertReviewStep.tsx');
    // The disclosure lives in the locale strings the step resolves —
    // asserting the keys are wired and the en copy carries the promise.
    expect(text).toContain('wallet.convertIndicativeHint');
    const en = JSON.parse(source('../i18n/locales/en.json'));
    const wallet = en?.commerce?.wallet ?? {};
    expect(wallet.convertIndicativeHint).toContain('confirmed at execution');
    expect(wallet.convertHeldHint).toContain('confirmed at execution');
    expect(wallet.convertExpiredHint).toContain('expired');
  });
});
