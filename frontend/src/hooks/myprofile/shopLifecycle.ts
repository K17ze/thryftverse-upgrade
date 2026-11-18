import type { StorefrontStatus } from '../../services/storefrontApi';

/**
 * Shop lifecycle view-model — the mobile counterpart of the web
 * seller-hub storefront status grammar (web
 * components/seller/storefront/StorefrontPrimitives.STATUS_COPY +
 * StorefrontStatusBanner). Pure functions so the publish gate and copy
 * are unit-testable without rendering the screen.
 *
 * Backend contract (routes/storefronts.ts):
 *  - publish  — POST /storefronts/me/publish, If-Match = current revision;
 *               422 EMPTY_STOREFRONT when the shop has no sections AND no
 *               featured listings.
 *  - pause    — POST /storefronts/me/pause, published → paused only.
 *  - rollback — POST /storefronts/me/rollback, published → draft only.
 */

export interface ShopLifecycleSnapshot {
  status: StorefrontStatus;
  /** Optimistic-lock revision — publish sends it as If-Match. */
  revision: number;
  /** Saved storefront sections — mobile has no section editor, so this is
   *  almost always 0 on device; sections can still exist from web edits. */
  sectionCount: number;
  /** Saved featured/pinned listing count. `null` = the server omitted the
   *  pin list — treat as unknown, NOT as empty (never block on a guess). */
  featuredCount: number | null;
}

/** Status badge + helper line copy lives in `profile.edit.shop.status.*`
 *  (en.json) — the screen resolves it through t() so the vocabulary
 *  localizes. Web keeps its English banner copy in StorefrontPrimitives. */

/** Build the snapshot from a GET /storefronts/me owner response. */
export function snapshotShopLifecycle(sf: {
  status: StorefrontStatus;
  revision: number;
  sections?: ReadonlyArray<unknown> | null;
  featuredListingIds?: ReadonlyArray<string> | null;
}): ShopLifecycleSnapshot {
  return {
    status: sf.status,
    revision: sf.revision,
    sectionCount: Array.isArray(sf.sections) ? sf.sections.length : 0,
    featuredCount:
      sf.featuredListingIds == null ? null : sf.featuredListingIds.length,
  };
}

export type ShopPublishBlock = 'unsaved_changes' | 'empty_shop';

/**
 * Why Publish is unavailable, in display priority order — mirrors the web
 * banner's gate (dirty → save first; nothing pinnable → can't go live).
 * Returns null when publishing may proceed; the backend remains the
 * authority (EMPTY_STOREFRONT / STALE_REVISION still surface as errors).
 *
 * `empty_shop` is only reported when emptiness is KNOWN: zero sections and
 * a reported-zero pin list. An unknown pin list never blocks — a stale
 * 422 is more honest than a wrong client-side refusal.
 */
export function shopPublishBlock(
  snapshot: ShopLifecycleSnapshot | null,
  hasUnsavedShopEdits: boolean,
): ShopPublishBlock | null {
  if (hasUnsavedShopEdits) return 'unsaved_changes';
  if (
    snapshot &&
    snapshot.sectionCount === 0 &&
    snapshot.featuredCount === 0
  ) {
    return 'empty_shop';
  }
  return null;
}

/** Publish-block copy lives in `profile.edit.shop.block.*` (en.json) —
 *  the screen resolves `edit.shop.block.${block}` through t(). */
