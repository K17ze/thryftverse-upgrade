/**
 * sellDraftSeed.ts — shared listing→sell-draft seeding (eBay "Sell
 * similar"). Extracted from ManageListingScreen's inline block so the
 * manage surface, the inventory row sheet, the inventory hook and the
 * post-publish success screen all seed the composer identically — R5
 * flagged that the inventory verb opened a blank form while manage
 * pre-filled.
 *
 * The Sell route takes no params; the composer hydrates from the shared
 * `sellDraft` store on mount (useSellDraftPersistence), so seeding the
 * store IS the handoff. A cleared draft is required: merging onto an
 * in-progress draft would leave stale fields (photos, subcategory, tags)
 * attached to a listing they don't describe.
 *
 * Media is intentionally NOT copied — remote CDN photos can't attach to a
 * new listing without a verified upload finalization (executePublication's
 * attach stage requires a finalizationId per attachment), so the seller
 * re-picks photos rather than hitting a dead-end publish.
 */

import { useStore, type DraftListing } from '../store/useStore';
import type { ListingApiItem } from '../services/listingsApi';
import type { ListingAttributes } from '../services/categoryAttributes';

/**
 * Clear the sell draft and write the listing's sellable fields onto the
 * DraftListing spelling (priceGbp→price, category→categoryId, …).
 *
 * `attributes` is written through a widened cast: FE1 adds the field to
 * `DraftListing`, and this helper must compile on both sides of that
 * merge. Guarded on a non-null object so a listing without specifics
 * never writes an empty map the composer would mistake for authored data.
 */
export function seedSellDraftFromListing(listing: ListingApiItem): void {
  const { clearSellDraft, updateSellDraft } = useStore.getState();
  clearSellDraft();
  const patch: DraftListing = {
    title: listing.title,
    description: listing.description,
    price: String(listing.priceGbp),
    originalPrice: listing.originalPriceGbp != null ? String(listing.originalPriceGbp) : undefined,
    categoryId: listing.category ?? undefined,
    subcategoryId: listing.subcategory ?? undefined,
    brand: listing.brand ?? undefined,
    size: listing.size ?? undefined,
    condition: listing.condition ?? undefined,
    listingMode: 'sell_now',
    sustainabilityTags: listing.sustainabilityTags?.length ? [...listing.sustainabilityTags] : undefined,
    acceptsOffers: listing.acceptsOffers ?? undefined,
    minOfferPct: listing.minOfferPct != null ? String(listing.minOfferPct) : undefined,
    shippingMethod: listing.shippingMethod === 'express' ? 'express' : listing.shippingMethod === 'standard' ? 'standard' : undefined,
    shippingPayer: listing.shippingPayer === 'buyer' ? 'buyer' : listing.shippingPayer === 'seller' ? 'seller' : undefined,
  };
  if (listing.attributes && typeof listing.attributes === 'object') {
    (patch as DraftListing & { attributes?: ListingAttributes }).attributes = listing.attributes;
  }
  updateSellDraft(patch);
}
