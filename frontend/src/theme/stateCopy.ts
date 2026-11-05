/**
 * State copy — the one state vocabulary.
 *
 * Two registries shipped the same idea twice and disagreed on three of seven
 * states (§7 of `docs/design-dna/audit/tokens.md`):
 *
 *   theme/stateCopyRegistry.ts          loading empty emptyFiltered error
 *                                       offline stale permissionDenied   (1 consumer)
 *   components/flagship/stateCopyRegistry.ts
 *                                       loading empty error offline
 *                                       unavailable partial conflict     (3 consumers)
 *
 * Four states agree, each registry owns three the other does not, and a surface
 * that switched registries silently changed its state model. This module owns
 * the union — ten variants, one entry per variant — so the vocabulary is one
 * thing before the copy beneath it is migrated.
 *
 * ── What is in here, and what is deliberately not ─────────────────────────
 *   `VARIANT_COPY`  ten entries, one per variant, holding catalogue keys
 *                   (`stateCopy.variants.*` / `stateCopy.actions.*`) and icon
 *                   concepts. No English strings.
 *   `SURFACE_COPY`  the per-surface i18n keys the theme registry used
 *                   (`conversations.loading`, …), unchanged in wording.
 *   `resolveVariantCopy(variant, t)`
 *                   the one generic resolution path; `namespaceT` callers and
 *                   the legacy flagship registry both use it.
 *   `getStateCopy` / `useStateCopy`
 *                   the surface resolution path `StateCopyView` already used,
 *                   moved here so its old module can be a re-export.
 *
 * Not moved here yet, on purpose: the flagship registry's 14 domain blocks and
 * 12 screen blocks of contextual English (`DOMAIN_COPY`, `SCREEN_EMPTY_COPY`,
 * `ERROR_COPY`). Those are the next wave's i18n migration — moving them now
 * without catalogue keys would either copy English into the theme layer or
 * invent translations that do not exist. The flagship registry keeps them and
 * delegates its variant vocabulary and generic copy to this module, so there is
 * one source of truth for the state model and one for its generic voice.
 *
 * `emptyFiltered` and `permissionDenied` have no generic catalogue entry
 * (`stateCopy.variants.*` carries loading/empty/error/offline/unavailable/
 * partial/conflict/stale/halted/restricted/thin); their wording is per surface
 * and therefore lives in `SURFACE_COPY`. Their `VARIANT_COPY` entries are
 * marked `surfaceScoped` rather than pointing at a generic string that would
 * say something else.
 */

import { useAppTranslation } from '../i18n/useAppTranslation';

// ── Icon concepts ──────────────────────────────────────────────────────────

/**
 * Icon concepts used by state copy. Semantic concepts, not raw glyph names —
 * `FlagshipState` maps each concept to a concrete Ionicons outline glyph so the
 * icon family stays consistent (AGENTS §4 icon grammar).
 */
export type IconConcept =
  | 'search'
  | 'camera'
  | 'chat'
  | 'bookmark'
  | 'archive'
  | 'store'
  | 'chart'
  | 'bag'
  | 'tag'
  | 'star'
  | 'bell'
  | 'wifi'
  | 'lock'
  | 'clock'
  | 'image'
  | 'sync'
  | 'alert'
  | 'refresh'
  | 'back';

// ── The vocabulary ─────────────────────────────────────────────────────────

/**
 * Every state the product can render. The superset of both registries.
 *
 * - `emptyFiltered`, `stale`, `permissionDenied` came from `theme/stateCopyRegistry.ts`.
 * - `unavailable`, `partial`, `conflict` came from `components/flagship/stateCopyRegistry.ts`.
 */
export type StateVariant =
  | 'loading'
  | 'empty'
  | 'emptyFiltered'
  | 'error'
  | 'offline'
  | 'stale'
  | 'permissionDenied'
  | 'unavailable'
  | 'partial'
  | 'conflict';

/**
 * The variants the flagship state surface renders today. Derived from the
 * canonical union, never re-declared: `FlagshipState`'s `Record<StateVariant, …>`
 * icon tables stay exhaustive at seven until that surface widens to ten.
 */
