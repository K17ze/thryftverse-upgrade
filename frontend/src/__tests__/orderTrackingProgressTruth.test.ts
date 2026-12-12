/**
 * Order-tracking truth — what the order surface is allowed to say about a parcel.
 *
 * The order row holds 'shipped' for the whole journey, so it cannot answer where
 * the parcel is. Only the carrier's rows can. Until this pass the tracking hook
 * derived "tracking may be delayed" from the newest row of any kind while the
 * order status was one of the transit spellings, which produced two statements
 * nobody would ship:
 *
 *  1. A parcel the carrier had already delivered, lost or returned was still
 *     described as delayed, and still printed its delivery promise.
 *  2. A seller's `handoff_asserted` row — the app's own contract calls it
 *     "NOT carrier evidence" (packages/contracts/orders.d.ts:417) — counted as
 *     the carrier having the parcel, so a box nobody has scanned was reported as
 *     moving, and the one category written for exactly that case
 *     ("the seller says it was dropped off, the carrier hasn't scanned it")
 *     never appeared.
 *
 * Both now come from `resolveShipmentProgress` in the shared vocabulary, and the
 * delivery promise is gated on `shipmentLive` rather than on a status spelling.
 */

import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { appTranslationWithEnglish } from './helpers/englishCopy';
import { useOrderDetailTracking } from '../hooks/orderdetail/useOrderDetailTracking';
import type { CommerceOrder, OrderParcelEvent } from '../services/commerceApi';

vi.mock('../i18n/useAppTranslation', () => appTranslationWithEnglish());

// ── House renderHook (mirrors hooks/useInboxData.test.ts) ──
function renderTracking(params: Parameters<typeof useOrderDetailTracking>[0]) {
  const result = { current: undefined as unknown as ReturnType<typeof useOrderDetailTracking> };

  function TestComponent() {
    result.current = useOrderDetailTracking(params);
    return null;
  }

  let testRenderer: TestRenderer.ReactTestRenderer;
  act(() => {
    testRenderer = TestRenderer.create(React.createElement(TestComponent));
  });

  return { result, unmount: () => act(() => testRenderer.unmount()) };
}

// ── Fixtures ─────────────────────────────────────────────────────────────────
// Relative to now, because staleness is an elapsed-time rule: a fixed date would
// make the test pass or fail depending on when it ran.
const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();

const orderStub = (over: Partial<CommerceOrder>): CommerceOrder =>
  ({
    id: 'ord_1',
    status: 'shipped',
    createdAt: hoursAgo(24 * 12),
    paidAt: hoursAgo(24 * 12),
    shippingProvider: 'Royal Mail',
    trackingNumber: 'RM123456789GB',
    ...over,
  } as CommerceOrder);

const eventStub = (over: Partial<OrderParcelEvent>): OrderParcelEvent =>
  ({
    id: 1,
    provider: 'Royal Mail',
    eventType: 'in_transit',
    providerEventId: null,
    trackingId: 'RM123456789GB',
    occurredAt: hoursAgo(6),
    receivedAt: hoursAgo(6),
    payload: {},
    ...over,
  } as OrderParcelEvent);

const snapshotStub = (): NonNullable<CommerceOrder['fulfilmentSnapshot']> =>
  ({
    quoteId: 'q1',
    quoteHash: null,
    carrierId: 'royal-mail',
    serviceCode: 'standard',
    serviceName: 'Standard tracked',
    deliveryMode: 'integrated',
    etaMinDays: 2,
    etaMaxDays: 4,
    trackingIncluded: true,
    shipByDate: null,
    destinationSummary: null,
    parcelProfile: null,
  }) as NonNullable<CommerceOrder['fulfilmentSnapshot']>;

const read = (status: string, parcelEvents: OrderParcelEvent[], orderOver: Partial<CommerceOrder> = {}) => {
  const normalised = status.replace(/_/g, ' ').toLowerCase();
  const { result, unmount } = renderTracking({
    backendOrder: orderStub({ status, ...orderOver }),
    parcelEvents,
    hasReview: false,
    orderReview: null,
    normalisedStatus: normalised,
    isBuyer: true,
    openTicket: undefined,
  });
  const value = result.current;
  unmount();
  return value;
};

const issueIds = (value: ReturnType<typeof useOrderDetailTracking>) =>
  value.contextualIssues.map((issue) => issue.id);

// ── An outcome is not a delay ────────────────────────────────────────────────

