/**
 * Order hold & receipt truth regressions — the surfaces that answer
 * "how long do I have to pay" and "what happens next":
 *
 *  1. The hold notice exists only on an unpaid ('created') order and
 *     honours server-released reservations over the local clock.
 *  2. A 'refunding' order proves payment — the timeline must not drop
 *     the "Payment confirmed" milestone, and must date it from paidAt.
 *  3. Receipt next-steps follow the pipeline the order is actually on:
 *     'created' leads with payment, transit leads with delivery, and
 *     refunding/carrier-failure statuses present no forward path at all.
 *  4. Every backend-emitted order status renders a distinct, known
 *     semantic — no status falls through to 'unknown'.
 *  5. Money held for the seller is described by what the order read states,
 *     not by the phone's clock: the escrow/inspection banners on the order
 *     surface render from resolveEscrowReleaseState, and the sentences they can
 *     name exist in all 13 catalogues.
 *  6. The "Money movement" section itemizes the order's posted ledger legs
 *     truthfully: the amount tone comes from the wallet ledger's one gate
 *     (never the sign alone), the labels cover every line type the backend
 *     can post and fail closed on a new one, only the reader's own legs are
 *     shown, an empty projection says nothing is recorded instead of
 *     rendering a £0.00 total, and a gated or failed read leaves the section
 *     absent.
 */

import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  resolveOrderHoldNotice,
  resolveReceiptNextSteps,
  buildTimelineEntries,
  getStatusSemanticKey,
  humaniseStatus,
  normaliseOrderStatus,
  resolveEscrowReleaseState,
  escrowProtectionWindowDate,
} from '../utils/orderDetailLogic';
import { namespaceT, setI18nLocale, SUPPORTED_LOCALES } from '../i18n/i18n';
import type { SupportedLocale } from '../i18n/i18n';
import { buildEscrowFootnote } from '../components/sellerfulfilment/fulfilmentViewModels';
import {
  getOrderLedgerLineLabel,
  humanizeOrderLedgerLineType,
  ORDER_LEDGER_LINE_LABELS,
  orderMoneyMovementVisible,
  resolveOrderLedgerAmountTone,
  selectViewerLedgerEntries,
} from '../components/orders/orderMoneyMovement';
import { resolveLedgerAmountTone } from '../components/wallet/ledgerViewModels';
import type { CommerceOrder, OrderLedgerEntry } from '../services/commerceApi';

// ── Hold-notice resolution ───────────────────────────────────────────────────

describe('resolveOrderHoldNotice', () => {
  it('shows the live deadline only while the order awaits payment', () => {
    expect(resolveOrderHoldNotice('created', 'active', false, 'held')).toBe('held');
    expect(resolveOrderHoldNotice('paid', 'active', false, 'held')).toBeNull();
    expect(resolveOrderHoldNotice('shipped', 'active', false, 'held')).toBeNull();
    expect(resolveOrderHoldNotice('completed', 'active', false, 'held')).toBeNull();
  });

  it('the server answer decides liveness over a locally computed clock, in both directions', () => {
    // The order's deadline is owned by the backend, which has already decided it
    // against the column it stores. A device reading the same instant as live
    // would offer a "pay by" promise the API refuses with 410; a device reading
    // it as lapsed would tell the buyer their chance has gone while the hold
    // still stands.
    expect(resolveOrderHoldNotice('created', 'active', true, 'held')).toBe('lapsed');
    expect(resolveOrderHoldNotice('created', 'active', false, 'lapsed')).toBe('held');
  });

  it('a clock-lapsed hold reads lapsed, never silently gone, when the payload carries no server answer', () => {
    expect(resolveOrderHoldNotice('created', 'active', null, 'lapsed')).toBe('lapsed');
    expect(resolveOrderHoldNotice('created', 'active', undefined, 'lapsed')).toBe('lapsed');
  });

  it('server-released holds override everything — expired/cancelled is lapsed even when the deadline is still ahead', () => {
    expect(resolveOrderHoldNotice('created', 'expired', false, 'held')).toBe('lapsed');
    expect(resolveOrderHoldNotice('created', 'cancelled', false, 'held')).toBe('lapsed');
    expect(resolveOrderHoldNotice('created', 'expired', null, null)).toBe('lapsed');
  });

  it('a converted hold became the sale — nothing to show', () => {
    expect(resolveOrderHoldNotice('created', 'converted', false, 'held')).toBeNull();
    expect(resolveOrderHoldNotice('created', 'converted', true, 'lapsed')).toBeNull();
  });

  it('absent reservation contract renders nothing — never a guessed deadline', () => {
    expect(resolveOrderHoldNotice('created', null, null, null)).toBeNull();
    expect(resolveOrderHoldNotice('created', 'active', null, null)).toBeNull();
    expect(resolveOrderHoldNotice('created', undefined, undefined, undefined)).toBeNull();
  });
});