export type FlagshipStateVariant = Extract<
  StateVariant,
  'loading' | 'empty' | 'error' | 'offline' | 'unavailable' | 'partial' | 'conflict'
>;

/**
 * The variants `StateCopyView` renders today. Derived for the same reason as
 * `FlagshipStateVariant`: the renderer's icon table is a seven-entry record.
 */
export type SurfaceStateVariant = Extract<
  StateVariant,
  'loading' | 'empty' | 'emptyFiltered' | 'error' | 'offline' | 'stale' | 'permissionDenied'
>;

/** The name `StateCopyView` imports. @deprecated use `SurfaceStateVariant`. */
export type StateCopyState = SurfaceStateVariant;

// ── Variant copy ───────────────────────────────────────────────────────────

/**
 * Catalogue references for one variant's generic voice. Every field is an i18n
 * key relative to the `stateCopy` namespace — no English lives here.
 */
export interface StateVariantCopy {
  /** `stateCopy.variants.<variant>.headline`. */
  headlineKey?: string;
  /** `stateCopy.variants.<variant>.body`. */
  bodyKey?: string;
  /** `stateCopy.actions.*` label for the single primary next step. */
  actionKey?: string;
  /** Semantic icon concept for the primary action / state glyph. */
  actionIcon?: IconConcept;
  /** Optional `stateCopy.actions.*` escape hatch (secondary action). */
  secondaryActionKey?: string;
  /** Semantic icon concept for the secondary action. */
  secondaryActionIcon?: IconConcept;
  /**
   * True when the catalogue has no generic wording for this variant: its copy
   * exists per surface in `SURFACE_COPY`, which is more specific than a generic
   * message. The resolver returns no headline/body for these rather than
   * inventing one.
   */
  surfaceScoped?: boolean;
}

/**
 * One entry per variant. The three legacy entries reproduce the flagship
 * registry's `GENERIC_KEYS` exactly (same keys, same icon concepts) so its
 * localisation contract is unchanged; the theme-only variants add the three
 * states it never had, plus `stale`, which the catalogue already carries.
 */
export const VARIANT_COPY: Record<StateVariant, StateVariantCopy> = {
  loading: {
    headlineKey: 'variants.loading.headline',
    bodyKey: 'variants.loading.body',
  },
  empty: {
    headlineKey: 'variants.empty.headline',
    bodyKey: 'variants.empty.body',
    actionKey: 'actions.refresh',
    actionIcon: 'refresh',
  },
  // Per-surface wording (`<surface>.emptyFiltered`); no generic catalogue entry.
  emptyFiltered: {
    actionKey: 'actions.clearFilters',
    actionIcon: 'search',
    surfaceScoped: true,
  },
  error: {
    headlineKey: 'variants.error.headline',
    bodyKey: 'variants.error.body',
    actionKey: 'actions.tryAgain',
    actionIcon: 'wifi',
  },
  offline: {
    headlineKey: 'variants.offline.headline',
    bodyKey: 'variants.offline.body',
    actionKey: 'actions.tryAgain',
    actionIcon: 'wifi',
  },
  stale: {
    headlineKey: 'variants.stale.headline',
    bodyKey: 'variants.stale.body',
    actionKey: 'actions.refresh',
    actionIcon: 'clock',
  },
  // Per-surface wording (`<surface>.permissionDenied`); no generic catalogue entry.
  permissionDenied: {
    actionIcon: 'lock',
    surfaceScoped: true,
  },
  unavailable: {
    headlineKey: 'variants.unavailable.headline',
    bodyKey: 'variants.unavailable.body',
    actionKey: 'actions.goBack',
    actionIcon: 'back',
  },
  partial: {
    headlineKey: 'variants.partial.headline',
    bodyKey: 'variants.partial.body',
    actionKey: 'actions.tryAgain',
    actionIcon: 'refresh',
  },
  conflict: {
    headlineKey: 'variants.conflict.headline',
    bodyKey: 'variants.conflict.body',
    actionKey: 'actions.refresh',
    actionIcon: 'refresh',
  },
};

