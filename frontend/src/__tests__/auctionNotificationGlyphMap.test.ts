import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { namespaceT } from '../i18n/i18n';
import { NotificationEventRegistry, type NotificationEventType } from '../services/notificationsApi';
import { resolveAuctionVisual } from '../components/notifications/AuctionNotificationRow';

/**
 * Auction notification glyph-map coverage (icon-milestone N1).
 *
 * Regression target: every seller-auction row used to render the same
 * 'flag-outline' because resolveAuctionVisual covered only 6 of the
 * NotificationEventType union members the registry assigns
 * semanticRole='auction'. These tests pin the full map: every auction-role
 * union member resolves a DISTINCT Ionicons glyph with a valid accent —
 * including live_outbid (auction role) and the second-chance offer, which
 * arrives as 'auction_won' carrying payload.event='auction_second_chance'
 * (backend auctionSweepHandler) and wears the medal, not the trophy.
 */

/** The whole auction surface — derived from the registry, not hand-listed,
 *  so a newly registered auction event type fails coverage automatically. */
const AUCTION_EVENT_TYPES = (
  Object.entries(NotificationEventRegistry) as [NotificationEventType, (typeof NotificationEventRegistry)[NotificationEventType]][]
)
  .filter(([, entry]) => entry.semanticRole === 'auction')
  .map(([eventType]) => eventType);

/** Pinned metaphor table — one row per auction-role union member. */
const EXPECTED: Record<string, { icon: string; accentKey: string }> = {
  auction_outbid: { icon: 'trending-up-outline', accentKey: 'dangerText' },
  auction_won: { icon: 'trophy-outline', accentKey: 'successText' },
  auction_ending_soon: { icon: 'time-outline', accentKey: 'warningText' },
  live_outbid: { icon: 'flash-outline', accentKey: 'dangerText' },
  auction_bid: { icon: 'hammer-outline', accentKey: 'brand' },
  auction_prebid: { icon: 'bookmark-outline', accentKey: 'brand' },
  auction_bid_retracted: { icon: 'return-down-back-outline', accentKey: 'warningText' },
  auction_cancelled: { icon: 'close-circle-outline', accentKey: 'dangerText' },
  auction_reserve_not_met: { icon: 'trending-down-outline', accentKey: 'warningText' },
  auction_sold_awaiting_payment: { icon: 'hourglass-outline', accentKey: 'warningText' },
  auction_payment_expired: { icon: 'timer-outline', accentKey: 'dangerText' },
  auction_sold: { icon: 'bag-check-outline', accentKey: 'successText' },
  auction_started: { icon: 'radio-outline', accentKey: 'warningText' },
  auction_lost: { icon: 'sad-outline', accentKey: 'dangerText' },
};

const VALID_ACCENT_KEYS = new Set(['dangerText', 'successText', 'warningText', 'brand', 'textSecondary']);

const t = namespaceT('notifications') as unknown as Parameters<typeof resolveAuctionVisual>[1];

const visualFor = (eventType: NotificationEventType, payload: Record<string, unknown> = {}) =>
  resolveAuctionVisual({ eventType, payload }, t);

/** The bundled Ionicons glyph table — a resolved name that is absent here
 *  renders as a broken glyph on device, so validity is asserted for real. */
const IONICONS_GLYPHS: ReadonlySet<string> = new Set(
  Object.keys(
    JSON.parse(
      fs.readFileSync(
        path.resolve(
          path.dirname(fileURLToPath(import.meta.url)),
          '../../node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Ionicons.json',
        ),
        'utf-8',
      ),
    ) as Record<string, number>,
  ),
);

