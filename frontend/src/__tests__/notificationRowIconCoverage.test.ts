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

  it('assigns a distinct metaphor to every commerce member', () => {
    const icons = types.map((type) => resolveCommerceVisual(type, t).icon);
    expect(new Set(icons).size).toBe(types.length);
  });
});

describe('financial row family', () => {
  const types = typesForRole('financial');
  const defaultIcon = resolveFinancialVisual(UNREGISTERED_TYPE, t).icon;

  it.each(types)('%s resolves a non-default icon', (eventType) => {
    const visual = resolveFinancialVisual(eventType, t);
    expect(visual.icon).not.toBe(defaultIcon);
    expect(IONICONS_GLYPHMAP, `'${visual.icon}' must be a real Ionicons glyph`).toHaveProperty(visual.icon);
    expect(visual.typeLabel.length).toBeGreaterThan(0);
  });

  it('assigns a distinct metaphor to every financial member', () => {
    const icons = types.map((type) => resolveFinancialVisual(type, t).icon);
    expect(new Set(icons).size).toBe(types.length);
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
    expect(IONICONS_GLYPHMAP, `'${visual.icon}' must be a real Ionicons glyph`).toHaveProperty(visual.icon);
    expect(visual.statusLabel.length).toBeGreaterThan(0);
  });

  it('assigns a distinct metaphor to every system member', () => {
    const icons = types.map((type) => resolveSystemVisual(type, t).icon);
    expect(new Set(icons).size).toBe(types.length);
  });

  it('action-gated support requests keep a respond affordance', () => {
    // support.information_requested is the one support.* event where the
    // registry demands a reply — the row must surface its action label.
    const visual = resolveSystemVisual('support.information_requested', t);
    expect(visual.actionLabel).toBeTruthy();
  });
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