describe('a parcel with an outcome is not described as delayed', () => {
  it('a delivered parcel is not "tracking may be delayed"', () => {
    // The old rule read the newest row of any kind, so the carrier's own
    // delivery scan — ten days old — was the evidence for a delay.
    const value = read('shipped', [
      eventStub({ eventType: 'picked_up', occurredAt: hoursAgo(24 * 10), receivedAt: hoursAgo(24 * 10) }),
      eventStub({ eventType: 'delivered', occurredAt: hoursAgo(24 * 9), receivedAt: hoursAgo(24 * 9), id: 2 }),
    ]);
    expect(value.isStaleTracking).toBe(false);
    expect(value.shipmentLive).toBe(false);
    expect(issueIds(value)).toEqual([]);
  });

  it('a lost parcel is an outcome, and the buyer is offered the return path', () => {
    const value = read('delivery_failed', [
      eventStub({
        eventType: 'delivery_failed',
        occurredAt: hoursAgo(24 * 6),
        receivedAt: hoursAgo(24 * 6),
        payload: { carrierEventType: 'lost' },
      }),
    ]);
    expect(value.isStaleTracking).toBe(false);
    expect(value.shipmentLive).toBe(false);
    expect(issueIds(value)).toEqual(['track_return']);
  });

  it('a delivery promise is not printed after the carrier answered', () => {
    // The delivery window is on the order's immutable fulfilment snapshot and
    // outlives the shipment; `shipmentLive` is the gate the section reads.
    const value = read('shipped', [
      eventStub({ eventType: 'delivered', occurredAt: hoursAgo(3), receivedAt: hoursAgo(3) }),
    ], {
      fulfilmentSnapshot: snapshotStub(),
    });
    expect(value.etaWindow).not.toBeNull();
    expect(value.shipmentLive).toBe(false);
  });
});

// ── A parcel still moving can go quiet ───────────────────────────────────────

describe('only a parcel still moving can be late', () => {
  it('a carrier scan four days old is the delayed case', () => {
    const value = read('shipped', [
      eventStub({ eventType: 'in_transit', occurredAt: hoursAgo(96), receivedAt: hoursAgo(96) }),
    ]);
    expect(value.isStaleTracking).toBe(true);
    expect(value.shipmentLive).toBe(true);
    expect(issueIds(value)).toEqual(['delivery_delayed']);
  });

  it('a recent scan is not a problem, and nothing is invented as one', () => {
    const value = read('shipped', [
      eventStub({ eventType: 'in_transit', occurredAt: hoursAgo(2), receivedAt: hoursAgo(2) }),
    ]);
    expect(value.isStaleTracking).toBe(false);
    expect(value.shipmentLive).toBe(true);
    expect(issueIds(value)).toEqual([]);
  });

  it('a seller-asserted handoff is not a carrier scan', () => {
    // The contract calls this row "NOT carrier evidence". The order says the box
    // was sent; the carrier has said nothing. That is the case the
    // carrier_not_scanned category exists for, and the age of the seller's claim
    // is not evidence that the carrier is late.
    const value = read('shipped', [
      eventStub({ eventType: 'handoff_asserted', occurredAt: hoursAgo(96), receivedAt: hoursAgo(96) }),
    ]);
    expect(value.isStaleTracking).toBe(false);
    expect(value.shipmentLive).toBe(true);
    expect(issueIds(value)).toEqual(['carrier_not_scanned']);
  });

  it('no rows at all after dispatch is the same case', () => {
    const value = read('shipped', []);
    expect(value.isStaleTracking).toBe(false);
    expect(value.shipmentLive).toBe(true);
    expect(issueIds(value)).toEqual(['carrier_not_scanned']);
  });
});

// ── No shipment, no claims ───────────────────────────────────────────────────

describe('a trade with no shipment in flight makes no shipment claims', () => {
  it('paid: no tracking claim, no issue category', () => {
    const value = read('paid', []);
    expect(value.shipmentLive).toBe(false);
    expect(value.isStaleTracking).toBe(false);
    expect(issueIds(value)).toEqual([]);
  });

  it('a carrier row that arrived on an order that never shipped is not progress', () => {
    const value = read('paid', [
      eventStub({ eventType: 'in_transit', occurredAt: hoursAgo(96), receivedAt: hoursAgo(96) }),
    ]);
    expect(value.shipmentLive).toBe(false);
    expect(value.isStaleTracking).toBe(false);
    expect(issueIds(value)).toEqual([]);
  });

  it('a seller viewing their own order is not offered the buyer’s problem categories', () => {
    const { result, unmount } = renderTracking({
      backendOrder: orderStub({ status: 'shipped' }),
      parcelEvents: [eventStub({ eventType: 'in_transit', occurredAt: hoursAgo(96), receivedAt: hoursAgo(96) })],
      hasReview: false,
      orderReview: null,
      normalisedStatus: 'shipped',
      isBuyer: false,
      openTicket: undefined,
    });
    expect(issueIds(result.current)).toEqual([]);
    unmount();
  });
});
