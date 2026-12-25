import { useMemo } from 'react';
import type { Listing } from '../../domain';
import { getSubcategoryToken } from '../../utils/subcategoryToken';
import type { ConditionOption } from '../../components/filters/filterTypes';

interface Params {
  listings: Listing[];
  categoryId: string;
  subcategoryId?: string;
  title?: string;
  /** Persisted browse query — participates exactly like useFilterResultCount. */
  query: string;
  selectedBrands: string[];
  selectedSizes: string[];
  /** Draft declared-colour selection (migration 418) — participates in the
   *  shared context predicate; the colour facet's own counts relax it. */
  selectedColours?: string[];
  /** Draft declared-material selection — same self-relaxation rule. */
  selectedMaterials?: string[];
  selectedCondition: ConditionOption;
  priceMin: string;
  priceMax: string;
  /** "Open to offers" draft — counted like useFilterResultCount so the
   *  per-option counts never promise rows the Apply set would exclude. */
  openToOffers?: boolean;
  /** "Free delivery" draft — seller-covered postage only; same fail-closed
   *  predicate the server and the tile read. */
  freeDelivery?: boolean;
  /** Seller-rating floor draft (0–5); null/absent = no floor. Same strict
   *  predicate as the server: unrated sellers are excluded by any floor. */
  minSellerRating?: number | null;
}

export interface FacetCounts {
  /** lowercased facet value → match count, computed against every OTHER
   *  active predicate (standard dynamic-facet semantics: a facet never
   *  counts itself out). */
  brandCounts: Record<string, number>;
  sizeCounts: Record<string, number>;
  conditionCounts: Record<string, number>;
  /** Declared colour counts (migration 418) — keyed by the row's declared
   *  value, lowercased. Declared-only: a row that states no colour counts
   *  nowhere, mirroring the server's exact-match column predicate. */
  colourCounts: Record<string, number>;
  /** Declared material counts — same declared-only rule. */
  materialCounts: Record<string, number>;
}

const toKey = (value: string) => value.trim().toLowerCase();

type Facet = 'brand' | 'size' | 'condition';

