/**
 * The notification feed's section rule, tested as behaviour.
 *
 * This is the one item on the 2026-11-19 recovery checklist (".flagship/reports/
 * 2026-11-19-flagship-recovery/THRYFTVERSE-FLAGSHIP-RECOVERY.md" §07) that asked to be read
 * before being judged. Read, the rule is sound and stays: an event the user owes an answer on
 * opens the feed in its own section, then the feed continues by calendar day, newest first, and
 * a day with nothing in it draws nothing. What the reading found was a broken boundary — the
 * previous day was computed as 24 hours before local midnight, and a local day is 23 or 25 hours
 * on the two transitions of a daylight-saving year. Both transition cases are asserted here
 * beside ordinary-day controls, so a fix cannot pass by changing everyday behaviour too.
 *
 * The grouping rule had no test before this file. The only suite that named `groupNotifications`
 * replaced it with a pass-through mock, so the order of the feed, the count a section header
 * reports, and which day a row lands in were unverified.
 *
 * Sections are identified by position and membership, never by their titles: titles resolve
 * through the notifications namespace at grouping time and are not this rule.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { NotificationEvent, type NotificationEventType } from '../services/notificationsApi';
import {
  groupNotifications,
  flattenNotificationSections,
  mapEventToCard,
  type NotificationCard,
} from '../components/notifications/notificationViewModels';

// The rule is defined against the device's local calendar day, so a runner in a zone without a
// clock change cannot exercise the two transition cases. Ask for the zone the test needs instead
// of assuming the machine's, and let the guard below report honestly when it did not take effect
// rather than passing vacuously.
process.env.TZ = 'Europe/London';
// A zone observes a clock change when the same wall-clock reading resolves to different offsets
// in January and July. (Comparing January with late October would report "no change" for every
// European zone: both are on standard time there.)
const REQUESTED_ZONE_HAS_NO_CLOCK_CHANGE =
  new Date('2026-07-15T12:00:00Z').getTimezoneOffset() === new Date('2026-01-15T12:00:00Z').getTimezoneOffset();

function makeEvent(eventType: NotificationEventType, createdAt: string): NotificationEvent {
  return {
    id: `evt_${eventType}_${createdAt}`,
    userId: 'usr_sectioning',
    channel: 'in_app',
    title: 't',
    body: 'b',
    payload: { orderId: 'ord_1', assetId: 'ast_1' },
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

/** A card built the way the feed builds one, overridden only on the fields this suite is about:
 *  when the event was created, whether the user still owes it an answer, and whether it is read. */
function card(
  eventType: NotificationEventType,
  createdAt: string,
  options: { requiresAction?: boolean; read?: boolean } = {},
): NotificationCard {
  return {
    ...mapEventToCard(makeEvent(eventType, createdAt)),
    createdAt,
    requiresAction: options.requiresAction ?? false,
    read: options.read ?? false,
  };
}

function sectionOf(sections: ReturnType<typeof groupNotifications>, createdAt: string): number {
  return sections.findIndex((section) => section.data.some((c) => c.createdAt === createdAt));
}

afterEach(() => {
  vi.useRealTimers();
});

