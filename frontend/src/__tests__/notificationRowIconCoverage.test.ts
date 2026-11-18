import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  NotificationEventRegistry,
  type NotificationEventType,
  type NotificationSemanticRole,
} from '../services/notificationsApi';
import { namespaceT } from '../i18n/i18n';
import { resolveCommerceVisual } from '../components/notifications/CommerceNotificationRow';
import { resolveFinancialVisual } from '../components/notifications/FinancialNotificationRow';
import { resolveSystemVisual } from '../components/notifications/SystemNotificationRow';
import {
  describeSocialEvent,
  resolveSocialFallbackIcon,
} from '../components/notifications/SocialNotificationRow';
import { isHouseGlyphName } from '../components/common/HouseGlyphs';

/** Real glyph = an Ionicons glyphmap key OR a drawn house-noun name. */
const isRealGlyph = (icon: string) =>
  Object.prototype.hasOwnProperty.call(IONICONS_GLYPHMAP, icon) || isHouseGlyphName(icon);

/**
 * Notification row-family icon coverage audit (icon-milestone task N2).
 *
 * The V2 registry is the single source of truth for which union member lands
 * on which row family (SwipeableNotificationRow dispatches on semanticRole).
 * These tests pin two properties per family:
 *
 *   1. COVERAGE — every union member of that role resolves to an icon that is
 *      NOT the family's unknown-type fallback. On the old contract 10 of 12
 *      system-role types and 6 of 10 financial-role types collapsed onto the
 *      default, so these assertions fail there.
 *   2. DISTINCTNESS — no two union members of a role share a metaphor, so a
 *      mixed notification list never shows two identical glyphs meaning two
 *      different things.
 *
 * Every asserted glyph is also checked against the shipped Ionicons glyphmap
 * so a typo'd name fails here instead of rendering as a blank box on device —
 * or, since task I4, against the house-glyph names, which `AppIcon` resolves
 * through the drawn layer before Ionicons is consulted.
 */

// The resolvers take the component's t (react-i18next TFunction); namespaceT
// returns the same callable shape for tests, narrowed through a cast.
const t = namespaceT('notifications') as unknown as Parameters<typeof resolveCommerceVisual>[1];

// The real shipped glyphmap — resolves through the filesystem, not the
// '@expo/vector-icons' module specifier, so the vitest harness alias does
// not intercept it.
const IONICONS_GLYPHMAP: Record<string, number> = JSON.parse(
  readFileSync(
    fileURLToPath(
      new URL(
        '../../node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Ionicons.json',
        import.meta.url,
      ),
    ),
    'utf8',
  ),
);

/** Borrowed marks the commerce family may keep: each states the object or the clock
 *  outright (a card, a cash line, a calendar, a countdown) rather than standing in for
 *  the event with a metaphor. `bulb-outline` is the sanctioned auto/suggest mark named
 *  by AGENTS.md §38.2. Everything else in this family must be a house noun. */
const COMMERCE_LITERAL_UNIVERSALS = new Set([
  'bag-outline',
  'card-outline',
  'checkmark-done-circle-outline',
  'close-circle-outline',
  'cash-outline',
  'alert-circle-outline',
  'warning-outline',
  'search-outline',
  'hourglass-outline',
  'ban-outline',
  'bulb-outline',
  'timer-outline',
  'calendar-clear-outline',
  'time-outline',
  'receipt-outline',
]);

/** Marks that stand in for an event with an object or a feeling instead of depicting
 *  it. A trophy for a win, a sad face for a loss, a life-ring for an opened case, a
 *  bicycle for a delivery stage, a diamond for a settled buyout. Banned by the icon
 *  grammar (AGENTS.md §38.2) and by the reference construction, which draws the noun.
 *  A deny-list, not an allow-list: the auction and commerce families are closed to
 *  borrowed marks outside their allow-lists; financial and system are not there yet,
 *  so this is what holds the line for them today. */
