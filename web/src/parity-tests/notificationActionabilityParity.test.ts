import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  ACTIONABLE_EVENT_TYPES,
  SOCIAL_EVENT_TYPES,
  actionLabelFor,
} from '@/lib/api/services/notifications';

/**
 * Notification actionability parity — web ↔ backend ↔ mobile.
 *
 * The web feed keeps local mirrors of two backend-registry facts:
 * ACTIONABLE_EVENT_TYPES (requiresAction: true) is the fallback for rows
 * written before the wire `requiresAction` field existed, and
 * SOCIAL_EVENT_TYPES (semanticRole: "social") drives the actor-profile
 * href fallback mobile performs on route-less social taps. actionLabelFor
 * ports mobile resolveCardActionLabel + AuctionNotificationRow's
 * visual.actionLabel grammar. All three are source-of-truth mirrors:
 * the backend NOTIFICATION_EVENT_REGISTRY decides semantics, and the
 * mobile en.json `notifications.actions` catalogue owns the label
 * strings. This test scans both files (the same technique
 * frontend/src/__tests__/notificationBackendParity.test.ts uses — the
 * backend module's dependency graph must not enter the web bundle) and
 * pins the web tables to them, so a registry or copy change on either
 * side fails here instead of drifting silently.
 */

const BACKEND_REGISTRY_PATH = fileURLToPath(
  new URL('../../../backend/api/src/lib/notificationEventRegistry.ts', import.meta.url),
);
const MOBILE_EN_PATH = fileURLToPath(
  new URL('../../../frontend/src/i18n/locales/en.json', import.meta.url),
);

/** Backend registry entries sliced into per-event blocks. Top-level
 *  keys sit at exactly two-space indent — `key: {` or `"dotted.key": {`.
 *  Scalar fields are declared before each entry's function fields, so
 *  the slice up to the next key holds them. */
function backendRegistryEntries(): Map<
  string,
  { requiresAction: boolean; semanticRole: string }
> {
  const src = readFileSync(BACKEND_REGISTRY_PATH, 'utf-8');
  const start = src.indexOf('NOTIFICATION_EVENT_REGISTRY');
  const end = src.indexOf('const DEFAULT_METADATA', start);
  const body = src.slice(start, end > start ? end : undefined);
  const keyRe = /^ {2}("?)([A-Za-z_][\w.]*)\1: \{\s*$/gm;
  const marks = [...body.matchAll(keyRe)];
  const out = new Map<string, { requiresAction: boolean; semanticRole: string }>();
  for (let i = 0; i < marks.length; i += 1) {
    const block = body.slice(marks[i].index, marks[i + 1]?.index ?? body.length);
    out.set(marks[i][2], {
      requiresAction: /requiresAction:\s*true/.test(block),
      semanticRole: /semanticRole:\s*"(\w+)"/.exec(block)?.[1] ?? '?',
    });
  }
  return out;
}

const backendEntries = backendRegistryEntries();

const backendActionableTypes = () =>
  new Set([...backendEntries].filter(([, v]) => v.requiresAction).map(([k]) => k));
const backendSocialTypes = () =>
  new Set([...backendEntries].filter(([, v]) => v.semanticRole === 'social').map(([k]) => k));

const enActions = (
  JSON.parse(readFileSync(MOBILE_EN_PATH, 'utf-8')) as {
    notifications: { actions: Record<string, string> };
  }
).notifications.actions;

/** eventType → the mobile actions.* key its quiet affordance reads. */
const LABEL_CASES: ReadonlyArray<readonly [string, string]> = [
  ['dispatch_extension_proposed', 'respond'],
  ['order_verification_decision_required', 'reviewReport'],
  ['coown_verification_demanded', 'respond'],
  ['live_outbid', 'bidAgain'],
  // Auction rows own their labels on mobile (AuctionNotificationRow's
  // visual.actionLabel — resolveCardActionLabel is never consulted).
  ['auction_outbid', 'bidAgain'],
  ['auction_won', 'completePurchase'],
  ['auction_ending_soon', 'placeBid'],
  ['auction_started', 'placeBid'],
  ['offer_created', 'reviewOffer'],
  ['offer_countered', 'reviewOffer'],
  ['offer_accepted', 'completeCheckout'],
  ['support.information_requested', 'reply'],
  ['support.appeal_requested', 'reply'],
  ['scheduled_publication_blocked', 'review'],
  ['scheduled_publication_failed', 'review'],
  ['resolution_opened', 'respond'],
  ['resolution_status_changed', 'respond'],
  ['support_case_opened', 'respond'],
];

describe('notification actionability parity', () => {
  it('parses a plausible backend registry', () => {
    expect(backendEntries.size).toBeGreaterThanOrEqual(60);
    expect(backendActionableTypes().size).toBeGreaterThanOrEqual(15);
  });

  it('ACTIONABLE_EVENT_TYPES mirrors the backend requiresAction set', () => {
    expect([...ACTIONABLE_EVENT_TYPES].sort()).toEqual(
      [...backendActionableTypes()].sort(),
    );
  });

  it('SOCIAL_EVENT_TYPES mirrors the backend social-role set', () => {
    expect([...SOCIAL_EVENT_TYPES].sort()).toEqual(
      [...backendSocialTypes()].sort(),
    );
  });

  it.each(LABEL_CASES)('%s reads the mobile "%s" label', (eventType, actionKey) => {
    expect(actionLabelFor(eventType, undefined)).toBe(enActions[actionKey]);
  });

  it('a SellerFulfilment route overrides the per-type label', () => {
    expect(
      actionLabelFor('order_dispatch_sla_breach', { screen: 'SellerFulfilment' }),
    ).toBe(enActions.dispatchNow);
  });

  it('unmapped actionable events fall back to View', () => {
    expect(actionLabelFor('order_dispatch_sla_breach', undefined)).toBe(
      enActions.view,
    );
  });
});
