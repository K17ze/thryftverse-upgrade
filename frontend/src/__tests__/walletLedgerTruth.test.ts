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
 *   7. A held sale amount says only what the balances read stated about it:
 *      `holdReason` and `releaseWindowClosed`, both produced inside the SQL
 *      statement that listed the money and judged against that statement's own
 *      clock. No device clock, no inferred order status, no invented cause for a
 *      reason this build does not know.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  getLedgerKindMeta,
  humanizeLedgerKind,
  LEDGER_KIND_META,
  resolveLedgerSettlement,
} from '../components/wallet/ledgerViewModels';
import {
  getSellerEarningsExceptionHeldLabel,
  getSellerEarningsTruncationNotice,
  resolveSellerEarningsHoldLine,
} from '../components/wallet/walletViewModels';
import { setI18nLocale } from '../i18n/i18n';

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

// ── G1 — the ledger settlement chip ────────────────────────────────────────
//
// The backend states the settlement state of a withdrawal-linked ledger row
// (settlementStatus, joined from the live withdrawals row). The chip is
// fail-closed: null / absent / an unknown state renders no chip. Both list
// surfaces and the detail sheet read the one resolver — a second gate would
// let the list and the sheet disagree about the same row.

describe('the settlement chip resolver is fail-closed', () => {
  it.each([
    ['pending', 'warningText'],
    ['complete', 'successText'],
    ['failed', 'dangerText'],
    ['canceled', 'textMuted'],
  ] as const)('states %s with the payout-family tone %s', (status, tone) => {
    expect(resolveLedgerSettlement(status)).toEqual({ status, tone });
  });

  it.each([null, undefined, '', 'posted', 'RESERVED', 'REVERSING_V2'])(
    'renders no chip for %s',
    (value) => {
      expect(resolveLedgerSettlement(value)).toBeNull();
    },
  );
});

