/**
 * State copy registry — the single source of truth for loading / empty /
 * error / offline / unavailable / partial / conflict copy across Thryftverse.
 *
 * Design principles (2026 empty-state research):
 *   - Empty states are product surfaces, not placeholders.
 *   - Three empty-state families need different treatment:
 *       firstUse  — show the space, explain it, one primary action.
 *       cleared   — acknowledge the achievement, do not apologize.
 *       error     — explain why it is empty, offer recovery.
 *   - Never leave a dead end — every state offers one clear next step.
 *   - Preserve the working context (list name, filters, scope, query).
 *   - Copy is short, factual and action-oriented. No AI tone
 *     (no "✨", "Oops!", "Uh oh", "Whoops"). No exclamation marks in
 *     headlines. Empty state ≠ error state — different copy for each.
 *
 * Two resolution paths exist:
 *   1. `getStateCopy(domain, variant, overrides?)` — legacy domain-keyed
 *      lookup. Kept for existing callers and as the generic fallback.
 *   2. `resolveStateCopy(variant, context, overrides?)` — context-aware
 *      lookup that picks a screen-specific first-use / cleared / error
 *      message and interpolates working context (query, permission, …).
 *      `FlagshipState` uses this when a `context` prop is supplied.
 *
 * The wording lives in the maintained catalogues: generic variants under
 * `stateCopy.variants.*` / `stateCopy.actions.*` (key table and icon
 * concepts in `theme/stateCopy.ts`) and the contextual domain / screen /
 * error-adjacent blocks under `stateCopy.contextual.*`. This module keeps
 * only the structure — which fields each variant names, the icon concepts,
 * and the resolution order — and resolves the words at call time.
 */
import { namespaceT } from '../../i18n/i18n';
import {
  resolveVariantCopy,
  type FlagshipStateVariant,
  type IconConcept,
} from '../../theme/stateCopy';

/**
 * The variants this surface renders. Derived from the canonical union in
 * `theme/stateCopy.ts`: the state vocabulary has one home now, and this alias
 * is the seven-variant subset `FlagshipState`'s icon records are exhaustive
 * over. Widening the surface to the full ten is a later wave.
 */
export type StateVariant = FlagshipStateVariant;

/**
 * Icon concepts used by state copy. Canonically defined in `theme/stateCopy`;
 * re-exported here so existing importers of this module keep working.
 */
export type { IconConcept };

export interface StateCopy {
  /** Short, factual headline. Never ends in an exclamation mark. */
  headline?: string;
  /** One sentence explaining why the surface is in this state. */
  body?: string;
  /** Label for the single primary next step. */
  actionLabel?: string;
  /** Semantic icon concept for the primary action / state glyph. */
  actionIcon?: IconConcept;
  /** Optional escape-hatch label (secondary action). */
  secondaryAction?: string;
  /** Optional icon concept for the secondary action. */
  secondaryActionIcon?: IconConcept;
  // ── Legacy aliases (backwards compatibility) ───────────────────────────
  /** @deprecated use `headline`. */
  title?: string;
  /** @deprecated use `body`. */
  subtitle?: string;
  /** @deprecated use `secondaryAction`. */
  secondaryActionLabel?: string;
}

export type Domain =
  | 'inbox' | 'chat' | 'discovery' | 'pdp' | 'checkout'
  | 'settings' | 'sellerHub' | 'analytics' | 'inventory'
  | 'orders' | 'wallet' | 'profile' | 'search' | 'generic';

// ---------------------------------------------------------------------------
// Screen keys — the surfaces that own a contextual empty-state voice.
// ---------------------------------------------------------------------------
export type ScreenKey =
  | 'homeFeed'
  | 'searchResults'
  | 'inbox'
  | 'myListings'
  | 'soldComps'
  | 'sellerHub'
  | 'orders'
  | 'offers'
  | 'watchlist'
  | 'reviews'
  | 'settingsNotifications'
  | 'checkoutCart';

/** Why an empty surface is empty. `firstUse` vs `cleared` need different copy. */
export type EmptyReason = 'firstUse' | 'cleared';

