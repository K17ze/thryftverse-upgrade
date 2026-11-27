/**
 * Aggregated notification copy must reach the row that renders it.
 *
 * `aggregateNotifications` composes "Alex and 2 others dropped the price on
 * X" into `card.text`, but the role presenters only read `event.title` /
 * `event.body` from the V2 event — which stays the PRIMARY event's copy.
 * Social rows paper over this with `aggregatedActors`; commerce (price
 * drops are the aggregatable commerce type) had no path, so an aggregated
 * price-drop card rendered as if it were a single event while the feed
 * claimed grouping. `resolveNotificationDisplayEvent` is the contract that
 * closes the gap: non-social aggregated cards get the composed sentence as
 * their title; everything else passes through unchanged.
 */
import { describe, it, expect } from 'vitest';
import {
  NotificationEvent,
  type NotificationEventType } from '../services/notificationsApi';
import {
  aggregateNotifications,
  mapEventToCard,
  resolveNotificationDisplayEvent,
  type NotificationCard } from '../components/notifications/notificationViewModels';

function makeEvent(
  id: string,
  eventType: NotificationEventType,
  createdAt: string,
): NotificationEvent {
  return {
    id,
    userId: 'usr_agg',
    channel: 'in_app',
    title: 'Price drop',
    body: 'An item you saved dropped in price',
    payload: { listingId: 'lst_shared' },
    status: 'sent',
    providerMessageId: null,
    providerError: null,
    createdAt,
    sentAt: null,
    eventType,
    actorUserId: null,
    actorUsername: null,
    actorDisplayName: null,
    actorAvatar: null,
    readAt: null,
    imageUrl: null,
    route: null,
  };
}

const NOW = Date.now();
const recent = (minutesAgo: number) => new Date(NOW - minutesAgo * 60_000).toISOString();

describe('resolveNotificationDisplayEvent', () => {
  it('surfaces the aggregated sentence on a non-social aggregated card', () => {
    // Three price_drop events on the same listing inside 24h aggregate into
    // one commerce-role card whose composed text names the group.
    const cards = [
      mapEventToCard(makeEvent('e1', 'price_drop', recent(30))),
      mapEventToCard(makeEvent('e2', 'price_drop', recent(20))),
      mapEventToCard(makeEvent('e3', 'price_drop', recent(10))),
    ];
    const aggregated = aggregateNotifications(cards);
    expect(aggregated).toHaveLength(1);
    const card = aggregated[0];
    expect(card.aggregatedCount).toBe(3);
    expect(card.v2Event.semanticRole).not.toBe('social');

    const display = resolveNotificationDisplayEvent(card);
    expect(display.title).toBe(card.text);
    expect(display.body).toBe('');
    // The underlying event is untouched — the override is a render copy.
    expect(card.v2Event.title).toBe('Price drop');
  });

  it('passes a non-aggregated card through by identity', () => {
    const card = mapEventToCard(makeEvent('solo', 'price_drop', recent(5)));
    expect(resolveNotificationDisplayEvent(card)).toBe(card.v2Event);
  });

  it('leaves social aggregated cards on their own aggregation path', () => {
    // new_listing_from_followed_seller is social-role AND aggregatable
    // (card type 'new_item'); its rows render aggregation through
    // aggregatedActors, so the composed title must NOT override the event.
    const mkListing = (id: string, minutesAgo: number): NotificationEvent => ({
      ...makeEvent(id, 'new_listing_from_followed_seller', recent(minutesAgo)),
      actorDisplayName: 'Alex',
      actorUsername: 'alex',
    });
    const cards = [
      mapEventToCard(mkListing('f1', 30)),
      mapEventToCard(mkListing('f2', 20)),
      mapEventToCard(mkListing('f3', 10)),
    ];
    const aggregated = aggregateNotifications(cards);
    const social = aggregated.find((c) => c.aggregatedCount != null && c.aggregatedCount > 1);
    expect(social).toBeDefined();
    if (!social) return;
    expect(social.v2Event.semanticRole).toBe('social');
    expect(resolveNotificationDisplayEvent(social)).toBe(social.v2Event);
  });
});
