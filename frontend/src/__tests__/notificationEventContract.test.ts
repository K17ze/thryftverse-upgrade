import { describe, it, expect } from 'vitest';
import {
  upgradeToV2,
  NotificationEventRegistry,
  type NotificationEvent,
  type NotificationEventType,
} from '../services/notificationsApi';
import {
  mapEventToCard,
  FILTER_EVENT_TYPES,
  resolveCardActionLabel,
} from '../components/notifications/notificationViewModels';

/**
 * Notification contract parity (review P1-3): the backend registers and
 * emits five event types that were absent from the frontend union, card
 * map and filter buckets — they degraded to 'generic' and could not be
 * filtered. These tests pin each type's semantic role, card grouping and
 * filter coverage. On the old contract every assertion here fails.
 */

const NEW_EVENT_TYPES = [
  'order_delivery_failed',
  'order_parcel_lost',
  'order_parcel_damaged',
  'coown_price_alert_triggered',
  'coown_drip_receipt',
] as const satisfies readonly NotificationEventType[];

// Second-wave contract drift: event types the backend declared and emitted
// (verification-record lifecycle, live outbid, auction bid ledger, co-own
// demands) that were absent from the frontend union — they rendered as
// generic system rows and had no filter bucket.
const SECOND_WAVE_EVENT_TYPES = [
  'order_verification_verdict',
  'order_verification_decision_required',
  'order_verification_sla_breached',
  'order_verification_refund_initiated',
  'auction_prebid',
  'auction_bid_retracted',
  'live_outbid',
  'coown_verification_demanded',
] as const satisfies readonly NotificationEventType[];

function makeEvent(eventType: string, payload: Record<string, unknown> = {}): NotificationEvent {
  return {
    id: `evt_${eventType}`,
    userId: 'usr_1',
    channel: 'in_app',
    title: 't',
    body: 'b',
    payload,
    status: 'sent',
    providerMessageId: null,
    providerError: null,
    createdAt: new Date().toISOString(),
    sentAt: null,
    eventType: eventType as NotificationEvent['eventType'],
    actorUserId: null,
    actorUsername: null,
    actorDisplayName: null,
    actorAvatar: null,
    readAt: null,
    imageUrl: null,
    route: null,
  };
}

describe('new backend event types are first-class registry entries', () => {
  it.each(NEW_EVENT_TYPES)('%s resolves to a registry entry, not generic', (eventType) => {
    expect(eventType in NotificationEventRegistry).toBe(true);
    const v2 = upgradeToV2(makeEvent(eventType, { orderId: 'ord_1', assetId: 'ast_1' }));
    expect(v2.eventType).toBe(eventType);
    expect(v2.semanticRole).not.toBe('system');
  });

  it.each([
    'order_delivery_failed',
    'order_parcel_lost',
    'order_parcel_damaged',
  ] as const)('%s is a commerce event that aggregates per order', (eventType) => {
    const v2 = upgradeToV2(makeEvent(eventType, { orderId: 'ord_9' }));
    expect(v2.semanticRole).toBe('commerce');
    expect(v2.attention).toBe('important');
    expect(v2.requiresAction).toBe(false);
    expect(v2.aggregationKey).toBe(`${eventType}:ord_9`);
    expect(v2.objectRef).toEqual({ type: 'order', id: 'ord_9', label: undefined, imageUrl: undefined });
  });

  it.each([
    'coown_price_alert_triggered',
    'coown_drip_receipt',
  ] as const)('%s is a financial event that aggregates per asset', (eventType) => {
    const v2 = upgradeToV2(makeEvent(eventType, { assetId: 'ast_7' }));
    expect(v2.semanticRole).toBe('financial');
    expect(v2.attention).toBe('important');
    expect(v2.requiresAction).toBe(false);
    expect(v2.aggregationKey).toMatch(new RegExp(`^${eventType}:coown_`));
    expect(v2.aggregationKey).toContain('ast_7');
  });
});

