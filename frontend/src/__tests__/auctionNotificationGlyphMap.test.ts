import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { namespaceT } from '../i18n/i18n';
import { NotificationEventRegistry, type NotificationEventType } from '../services/notificationsApi';
import { resolveAuctionVisual } from '../components/notifications/AuctionNotificationRow';
import { STATUS_ACCENT_KEYS } from '../theme/statusAccents';
import { isHouseGlyphName } from '../components/common/HouseGlyphs';

/**
 * Auction notification glyph-map coverage (icon-milestone N1, revised by the
 * reference-architecture campaign, 2026-11-08).
 *
 * Regression target, unchanged: every seller-auction row used to render the same
 * 'flag-outline' because resolveAuctionVisual covered only 6 of the
 * NotificationEventType union members the registry assigns
 * semanticRole='auction'. Every auction-role member must still resolve a mark, an
 * accent and real copy.
 *
 * What was replaced is the *doctrine*. This map used to pin one borrowed picture per
 * lifecycle event — a trophy for a win, a medal for a second chance, a sad face for a
 * loss, a flash for a live outbid, a radio for a lot going live. That was enforced by
 * a distinctness assertion, which is how the family accumulated six novelty metaphors.
 * The measured construction in the reference apps is different: Depop ships 2,876
 * drawables and six notification marks, of which two are product nouns
 * (`ic_shipping_notification`, `ic_saved_search_notification`) and two are state
 * variants of the same mark (`ic_notifications_enabled` / `ic_notifications_disabled`);
 * eBay ships `uir_ic_notification_24`; Snapchat ships none. Category drawn, state
 * carried by accent and copy.
 *
 * So the family is pinned to the house marks for the nouns this product has, and the
 * borrowed set is restricted to literal universals (a countdown, a bookmark, an undo, a
 * cancellation) by an allow-list. A new cartoon metaphor now fails this file instead of
 * being welcomed by it.
 */

/** The whole auction surface — derived from the registry, not hand-listed,
 *  so a newly registered auction event type fails coverage automatically. */
const AUCTION_EVENT_TYPES = (
  Object.entries(NotificationEventRegistry) as [NotificationEventType, (typeof NotificationEventRegistry)[NotificationEventType]][]
)
  .filter(([, entry]) => entry.semanticRole === 'auction')
  .map(([eventType]) => eventType);

/** Pinned mark table — one row per auction-role union member. */
const EXPECTED: Record<string, { icon: string; accentKey: string }> = {
  auction_outbid: { icon: 'auction', accentKey: 'dangerText' },
  auction_won: { icon: 'auction', accentKey: 'successText' },
  auction_ending_soon: { icon: 'time-outline', accentKey: 'warningText' },
  live_outbid: { icon: 'auction', accentKey: 'dangerText' },
  auction_bid: { icon: 'auction', accentKey: 'brand' },
  auction_prebid: { icon: 'bookmark-outline', accentKey: 'brand' },
  auction_bid_retracted: { icon: 'return-down-back-outline', accentKey: 'warningText' },
  auction_cancelled: { icon: 'close-circle-outline', accentKey: 'dangerText' },
  auction_reserve_not_met: { icon: 'protection', accentKey: 'warningText' },
  auction_sold_awaiting_payment: { icon: 'deposit', accentKey: 'warningText' },
  auction_payment_expired: { icon: 'timer-outline', accentKey: 'dangerText' },
  auction_sold: { icon: 'box', accentKey: 'successText' },
  auction_started: { icon: 'play-circle-outline', accentKey: 'warningText' },
  auction_lost: { icon: 'auction', accentKey: 'dangerText' },
};

/** Borrowed marks the family is allowed to keep: each one states the action or the
 *  clock outright, and none stands in for the event with an object or a feeling. */
const LITERAL_UNIVERSALS = new Set([
  'time-outline',
  'timer-outline',
  'bookmark-outline',
  'close-circle-outline',
  'return-down-back-outline',
  'play-circle-outline',
  'information-circle-outline',
]);

// The accent contract lives in the code it governs (src/theme/statusAccents.ts), so this guard reads it
// from there instead of keeping a second copy: widening what counts as a status accent now happens once,
// in the owner, and this test follows it.
const VALID_ACCENT_KEYS: ReadonlySet<string> = new Set<string>(STATUS_ACCENT_KEYS);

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

  it.each(AUCTION_EVENT_TYPES)('%s maps to a real glyph — an Ionicons key or a drawn house noun', (eventType) => {
    const visual = visualFor(eventType);
    expect(
      IONICONS_GLYPHS.has(visual.icon) || isHouseGlyphName(visual.icon),
      `${eventType} resolved '${visual.icon}' — not in the bundled Ionicons glyphMap and not drawn by HouseGlyphs`,
    ).toBe(true);
  });

  it('the auction family draws the nouns this product has', () => {
    const icons = AUCTION_EVENT_TYPES.map((eventType) => visualFor(eventType).icon);
    const house = icons.filter((icon) => isHouseGlyphName(icon)).length;
    expect(house, 'the gavel, the parcel, the reserve condition and capital due in are the subjects of these rows').toBeGreaterThanOrEqual(
      Math.ceil(AUCTION_EVENT_TYPES.length / 2),
    );
  });

  it('no auction row borrows a metaphor outside the literal allow-list', () => {
    const icons = AUCTION_EVENT_TYPES.map((eventType) => visualFor(eventType).icon);
    for (const icon of icons) {
      if (isHouseGlyphName(icon)) continue;
      expect(
        LITERAL_UNIVERSALS.has(icon),
        `'${icon}' depicts an object or a feeling standing in for the event; only literal universals may be borrowed here`,
      ).toBe(true);
    }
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
  it('auction_won with payload.event=auction_second_chance wears the offer tag, not the gavel', () => {
    const visual = visualFor('auction_won', { event: 'auction_second_chance' });
    expect(visual.icon).toBe('offer');
    expect(visual.accentKey).toBe('successText');
    expect(visual.urgencyLabel).toBe('Second chance');
    // The recipient must still complete the purchase inside the window.
    expect(visual.actionLabel).toBe('Complete purchase');
  });

  it('the second-chance mark is not used by any other auction type', () => {
    const others = new Set(AUCTION_EVENT_TYPES.map((eventType) => visualFor(eventType).icon));
    const secondChance = visualFor('auction_won', { event: 'auction_second_chance' }).icon;
    expect(others.has(secondChance)).toBe(false);
  });

  it('a plain auction_won is the hammer having fallen, not a trophy', () => {
    expect(visualFor('auction_won').icon).toBe('auction');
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