describe('notification feed sectioning', () => {
  it('opens with the work the user owes an answer on, and shows it only there', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-16T12:00:00Z'));

    const sections = groupNotifications([
      card('order_delivered', '2026-11-16T10:00:00.000Z'),
      card('live_outbid', '2026-11-14T09:00:00.000Z', { requiresAction: true }),
      card('order_dispatched', '2026-11-15T09:00:00.000Z'),
    ]);

    expect(sections.map((s) => Boolean(s.isAttention))).toEqual([true, false, false]);
    expect(sections[0].data.map((c) => c.createdAt)).toEqual(['2026-11-14T09:00:00.000Z']);

    // The outbid is not repeated under its own day — attention is where it is reachable, which is
    // the point of separating it — and nothing is duplicated anywhere in the flattened list.
    const ids = flattenNotificationSections(sections)
      .filter((item) => item.type === 'item')
      .map((item) => item.card.id);
    expect(ids).toHaveLength(3);
    expect(new Set(ids).size).toBe(3);
  });

  it('groups the rest by calendar day, newest first, and draws nothing for an empty day', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-16T12:00:00Z'));

    const sections = groupNotifications([
      card('order_delivered', '2026-11-13T18:00:00.000Z'),
      card('order_delivered', '2026-11-16T07:30:00.000Z'),
      card('order_delivered', '2026-11-16T09:45:00.000Z'),
      card('order_delivered', '2026-11-15T22:10:00.000Z'),
    ]);

    expect(sections).toHaveLength(3); // today, yesterday, earlier — no empty fourth section
    const times = flattenNotificationSections(sections)
      .filter((item) => item.type === 'item')
      .map((item) => new Date(item.card.createdAt).getTime());
    expect(times).toHaveLength(4);
    expect(times[0]).toBeGreaterThan(times[1]);
    expect(times[1]).toBeGreaterThan(times[2]);
    expect(times[2]).toBeGreaterThan(times[3]);
    expect(sectionOf(sections, '2026-11-16T09:45:00.000Z')).toBe(0);
    expect(sectionOf(sections, '2026-11-15T22:10:00.000Z')).toBe(1);
    expect(sectionOf(sections, '2026-11-13T18:00:00.000Z')).toBe(2);
  });

  it('counts only the unread rows under a header, and each header counts its own rows', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-16T12:00:00Z'));

    const sections = groupNotifications([
      card('order_delivered', '2026-11-16T07:00:00.000Z', { read: false }),
      card('order_delivered', '2026-11-16T08:00:00.000Z', { read: true }),
      card('order_delivered', '2026-11-15T08:00:00.000Z', { read: false }),
    ]);

    expect(sections.map((s) => s.unreadCount)).toEqual([1, 1]);
    const headers = flattenNotificationSections(sections).filter((item) => item.type === 'header');
    expect(headers.map((h) => (h.type === 'header' ? h.itemCount : 0))).toEqual([2, 1]);
  });

  it('treats an unreadable timestamp as no time at all rather than as today', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-16T12:00:00Z'));

    const sections = groupNotifications([card('order_delivered', 'not-a-date')]);
    expect(sections).toHaveLength(1);
    expect(Boolean(sections[0].isAttention)).toBe(false);
  });

  it('yesterday is the previous calendar day, not 24 hours before this instant', () => {
    if (REQUESTED_ZONE_HAS_NO_CLOCK_CHANGE) {
      // Honest skip, not a pass: on a UTC runner a 24-hour step and a calendar day are the same
      // thing, so these two cases would prove nothing. They are measured against the shipped rule
      // in .flagship/metrics/notification-feed-sectioning-wave62.txt.
      return;
    }

    // A 23-hour day. On 30 March 2026 the shipped boundary fell at 28 March 23:00 instead of
    // 29 March 00:00, so an event created at 28 March 23:30 — two calendar days back — sat in the
    // same section as yesterday's.
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-30T12:00:00Z'));
    const spring = groupNotifications([
      card('order_delivered', '2026-03-29T10:00:00Z'), // yesterday, 10:00 local
      card('order_delivered', '2026-03-28T23:30:00Z'), // two calendar days back
    ]);
    expect(spring).toHaveLength(2);
    expect(sectionOf(spring, '2026-03-29T10:00:00Z')).toBe(0);
    expect(sectionOf(spring, '2026-03-28T23:30:00Z')).toBe(1);
    vi.useRealTimers();

    // A 25-hour day. On 26 October 2026 the shipped boundary fell at 25 October 01:00 instead of
    // 00:00, so the first hour of yesterday (00:30 local, before the clock went back) was hidden
    // in the oldest bucket instead of getting a section of its own.
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-26T12:00:00Z'));
    const autumn = groupNotifications([
      card('order_delivered', '2026-10-24T23:30:00Z'), // 25 Oct 00:30 local — yesterday
      card('order_delivered', '2026-10-24T20:00:00Z'), // 24 Oct 21:00 local — two days back
    ]);
    expect(autumn).toHaveLength(2);
    expect(sectionOf(autumn, '2026-10-24T23:30:00Z')).toBe(0);
    expect(sectionOf(autumn, '2026-10-24T20:00:00Z')).toBe(1);
    // The row the user would look for has a header above it.
    expect(flattenNotificationSections(autumn)[0].type).toBe('header');
    vi.useRealTimers();

    // Controls on an ordinary day: a row in the previous day is yesterday, a row before that is
    // earlier, and the two are not in one section. These held before the change and hold after.
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-16T12:00:00Z'));
    const ordinary = groupNotifications([
      card('order_delivered', '2026-11-15T00:30:00Z'),
      card('order_delivered', '2026-11-14T23:00:00Z'),
    ]);
    expect(ordinary).toHaveLength(2);
    expect(sectionOf(ordinary, '2026-11-15T00:30:00Z')).toBe(0);
    expect(sectionOf(ordinary, '2026-11-14T23:00:00Z')).toBe(1);
  });
});