// ── Refunding timeline provenance ────────────────────────────────────────────

const orderStub = (over: Partial<CommerceOrder>): CommerceOrder =>
  ({
    id: 'ord_1',
    status: 'refunding',
    createdAt: '2026-01-01T10:00:00Z',
    paidAt: '2026-01-01T10:05:00Z',
    updatedAt: '2026-01-05T09:00:00Z',
    ...over,
  } as CommerceOrder);

describe('a refunding order still proves its payment milestone', () => {
  it("'refunding' is a known semantic key, not 'unknown'", () => {
    expect(getStatusSemanticKey(normaliseOrderStatus('refunding'))).toBe('refunding');
    expect(getStatusSemanticKey('refunding')).toBe('refunding');
  });

  it('timeline retains "Payment confirmed" dated from paidAt', () => {
    const entries = buildTimelineEntries('refunding', orderStub({}), []);
    const paid = entries.find((e) => e.id === 'paid');
    expect(paid).toBeDefined();
    expect(paid?.state).toBe('completed');
    expect(paid?.date).toBeDefined();
  });

  it('timeline shows "Refund in progress" as the active current status', () => {
    const entries = buildTimelineEntries('refunding', orderStub({}), []);
    const current = entries.find((e) => e.id === 'current_status');
    expect(current).toBeDefined();
    expect(current?.label).toBe('Refund in progress');
    expect(current?.state).toBe('active');
  });
});

// ── Receipt next-step pipeline ───────────────────────────────────────────────

describe('resolveReceiptNextSteps follows the real pipeline', () => {
  it('an unpaid order leads with payment, not seller dispatch', () => {
    const plan = resolveReceiptNextSteps('created');
    expect(plan?.steps[0]).toBe('pay');
    expect(plan?.activeIndex).toBe(0);
    expect(plan?.steps).toContain('dispatch');
  });

  it('a paid order leads with seller dispatch', () => {
    for (const status of ['paid', 'processing', 'preparing']) {
      const plan = resolveReceiptNextSteps(status);
      expect(plan?.steps[0]).toBe('dispatch');
      expect(plan?.activeIndex).toBe(0);
    }
  });

  it('a transit order leads with delivery — the dispatch already happened', () => {
    for (const status of ['shipped', 'in transit', 'out for delivery']) {
      const plan = resolveReceiptNextSteps(status);
      expect(plan?.steps[0]).toBe('deliver');
      expect(plan?.steps).not.toContain('dispatch');
      expect(plan?.steps).not.toContain('pay');
    }
  });

  it('refunding, carrier-failure and terminal statuses promise no pipeline', () => {
    for (const status of [
      'refunding',
      'delivery failed',
      'returned',
      'delivered',
      'completed',
      'cancelled',
      'refunded',
      'unknown_state',
    ]) {
      expect(resolveReceiptNextSteps(status)).toBeNull();
    }
  });
});

// ── Backend status coverage ─────────────────────────────────────────────────