describe('auction glyph map — full union coverage', () => {
  it('the registry assigns semanticRole=auction to every pinned type (and vice versa)', () => {
    // Guard the guard: the pinned table and the registry must name the same
    // set, so neither drifts without the other being updated.
    expect(AUCTION_EVENT_TYPES.length).toBeGreaterThanOrEqual(12);
    expect(AUCTION_EVENT_TYPES.sort()).toEqual(Object.keys(EXPECTED).sort());
  });

  it.each(AUCTION_EVENT_TYPES)('%s maps to its pinned glyph and accent', (eventType) => {
    const expected = EXPECTED[eventType];
    expect(expected, `${eventType} is missing from the pinned map`).toBeDefined();
    const visual = visualFor(eventType);
    expect(visual.icon).toBe(expected.icon);
    expect(visual.accentKey).toBe(expected.accentKey);
  });

  it.each(AUCTION_EVENT_TYPES)('%s maps to a real Ionicons glyph', (eventType) => {
    const visual = visualFor(eventType);
    expect(
      IONICONS_GLYPHS.has(visual.icon),
      `${eventType} resolved '${visual.icon}' — not in the bundled Ionicons glyphMap`,
    ).toBe(true);
  });

  it('every auction type maps to a DISTINCT glyph — no shared silhouettes', () => {
    const icons = AUCTION_EVENT_TYPES.map((eventType) => visualFor(eventType).icon);
    expect(new Set(icons).size).toBe(icons.length);
  });

  it('no auction type collapses to the old flag-outline fallback', () => {
    for (const eventType of AUCTION_EVENT_TYPES) {
      expect(visualFor(eventType).icon, `${eventType} still renders flag-outline`).not.toBe('flag-outline');
    }
  });

  it.each(AUCTION_EVENT_TYPES)('%s resolves a valid accent key', (eventType) => {
    const visual = visualFor(eventType);
    expect(
      VALID_ACCENT_KEYS.has(visual.accentKey),
      `${eventType} accent '${visual.accentKey}' is outside the accent contract`,
    ).toBe(true);
  });

  it.each(AUCTION_EVENT_TYPES)('%s resolves real urgency/action copy, not raw i18n keys', (eventType) => {
    const visual = visualFor(eventType);
    expect(visual.urgencyLabel.trim().length).toBeGreaterThan(0);
    expect(visual.urgencyLabel).not.toMatch(/^rows\./);
    expect(visual.actionLabel.trim().length).toBeGreaterThan(0);
    expect(visual.actionLabel).not.toMatch(/^actions\./);
  });
});

describe('auction glyph map — second-chance offer variant', () => {
  it('auction_won with payload.event=auction_second_chance wears the medal, not the trophy', () => {
    const visual = visualFor('auction_won', { event: 'auction_second_chance' });
    expect(visual.icon).toBe('medal-outline');
    expect(visual.accentKey).toBe('successText');
    expect(visual.urgencyLabel).toBe('Second chance');
    // The recipient must still complete the purchase inside the window.
    expect(visual.actionLabel).toBe('Complete purchase');
  });

  it('the second-chance medal is distinct from every other auction glyph', () => {
    const others = new Set(AUCTION_EVENT_TYPES.map((eventType) => visualFor(eventType).icon));
    const secondChance = visualFor('auction_won', { event: 'auction_second_chance' }).icon;
    expect(others.has(secondChance)).toBe(false);
  });

  it('a plain auction_won keeps the trophy', () => {
    expect(visualFor('auction_won').icon).toBe('trophy-outline');
    expect(visualFor('auction_won').urgencyLabel).toBe('Auction won');
  });
});

describe('auction glyph map — unregistered fallback', () => {
  it('an event type outside the vocabulary renders a neutral mark, not an orange flag', () => {
    // Feed history can contain rows persisted before the current event
    // vocabulary; they must not paint as false urgency or repeat a shared
    // decorative glyph down the list.
    const visual = visualFor('auction_ended' as NotificationEventType);
    expect(visual.icon).not.toBe('flag-outline');
    expect(visual.accentKey).toBe('textSecondary');
    expect(IONICONS_GLYPHS.has(visual.icon)).toBe(true);
    expect(VALID_ACCENT_KEYS.has(visual.accentKey)).toBe(true);
  });
});
