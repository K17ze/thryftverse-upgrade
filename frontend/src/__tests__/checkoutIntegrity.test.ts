import { beforeEach, describe, expect, it, vi } from 'vitest';

// ─────────────────────────────────────────────────────────────────────────────
// Checkout integrity — reservation expiry + totals honesty
//
// Pins the contract seams the payment flow depends on:
//  1. createOrder folds the POST /orders `checkout.expiresAt` reservation TTL
//     into the returned CommerceOrder (the API emits it only on the create
//     response — without the fold the checkout could never show the hold).
//  2. checkoutTotalsDiverge gates payment intents against a total the buyer
//     never saw (server repricing between display and order-lock).
//  3. getReservationNoticeState maps the deadline to held/lapsed/absent.
// ─────────────────────────────────────────────────────────────────────────────

const fetchJson = vi.fn();

vi.mock('../lib/apiClient', () => ({
  fetchJson: (...args: unknown[]) => fetchJson(...args),
  isRecord: (v: unknown) => typeof v === 'object' && v !== null && !Array.isArray(v),
}));

const { createOrder, getOrder, listUserOrders } = await import('../services/commerceApi');
const {
  checkoutTotalsDiverge,
  isCheckoutPricingValid,
  resolveCheckoutBundleLedger,
} = await import('../components/checkout/checkoutViewModels');
const { getReservationNoticeState } = await import('../utils/reservationNotice');

const BASE_ORDER = {
  id: 'ord_1',
  buyerId: 'u_buyer',
  sellerId: 'u_seller',
  listingId: 'lst_1',
  subtotalGbp: 50,
  platformChargeGbp: 4.2,
  postageFeeGbp: 3.49,
  totalGbp: 57.69,
  status: 'created',
  createdAt: '2026-10-14T10:00:00.000Z',
};

describe('createOrder — reservation expiry surfacing', () => {
  beforeEach(() => fetchJson.mockReset());

  it('folds checkout.expiresAt into the returned order', async () => {
    fetchJson.mockResolvedValue({
      ok: true,
      order: { ...BASE_ORDER },
      checkout: {
        reservationId: 'res_1',
        expiresAt: '2026-10-14T10:30:00.000Z',
        quoteVersion: 'v2',
        quoteHash: 'qh_1',
      },
    });

    const order = await createOrder({
      buyerId: 'u_buyer',
      listingId: 'lst_1',
      idempotencyKey: 'order-key-1',
      shippingQuoteId: 'q_1',
      postageFeeGbp: 3.49,
    });

    expect(order.checkoutExpiresAt).toBe('2026-10-14T10:30:00.000Z');
  });

  it('returns checkoutExpiresAt null when the response has no checkout block', async () => {
    fetchJson.mockResolvedValue({ ok: true, order: { ...BASE_ORDER } });
    const order = await createOrder({
      buyerId: 'u_buyer',
      listingId: 'lst_1',
      idempotencyKey: 'order-key-2',
      shippingQuoteId: 'q_1',
      postageFeeGbp: 3.49,
    });
    expect(order.checkoutExpiresAt).toBeNull();
  });

  it('folds the database’s own answer about the hold into the order', async () => {
    fetchJson.mockResolvedValue({
      ok: true,
      order: { ...BASE_ORDER },
      checkout: {
        reservationId: 'res_2',
        expiresAt: '2026-10-14T10:30:00.000Z',
        expired: false,
        quoteVersion: 'v2',
        quoteHash: 'qh_2',
      },
    });

    const order = await createOrder({
      buyerId: 'u_buyer',
      listingId: 'lst_1',
      idempotencyKey: 'order-key-3',
      shippingQuoteId: 'q_1',
      postageFeeGbp: 3.49,
    });

    expect(order.reservationExpired).toBe(false);
  });

  it('carries an expired answer through — the notice must not render it as held', async () => {
    fetchJson.mockResolvedValue({
      ok: true,
      order: { ...BASE_ORDER, reservationExpired: true },
    });

    const order = await createOrder({
      buyerId: 'u_buyer',
      listingId: 'lst_1',
      idempotencyKey: 'order-key-4',
      shippingQuoteId: 'q_1',
      postageFeeGbp: 3.49,
    });

    expect(order.reservationExpired).toBe(true);
  });
});