/** Why an error-adjacent empty surface is empty. */
export type ErrorReason = 'network' | 'permission' | 'rateLimited';

/**
 * Context carried by a state surface. When passed to `FlagshipState` (or
 * `resolveStateCopy`), it selects screen-specific copy and interpolates
 * working context so the message preserves the user's scope.
 */
export interface StateCopyContext {
  /** Screen that owns the empty state. Selects the contextual voice. */
  screen?: ScreenKey;
  /** Distinguishes first-use from cleared for empty states. */
  emptyReason?: EmptyReason;
  /** Selects an error-adjacent message for error/offline variants. */
  errorReason?: ErrorReason;
  /** Active search query (search results). Preserves working context. */
  query?: string;
  /** Permission name (error-adjacent permission state). */
  permission?: string;
  /** Feature blocked by the missing permission. */
  feature?: string;
  /** Human-readable screen name for generic network errors. */
  screenLabel?: string;
}

// ---------------------------------------------------------------------------
// Generic copy — the last-resort fallback. The strings live in the catalogues
// (`stateCopy.variants.*`), so a German user reads German and a Japanese user
// reads Japanese on every surface that does not name a more specific context.
// The variant vocabulary and the keys are owned by `theme/stateCopy.ts`; this
// module keeps only the translation call and the contextual English blocks
// below, which the next wave migrates into the same catalogue.
// ---------------------------------------------------------------------------

/**
 * Resolve the generic copy for a variant from the catalogues, at call time.
 *
 * Called from a plain module, not a component, so it uses `namespaceT` rather
 * than a translation hook: the active language is read when the copy is asked
 * for, not when this module is imported. i18next falls back to English only
 * for a language that is genuinely missing the string.
 *
 * Delegates to `resolveVariantCopy` so there is one variant→key table in the
 * app (`theme/stateCopy.ts`), not two.
 */
export function genericStateCopy(variant: StateVariant): StateCopy {
  const resolved = resolveVariantCopy(variant, namespaceT('stateCopy'));
  return {
    headline: resolved.headline,
    body: resolved.body,
    actionLabel: resolved.actionLabel,
    actionIcon: resolved.actionIcon,
    secondaryAction: resolved.secondaryAction,
    secondaryActionIcon: resolved.secondaryActionIcon,
  };
}

// ---------------------------------------------------------------------------
// Contextual copy — structure and icon concepts live here; the words live in
// the `stateCopy.contextual.*` catalogue entries so every shipped language can
// answer them. Field presence is part of the contract: a variant that names a
// subset of fields gets exactly that subset (no generic field fallback).
// ---------------------------------------------------------------------------

interface ContextualCopySpec {
  headlineKey?: string;
  bodyKey?: string;
  actionLabelKey?: string;
  actionIcon?: IconConcept;
  secondaryActionKey?: string;
  secondaryActionIcon?: IconConcept;
}