const NOVELTY_METAPHORS = new Set([
  'trophy-outline', 'medal-outline', 'sad-outline', 'flash-outline', 'radio-outline', 'hammer-outline',
  'trending-up-outline', 'trending-down-outline', 'hourglass', 'car-outline', 'airplane-outline',
  'bicycle-outline', 'cube-outline', 'bandage-outline', 'help-buoy-outline', 'repeat-outline',
  'git-merge-outline', 'diamond-outline', 'pricetag-outline', 'albums-outline', 'people-circle-outline',
  'hand-left-outline', 'megaphone-outline',
]);

/** Union members grouped by the semantic role the registry assigns. */
function typesForRole(role: NotificationSemanticRole): NotificationEventType[] {
  return (Object.keys(NotificationEventRegistry) as NotificationEventType[]).filter(
    (eventType) => NotificationEventRegistry[eventType].semanticRole === role,
  );
}

/** A type string that is deliberately absent from the union — the resolver's
 *  default branch answers with the family's unknown-type marker. */
const UNREGISTERED_TYPE = 'definitely_not_a_union_member' as NotificationEventType;

function makeV2Event(eventType: NotificationEventType): Parameters<typeof describeSocialEvent>[0] {
  return { eventType, payload: {} } as unknown as Parameters<typeof describeSocialEvent>[0];
}

describe('registry grouping sanity', () => {
  it('partitions the union into the five semantic roles', () => {
    const roles: NotificationSemanticRole[] = ['social', 'commerce', 'auction', 'financial', 'system'];
    const total = roles.reduce((n, role) => n + typesForRole(role).length, 0);
    expect(total).toBe(Object.keys(NotificationEventRegistry).length);
    for (const role of roles) {
      expect(typesForRole(role).length, `role ${role} should be non-empty`).toBeGreaterThan(0);
    }
  });
});

describe('commerce row family', () => {
  const types = typesForRole('commerce');
  const defaultIcon = resolveCommerceVisual(UNREGISTERED_TYPE, t).icon;

  it.each(types)('%s resolves a non-default icon', (eventType) => {
    const visual = resolveCommerceVisual(eventType, t);
    expect(visual.icon).not.toBe(defaultIcon);
    expect(isRealGlyph(visual.icon), `'${visual.icon}' must be a real glyph (Ionicons or house noun)`).toBe(true);
    expect(visual.statusLabel.length).toBeGreaterThan(0);
  });

  it('draws its own nouns, and borrows only literal universals', () => {
    // Replaces the earlier "every member owns a distinct metaphor" assertion, which
    // measured the number of borrowed pictures and therefore rewarded a car, an
    // aeroplane and a bicycle for one parcel's journey. The measured reference
    // construction is one mark per category with the state carried by accent and copy
    // (Depop: `ic_shipping_notification`, `ic_notifications_enabled` / `_disabled`).
    const icons = types.map((type) => resolveCommerceVisual(type, t).icon);
    const borrowed = icons.filter((icon) => !isHouseGlyphName(icon));
    for (const icon of borrowed) {
      expect(COMMERCE_LITERAL_UNIVERSALS.has(icon), `'${icon}' is a metaphor, not a literal mark`).toBe(true);
    }
    const house = icons.length - borrowed.length;
    expect(house, 'the offer, order and parcel nouns are what these rows are about').toBeGreaterThanOrEqual(6);
    // Every member still resolves its own copy and its own accent.
    const states = types.map((type) => {
      const visual = resolveCommerceVisual(type, t);
      return `${visual.icon}|${visual.accentKey}|${visual.statusLabel}`;
    });
    expect(new Set(states).size).toBe(types.length);
  });
});

