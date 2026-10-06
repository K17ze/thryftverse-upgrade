'use client';

/**
 * useSimilarBrowseHref — where the PDP's "Browse similar" CTAs land.
 * Resolves the listing's own category page through the shared browse
 * taxonomy (same dual-spelling match as PdpBreadcrumb: node id or
 * display name, leaf-stored rows resolve to their parent department),
 * so a sold or unavailable item routes the buyer into a genuinely
 * similar surface instead of a generic dead end. `/explore` remains
 * the honest fallback when the taxonomy doesn't carry the category.
 */

import { useMemo } from 'react';
import type { Listing } from '@/lib/contracts/domain';
import { useCategoryDirectory } from '@/components/search/useCategoryDirectory';

export function useSimilarBrowseHref(listing: Listing): string {
  const { categories } = useCategoryDirectory();
  return useMemo(() => {
    const value = listing.category?.toLowerCase();
    if (!value) return '/explore';
    const direct = categories.find(
      (c) =>
        c.slug === listing.category || c.name.toLowerCase() === value,
    );
    const resolved =
      direct ??
      categories
        .flatMap((c) => c.subcategories.map((s) => ({ parent: c, sub: s })))
        .find(
          (m) =>
            m.sub.id.toLowerCase() === value ||
            m.sub.name.toLowerCase() === value,
        )?.parent;
    return resolved ? `/category/${resolved.slug}` : '/explore';
  }, [categories, listing.category]);
}
