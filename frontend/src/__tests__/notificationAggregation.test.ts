import { describe, it, expect } from 'vitest';
import type { NotificationEvent, NotificationEventType } from '../services/notificationsApi';
import {
  aggregateNotifications,
  mapEventToCard,
} from '../components/notifications/notificationViewModels';

/**
 * Aggregation contract: events sharing a structured aggregation key merge
 * into one card; events without any key must NEVER merge — two unrelated
 * price drops collapsing into "X and 1 other" is a fabricated grouping.
 */

function makeEvent(
  eventType: NotificationEventType,
  payload: Record<string, unknown> = {},
  overrides: Partial<NotificationEvent> = {},
): NotificationEvent {
  return {
    id: `evt_${Math.random().toString(36).slice(2, 10)}`,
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
    eventType,
    actorUserId: null,
    actorUsername: null,
    actorDisplayName: null,
    actorAvatar: null,
    readAt: null,
    imageUrl: null,
    route: null,
    ...overrides,
  };
}

describe('aggregateNotifications', () => {
  it('merges events that share a structured aggregation key', () => {
    const cards = [
      mapEventToCard(makeEvent('price_drop', { listingId: 'lst_1' })),
      mapEventToCard(makeEvent('price_drop', { listingId: 'lst_1' })),
      mapEventToCard(makeEvent('price_drop', { listingId: 'lst_1' })),
    ];
    const result = aggregateNotifications(cards);
    expect(result).toHaveLength(1);
    expect(result[0].aggregatedCount).toBe(3);
    expect(result[0].aggregatedIds).toHaveLength(3);
  });

  it('never merges unkeyed events — distinct payloads stay distinct rows', () => {
    // Neither event carries a listingId, so the registry produces no
    // aggregation key. The old fallback (`type:`) grouped every unkeyed
    // event of the same type into one card — a fabricated merge.
    const cards = [
      mapEventToCard(makeEvent('price_drop', {})),
      mapEventToCard(makeEvent('price_drop', {})),
    ];
    const result = aggregateNotifications(cards);
    expect(result).toHaveLength(2);
    expect(result.every((c) => c.aggregatedCount === undefined)).toBe(true);
  });

  it('still falls back to listingId for legacy events without a registry key', () => {
    // Force aggregationKey to null while keeping a listingId — the legacy
    // fallback groups on the listing, so same-listing events still merge.
    const a = mapEventToCard(makeEvent('price_drop', { listingId: 'lst_9' }));
    const b = mapEventToCard(makeEvent('price_drop', { listingId: 'lst_9' }));
    const cards = [
      { ...a, aggregationKey: null },
      { ...b, aggregationKey: null },
    ];
    const result = aggregateNotifications(cards);
    expect(result).toHaveLength(1);
    expect(result[0].aggregatedCount).toBe(2);
  });

  it('does not aggregate non-aggregatable card types', () => {
    const cards = [
      mapEventToCard(makeEvent('order_created', { orderId: 'ord_1' })),
      mapEventToCard(makeEvent('order_created', { orderId: 'ord_1' })),
    ];
    const result = aggregateNotifications(cards);
    expect(result).toHaveLength(2);
  });

  it('aggregated card is read only when every member is read', () => {
    const read = mapEventToCard(
      makeEvent('price_drop', { listingId: 'lst_2' }, { readAt: new Date().toISOString() }),
    );
    const unread = mapEventToCard(makeEvent('price_drop', { listingId: 'lst_2' }));
    const result = aggregateNotifications([read, unread]);
    expect(result).toHaveLength(1);
    expect(result[0].read).toBe(false);
    expect(result[0].aggregatedUnreadIds).toHaveLength(1);
    expect(result[0].aggregatedUnreadCount).toBe(1);
  });

  it('events older than the 24h window are never aggregated', () => {
    const old = new Date(Date.now() - 30 * 3_600_000).toISOString();
    const cards = [
      mapEventToCard(makeEvent('price_drop', { listingId: 'lst_3' }, { createdAt: old })),
      mapEventToCard(makeEvent('price_drop', { listingId: 'lst_3' })),
    ];
    const result = aggregateNotifications(cards);
    expect(result).toHaveLength(2);
  });
});