describe('every backend-emitted status has a distinct label and known semantic', () => {
  // Authoritative set from the backend order-status constraint
  // (migration): the wire may carry any of these ten.
  const BACKEND_STATUSES = [
    'created',
    'paid',
    'shipped',
    'delivered',
    'completed',
    'cancelled',
    'refunded',
    'refunding',
    'delivery_failed',
    'returned',
  ];

  it('all normalise to known semantic keys', () => {
    for (const status of BACKEND_STATUSES) {
      expect(getStatusSemanticKey(normaliseOrderStatus(status))).not.toBe('unknown');
    }
  });

  it('all produce distinct human labels', () => {
    const labels = BACKEND_STATUSES.map((s) => humaniseStatus(normaliseOrderStatus(s)));
    expect(new Set(labels).size).toBe(BACKEND_STATUSES.length);
  });
});

// ── Escrow money facts on the order surfaces ────────────────────────────────
//
// GET /orders/:orderId now states what the escrow is doing: `escrowState` and
// `releaseWindowClosed`, projected by the same statement that loads the order
// from the definitions in backend src/lib/escrowRelease.ts — the same definitions
// the seller's earnings read and the escrow release sweep call. Both order
// banners read those facts. Before that they compared
// `moneyProjection.estimatedReleaseAt` against `Date.now()` and picked a sentence
// from the order status, which produced three claims the money does not support:
//
//   • "Funds are held until the seller dispatches" — dispatch is not the
//     condition the release takes. The sweep pays out on `status = 'delivered'`.
//   • "Auto-releases to seller in N days if not confirmed" — inverts the
//     condition that does apply: the release happens when delivery is confirmed
//     and no claim or verification is open on the order.
//   • hiding the banner entirely once the device clock passed the stated instant,
//     which made invisible, on exactly the devices whose clocks ran ahead, the one
//     window in which the buyer can still act.

const here = path.dirname(fileURLToPath(import.meta.url));
const readSource = (...rel: string[]) =>
  readFileSync(path.join(here, '..', ...rel), 'utf8');
const readCatalogue = (locale: string): Record<string, string> => {
  const raw = JSON.parse(
    readFileSync(path.join(here, '..', 'i18n', 'locales', `${locale}.json`), 'utf8'),
  ) as { commerce?: { order?: Record<string, string> } };
  const order = raw.commerce?.order;
  if (!order) throw new Error(`${locale}.json has no commerce.order block`);
  return order;
};
const CATALOGUES = SUPPORTED_LOCALES;
const ESCROW_KEYS = [
  'escrowTitle',
  'escrowAwaitingDelivery',
  'escrowSellerHoldsUntilDelivery',
  'escrowConfirmToRelease',
  'escrowWindowUntil',
  'escrowWindowClosed',
  'escrowHeldUnspecified',
  'escrowReleasedToSeller',
];

describe('resolveEscrowReleaseState answers from the read, not from the phone', () => {
  it('money the read states as released has nothing left to say', () => {
    expect(resolveEscrowReleaseState({ releasedAt: '2026-10-24T09:00:00.000Z' })).toBeNull();
    expect(resolveEscrowReleaseState({ escrowState: 'released', releasedAt: null })).toBeNull();
    expect(
      resolveEscrowReleaseState({
        escrowState: 'protection_window',
        releaseWindowClosed: false,
        releasedAt: '2026-10-24T09:00:00.000Z',
      }),
    ).toBeNull();
  });

  it('a stated closed window outranks a stated open one', () => {
    // The stronger claim is the one that names what happens next, and it comes
    // from the same predicate the release sweep is about to act on.
    expect(
      resolveEscrowReleaseState({ escrowState: 'protection_window', releaseWindowClosed: true }),
    ).toBe('window_closed');
    expect(resolveEscrowReleaseState({ releaseWindowClosed: true })).toBe('window_closed');
  });

  it('each stated rung maps to the claim it supports', () => {
    expect(
      resolveEscrowReleaseState({ escrowState: 'awaiting_delivery', releaseWindowClosed: false }),
    ).toBe('awaiting_delivery');
    expect(
      resolveEscrowReleaseState({ escrowState: 'protection_window', releaseWindowClosed: false }),
    ).toBe('protection_window');
    // Delivered with no schedule stated: buyer confirmation is the path that
    // releases the money, and no date may be promised for it.
    expect(
      resolveEscrowReleaseState({ escrowState: 'release_not_scheduled', releaseWindowClosed: false }),
    ).toBe('confirm_to_release');
  });

  it('absence and unrecognised values land on the generic line, never an invented cause', () => {
    expect(resolveEscrowReleaseState(undefined)).toBe('unspecified');
    expect(resolveEscrowReleaseState({})).toBe('unspecified');
    expect(resolveEscrowReleaseState({ escrowState: null, releaseWindowClosed: null })).toBe('unspecified');
    expect(resolveEscrowReleaseState({ escrowState: 'unknown' })).toBe('unspecified');
    expect(resolveEscrowReleaseState({ escrowState: 'delivery_exception' })).toBe('unspecified');
    expect(resolveEscrowReleaseState({ escrowState: 'paid_and_happy' })).toBe('unspecified');
    // An unstated hold is still a hold the buyer was told about: the flag being
    // false is not evidence the money is free.
    expect(resolveEscrowReleaseState({ releaseWindowClosed: false })).toBe('unspecified');
  });
});

