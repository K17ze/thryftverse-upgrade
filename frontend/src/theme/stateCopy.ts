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
 *   `resolveVariantCopy(variant, t)`
 *                   the one generic resolution path; `namespaceT` callers and
 *                   the legacy flagship registry both use it.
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
 * partial/conflict/stale/halted/restricted/thin); their wording belongs to the
 * surface rendering them, not to a generic entry. Their `VARIANT_COPY` entries are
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
   * exists per surface, which is more specific than a generic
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
 * headline/body: their wording belongs to the surface rendering them.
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