// ---------------------------------------------------------------------------
// Domain copy — legacy domain-keyed entries, refined for tone and next-step.
// Used by `getStateCopy` and as the fallback when no screen context is given.
// Words live in `stateCopy.contextual.domains.*`.
// ---------------------------------------------------------------------------
const DOMAIN_COPY: Record<Domain, Partial<Record<StateVariant, ContextualCopySpec>>> = {
  inbox: {
    empty: { headlineKey: 'contextual.domains.inbox.empty.headline', bodyKey: 'contextual.domains.inbox.empty.body', actionLabelKey: 'contextual.domains.inbox.empty.actionLabel', actionIcon: 'chat' },
    error: { headlineKey: 'contextual.domains.inbox.error.headline', bodyKey: 'contextual.domains.inbox.error.body', actionLabelKey: 'contextual.domains.inbox.error.actionLabel', actionIcon: 'wifi' },
    offline: { headlineKey: 'contextual.domains.inbox.offline.headline', bodyKey: 'contextual.domains.inbox.offline.body', actionLabelKey: 'contextual.domains.inbox.offline.actionLabel', actionIcon: 'wifi' },
  },
  chat: {
    empty: { headlineKey: 'contextual.domains.chat.empty.headline', bodyKey: 'contextual.domains.chat.empty.body', actionLabelKey: 'contextual.domains.chat.empty.actionLabel', actionIcon: 'chat' },
    error: { headlineKey: 'contextual.domains.chat.error.headline', bodyKey: 'contextual.domains.chat.error.body', actionLabelKey: 'contextual.domains.chat.error.actionLabel', actionIcon: 'wifi' },
    offline: { headlineKey: 'contextual.domains.chat.offline.headline', bodyKey: 'contextual.domains.chat.offline.body' },
  },
  discovery: {
    empty: { headlineKey: 'contextual.domains.discovery.empty.headline', bodyKey: 'contextual.domains.discovery.empty.body', actionLabelKey: 'contextual.domains.discovery.empty.actionLabel', secondaryActionKey: 'contextual.domains.discovery.empty.secondaryAction', actionIcon: 'search', secondaryActionIcon: 'search' },
    error: { headlineKey: 'contextual.domains.discovery.error.headline', bodyKey: 'contextual.domains.discovery.error.body', actionLabelKey: 'contextual.domains.discovery.error.actionLabel', actionIcon: 'wifi' },
    loading: {  },
  },
  pdp: {
    error: { headlineKey: 'contextual.domains.pdp.error.headline', bodyKey: 'contextual.domains.pdp.error.body', actionLabelKey: 'contextual.domains.pdp.error.actionLabel', actionIcon: 'refresh' },
    unavailable: { headlineKey: 'contextual.domains.pdp.unavailable.headline', bodyKey: 'contextual.domains.pdp.unavailable.body', actionLabelKey: 'contextual.domains.pdp.unavailable.actionLabel', actionIcon: 'search' },
  },
  checkout: {
    empty: { headlineKey: 'contextual.domains.checkout.empty.headline', bodyKey: 'contextual.domains.checkout.empty.body', actionLabelKey: 'contextual.domains.checkout.empty.actionLabel', actionIcon: 'bag' },
    error: { headlineKey: 'contextual.domains.checkout.error.headline', bodyKey: 'contextual.domains.checkout.error.body', actionLabelKey: 'contextual.domains.checkout.error.actionLabel', actionIcon: 'refresh' },
    offline: { headlineKey: 'contextual.domains.checkout.offline.headline', bodyKey: 'contextual.domains.checkout.offline.body', actionLabelKey: 'contextual.domains.checkout.offline.actionLabel', actionIcon: 'wifi' },
  },
  settings: {
    empty: { headlineKey: 'contextual.domains.settings.empty.headline', bodyKey: 'contextual.domains.settings.empty.body', actionLabelKey: 'contextual.domains.settings.empty.actionLabel', actionIcon: 'bell' },
    error: { headlineKey: 'contextual.domains.settings.error.headline', bodyKey: 'contextual.domains.settings.error.body', actionLabelKey: 'contextual.domains.settings.error.actionLabel', actionIcon: 'refresh' },
  },
  sellerHub: {
    empty: { headlineKey: 'contextual.domains.sellerHub.empty.headline', bodyKey: 'contextual.domains.sellerHub.empty.body', actionLabelKey: 'contextual.domains.sellerHub.empty.actionLabel', actionIcon: 'store' },
    error: { headlineKey: 'contextual.domains.sellerHub.error.headline', bodyKey: 'contextual.domains.sellerHub.error.body', actionLabelKey: 'contextual.domains.sellerHub.error.actionLabel', actionIcon: 'refresh' },
  },
  analytics: {
    empty: { headlineKey: 'contextual.domains.analytics.empty.headline', bodyKey: 'contextual.domains.analytics.empty.body', actionLabelKey: 'contextual.domains.analytics.empty.actionLabel', actionIcon: 'chart' },
    error: { headlineKey: 'contextual.domains.analytics.error.headline', bodyKey: 'contextual.domains.analytics.error.body', actionLabelKey: 'contextual.domains.analytics.error.actionLabel', actionIcon: 'refresh' },
    partial: { headlineKey: 'contextual.domains.analytics.partial.headline', bodyKey: 'contextual.domains.analytics.partial.body', actionLabelKey: 'contextual.domains.analytics.partial.actionLabel', actionIcon: 'refresh' },
  },
  inventory: {
    empty: { headlineKey: 'contextual.domains.inventory.empty.headline', bodyKey: 'contextual.domains.inventory.empty.body', actionLabelKey: 'contextual.domains.inventory.empty.actionLabel', actionIcon: 'camera' },
    error: { headlineKey: 'contextual.domains.inventory.error.headline', bodyKey: 'contextual.domains.inventory.error.body', actionLabelKey: 'contextual.domains.inventory.error.actionLabel', actionIcon: 'refresh' },
  },
  orders: {
    empty: { headlineKey: 'contextual.domains.orders.empty.headline', bodyKey: 'contextual.domains.orders.empty.body', actionLabelKey: 'contextual.domains.orders.empty.actionLabel', actionIcon: 'bag' },
    error: { headlineKey: 'contextual.domains.orders.error.headline', bodyKey: 'contextual.domains.orders.error.body', actionLabelKey: 'contextual.domains.orders.error.actionLabel', actionIcon: 'refresh' },
  },
  wallet: {
    empty: { headlineKey: 'contextual.domains.wallet.empty.headline', bodyKey: 'contextual.domains.wallet.empty.body', actionLabelKey: 'contextual.domains.wallet.empty.actionLabel', actionIcon: 'store' },
    error: { headlineKey: 'contextual.domains.wallet.error.headline', bodyKey: 'contextual.domains.wallet.error.body', actionLabelKey: 'contextual.domains.wallet.error.actionLabel', actionIcon: 'refresh' },
  },
  profile: {
    empty: { headlineKey: 'contextual.domains.profile.empty.headline', bodyKey: 'contextual.domains.profile.empty.body', actionLabelKey: 'contextual.domains.profile.empty.actionLabel', actionIcon: 'search' },
    error: { headlineKey: 'contextual.domains.profile.error.headline', bodyKey: 'contextual.domains.profile.error.body', actionLabelKey: 'contextual.domains.profile.error.actionLabel', actionIcon: 'refresh' },
  },
  search: {
    empty: { headlineKey: 'contextual.domains.search.empty.headline', bodyKey: 'contextual.domains.search.empty.body', actionLabelKey: 'contextual.domains.search.empty.actionLabel', actionIcon: 'search' },
    error: { headlineKey: 'contextual.domains.search.error.headline', bodyKey: 'contextual.domains.search.error.body', actionLabelKey: 'contextual.domains.search.error.actionLabel', actionIcon: 'refresh' },
  },
  generic: {
  },
};