// ── Return-policy pass-through ──────────────────────────────────────────────
// orders.d.ts declares `returnPolicy` (the listing's resolved policy frozen
// into quote_snapshot at checkout) on the checkout, detail and list
// projections. The checkout trust row and cost-breakdown disclosure resolve
// from `boundOrder.returnPolicy` — if the service boundary dropped the field
// the buyer would see "no policy" on an order that carries one. These pin
// the seam: the frozen snapshot must survive createOrder / getOrder /
// listUserOrders verbatim, and a pre-snapshot order must stay honestly absent.
describe('order returnPolicy pass-through', () => {
  const RETURN_POLICY = {
    accepted: false,
    windowDays: null,
    refundType: null,
    returnShippingPayer: null,
    conditions: null,
    source: 'seller' as const,
    summary: 'This seller does not accept returns.',
  };

  beforeEach(() => fetchJson.mockReset());

  it('createOrder carries the frozen returnPolicy and bundle set into CommerceOrder', async () => {
    fetchJson.mockResolvedValue({
      ok: true,
      order: {
        ...BASE_ORDER,
        returnPolicy: RETURN_POLICY,
        bundleListingIds: ['lst_1', 'lst_2'],
      },
    });

    const order = await createOrder({
      buyerId: 'u_buyer',
      listingId: 'lst_1',
      idempotencyKey: 'order-key-rp-1',
      shippingQuoteId: 'q_1',
      postageFeeGbp: 3.49,
    });

    expect(order.returnPolicy).toEqual(RETURN_POLICY);
    expect(order.bundleListingIds).toEqual(['lst_1', 'lst_2']);
  });

  it('getOrder carries the detail projection returnPolicy verbatim', async () => {
    fetchJson.mockResolvedValue({
      ok: true,
      order: {
        ...BASE_ORDER,
        paidAt: '2026-10-14T10:05:00.000Z',
        returnPolicy: { ...RETURN_POLICY, accepted: true, windowDays: 30, summary: 'Seller accepts returns within 30 days of delivery.' },
      },
    });

    const order = await getOrder('ord_1');

    expect(order.returnPolicy?.accepted).toBe(true);
    expect(order.returnPolicy?.windowDays).toBe(30);
    expect(order.returnPolicy?.source).toBe('seller');
  });

  it('listUserOrders keeps returnPolicy on each list row', async () => {
    fetchJson.mockResolvedValue({
      ok: true,
      needsActionCount: 0,
      items: [
        { ...BASE_ORDER, listingTitle: 'Coat', returnPolicy: RETURN_POLICY, bundleListingIds: null },
        { ...BASE_ORDER, id: 'ord_2', listingTitle: 'Old order', returnPolicy: null, bundleListingIds: null },
      ],
      nextCursor: null,
    });

    const result = await listUserOrders('u_buyer');

    expect(result.items).toHaveLength(2);
    expect(result.items[0].returnPolicy).toEqual(RETURN_POLICY);
    expect(result.items[0].bundleListingIds).toBeNull();
    // A pre-snapshot row projects an explicit null — the service must not
    // fabricate a window the order never froze.
    expect(result.items[1].returnPolicy).toBeNull();
  });
});