/** Every variant, in declaration order — for tooling and contract tests. */
export const STATE_VARIANTS = Object.keys(VARIANT_COPY) as readonly StateVariant[];

// ── Generic resolution ─────────────────────────────────────────────────────

/**
 * The shape a translator must have here. Both `namespaceT('stateCopy')` (a
 * plain module) and a component's `t` satisfy it; taking the function rather
 * than reading i18n at import time is what lets the language be chosen when
 * the copy is asked for, not when the module loads.
 */
export type StateCopyTranslator = (key: string) => string;

/** A variant's copy with its catalogue keys resolved. */
export interface ResolvedVariantCopy {
  variant: StateVariant;
  headline?: string;
  body?: string;
  actionLabel?: string;
  actionIcon?: IconConcept;
  secondaryAction?: string;
  secondaryActionIcon?: IconConcept;
}

/**
 * Resolve a variant's generic copy through the given translator.
 *
 * Surface-scoped variants (`emptyFiltered`, `permissionDenied`) return no
 * headline/body: their wording is per surface, in `SURFACE_COPY`.
 */
export function resolveVariantCopy(
  variant: StateVariant,
  t: StateCopyTranslator,
): ResolvedVariantCopy {
  const entry = VARIANT_COPY[variant];
  return {
    variant,
    headline: entry.headlineKey ? t(entry.headlineKey) : undefined,
    body: entry.bodyKey ? t(entry.bodyKey) : undefined,
    actionLabel: entry.actionKey ? t(entry.actionKey) : undefined,
    actionIcon: entry.actionIcon,
    secondaryAction: entry.secondaryActionKey ? t(entry.secondaryActionKey) : undefined,
    secondaryActionIcon: entry.secondaryActionIcon,
  };
}

// ── Surface copy ───────────────────────────────────────────────────────────

/**
 * A surface's state copy. Each field is an i18n key relative to the `stateCopy`
 * namespace, exactly as the theme registry declared it.
 */
export interface StateCopyEntry {
  /** Registry key identifying this entry (e.g. "conversations"). */
  key: string;
  /** i18n key for the loading state message. */
  loading: string;
  /** i18n key for the empty state message. */
  empty: string;
  /** i18n key for the empty-after-filtering message. */
  emptyFiltered?: string;
  /** i18n key for the error state message. */
  error: string;
  /** i18n key for the error recovery action label. */
  errorRecovery?: string;
  /** i18n key for the offline state message. */
  offline?: string;
  /** i18n key for the stale data message. */
  stale?: string;
  /** i18n key for the permission denied message. */
  permissionDenied?: string;
}

/**
 * Per-surface copy. This is the theme registry's table, moved without changing
 * a single key: `messages` still has no `emptyFiltered`, `conversations` is
 * still the only surface with `permissionDenied`.
 */