// ---------------------------------------------------------------------------
// Screen-specific empty states — first-use vs cleared.
// These are the contextual, anti-generic messages. Each preserves the
// working context and offers one clear next step. Words live in
// `stateCopy.contextual.screens.*`.
// ---------------------------------------------------------------------------
const SCREEN_EMPTY_COPY: Record<ScreenKey, { firstUse: ContextualCopySpec; cleared: ContextualCopySpec }> = {
  homeFeed: {
    firstUse: { headlineKey: 'contextual.screens.homeFeed.firstUse.headline', bodyKey: 'contextual.screens.homeFeed.firstUse.body', actionLabelKey: 'contextual.screens.homeFeed.firstUse.actionLabel', secondaryActionKey: 'contextual.screens.homeFeed.firstUse.secondaryAction', actionIcon: 'search', secondaryActionIcon: 'search' },
    cleared: { headlineKey: 'contextual.screens.homeFeed.cleared.headline', bodyKey: 'contextual.screens.homeFeed.cleared.body', actionLabelKey: 'contextual.screens.homeFeed.cleared.actionLabel', actionIcon: 'search' },
  },
  searchResults: {
    firstUse: { headlineKey: 'contextual.screens.searchResults.firstUse.headline', bodyKey: 'contextual.screens.searchResults.firstUse.body', actionLabelKey: 'contextual.screens.searchResults.firstUse.actionLabel', actionIcon: 'search' },
    cleared: { headlineKey: 'contextual.screens.searchResults.cleared.headline', bodyKey: 'contextual.screens.searchResults.cleared.body', actionLabelKey: 'contextual.screens.searchResults.cleared.actionLabel', secondaryActionKey: 'contextual.screens.searchResults.cleared.secondaryAction', actionIcon: 'search', secondaryActionIcon: 'search' },
  },
  inbox: {
    firstUse: { headlineKey: 'contextual.screens.inbox.firstUse.headline', bodyKey: 'contextual.screens.inbox.firstUse.body', actionLabelKey: 'contextual.screens.inbox.firstUse.actionLabel', actionIcon: 'chat' },
    cleared: { headlineKey: 'contextual.screens.inbox.cleared.headline', bodyKey: 'contextual.screens.inbox.cleared.body', actionLabelKey: 'contextual.screens.inbox.cleared.actionLabel', actionIcon: 'chat' },
  },
  myListings: {
    firstUse: { headlineKey: 'contextual.screens.myListings.firstUse.headline', bodyKey: 'contextual.screens.myListings.firstUse.body', actionLabelKey: 'contextual.screens.myListings.firstUse.actionLabel', actionIcon: 'camera' },
    cleared: { headlineKey: 'contextual.screens.myListings.cleared.headline', bodyKey: 'contextual.screens.myListings.cleared.body', actionLabelKey: 'contextual.screens.myListings.cleared.actionLabel', actionIcon: 'camera' },
  },
  soldComps: {
    firstUse: { headlineKey: 'contextual.screens.soldComps.firstUse.headline', bodyKey: 'contextual.screens.soldComps.firstUse.body', actionLabelKey: 'contextual.screens.soldComps.firstUse.actionLabel', actionIcon: 'tag' },
    cleared: { headlineKey: 'contextual.screens.soldComps.cleared.headline', bodyKey: 'contextual.screens.soldComps.cleared.body', actionLabelKey: 'contextual.screens.soldComps.cleared.actionLabel', actionIcon: 'tag' },
  },
  sellerHub: {
    firstUse: { headlineKey: 'contextual.screens.sellerHub.firstUse.headline', bodyKey: 'contextual.screens.sellerHub.firstUse.body', actionLabelKey: 'contextual.screens.sellerHub.firstUse.actionLabel', actionIcon: 'store' },
    cleared: { headlineKey: 'contextual.screens.sellerHub.cleared.headline', bodyKey: 'contextual.screens.sellerHub.cleared.body', actionLabelKey: 'contextual.screens.sellerHub.cleared.actionLabel', actionIcon: 'store' },
  },
  orders: {
    firstUse: { headlineKey: 'contextual.screens.orders.firstUse.headline', bodyKey: 'contextual.screens.orders.firstUse.body', actionLabelKey: 'contextual.screens.orders.firstUse.actionLabel', actionIcon: 'bag' },
    cleared: { headlineKey: 'contextual.screens.orders.cleared.headline', bodyKey: 'contextual.screens.orders.cleared.body', actionLabelKey: 'contextual.screens.orders.cleared.actionLabel', actionIcon: 'refresh' },
  },
  offers: {
    firstUse: { headlineKey: 'contextual.screens.offers.firstUse.headline', bodyKey: 'contextual.screens.offers.firstUse.body', actionLabelKey: 'contextual.screens.offers.firstUse.actionLabel', actionIcon: 'tag' },
    cleared: { headlineKey: 'contextual.screens.offers.cleared.headline', bodyKey: 'contextual.screens.offers.cleared.body', actionLabelKey: 'contextual.screens.offers.cleared.actionLabel', actionIcon: 'tag' },
  },
  watchlist: {
    firstUse: { headlineKey: 'contextual.screens.watchlist.firstUse.headline', bodyKey: 'contextual.screens.watchlist.firstUse.body', actionLabelKey: 'contextual.screens.watchlist.firstUse.actionLabel', actionIcon: 'bookmark' },
    cleared: { headlineKey: 'contextual.screens.watchlist.cleared.headline', bodyKey: 'contextual.screens.watchlist.cleared.body', actionLabelKey: 'contextual.screens.watchlist.cleared.actionLabel', actionIcon: 'bookmark' },
  },
  reviews: {
    firstUse: { headlineKey: 'contextual.screens.reviews.firstUse.headline', bodyKey: 'contextual.screens.reviews.firstUse.body', actionLabelKey: 'contextual.screens.reviews.firstUse.actionLabel', actionIcon: 'star' },
    cleared: { headlineKey: 'contextual.screens.reviews.cleared.headline', bodyKey: 'contextual.screens.reviews.cleared.body', actionLabelKey: 'contextual.screens.reviews.cleared.actionLabel', actionIcon: 'star' },
  },
  settingsNotifications: {
    firstUse: { headlineKey: 'contextual.screens.settingsNotifications.firstUse.headline', bodyKey: 'contextual.screens.settingsNotifications.firstUse.body', actionLabelKey: 'contextual.screens.settingsNotifications.firstUse.actionLabel', actionIcon: 'bell' },
    cleared: { headlineKey: 'contextual.screens.settingsNotifications.cleared.headline', bodyKey: 'contextual.screens.settingsNotifications.cleared.body', actionLabelKey: 'contextual.screens.settingsNotifications.cleared.actionLabel', actionIcon: 'bell' },
  },
  checkoutCart: {
    firstUse: { headlineKey: 'contextual.screens.checkoutCart.firstUse.headline', bodyKey: 'contextual.screens.checkoutCart.firstUse.body', actionLabelKey: 'contextual.screens.checkoutCart.firstUse.actionLabel', actionIcon: 'bag' },
    cleared: { headlineKey: 'contextual.screens.checkoutCart.cleared.headline', bodyKey: 'contextual.screens.checkoutCart.cleared.body', actionLabelKey: 'contextual.screens.checkoutCart.cleared.actionLabel', actionIcon: 'bag' },
  },
};