describe('card presentation and filtering', () => {
  it.each(NEW_EVENT_TYPES)('%s renders a typed card, not generic', (eventType) => {
    const card = mapEventToCard(makeEvent(eventType));
    expect(card.type).toBe('order');
    expect(card.eventType).toBe(eventType);
  });

  it.each(NEW_EVENT_TYPES)('%s is reachable from the order filter bucket', (eventType) => {
    expect(FILTER_EVENT_TYPES.order).toContain(eventType);
  });

  it('parcel failures sit in the order bucket alongside delivery events', () => {
    const order = FILTER_EVENT_TYPES.order;
    for (const t of ['order_delivered', 'order_delivery_failed', 'order_parcel_lost', 'order_parcel_damaged']) {
      expect(order).toContain(t);
    }
  });
});

describe('second-wave emitted types are first-class registry entries', () => {
  it.each(SECOND_WAVE_EVENT_TYPES)('%s resolves to a registry entry, not generic', (eventType) => {
    expect(eventType in NotificationEventRegistry).toBe(true);
    const v2 = upgradeToV2(makeEvent(eventType, { orderId: 'ord_1', assetId: 'ast_1', sessionId: 'ses_1', auctionId: 'auc_1' }));
    expect(v2.semanticRole).not.toBe('system');
  });

  it.each([
    ['order_verification_verdict', 'commerce', 'important', false],
    ['order_verification_decision_required', 'commerce', 'action', true],
    ['order_verification_sla_breached', 'commerce', 'important', false],
    ['order_verification_refund_initiated', 'financial', 'important', false],
  ] as const)('%s mirrors the backend semantic role', (eventType, role, attention, requiresAction) => {
    const v2 = upgradeToV2(makeEvent(eventType, { orderId: 'ord_9' }));
    expect(v2.semanticRole).toBe(role);
    expect(v2.attention).toBe(attention);
    expect(v2.requiresAction).toBe(requiresAction);
    expect(v2.aggregationKey).toBe(`${eventType}:ord_9`);
  });

  it.each([
    ['auction_prebid', 'info'],
    ['auction_bid_retracted', 'important'],
  ] as const)('%s is an auction event with backend-mirrored attention', (eventType, attention) => {
    const v2 = upgradeToV2(makeEvent(eventType, { auctionId: 'auc_3' }));
    expect(v2.semanticRole).toBe('auction');
    expect(v2.attention).toBe(attention);
    expect(v2.requiresAction).toBe(false);
  });

  it('live_outbid is action-gated and aggregates per session', () => {
    const v2 = upgradeToV2(makeEvent('live_outbid', { sessionId: 'ses_4' }));
    expect(v2.semanticRole).toBe('auction');
    expect(v2.attention).toBe('action');
    expect(v2.requiresAction).toBe(true);
    expect(v2.aggregationKey).toBe('live_outbid:ses_4');
  });

  it('coown_verification_demanded is the action-gated co-own event', () => {
    // demandId arrives as a string on the wire (BIGSERIAL via node-pg).
    const v2 = upgradeToV2(makeEvent('coown_verification_demanded', { assetId: 'ast_2', demandId: '7' }));
    expect(v2.semanticRole).toBe('financial');
    expect(v2.attention).toBe('action');
    expect(v2.requiresAction).toBe(true);
    expect(v2.aggregationKey).toBe('coown_verification_demanded:coown_demand:7');
  });

  it.each([
    ['order_verification_verdict', 'order'],
    ['order_verification_decision_required', 'order'],
    ['order_verification_sla_breached', 'order'],
    ['order_verification_refund_initiated', 'order'],
    ['auction_prebid', 'auction'],
    ['auction_bid_retracted', 'auction'],
    ['live_outbid', 'auction'],
    ['coown_verification_demanded', 'order'],
  ] as const)('%s is reachable from the %s filter bucket', (eventType, bucket) => {
    expect(FILTER_EVENT_TYPES[bucket]).toContain(eventType);
  });
});

describe('fail-closed unknown event types', () => {
  it('an unregistered event type upgrades to system/generic semantics', () => {
    const v2 = upgradeToV2(makeEvent('brand_new_backend_type', { orderId: 'ord_1' }));
    expect(v2.semanticRole).toBe('system');
    expect(v2.requiresAction).toBe(false);
  });

  it('an unknown event type still produces a renderable card', () => {
    // Fail closed, never silently dropped: the row must surface under the
    // 'all' feed as an honest generic card.
    const card = mapEventToCard(makeEvent('brand_new_backend_type'));
    expect(card.type).toBe('generic');
    expect(card.title).toBe('t');
    expect(card.body).toBe('b');
  });
});

