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

const { createOrder } = await import('../services/commerceApi');
const {
  checkoutTotalsDiverge,
  getReservationNoticeState,
} = await import('../components/checkout/checkoutViewModels');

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

describe('checkoutTotalsDiverge', () => {
  it('accepts an exact match and sub-penny float noise', () => {
    expect(checkoutTotalsDiverge(57.69, 57.69)).toBe(false);
    expect(checkoutTotalsDiverge(57.69, 57.69 + 0.004)).toBe(false);
  });

  it('flags any real repricing — a penny up or down must halt payment', () => {
    expect(checkoutTotalsDiverge(57.69, 57.70)).toBe(true);
    expect(checkoutTotalsDiverge(57.69, 57.68)).toBe(true);
    expect(checkoutTotalsDiverge(57.69, 60)).toBe(true);
  });

  it('never blocks on a non-finite figure — the server error path owns those', () => {
    expect(checkoutTotalsDiverge(NaN, 57.69)).toBe(false);
    expect(checkoutTotalsDiverge(57.69, NaN)).toBe(false);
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