// ---------------------------------------------------------------------------
// Error-adjacent states — explain why it is empty and offer recovery.
// Distinct from the generic error copy: these name the cause. Words live in
// `stateCopy.contextual.errors.*`.
// ---------------------------------------------------------------------------
const ERROR_COPY: Record<ErrorReason, ContextualCopySpec> = {
  network: { headlineKey: 'contextual.errors.network.headline', bodyKey: 'contextual.errors.network.body', actionLabelKey: 'contextual.errors.network.actionLabel', actionIcon: 'wifi' },
  permission: { headlineKey: 'contextual.errors.permission.headline', bodyKey: 'contextual.errors.permission.body', actionLabelKey: 'contextual.errors.permission.actionLabel', actionIcon: 'lock' },
  rateLimited: { headlineKey: 'contextual.errors.rateLimited.headline', bodyKey: 'contextual.errors.rateLimited.body', actionLabelKey: 'contextual.errors.rateLimited.actionLabel', actionIcon: 'clock' },
};

// ---------------------------------------------------------------------------
// Resolution helpers
// ---------------------------------------------------------------------------

/**
 * Legacy domain-keyed lookup. Returns domain-specific copy when available,
 * falling back to generic copy. Explicit overrides always win.
 *
 * Prefer `resolveStateCopy` for new contextual surfaces.
 */