describe('escrowProtectionWindowDate only names a date the read stated', () => {
  it('a protection window with a stated instant names that instant', () => {
    expect(
      escrowProtectionWindowDate('protection_window', '2026-10-27T18:30:00.000Z'),
    ).toBe('2026-10-27T18:30:00.000Z');
  });

  it('without a stated instant there is no deadline to promise', () => {
    expect(escrowProtectionWindowDate('protection_window', null)).toBeNull();
    expect(escrowProtectionWindowDate('protection_window', undefined)).toBeNull();
    expect(escrowProtectionWindowDate('protection_window', '   ')).toBeNull();
    expect(escrowProtectionWindowDate('protection_window', 'not-a-date')).toBeNull();
  });

  it('no other state may borrow a date', () => {
    for (const state of ['window_closed', 'confirm_to_release', 'awaiting_delivery', 'unspecified', null] as const) {
      expect(escrowProtectionWindowDate(state, '2026-10-27T18:30:00.000Z')).toBeNull();
    }
  });
});

describe('the escrow and inspection banners render from stated facts', () => {
  const surfaces = [
    ['EscrowBanner', readSource('components', 'orders', 'EscrowBanner.tsx')],
    ['InspectionBanner', readSource('components', 'orders', 'InspectionBanner.tsx')],
  ] as const;

  for (const [name, source] of surfaces) {
    it(`${name}: no wall clock decides a money state`, () => {
      expect(source).not.toMatch(/Date\.now\(\)/);
      expect(source).not.toMatch(/Math\.ceil\(/);
    });

    it(`${name}: renders through the shared resolver, not its own reading of the status`, () => {
      expect(source).toContain('resolveEscrowReleaseState');
      expect(source).toContain('resolveEscrowReleaseState(');
    });
  }

  it('the paid-order sentence no longer promises payment at dispatch', () => {
    const escrow = readSource('components', 'orders', 'EscrowBanner.tsx');
    expect(escrow).not.toContain("normalisedStatus === 'paid'");
    expect(escrow).not.toContain('until the seller dispatches');
    expect(escrow).not.toContain('Auto-releases to seller in');
  });

  it('the inspection banner no longer counts days against the device clock', () => {
    const inspection = readSource('components', 'orders', 'InspectionBanner.tsx');
    expect(inspection).not.toContain('daysLeft');
    expect(inspection).not.toContain("orderDetail.inspection.daysLeft");
    expect(inspection).not.toContain('orderDetail.inspection.oneDayLeft');
    expect(inspection).not.toContain('orderDetail.inspection.windowUnknown');
  });
});

describe('the escrow sentences exist in every catalogue the app renders', () => {
  beforeAll(async () => {
    await setI18nLocale('en');
  });

  it('all 13 catalogues carry the family, with no empty placeholder', () => {
    const english = readCatalogue('en');
    for (const locale of CATALOGUES) {
      const order = readCatalogue(locale);
      for (const key of ESCROW_KEYS) {
        const value = order[key];
        expect(value, `${locale}:order.${key} is missing`).toBeTypeOf('string');
        const trimmed = (value as string).trim();
        // This floor catches a placeholder — an empty value, the key echoed back,
        // or the English string shipped under another locale's name. It is not a
        // length expectation: 货款由平台托管 is a complete escrow title in seven
        // marks, and stretching a dense-script sentence to satisfy a length check
        // would be writing for the test instead of for the reader.
        expect(trimmed.length, `${locale}:order.${key} is empty`).toBeGreaterThanOrEqual(2);
        expect(trimmed, `${locale}:order.${key} echoes its own key`).not.toEqual(key);
        if (locale !== 'en') {
          expect(
            trimmed,
            `${locale}:order.${key} is the untranslated English sentence`,
          ).not.toEqual(english[key]);
        }
      }
    }
  });

  it('the window sentence uses the namespaced slot form in every catalogue', () => {
    for (const locale of CATALOGUES) {
      const value = readCatalogue(locale).escrowWindowUntil;
      expect(value).toContain('{{date}}');
      const withoutProperSlot = value.replace(/\{\{date\}\}/g, '');
      expect(withoutProperSlot).not.toContain('{date}');
      expect(withoutProperSlot).not.toContain('{{');
    }
  });

  it('the slot fills at runtime, in the languages whose scripts would expose a raw key', async () => {
    const denseScripts: SupportedLocale[] = ['ja', 'ko', 'zh', 'ar', 'hi', 'ru', 'de'];
    for (const locale of denseScripts) {
      try {
        await setI18nLocale(locale);
        const filled = namespaceT('commerce')('order.escrowWindowUntil', { date: '27 Oct 18:30' });
        expect(filled).toContain('27 Oct 18:30');
        expect(filled).not.toContain('{{');
        expect(filled).not.toContain('escrowWindowUntil');
      } finally {
        await setI18nLocale('en');
      }
    }
  });
});

describe('the seller fulfilment footnote answers the same window from the same facts', () => {
  beforeAll(async () => {
    await setI18nLocale('en');
  });

  const held = (over: Record<string, unknown> = {}) => ({
    estimatedReleaseAt: null,
    releasedAt: null,
    ...over,
  });

  it('a read that states nothing still tells the seller their money is held', () => {
    // The old view model returned null here: it needed a stated release instant,
    // and this route only has one after the parcel is delivered — which is never
    // one of the statuses this panel calls held. So the seller saw nothing.
    const footnote = buildEscrowFootnote('paid', orderStub({ status: 'paid', moneyProjection: null }));
    expect(footnote).toBe(namespaceT('commerce')('order.escrowHeldUnspecified'));
  });

  it('a shipped order states when the seller is paid, in the reader language', () => {
    const footnote = buildEscrowFootnote(
      'shipped',
      orderStub({
        status: 'shipped',
        moneyProjection: held({ escrowState: 'awaiting_delivery', releaseWindowClosed: false }),
      }),
    );
    expect(footnote).toBe(namespaceT('commerce')('order.escrowSellerHoldsUntilDelivery'));
    expect(footnote).not.toContain('{{');
  });

  it('money the read states as released ends the footnote', () => {
    expect(
      buildEscrowFootnote(
        'shipped',
        orderStub({
          status: 'shipped',
          moneyProjection: held({ releasedAt: '2026-10-24T09:00:00.000Z' }),
        }),
      ),
    ).toBeNull();
  });

  it('a stated closed window outranks a stated open one here too', () => {
    expect(
      buildEscrowFootnote(
        'paid',
        orderStub({
          status: 'paid',
          moneyProjection: held({ escrowState: 'protection_window', releaseWindowClosed: true }),
        }),
      ),
    ).toBe(namespaceT('commerce')('order.escrowWindowClosed'));
  });

  it('no variant of the line counts days at the reader', () => {
    for (const projection of [
      null,
      held(),
      held({ escrowState: 'awaiting_delivery', releaseWindowClosed: false }),
      held({ escrowState: 'unknown', releaseWindowClosed: null }),
      held({ escrowState: 'release_due', releaseWindowClosed: true }),
    ]) {
      const footnote = buildEscrowFootnote('paid', orderStub({ status: 'paid', moneyProjection: projection }));
      expect(footnote ?? '').not.toMatch(/\d+ days?/);
      expect(footnote ?? '').not.toContain('Auto-releases');
    }
  });

  it('terminal and unpaid statuses still get no escrow line', () => {
    for (const status of ['created', 'delivered', 'completed', 'cancelled', 'refunded', 'refunding', 'returned']) {
      expect(
        buildEscrowFootnote(
          status,
          orderStub({ status, moneyProjection: held({ escrowState: 'awaiting_delivery', releaseWindowClosed: false }) }),
        ),
      ).toBeNull();
    }
  });

  it('the view model no longer measures this window against the device clock', () => {
    const source = readSource('components', 'sellerfulfilment', 'fulfilmentViewModels.ts');
    const body = source.slice(source.indexOf('export function buildEscrowFootnote'));
    expect(body.length).toBeGreaterThan(200);
    expect(body).not.toMatch(/Date\.now\(\)/);
    expect(body).not.toMatch(/Math\.ceil\(/);
    expect(body).toContain('resolveEscrowReleaseState(');
  });
});

// ── Money movement: the order's posted ledger legs ───────────────────────────
//
// The order-detail "Money movement" section itemizes GET /orders/:id/ledger
// for the reader — their own legs, in the wallet ledger's grammar. The
// failure shapes these locks exist for: a tone picked from the sign instead
// of the state gate; a line type rendered as a raw enum or silently dropped;
// the platform's book shown to one party; a £0.00 total invented from an
// empty projection; a gated read rendered as "no movements" when the truth
// is "could not read".

const MONEY_MOVEMENT_VIEW_MODEL = readSource('components', 'orders', 'orderMoneyMovement.ts');
const MONEY_MOVEMENT_SECTION = readSource('components', 'orders', 'OrderMoneyMovementSection.tsx');
const ORDER_DETAIL_SCREEN = readSource('screens', 'OrderDetailScreen.tsx');
const COMMERCE_API = readSource('services', 'commerceApi.ts');
const ORDER_DETAIL_HOOK = readSource('hooks', 'useOrderDetail.ts');

// Every line type the backend can post for an order-keyed ledger leg:
// postOrderPaymentLedger (order_payment), the escrow release (order_delivery)
// and postCommerceOrderRefundLedgerReversal (refund) — backend index.ts.
const BACKEND_ORDER_LEDGER_LINE_TYPES = [
  'buyer_charge',
  'platform_commission_credit',
  'postage_fee_credit',
  'seller_payable_release',
  'buyer_refund',
  'platform_commission_reversal',
  'postage_fee_reversal',
  'seller_payable_recovery',
] as const;

const ledgerEntry = (over: Partial<OrderLedgerEntry> = {}): OrderLedgerEntry => ({
  id: 1,
  direction: 'debit',
  amountGbp: 25,
  sourceType: 'order_payment',
  lineType: 'buyer_charge',
  createdAt: '2026-08-12T10:00:00.000Z',
  account: { ownerType: 'user', ownerId: 'buyer-1', code: 'buyer_spend' },
  counterparty: { ownerType: 'platform', ownerId: 'platform', code: 'escrow_liability' },
  ...over,
});

describe('the money-movement section itemizes the reader\'s own ledger legs', () => {
  it('every line type the backend can post for an order has an explicit label', () => {
    for (const lineType of BACKEND_ORDER_LEDGER_LINE_TYPES) {
      expect(ORDER_LEDGER_LINE_LABELS[lineType], `${lineType} is missing from the label map`).toBeDefined();
      // An explicit label, not the humanized fallback dressed up as one —
      // the map is the completeness contract, the fallback is the safety net.
      expect(getOrderLedgerLineLabel(lineType)).not.toBe(humanizeOrderLedgerLineType(lineType));
    }
  });

  it('a line type this build has never seen renders humanized, never dropped or mislabeled', () => {
    expect(humanizeOrderLedgerLineType('interest_accrual_v2')).toBe('Interest accrual v2');
    expect(getOrderLedgerLineLabel('interest_accrual_v2')).toBe('Interest accrual v2');
    expect(getOrderLedgerLineLabel('').length).toBeGreaterThan(0);
  });

  it('the amount tone comes from the wallet ledger\'s one gate, never the sign alone', () => {
    // An order leg is posted when money actually moved, so there is no
    // unsettled state in this projection: the gate resolves its settled
    // default — a credit wears success, a debit primary (a purchase is not
    // a loss).
    expect(resolveOrderLedgerAmountTone('credit')).toBe(resolveLedgerAmountTone(null, 'successText'));
    expect(resolveOrderLedgerAmountTone('debit')).toBe(resolveLedgerAmountTone(null, 'textPrimary'));
    // A direction outside the closed set lands on the neutral default,
    // never an invented tone.
    expect(resolveOrderLedgerAmountTone('reversal' as OrderLedgerEntry['direction'])).toBe('textPrimary');
    // The view model reaches the gate through the wallet module — a second
    // tone table would let this section disagree with the wallet ledger
    // about the same money.
    expect(MONEY_MOVEMENT_VIEW_MODEL).toContain("from '../wallet/ledgerViewModels'");
    expect(MONEY_MOVEMENT_VIEW_MODEL).toContain('resolveLedgerAmountTone(');
    // The component takes its ink from the resolver, never a sign ternary.
    expect(MONEY_MOVEMENT_SECTION).toContain('resolveOrderLedgerAmountTone(entry.direction)');
    expect(MONEY_MOVEMENT_SECTION).not.toMatch(/entry\.direction === 'credit' \? colors\./);
  });

  it('only the reader\'s own legs are itemized — platform-side legs stay off the surface', () => {
    const buyerView = [
      ledgerEntry({ id: 1, lineType: 'buyer_charge', direction: 'debit', amountGbp: 25 }),
      // The escrow-side leg of the same movement — the platform's book.
      ledgerEntry({
        id: 2, lineType: 'buyer_charge', direction: 'credit',
        account: { ownerType: 'platform', ownerId: 'platform', code: 'escrow_liability' },
        counterparty: { ownerType: 'user', ownerId: 'buyer-1', code: 'buyer_spend' },
      }),
      // A fee credit — escrow to platform revenue, nobody's reader legs.
      ledgerEntry({
        id: 3, lineType: 'platform_commission_credit', direction: 'debit', amountGbp: 2.5,
        account: { ownerType: 'platform', ownerId: 'platform', code: 'escrow_liability' },
        counterparty: { ownerType: 'platform', ownerId: 'platform', code: 'platform_revenue' },
      }),
      // The refund — the leg "where is my refund" reads.
      ledgerEntry({ id: 4, lineType: 'buyer_refund', sourceType: 'refund', direction: 'credit', amountGbp: 25 }),
    ];
    expect(selectViewerLedgerEntries(buyerView, 'buyer-1').map((e) => e.id)).toEqual([1, 4]);
    // The seller sees the release — not the buyer's charge.
    const sellerView = [
      ledgerEntry({ id: 1, lineType: 'buyer_charge', direction: 'debit' }),
      ledgerEntry({
        id: 5, lineType: 'seller_payable_release', sourceType: 'order_delivery', direction: 'credit',
        account: { ownerType: 'user', ownerId: 'seller-1', code: 'seller_payable' },
        counterparty: { ownerType: 'platform', ownerId: 'platform', code: 'escrow_liability' },
      }),
    ];
    expect(selectViewerLedgerEntries(sellerView, 'seller-1').map((e) => e.id)).toEqual([5]);
    // No viewer, no projection — nothing selected, never everything.
    expect(selectViewerLedgerEntries(buyerView, null)).toEqual([]);
    expect(selectViewerLedgerEntries(null, 'buyer-1')).toEqual([]);
  });

  it('the section mounts only on a projection it can render honestly', () => {
    const mine = [ledgerEntry()];
    const theirs = [ledgerEntry({ id: 9, account: { ownerType: 'platform', ownerId: 'platform', code: 'escrow_liability' } })];
    // No readable projection (loading, gated 403/404, failed first read).
    expect(orderMoneyMovementVisible({ entries: null, viewerId: 'buyer-1', awaitingPayment: false })).toBe(false);
    // The reader's legs — rows, even while the order still awaits payment.
    expect(orderMoneyMovementVisible({ entries: mine, viewerId: 'buyer-1', awaitingPayment: false })).toBe(true);
    expect(orderMoneyMovementVisible({ entries: mine, viewerId: 'buyer-1', awaitingPayment: true })).toBe(true);
    // Nothing posted while the order awaits payment — the hold notice owns
    // that story; an empty projection here restates the obvious.
    expect(orderMoneyMovementVisible({ entries: [], viewerId: 'buyer-1', awaitingPayment: true })).toBe(false);
    // Nothing posted, order past creation — the honest empty line.
    expect(orderMoneyMovementVisible({ entries: [], viewerId: 'buyer-1', awaitingPayment: false })).toBe(true);
    // Legs exist but none of the reader's — absent, not "none recorded".
    expect(orderMoneyMovementVisible({ entries: theirs, viewerId: 'buyer-1', awaitingPayment: false })).toBe(false);
  });

  it('a gated read stays absent and a failed read never blanks or fabricates', () => {
    // The service resolves null for 403/404 — an absence verdict, the same
    // convention the verification record and sale receipt reads use.
    const serviceStart = COMMERCE_API.indexOf('export async function getOrderLedger');
    const serviceEnd = COMMERCE_API.indexOf('export async function', serviceStart + 1);
    const service = COMMERCE_API.slice(serviceStart, serviceEnd);
    expect(service.length).toBeGreaterThan(0);
    expect(service).toContain('parsed.status === 403 || parsed.status === 404');
    expect(service).toContain('return null');
    // The hook rides the order's refresh cycle and keeps the last readable
    // projection on a failed poll — it never writes a fabricated empty one.
    const hookStart = ORDER_DETAIL_HOOK.indexOf('const fetchOrderLedger');
    const hookEnd = ORDER_DETAIL_HOOK.indexOf('// --- Full refresh ---');
    const hook = ORDER_DETAIL_HOOK.slice(hookStart, hookEnd);
    expect(hook.length).toBeGreaterThan(0);
    expect(hook).toContain('getOrderLedger(orderId)');
    expect(hook).not.toContain('setOrderLedger([])');
    expect(hook).not.toContain('setOrderLedger(null)');
  });

  it('an empty projection says nothing is recorded — it never renders a zero total', () => {
    const en = JSON.parse(readSource('i18n', 'locales', 'en.json')) as {
      orders?: { detail?: Record<string, string> };
    };
    const detail = en.orders?.detail ?? {};
    expect(detail.moneyMovementTitle).toBe('Money movement');
    expect(detail.moneyMovementEmpty).toMatch(/no money movements/i);
    // No sum of legs is computed anywhere — a "net" or total over ledger
    // legs would be a figure the projection never stated.
    expect(MONEY_MOVEMENT_SECTION).not.toMatch(/\.reduce\(/);
    expect(MONEY_MOVEMENT_VIEW_MODEL).not.toMatch(/\.reduce\(/);
  });

  it('the order-detail screen mounts the section through the one visibility predicate', () => {
    expect(ORDER_DETAIL_SCREEN).toContain('<OrderMoneyMovementSection');
    expect(ORDER_DETAIL_SCREEN).toContain('orderMoneyMovementVisible({');
  });
});
