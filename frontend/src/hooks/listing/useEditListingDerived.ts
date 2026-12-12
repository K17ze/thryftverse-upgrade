import { useMemo, useCallback } from 'react';
import type { ListingApiItem } from '../../services/listingsApi';
import { useStore } from '../../store/useStore';
import { useBackendData } from '../../context/BackendDataContext';
import { useSoldComps } from '../useSoldComps';
import { evaluateListingCompleteness } from '../../contracts/listingCategoryPolicy';
import type { TaxonomyNode } from '../../contracts/taxonomy';
import { sanitizeDecimalInput } from '../../utils/currencyAuthoringFlows';
import type { ListingMediaDraftItem } from '../../utils/mediaUploadAsset';
import {
  buildEditListingPolicyValues,
  buildEditCompletenessLabel,
  buildEditRecommendedLabel,
  validateEditListingFields,
  computeEditListingHasChanges,
  computeEditDiscount,
  computePriceVsMarket,
  resolveListingStatusLabel,
  type EditListingFieldValues,
  type PriceVsMarket,
} from '../../components/listing/editListingViewModels';

interface UseEditListingDerivedParams {
  itemId: string;
  listing: ListingApiItem | null;
  values: EditListingFieldValues;
  mediaItems: ListingMediaDraftItem[];
  removedRemoteIds: string[];
  remoteMediaOrder: string[];
  initialRemoteOrder: string[];
  /** Taxonomy category display names — used to normalise the stored raw
   *  category the same way hydration does, so dirty-tracking compares
   *  canonical values. */
  categoryNames?: string[];
  /** Taxonomy category nodes — resolve stored display names to policy ids
   *  for the completeness check so subcategory-scoped policies bind. */
  categoryNodes?: TaxonomyNode[];
}

/**
 * Derived state for the edit-listing screen: ownership, dirty tracking,
 * category-policy completeness + labels, field validation, discount and
 * sold-comp pricing signals, listing status label and the editing lock.
 * Pure projections over the form/media state — extracted verbatim from
 * EditListingScreen.
 */
export function useEditListingDerived({
  itemId,
  listing,
  values,
  mediaItems,
  removedRemoteIds,
  remoteMediaOrder,
  initialRemoteOrder,
  categoryNames = [],
  categoryNodes,
}: UseEditListingDerivedParams) {
  /* ── ownership ── */
  const currentUser = useStore((s) => s.currentUser);
  const isOwner = useMemo(() => {
    if (!listing || !currentUser) return false;
    return listing.sellerId === currentUser.id;
  }, [listing, currentUser]);

  /* ── dirty state ── */
  const hasChanges = useMemo(() => computeEditListingHasChanges(listing, values, {
    hasLocalItems: mediaItems.some((m) => m.source === 'local'),
    removedRemoteIds,
    remoteMediaOrder,
    initialRemoteOrder,
  }, categoryNames), [listing, values, mediaItems, removedRemoteIds, remoteMediaOrder, initialRemoteOrder, categoryNames]);

  /* ── category-aware completeness ── */
  const completeness = useMemo(
    () => evaluateListingCompleteness(buildEditListingPolicyValues(values, mediaItems, categoryNodes)),
    [values, mediaItems, categoryNodes],
  );
  const completenessLabel = useMemo(() => buildEditCompletenessLabel(completeness), [completeness]);
  const recommendedLabel = useMemo(() => buildEditRecommendedLabel(completeness), [completeness]);

  /* ── validation ── */
  const validate = useCallback(
    () => validateEditListingFields(values, mediaItems.length, completeness.missingRequired),
    [values, mediaItems, completeness],
  );

  /* ── discount ── */
  const { hasDiscount, discountPercent } = useMemo(
    () => computeEditDiscount(values.price, values.originalPrice),
    [values.price, values.originalPrice],
  );

  /* ── sold comparables for pricing guidance ── */
  const { listings: backendListings } = useBackendData();
  const soldComps = useSoldComps(backendListings, values.category || undefined, values.brand || undefined, itemId);
  const numericPrice = Number(sanitizeDecimalInput(values.price));
  const hasValidPrice = Number.isFinite(numericPrice) && numericPrice > 0;
  const priceVsMarket: PriceVsMarket = useMemo(
    () => computePriceVsMarket(soldComps, numericPrice, hasValidPrice),
    [soldComps, hasValidPrice, numericPrice],
  );

  /* ── listing status label ── */
  // The whole row goes to the resolver, not just its status: a hold is known from its provenance,
  // and an item another buyer's checkout is holding is not a listing this seller paused.
  const listingStatusLabel = useMemo(
    () => resolveListingStatusLabel(listing),
    [listing],
  );

  const isEditingRestricted = listing?.status === 'sold' || listing?.status === 'deleted' || !isOwner;

  return {
    currentUser,
    isOwner,
    hasChanges,
    completeness,
    completenessLabel,
    recommendedLabel,
    validate,
    hasDiscount,
    discountPercent,
    soldComps,
    numericPrice,
    hasValidPrice,
    priceVsMarket,
    listingStatusLabel,
    isEditingRestricted };
}