// Per-facet result counts for the option rows — the eBay refinement panel
// renders a right-aligned Caption1 count on every facet value
// (search_result_filter_evolved_checkbox_item / _radio_detailed:
// `text_result_count`). Counts are grouped rather than filtered per option:
// one pass per facet over the listing snapshot, honoring the category/query/
// price context and every OTHER facet's draft selection. A facet's own
// selection is deliberately excluded so checking "Nike" doesn't collapse the
// remaining brand counts to zero.
export function useFacetCounts({
  listings,
  categoryId,
  subcategoryId,
  title,
  query,
  selectedBrands,
  selectedSizes,
  selectedColours,
  selectedMaterials,
  selectedCondition,
  priceMin,
  priceMax,
  openToOffers,
  freeDelivery,
  minSellerRating,
}: Params): FacetCounts {
  return useMemo(() => {
    const normalizedCategory = toKey(categoryId);
    const normalizedSubcategory = getSubcategoryToken(categoryId, subcategoryId, title);
    const normalizedQuery = query.trim().toLowerCase();
    const selectedBrandKeys = new Set(selectedBrands.map((brand) => brand.toLowerCase()));
    const selectedSizeKeys = new Set(selectedSizes.map((size) => size.toLowerCase()));
    const selectedColourKeys = new Set((selectedColours ?? []).map((colour) => colour.trim().toLowerCase()).filter(Boolean));
    const selectedMaterialKeys = new Set((selectedMaterials ?? []).map((material) => material.trim().toLowerCase()).filter(Boolean));
    const minVal = priceMin.trim() ? Number(priceMin.trim()) : null;
    const maxVal = priceMax.trim() ? Number(priceMax.trim()) : null;

    const brandCounts: Record<string, number> = {};
    const sizeCounts: Record<string, number> = {};
    const conditionCounts: Record<string, number> = {};
    const colourCounts: Record<string, number> = {};
    const materialCounts: Record<string, number> = {};

    const matchesContext = (listing: Listing): boolean => {
      // 'search' and 'all' are both unscoped contexts — 'all' is the
      // marketplace-wide browse bucket, so scoping counts to a literal
      // "all" category would zero every facet (same fix as
      // useFilterResultCount / useBrowseListings).
      const scoped = normalizedCategory !== 'search' && normalizedCategory !== 'all';
      if (scoped && listing.category?.toLowerCase() !== normalizedCategory) {
        return false;
      }
      if (scoped && normalizedSubcategory) {
        if (!listing.subcategory?.toLowerCase()?.includes(normalizedSubcategory)) {
          return false;
        }
      }
      if (normalizedQuery) {
        const searchable = [
          listing.title,
          listing.brand,
          listing.description,
          listing.category,
          listing.subcategory,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!searchable.includes(normalizedQuery)) return false;
      }
      if (minVal != null && !Number.isNaN(minVal) && listing.price < minVal) return false;
      if (maxVal != null && !Number.isNaN(maxVal) && listing.price > maxVal) return false;
      // Offer/rating facets narrow every facet count — they are single-value
      // facets with no option rows of their own, so they belong to the
      // shared context predicate (same semantics as useFilterResultCount).
      if (openToOffers && listing.acceptsOffers === false) return false;
      // "Free delivery" — the same fail-closed `shipping_payer = 'seller'`
      // truth the server predicate and the tile's postage claim read.
      if (freeDelivery && listing.shippingPayer !== 'seller') return false;
      if (minSellerRating != null) {
        const sellerRating = listing.seller?.rating;
        if (sellerRating == null || !Number.isFinite(sellerRating) || sellerRating < minSellerRating) return false;
      }
      return true;
    };

    for (const listing of listings) {
      if (!matchesContext(listing)) continue;

      const brandKey = listing.brand?.toLowerCase() ?? '';
      const sizeKey = listing.size?.toLowerCase() ?? '';

      // Brand facet — counts apply size + condition predicates, not brand.
      if (
        (selectedSizeKeys.size === 0 || selectedSizeKeys.has(sizeKey)) &&
        (selectedCondition === 'Any' || listing.condition === selectedCondition) &&
        brandKey
      ) {
        brandCounts[brandKey] = (brandCounts[brandKey] ?? 0) + 1;
      }

      // Size facet — counts apply brand + condition predicates, not size.
      if (
        (selectedBrandKeys.size === 0 || selectedBrandKeys.has(brandKey)) &&
        (selectedCondition === 'Any' || listing.condition === selectedCondition) &&
        sizeKey
      ) {
        sizeCounts[sizeKey] = (sizeCounts[sizeKey] ?? 0) + 1;
      }

      // Condition facet — counts apply brand + size predicates, not condition.
      if (
        (selectedBrandKeys.size === 0 || selectedBrandKeys.has(brandKey)) &&
        (selectedSizeKeys.size === 0 || selectedSizeKeys.has(sizeKey)) &&
        listing.condition
      ) {
        const key = listing.condition.toLowerCase();
        conditionCounts[key] = (conditionCounts[key] ?? 0) + 1;
      }

      // Declared colour facet (migration 418) — counts apply brand + size +
      // condition predicates, not the colour selection itself. The key is
      // the row's OWN declared value (the mapper's column-or-attributes
      // resolution); a row that declares no colour counts nowhere.
      const colourKey = listing.colour?.trim().toLowerCase() ?? '';
      if (
        colourKey &&
        (selectedBrandKeys.size === 0 || selectedBrandKeys.has(brandKey)) &&
        (selectedSizeKeys.size === 0 || selectedSizeKeys.has(sizeKey)) &&
        (selectedCondition === 'Any' || listing.condition === selectedCondition)
      ) {
        colourCounts[colourKey] = (colourCounts[colourKey] ?? 0) + 1;
      }

      // Declared material facet — same self-relaxation rule.
      const materialKey = listing.material?.trim().toLowerCase() ?? '';
      if (
        materialKey &&
        (selectedBrandKeys.size === 0 || selectedBrandKeys.has(brandKey)) &&
        (selectedSizeKeys.size === 0 || selectedSizeKeys.has(sizeKey)) &&
        (selectedCondition === 'Any' || listing.condition === selectedCondition)
      ) {
        materialCounts[materialKey] = (materialCounts[materialKey] ?? 0) + 1;
      }
    }

    return { brandCounts, sizeCounts, conditionCounts, colourCounts, materialCounts };
  }, [
    listings,
    categoryId,
    subcategoryId,
    title,
    query,
    selectedBrands,
    selectedSizes,
    selectedColours,
    selectedMaterials,
    selectedCondition,
    priceMin,
    priceMax,
    openToOffers,
    freeDelivery,
    minSellerRating,
  ]);
}