describe('both ledger list surfaces gate the settlement chip on the one resolver', () => {
  for (const rel of [
    '../components/wallet/WalletTransactionHistory.tsx',
    '../components/wallet/LedgerRow.tsx',
  ]) {
    it(`${rel} renders the chip only through resolveLedgerSettlement`, () => {
      const text = source(rel);
      expect(text).toContain('resolveLedgerSettlement');
      // The chip must never render from a raw field check that could admit
      // an unknown backend state, and the label reads the shared status keys.
      expect(text).toContain('wallet.txDetail.status.');
      expect(text).not.toMatch(/item\.settlementStatus\s*(===|!==)\s*'/);
    });
  }

  it('the detail sheet prefers the backend settlementStatus over the kind label', () => {
    const text = source('../components/wallet/ledgerDetailViewModels.ts');
    expect(text).toContain('resolveLedgerSettlement(item.settlementStatus)?.status ?? ledgerEntryStatus(item.kind)');
  });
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

describe('the withdrawal flow promises no settlement outcome it cannot support', () => {
  /**
   * payout_requests (005_payments_settlement_foundation.sql:139-152) carries an id, the user, the payout
   * account, the amount and its currency, a status CHECK over requested / processing / paid / failed /
   * cancelled, a provider reference, a failure reason, metadata and the two timestamps. There is no arrival
   * estimate, no scheduled time, no duration. The timing that does exist belongs to the payout account
   * (094_payout_scheduling.sql: payout_schedule over on_demand | weekly | biweekly | monthly, plus
   * next_scheduled_payout_at, swept by the payout_schedule_sweep queue at lib/queuePriorities.ts:88) and is
   * projected only to the Seller Hub (routes/sellerHub.ts:690). What moves a payout forward is the provider
   * transfer (lib/stripePayouts.ts:39 stripe.transfers.create) and the provider's report of the bank leg,
   * and the notification the platform sends is built when the payout is paid - the bank confirming
   * (index.ts:11049-11057). So the withdraw surface may describe that pipeline and the one event that
   * changes the state, and must not state an arrival window, a duration, or a review by a person. Before
   * this change the footer printed "Estimated arrival - 1–3 business days" as a value row, typeset in
   * tabular figures as if it were a measured quantity, while the confirmation step on the next tap said no
   * ETA is promised and that a payout waits for the team to review it. The two could not both be true, and
   * neither had anything behind it.
   */
  const withoutComments = (text: string) =>
    text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  const footer = withoutComments(source('../components/withdraw/WithdrawFormFooter.tsx'));
  const confirmStep = withoutComments(source('../components/withdraw/WithdrawConfirmStep.tsx'));
  const successStep = withoutComments(source('../components/withdraw/WithdrawSuccessStep.tsx'));
  const history = withoutComments(source('../components/withdraw/WithdrawHistorySection.tsx'));
  const SETTLEMENT_LINE = 'Status updates when your bank confirms';

  it('no invented arrival window or duration is rendered anywhere in the flow', () => {
    for (const [name, text] of [['footer', footer], ['confirm', confirmStep], ['success', successStep]] as const) {
      expect(text, `${name} renders an invented duration`).not.toMatch(/business days/i);
      expect(text, `${name} renders an invented arrival estimate`).not.toMatch(/estimated arrival|\bETA\b/i);
      expect(text, `${name} promises a typical arrival`).not.toMatch(/typically (arrive|take)/i);
    }
  });

  it('no step claims a human reviews the payout before it is sent', () => {
    for (const [name, text] of [['footer', footer], ['confirm', confirmStep], ['success', successStep]] as const) {
      expect(text, `${name} claims a review that does not exist`).not.toMatch(/reviewed by our team|admin (approv|manual)/i);
    }
  });

  it('the form and the confirmation step describe the same settlement pipeline', () => {
    expect(footer).toContain(SETTLEMENT_LINE);
    expect(confirmStep).toContain(SETTLEMENT_LINE);
  });

  it('what the success step promises is what the backend actually sends', () => {
    // index.ts builds the payout notification only for a paid request - the bank confirming - so a promise
    // keyed on "processed" would describe an event no notification is attached to.
    expect(successStep).toContain('when your bank confirms');
    expect(successStep).not.toMatch(/notify you when the payout is processed/i);
  });

  it('the success step states the status in the same vocabulary as the withdrawal list', () => {
    expect(successStep).toContain("resolvePayoutStatusConfig('requested')");
    expect(successStep).not.toContain('Pending review');
    expect(history).toContain('resolvePayoutStatusConfig(item.status)');
  });

  it('the requested timestamp follows the reader language rather than a hardcoded locale', () => {
    // Pinned as an option list before. The app has a date library with a named format for a record, and
    // a record is what this is: a withdrawal the reader quotes back when a bank says it never arrived.
    // Delegating to that format follows the reader the same way and carries the year, which an option
    // list of day/month/hour/minute did not.
    expect(successStep).toContain("from '../../utils/dateFormat'");
    expect(successStep).toContain('formatFullDateTime(successData.createdAt)');
    expect(successStep).not.toMatch(/toLocaleString\(/);
    expect(successStep).not.toMatch(/toLocaleString\('en-GB'/);
    expect(history).toContain('formatFullDate(item.createdAt)');
    expect(history).not.toMatch(/toLocale(DateString|TimeString|String)\(/);
  });
});

// ── Held sale proceeds: what the surface may say about money it cannot release ──
//
// The balances read now states, in the statement that lists the money, why each
// amount is held (`holdReason`, a CASE over the statuses `orders_status_check`
// admits) and whether its release window has closed (`release_window_closed`,
// compared against that statement's own NOW(), the same predicate the escrow
// release sweep uses). The surface's job is to say those facts, and only those.
// The reference shape is Depop's: `isOnHold` and `onHoldReason` carried on the
// money objects, a reason produced only when something says the money is on hold,
// and `z1l.UNKNOWN` when no wire value matches (com/depop/dz5.java:30-64).

const SCREEN = source('../screens/SellerEarningsScreen.tsx');
const HOLD_VIEW_MODEL = source('../components/wallet/walletViewModels.ts');

describe('a held sale amount says only what the read stated about it', () => {
  beforeAll(async () => {
    // The lines quoted here are English lines; the family's coverage of all
    // thirteen locales is checked in walletStateFamilyWired.test.ts.
    await setI18nLocale('en');
  });

  it('an open buyer-protection window quotes the server date, filled', () => {
    const line = resolveSellerEarningsHoldLine({
      holdReason: 'protection_window',
      releaseWindowClosed: false,
      releaseScheduledAt: '2099-11-02T12:00:00.000Z',
    });
    expect(line.text).toContain('Held until');
    // The real failure mode of an interpolation: the slot marker reaching the reader.
    expect(line.text).not.toContain('{{');
    expect(line.text.length).toBeGreaterThan('Held until'.length);
    expect(line.tone).toBe('neutral');
  });

  it('a window the authority says has closed is never shown as still held', () => {
    // The contradiction guard: holdReason still claimed protection_window, the
    // window flag says otherwise. The weaker claim yields to the one the
    // authority made about its own clock.
    const line = resolveSellerEarningsHoldLine({
      holdReason: 'protection_window',
      releaseWindowClosed: true,
      releaseScheduledAt: '2099-11-02T12:00:00.000Z',
    });
    expect(line.text).not.toContain('Held until');
    expect(line.text).toContain('Release window ended');
  });

  it('a window with no date in it is not promised', () => {
    const line = resolveSellerEarningsHoldLine({
      holdReason: 'protection_window',
      releaseWindowClosed: false,
      releaseScheduledAt: null,
    });
    expect(line.text).not.toContain('Held until');
    expect(line.text.trim().length).toBeGreaterThan(0);
    expect(line.tone).toBe('warning');
  });

  it.each([
    ['awaiting_delivery', 'neutral'],
    ['delivery_exception', 'alarm'],
    ['release_not_scheduled', 'warning'],
    ['release_due', 'neutral'],
  ] as const)('%s is said in its own words, at tone %s', (reason, tone) => {
    const line = resolveSellerEarningsHoldLine({ holdReason: reason });
    expect(line.tone).toBe(tone);
    expect(line.text.trim().length).toBeGreaterThan(3);
    // One reason, one sentence: no branch is allowed to answer with the generic
    // line while a specific one was stated.
    expect(line.text).not.toBe('On hold');
  });

  it('a reason this build does not know lands on the plain hold, naming no cause', () => {
    // A backend that adds 'dispute_raised' tomorrow is not licence to guess.
    for (const reason of ['dispute_raised', 'awaiting_payment_setup', '', null, undefined]) {
      const line = resolveSellerEarningsHoldLine({ holdReason: reason });
      expect(line.text, String(reason)).toBe('On hold');
      expect(line.tone).toBe('warning');
    }
  });

  it('the held figure has its own label, and the surface never sums it into pending', () => {
    expect(getSellerEarningsExceptionHeldLabel().trim().length).toBeGreaterThan(5);
    expect(SCREEN).toContain('getSellerEarningsExceptionHeldLabel()');
    expect(SCREEN).not.toMatch(/pendingGbp[^)\n]*exceptionHeldGbp/);
    expect(SCREEN).not.toMatch(/exceptionHeldGbp[^)\n]*\+[^)\n]*pendingGbp/);
  });

  it('the surface reaches the stated facts instead of judging them itself', () => {
    expect(SCREEN).toContain('resolveSellerEarningsHoldLine(item)');
    expect(SCREEN).toContain('{hold.text}');
    // The judgement it used to make on the phone, and the two statuses the
    // schema has never admitted (orders_status_check, migration 313).
    expect(SCREEN).not.toMatch(/Date\.now\(\)/);
    expect(SCREEN).not.toMatch(/new Date\(item\.releaseScheduledAt\)/);
    expect(SCREEN).not.toContain("'disputed'");
    expect(SCREEN).not.toContain("'under_review'");
    expect(SCREEN).not.toContain('Releasing soon');
    expect(SCREEN).not.toMatch(/Releases in \$\{/);
  });

  it('the resolver holds no clock of its own and reads no order status', () => {
    const body = HOLD_VIEW_MODEL.slice(
      HOLD_VIEW_MODEL.indexOf('export function resolveSellerEarningsHoldLine'),
      HOLD_VIEW_MODEL.indexOf('export function getSellerEarningsExceptionHeldLabel'),
    );
    expect(body.length).toBeGreaterThan(100);
    expect(body).not.toMatch(/Date\.now|new Date\(|Date\.parse/);
    expect(body).not.toContain('orderStatus');
    // The one authority it uses for a date is the named deadline format the app
    // already has, and the value it hands it is the server's.
    expect(body).toContain('formatDeadlineDateTime(facts.releaseScheduledAt)');
  });

  it('a truncated held list says so, from the counts the read states', () => {
    const notice = getSellerEarningsTruncationNotice(50, 61);
    expect(notice).toContain('50');
    expect(notice).toContain('61');
    expect(notice).not.toContain('{{');
    expect(SCREEN).toContain('getSellerEarningsTruncationNotice(shownRows, totalHeldRows)');
    expect(SCREEN).toContain('pendingOrderCount');
    expect(SCREEN).toContain('exceptionHeldCount');
  });
});