describe('checkoutTotalsDiverge', () => {
  it('shows bundle savings only from reconciled server gross and net subtotals', () => {
    expect(resolveCheckoutBundleLedger({
      subtotalGbp: 90,
      listSubtotalGbp: 100,
      bundleDiscountGbp: 10,
      bundleDiscountPct: 10,
    })).toEqual({ itemSubtotalGbp: 100, bundleSavingGbp: 10, bundleSavingPct: 10 });

    for (const invalid of [
      { subtotalGbp: 90, listSubtotalGbp: 100, bundleDiscountGbp: 0, bundleDiscountPct: 10 },
      { subtotalGbp: 90, listSubtotalGbp: 100, bundleDiscountGbp: 9, bundleDiscountPct: 10 },
      { subtotalGbp: 90, listSubtotalGbp: 100, bundleDiscountGbp: 10, bundleDiscountPct: 0 },
      { subtotalGbp: 90, listSubtotalGbp: Number.NaN, bundleDiscountGbp: 10, bundleDiscountPct: 10 },
    ]) {
      expect(resolveCheckoutBundleLedger(invalid)).toEqual({
        itemSubtotalGbp: 90,
        bundleSavingGbp: 0,
        bundleSavingPct: null,
      });
    }
  });

  it('accepts an exact match and sub-penny float noise', () => {
    expect(checkoutTotalsDiverge(57.69, 57.69)).toBe(false);
    expect(checkoutTotalsDiverge(57.69, 57.69 + 0.004)).toBe(false);
  });

  it('flags any real repricing — a penny up or down must halt payment', () => {
    expect(checkoutTotalsDiverge(57.69, 57.70)).toBe(true);
    expect(checkoutTotalsDiverge(57.69, 57.68)).toBe(true);
    expect(checkoutTotalsDiverge(57.69, 60)).toBe(true);
  });

  it('fails closed for non-finite and negative totals', () => {
    for (const invalid of [NaN, Infinity, -Infinity, -0.01]) {
      expect(checkoutTotalsDiverge(invalid, 57.69)).toBe(true);
      expect(checkoutTotalsDiverge(57.69, invalid)).toBe(true);
    }
  });

  it('accepts only finite, non-negative components whose sum matches the total', () => {
    expect(isCheckoutPricingValid({ subtotalGbp: 50, platformChargeGbp: 4.2, postageFeeGbp: 3.49, totalGbp: 57.69 })).toBe(true);
    for (const invalid of [NaN, Infinity, -Infinity, -0.01]) {
      expect(isCheckoutPricingValid({ subtotalGbp: invalid, platformChargeGbp: 4.2, postageFeeGbp: 3.49, totalGbp: 57.69 })).toBe(false);
      expect(isCheckoutPricingValid({ subtotalGbp: 50, platformChargeGbp: 4.2, postageFeeGbp: 3.49, totalGbp: invalid })).toBe(false);
    }
    expect(isCheckoutPricingValid({ subtotalGbp: 50, platformChargeGbp: 4.2, postageFeeGbp: 3.49, totalGbp: 58 })).toBe(false);
    expect(isCheckoutPricingValid({
      subtotalGbp: 48, platformChargeGbp: 4.2, postageFeeGbp: 3.49, totalGbp: 55.69,
      listSubtotalGbp: 50, bundleDiscountGbp: 1,
    })).toBe(false);
    expect(isCheckoutPricingValid({
      subtotalGbp: 50, platformChargeGbp: 4.2, postageFeeGbp: 3.49, totalGbp: 57.69,
      buyerProtectionFeeGbp: 5.2,
    })).toBe(false);
  });
});

describe('getReservationNoticeState', () => {
  const now = Date.parse('2026-10-14T10:00:00.000Z');

  it('is held before the deadline', () => {
    expect(getReservationNoticeState('2026-10-14T10:30:00.000Z', now)).toBe('held');
  });

  it('parses Postgres ::text timestamps the backend also emits', () => {
    expect(getReservationNoticeState('2026-10-14 10:30:00+00', now)).toBe('held');
  });

  it('is lapsed once the deadline has passed', () => {
    expect(getReservationNoticeState('2026-10-14T09:59:59.000Z', now)).toBe('lapsed');
  });

  it('renders nothing for absent or unparseable deadlines — never a guess', () => {
    expect(getReservationNoticeState(null, now)).toBeNull();
    expect(getReservationNoticeState(undefined, now)).toBeNull();
    expect(getReservationNoticeState('not-a-date', now)).toBeNull();
  });
});
