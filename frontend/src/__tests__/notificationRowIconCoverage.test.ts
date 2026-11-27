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
 *  borrowed marks outside their allow-lists, and since wave 60 the system family is
 *  too — see SYSTEM_LITERAL_UNIVERSALS below. The financial family is held to this
 *  deny-list only. */
const NOVELTY_METAPHORS = new Set([
  'trophy-outline', 'medal-outline', 'sad-outline', 'flash-outline', 'radio-outline', 'hammer-outline',
  'trending-up-outline', 'trending-down-outline', 'hourglass', 'car-outline', 'airplane-outline',
  'bicycle-outline', 'cube-outline', 'bandage-outline', 'help-buoy-outline', 'repeat-outline',
  'git-merge-outline', 'diamond-outline', 'pricetag-outline', 'albums-outline', 'people-circle-outline',
  'hand-left-outline', 'megaphone-outline',
]);

/** Borrowed marks the system family may keep — the same rule the auction and commerce
 *  families already run, applied here in wave 60. Each one states the action or the
 *  outcome outright: a post that went out (send), a gate that held it (ban), a run that
 *  failed (close-circle), a service alert (alert-circle), a review no longer visible
 *  (eye-off), the notification itself (bell), and the unknown-type marker. The three
 *  discs state a scheduled listing's lifecycle the way a media control states it — held,
 *  blocked, live — which is why this family keeps them and the presentation copy says the
 *  same words; the scheduled-post trio above uses different marks because a post that a
 *  gate stopped is a different outcome from a listing a user paused. A system event with a
 *  product subject — a support or resolution case — is not here: this product draws a case
 *  file, and the row uses it. */
const SYSTEM_LITERAL_UNIVERSALS = new Set([
  'send-outline',
  'ban-outline',
  'close-circle-outline',
  'alert-circle-outline',
  'eye-off-outline',
  'notifications-outline',
  'information-circle-outline',
  'play-circle-outline',
  'pause-circle-outline',
  'stop-circle-outline',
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

  it('draws the subject it names, and borrows only literal marks', () => {
    // Replaces "assigns a distinct metaphor to every system member", the same change
    // the commerce (above) and financial blocks already recorded with a reason: counting
    // distinct pictures rewards a document, a chat bubble, a help mark and two checkmarks
    // for one support case, and leaves the state to be drawn twice — once in the glyph,
    // once in the accent — while the thing the row is about never appears. The measured
    // reference construction is one mark per subject with the state carried by accent and
    // copy, and this app draws a case file: the commerce family already uses it for
    // support_case_opened. `megaphone-outline`, which this family used for an ops
    // broadcast, is on the deny-list and AGENTS.md §38.2 bans it.
    const CASE_SUBJECT_TYPES = [
      'resolution_opened',
      'resolution_status_changed',
      'support.operator_reply',
      'support.information_requested',
      'support.case_resolved',
      'support.appeal_requested',
      'support.resolution_accepted',
    ] as const;
    for (const eventType of CASE_SUBJECT_TYPES) {
      expect(
        resolveSystemVisual(eventType, t).icon,
        `${eventType} is about a support or resolution case; the house noun is the mark for it`,
      ).toBe('case');
    }

    const icons = types.map((type) => resolveSystemVisual(type, t).icon);
    for (const icon of icons) {
      if (isHouseGlyphName(icon)) continue;
      expect(
        SYSTEM_LITERAL_UNIVERSALS.has(icon),
        `'${icon}' depicts an object or a feeling standing in for the event`,
      ).toBe(true);
      expect(NOVELTY_METAPHORS.has(icon), `'${icon}' is on the family deny-list`).toBe(false);
    }
    expect(
      icons.filter((icon) => isHouseGlyphName(icon)).length,
      'the case file and the trust outcome are what seven of these rows are about',
    ).toBeGreaterThanOrEqual(CASE_SUBJECT_TYPES.length);
  });

  it('every member resolves its own state, except the pairs that reach one state by two routes', () => {
    // Two event types answer a case with the same state through different paths: an
    // information request raised by support and one raised by an appeal, and a case closed
    // by an operator and a resolution accepted by the user. The catalogue names those
    // states once (rows.system.infoRequested, rows.system.caseResolved) and the rows are
    // meant to look identical. Everything else must resolve a distinct presentation.
    const SAME_STATE_PAIRS = [
      ['support.information_requested', 'support.appeal_requested'],
      ['support.case_resolved', 'support.resolution_accepted'],
    ];
    const presentation = (type: string) => {
      const visual = resolveSystemVisual(type as NotificationEventType, t);
      return `${visual.icon}|${visual.accentKey}|${visual.statusLabel}`;
    };
    const byPresentation = new Map<string, string[]>();
    for (const type of types) {
      const key = presentation(type);
      byPresentation.set(key, [...(byPresentation.get(key) ?? []), type]);
    }
    const shared = [...byPresentation.values()].filter((group) => group.length > 1);
    expect(
      shared.map((group) => [...group].sort()).sort(),
      'any two system rows that look identical must be one of the declared same-state pairs',
    ).toEqual(SAME_STATE_PAIRS.map((pair) => [...pair].sort()).sort());
    for (const [left, right] of SAME_STATE_PAIRS) {
      expect(presentation(left), `${left} and ${right} are one state`).toBe(presentation(right));
    }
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
    expect(isRealGlyph(icon), `'${icon}' must be a drawn house noun or a real Ionicons glyph`).toBe(true);
    expect(NOVELTY_METAPHORS.has(icon), `'${icon}' is on the family deny-list`).toBe(false);
  });

  it('a social stand-in pictures the actor or the event, and names a product noun where one exists', () => {
    // The stand-in only appears when the actor has no avatar or the event has no object
    // media, so it is the row's whole visual claim for that moment. It may picture the
    // actor (a person silhouette), the interaction (a chat bubble, a star) or the subject
    // (the inventory item a followed seller just put up) — the noun this product draws and
    // the one the commerce family uses for the same subject on listing_auto_relisted.
    expect(resolveSocialFallbackIcon('new_listing_from_followed_seller')).toBe('inventory');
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