describe('filter ↔ card coherence', () => {
  it('every bucketed event type maps to a non-generic card type', () => {
    const cardTypeFor = { order: 'order', new_item: 'new_item', review: 'review', price: 'price', auction: 'auction' } as const;
    for (const [bucket, types] of Object.entries(FILTER_EVENT_TYPES)) {
      for (const type of types) {
        const card = mapEventToCard(makeEvent(type));
        expect(card.type, `${type} in bucket '${bucket}' mapped to '${card.type}'`).toBe(cardTypeFor[bucket as keyof typeof cardTypeFor]);
      }
    }
  });

  it('no event type sits in two buckets (badge double-count)', () => {
    const seen = new Map<string, string>();
    for (const [bucket, types] of Object.entries(FILTER_EVENT_TYPES)) {
      for (const type of types) {
        expect(seen.has(type), `${type} is in both '${seen.get(type)}' and '${bucket}'`).toBe(false);
        seen.set(type, bucket);
      }
    }
  });
});

describe('action labels for action-gated cards', () => {
  const actionCard = (eventType: string, screen: string) => ({
    ...mapEventToCard(makeEvent(eventType)),
    requiresAction: true,
    route: { screen },
  });

  it.each([
    ['order_verification_decision_required', 'OrderDetail', 'Review report'],
    ['coown_verification_demanded', 'VerificationResponse', 'Respond'],
    ['live_outbid', 'LiveStreamViewer', 'Bid again'],
    ['support_case_opened', 'OrderDetail', 'Respond'],
  ] as const)('%s → %s reads "%s"', (eventType, screen, label) => {
    expect(resolveCardActionLabel(actionCard(eventType, screen) as Parameters<typeof resolveCardActionLabel>[0])).toBe(label);
  });

  it('no action label without a resolved route', () => {
    const card = { ...mapEventToCard(makeEvent('live_outbid')), requiresAction: true, route: null };
    expect(resolveCardActionLabel(card as Parameters<typeof resolveCardActionLabel>[0])).toBeUndefined();
  });
});

describe('a case opened against an order reaches the seller as an order action', () => {
  /**
   * Third wave of the same drift. The backend declares `support_case_opened`
   * in its registry and emits it to the seller when a buyer reports an item as
   * not received (routes/support.ts), routing it to OrderDetail because no
   * seller case inbox exists. The frontend mirror did not know the type at all,
   * so it resolved through 'generic': system role, informational, no action
   * owed, no Orders-filter entry — the response the notification exists to
   * cause was invisible in the app.
   */
  const CASE_PAYLOAD = {
    event: 'item_not_received_opened',
    caseId: 'case_1',
    orderId: 'ord_1',
  };

  it('carries the registry semantics the backend declared', () => {
    const entry = NotificationEventRegistry.support_case_opened;
    expect(entry.semanticRole).toBe('commerce');
    expect(entry.attention).toBe('action');
    expect(entry.requiresAction).toBe(true);
  });

  it('names the order the seller acts on, not the case', () => {
    const v2 = upgradeToV2(makeEvent('support_case_opened', CASE_PAYLOAD));
    expect(v2.objectRef?.type).toBe('order');
    expect(v2.objectRef?.id).toBe('ord_1');
  });

  it('renders as an order card and is reachable from the orders filter', () => {
    const card = mapEventToCard(makeEvent('support_case_opened', CASE_PAYLOAD));
    expect(card.type).toBe('order');
    expect(FILTER_EVENT_TYPES.order).toContain('support_case_opened');
  });

  it('aggregates repeated events about the same order into one row', () => {
    const first = upgradeToV2(makeEvent('support_case_opened', CASE_PAYLOAD));
    const second = upgradeToV2(
      makeEvent('support_case_opened', { ...CASE_PAYLOAD, caseId: 'case_2' }),
    );
    const otherOrder = upgradeToV2(
      makeEvent('support_case_opened', { ...CASE_PAYLOAD, orderId: 'ord_2' }),
    );
    expect(first.aggregationKey).toEqual(expect.any(String));
    expect(second.aggregationKey).toBe(first.aggregationKey);
    expect(otherOrder.aggregationKey).not.toBe(first.aggregationKey);
  });
});