/** Resolve a contextual spec into display copy at call time. Field presence is
 * part of the contract — a spec that names a subset of fields yields exactly that
 * subset, with no generic field fallback. `actionIcon`/`secondaryActionIcon` are
 * icon concepts, not words, so they pass through untranslated. */
function specCopy(spec: ContextualCopySpec, t: ReturnType<typeof namespaceT>): StateCopy {
  const out: StateCopy = {};
  if (spec.headlineKey) out.headline = t(spec.headlineKey);
  if (spec.bodyKey) out.body = t(spec.bodyKey);
  if (spec.actionLabelKey) out.actionLabel = t(spec.actionLabelKey);
  if (spec.actionIcon) out.actionIcon = spec.actionIcon;
  if (spec.secondaryActionKey) out.secondaryAction = t(spec.secondaryActionKey);
  if (spec.secondaryActionIcon) out.secondaryActionIcon = spec.secondaryActionIcon;
  return out;
}

/**
 * Legacy domain-keyed lookup. Returns domain-specific copy when available,
 * falling back to generic copy. Explicit overrides always win.
 *
 * Prefer `resolveStateCopy` for new contextual surfaces.
 */
export function getStateCopy(
  domain: Domain,
  variant: StateVariant,
  overrides?: Partial<StateCopy>,
): StateCopy {
  const t = namespaceT('stateCopy');
  const spec = DOMAIN_COPY[domain]?.[variant];
  const base = spec ? specCopy(spec, t) : genericStateCopy(variant);
  return mergeCopy(base, overrides);
}