const SURFACE_COPY: Record<string, StateCopyEntry> = {
  conversations: {
    key: 'conversations',
    loading: 'conversations.loading',
    empty: 'conversations.empty',
    emptyFiltered: 'conversations.emptyFiltered',
    error: 'conversations.error',
    errorRecovery: 'conversations.errorRecovery',
    offline: 'conversations.offline',
    stale: 'conversations.stale',
    permissionDenied: 'conversations.permissionDenied',
  },
  messages: {
    key: 'messages',
    loading: 'messages.loading',
    empty: 'messages.empty',
    error: 'messages.error',
    errorRecovery: 'messages.errorRecovery',
    offline: 'messages.offline',
    stale: 'messages.stale',
  },
  listings: {
    key: 'listings',
    loading: 'listings.loading',
    empty: 'listings.empty',
    emptyFiltered: 'listings.emptyFiltered',
    error: 'listings.error',
    errorRecovery: 'listings.errorRecovery',
    offline: 'listings.offline',
    stale: 'listings.stale',
  },
  inventory: {
    key: 'inventory',
    loading: 'inventory.loading',
    empty: 'inventory.empty',
    emptyFiltered: 'inventory.emptyFiltered',
    error: 'inventory.error',
    errorRecovery: 'inventory.errorRecovery',
    offline: 'inventory.offline',
    stale: 'inventory.stale',
  },
  orders: {
    key: 'orders',
    loading: 'orders.loading',
    empty: 'orders.empty',
    emptyFiltered: 'orders.emptyFiltered',
    error: 'orders.error',
    errorRecovery: 'orders.errorRecovery',
    offline: 'orders.offline',
    stale: 'orders.stale',
  },
  analytics: {
    key: 'analytics',
    loading: 'analytics.loading',
    empty: 'analytics.empty',
    emptyFiltered: 'analytics.emptyFiltered',
    error: 'analytics.error',
    errorRecovery: 'analytics.errorRecovery',
    offline: 'analytics.offline',
    stale: 'analytics.stale',
  },
  wallet: {
    key: 'wallet',
    loading: 'wallet.loading',
    empty: 'wallet.empty',
    emptyFiltered: 'wallet.emptyFiltered',
    error: 'wallet.error',
    errorRecovery: 'wallet.errorRecovery',
    offline: 'wallet.offline',
    stale: 'wallet.stale',
  },
  search: {
    key: 'search',
    loading: 'search.loading',
    empty: 'search.empty',
    emptyFiltered: 'search.emptyFiltered',
    error: 'search.error',
    errorRecovery: 'search.errorRecovery',
    offline: 'search.offline',
    stale: 'search.stale',
  },
  sellerHub: {
    key: 'sellerHub',
    loading: 'sellerHub.loading',
    empty: 'sellerHub.empty',
    emptyFiltered: 'sellerHub.emptyFiltered',
    error: 'sellerHub.error',
    errorRecovery: 'sellerHub.errorRecovery',
    offline: 'sellerHub.offline',
    stale: 'sellerHub.stale',
  },
  profile: {
    key: 'profile',
    loading: 'profile.loading',
    empty: 'profile.empty',
    emptyFiltered: 'profile.emptyFiltered',
    error: 'profile.error',
    errorRecovery: 'profile.errorRecovery',
    offline: 'profile.offline',
    stale: 'profile.stale',
  },
};

/**
 * Returns the state copy entry (i18n key references) for the given surface
 * key. Use for non-component access or when the raw keys are needed.
 */
export function getStateCopy(key: string): StateCopyEntry {
  const entry = SURFACE_COPY[key];
  if (!entry) {
    if (__DEV__) {
      console.warn(`[stateCopy] Unknown surface key: "${key}". Falling back to "conversations".`);
    }
    return SURFACE_COPY.conversations;
  }
  return entry;
}

/** A surface's copy with its i18n keys resolved to translated strings. */
export interface ResolvedStateCopy {
  /** Registry key. */
  key: string;
  /** Translated loading message. */
  loading: string;
  /** Translated empty state message. */
  empty: string;
  /** Translated empty-after-filtering message. */
  emptyFiltered?: string;
  /** Translated error message. */
  error: string;
  /** Translated error recovery action label. */
  errorRecovery?: string;
  /** Translated offline message. */
  offline?: string;
  /** Translated stale data message. */
  stale?: string;
  /** Translated permission denied message. */
  permissionDenied?: string;
}

/**
 * Returns translated state copy for the given surface key. Re-renders when the
 * locale changes.
 */
export function useStateCopy(key: string): ResolvedStateCopy {
  const { t } = useAppTranslation('stateCopy');
  const entry = getStateCopy(key);

  return {
    key: entry.key,
    loading: t(entry.loading),
    empty: t(entry.empty),
    emptyFiltered: entry.emptyFiltered ? t(entry.emptyFiltered) : undefined,
    error: t(entry.error),
    errorRecovery: entry.errorRecovery ? t(entry.errorRecovery) : undefined,
    offline: entry.offline ? t(entry.offline) : undefined,
    stale: entry.stale ? t(entry.stale) : undefined,
    permissionDenied: entry.permissionDenied ? t(entry.permissionDenied) : undefined,
  };
}

/** All valid surface keys. */
export const STATE_COPY_KEYS = Object.keys(SURFACE_COPY) as readonly string[];

/** Type-safe surface key. */
export type StateCopyKey = keyof typeof SURFACE_COPY;