describe('financial row family', () => {
  const types = typesForRole('financial');
  const defaultIcon = resolveFinancialVisual(UNREGISTERED_TYPE, t).icon;

  it.each(types)('%s resolves a non-default icon', (eventType) => {
    const visual = resolveFinancialVisual(eventType, t);
    expect(visual.icon).not.toBe(defaultIcon);
    expect(
        isHouseGlyphName(visual.icon) || Object.prototype.hasOwnProperty.call(IONICONS_GLYPHMAP, visual.icon),
        `'${visual.icon}' must be a drawn house noun or a real Ionicons glyph`,
      ).toBe(true);
    expect(visual.typeLabel.length).toBeGreaterThan(0);
  });

  it('draws the capital nouns it names, and borrows no metaphor', () => {
    // Replaces "every member owns a distinct metaphor": this family had three marks of
    // an arrow going backwards for one refund path, and a git-merge glyph and a diamond
    // for one buyout. Refund initiated and refund completed are now the same house mark
    // in the same accent, as the reference rows handle a state pair; the buyout and
    // syndicate paths use the house exchange, tag, gavel and capital marks.
    const icons = types.map((type) => resolveFinancialVisual(type, t).icon);
    const house = icons.filter((icon) => isHouseGlyphName(icon)).length;
    expect(house, 'capital in, capital out, the exchange and the tag are what these rows are about').toBeGreaterThanOrEqual(8);
    for (const icon of icons) {
      expect(NOVELTY_METAPHORS.has(icon), `'${icon}' is a metaphor standing in for the event`).toBe(false);
    }
  });

  it('accents match the semantic outcome of each member', () => {
    // Failures and outstanding demands are never a success accent; settled
    // money never a danger accent.
    expect(resolveFinancialVisual('payment_failed', t).accentKey).toBe('dangerText');
    expect(resolveFinancialVisual('coown_verification_demanded', t).accentKey).toBe('warningText');
    expect(resolveFinancialVisual('payout_processed', t).accentKey).toBe('successText');
  });
});

describe('system row family', () => {
  const types = typesForRole('system');
  const defaultIcon = resolveSystemVisual(UNREGISTERED_TYPE, t).icon;

  it.each(types)('%s resolves a non-default icon', (eventType) => {
    const visual = resolveSystemVisual(eventType, t);
    expect(visual.icon).not.toBe(defaultIcon);
    expect(
        isHouseGlyphName(visual.icon) || Object.prototype.hasOwnProperty.call(IONICONS_GLYPHMAP, visual.icon),
        `'${visual.icon}' must be a drawn house noun or a real Ionicons glyph`,
      ).toBe(true);
    expect(visual.statusLabel.length).toBeGreaterThan(0);
  });

  it('assigns a distinct metaphor to every system member', () => {
    const icons = types.map((type) => resolveSystemVisual(type, t).icon);
    expect(new Set(icons).size).toBe(types.length);
  });

  it.each(['support.information_requested', 'support.appeal_requested'] as const)(
    '%s keeps a respond affordance',
    (eventType) => {
      const visual = resolveSystemVisual(eventType, t);
      expect(visual.actionLabel).toBeTruthy();
    },
  );
});

describe('social row family', () => {
  const types = typesForRole('social');
  const defaultIcon = resolveSocialFallbackIcon(UNREGISTERED_TYPE);

  it.each(types)('%s resolves a non-default fallback glyph', (eventType) => {
    const icon = resolveSocialFallbackIcon(eventType);
    expect(icon).not.toBe(defaultIcon);
    expect(IONICONS_GLYPHMAP, `'${icon}' must be a real Ionicons glyph`).toHaveProperty(icon);
  });

  it('assigns a distinct fallback metaphor to every social member', () => {
    const icons = types.map((type) => resolveSocialFallbackIcon(type));
    expect(new Set(icons).size).toBe(types.length);
  });

  it.each(types)('%s owns a non-fallback description sentence', (eventType) => {
    const event = makeV2Event(eventType);
    const copy = describeSocialEvent(event, 'Alice', 'the listing', t);
    // The fallback sentences are the catch-all "interacted with" pair —
    // every registered social type must produce its own sentence.
    expect(copy).not.toContain('interacted with');
    expect(copy).toContain('Alice');
  });
});