/**
 * Context-aware lookup. Selects a screen-specific first-use / cleared /
 * error-adjacent message, interpolates working context (query, permission,
 * screen label), and applies overrides.
 *
 * Resolution order for empty states:
 *   1. Screen-specific first-use / cleared copy (when `context.screen` is set).
 *   2. Generic copy for the variant (the catalogues answer in the running language).
 *
 * Resolution order for error / offline states:
 *   1. Error-adjacent copy for `context.errorReason`.
 *   2. Generic copy for the variant.
 */
export function resolveStateCopy(
  variant: StateVariant,
  context: StateCopyContext = {},
  overrides?: Partial<StateCopy>,
): StateCopy {
  const t = namespaceT('stateCopy');

  if (variant === 'empty' && context.screen) {
    const screenCopy = SCREEN_EMPTY_COPY[context.screen];
    if (screenCopy) {
      const reason: EmptyReason = context.emptyReason ?? 'firstUse';
      const spec = screenCopy[reason] ?? screenCopy.firstUse;
      const base = specCopy(spec, t);
      // Search-results cleared state surfaces the active query in the headline.
      if (context.screen === 'searchResults' && reason === 'cleared' && context.query !== undefined) {
        base.headline = t('contextual.screens.searchResults.cleared.headlineWithQuery', { query: context.query });
      }
      return mergeCopy(base, overrides);
    }
  }

  if ((variant === 'error' || variant === 'offline') && context.errorReason) {
    const spec = ERROR_COPY[context.errorReason];
    if (spec) {
      const base = specCopy(spec, t);
      // Permission error surfaces the permission + feature it names.
      if (context.errorReason === 'permission') {
        const permission = context.permission ?? t('contextual.errors.permission.fallbackPermission');
        const feature = context.feature ?? t('contextual.errors.permission.fallbackFeature');
        base.headline = t('contextual.errors.permission.headlineWithPermission', { permission });
        base.body = t('contextual.errors.permission.bodyWithFeature', { feature });
      // Network error surfaces the screen name when provided.
      } else if (context.errorReason === 'network' && context.screenLabel !== undefined) {
        base.headline = t('contextual.errors.network.headlineWithScreen', { screen: context.screenLabel });
      }
      return mergeCopy(base, overrides);
    }
  }

  // No contextual match — fall back to the generic copy for the variant, which
  // the catalogues answer in the language the app is running in.
  return mergeCopy(genericStateCopy(variant), overrides);
}

/** Merge two StateCopy records; non-undefined values in `over` win. */
function mergeCopy(base: StateCopy, over?: Partial<StateCopy>): StateCopy {
  if (!over) return { ...base };
  const out: StateCopy = { ...base };
  (Object.keys(over) as (keyof StateCopy)[]).forEach((key) => {
    const v = over[key];
    if (v !== undefined) {
      (out as Record<string, unknown>)[key] = v;
    }
  });
  return out;
}
