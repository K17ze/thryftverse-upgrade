/**
 * Edit-listing view models — pure helpers and shared types extracted verbatim
 * from EditListingScreen so the screen, the hooks and the section components
 * all read from a single source of truth. No React imports: everything here
 * is a pure function over plain data.
 */
import { sanitizeDecimalInput } from '../../utils/currencyAuthoringFlows';
import type { ListingApiItem } from '../../services/listingsApi';
import type { ListingMediaDraftItem } from '../../utils/mediaUploadAsset';
import type { UploadQueueItem } from '../../services/mediaUploadQueue';
import type { TaxonomyNode } from '../../contracts/taxonomy';
import type {
  ListingCompletenessResult,
  ListingFieldKey,
  ListingFieldValues,
} from '../../contracts/listingCategoryPolicy';
import type { SoldCompsResult } from '../../hooks/useSoldComps';
import { t } from '../../i18n';
import { namespaceT } from '../../i18n/i18n';
import { listingStatusLabelKey } from '../../../../packages/domain/listingStatus';
import {
  listingHoldLabelKey,
  listingHoldOf,
  type ListingHoldCarrier,
} from '../../../../packages/domain/listingHold';

/* ── shared types ── */

export type EditListingPickerMode = 'Category' | 'Subcategory' | 'Brand' | 'Size' | 'Condition' | null;
export type EditListingSaveStage =
  | 'idle'
  | 'uploading_media'
  | 'updating_listing'
  | 'checking_revision'
  | 'completed'
  | 'failed_recoverable'
  | 'unconfirmed';
/** Deep-linkable section anchors (ManageListing → EditListing focus param). */
export type EditListingSectionFocus = 'price' | 'shipping' | 'format';

/** Raw string-backed form values owned by useEditListingForm. */
export interface EditListingFieldValues {
  title: string;
  description: string;
  price: string;
  originalPrice: string;
  /** Seller-declared minimum offer as % of list price (0–100) — '' means
   *  "no floor" and PATCHes `minOfferPct: null`. */
  minOfferPct: string;
  /** Seller offer opt-out (migration 378) — false PATCHes
   *  `acceptsOffers: false` and closes the Make-offer path. */
  acceptsOffers: boolean;
  category: string;
  /** Second-level taxonomy value (display name, same convention as
   *  `category`) — create publishes it; the edit form must show and change
   *  it too instead of freezing the create-authored value. */
  subcategory: string;
  brand: string;
  size: string;
  condition: string;
  /** Seller-declared eco attributes — real `sustainability_tags` column;
   *  PATCH accepts an array (empty clears). */
  sustainabilityTags: string[];
  /** Seller-declared sustainability inputs — real `material_composition` /
   *  `weight_kg` columns. String-backed like the other inputs. */
  materialComposition: string;
  weightKg: string;
  shippingMethod: 'standard' | 'express' | null;
  shippingPayer: 'buyer' | 'seller' | null;
}

/* ── hydration ── */

/**
 * Resolve the media kind ('image' | 'video') from a backend media record.
 * The canonical `ListingApiItem.media` entry declares `kind`, but legacy
 * payloads may carry a different discriminator (`type`, `mediaType`,
 * `contentType`). We read whichever is present and fall back to `'image'`
 * only when none is — so videos returned by the API are not silently
 * misclassified as images (E16).
 */
export function resolveApiMediaKind(
  m: { id: string; url: string; sortOrder: number },
): 'image' | 'video' {
  const raw =
    (m as { type?: unknown }).type ??
    (m as { mediaType?: unknown }).mediaType ??
    (m as { kind?: unknown }).kind ??
    (m as { contentType?: unknown }).contentType;
  if (typeof raw === 'string' && raw.toLowerCase().includes('video')) {
    return 'video';
  }
  return 'image';
}

/**
 * Resolve a stored category value to the taxonomy's canonical display
 * name via a case-insensitive match. Legacy rows hold a lowercased key
 * ('kids & baby') while the picker contract is the display name
 * ('Kids & Baby'); matching against the taxonomy keeps hydration,
 * dirty-tracking and the PATCH on one canonical value — the same shape
 * the create path sends. Falls back to first-letter capitalisation when
 * the stored value isn't in the current taxonomy.
 */
export function resolveEditCategoryName(
  raw: string | null | undefined,
  categoryNames: string[],
): string {
  if (!raw) return '';
  const match = categoryNames.find((n) => n.toLowerCase() === raw.toLowerCase());
  return match ?? raw.charAt(0).toUpperCase() + raw.slice(1);
}

/** Map a fetched listing onto the edit form's string-backed field bag. */
export function hydrateEditListingFields(
  l: ListingApiItem,
  categoryNames: string[] = [],
): EditListingFieldValues {
  return {
    title: l.title ?? '',
    description: l.description ?? '',
    price: String(l.priceGbp ?? ''),
    originalPrice: l.originalPriceGbp ? String(l.originalPriceGbp) : '',
    minOfferPct: l.minOfferPct != null ? String(l.minOfferPct) : '',
    // Pre-378 rows never carry the flag — absent means the platform
    // default (accepting), never a synthesized "off".
    acceptsOffers: l.acceptsOffers !== false,
    category: resolveEditCategoryName(l.category, categoryNames),
    // Stored display name — same convention create writes; hydrate verbatim
    // so the picker row shows the real authored value.
    subcategory: l.subcategory ?? '',
    brand: l.brand ?? '',
    size: l.size ?? '',
    condition: l.condition ?? '',
    sustainabilityTags: [...(l.sustainabilityTags ?? [])],
    materialComposition: l.materialComposition ?? '',
    weightKg: l.weightKg != null ? String(l.weightKg) : '',
    shippingMethod: (l.shippingMethod as 'standard' | 'express' | null) ?? null,
    shippingPayer: (l.shippingPayer as 'buyer' | 'seller' | null) ?? null };
}

/**
 * Map a fetched listing's media (canonical `media[]` first, legacy
 * `images`/`imageUrl` fallback) onto stable-ID draft items plus the initial
 * remote-order manifest used for dirty detection.
 */
export function hydrateEditListingMedia(
  l: ListingApiItem,
  itemId: string,
): { items: ListingMediaDraftItem[]; remoteIds: string[] } {
  const initialPhotos = l.images ?? (l.imageUrl ? [l.imageUrl] : []);
  const apiMedia = l.media ?? [];
  const hasMediaIds = apiMedia.length > 0;
  const items: ListingMediaDraftItem[] = (hasMediaIds ? apiMedia.map((m) => m.url) : initialPhotos).map((uri, i) => ({
    id: hasMediaIds ? apiMedia[i].id : `remote_${itemId}_${i}`,
    mediaId: hasMediaIds ? apiMedia[i].id : undefined,
    uri,
    kind: hasMediaIds ? resolveApiMediaKind(apiMedia[i]) : ('image' as const),
    source: 'remote' as const,
    status: 'uploaded' as const,
    publicUrl: uri,
    // Preserve the media contract fields on remote items so a
    // re-attach keeps placeholders, geometry and art direction.
    width: apiMedia[i]?.width ?? undefined,
    height: apiMedia[i]?.height ?? undefined,
    focalPoint: apiMedia[i]?.focalPoint ?? undefined,
    blurhash: apiMedia[i]?.blurhash ?? null,
    posterUrl: apiMedia[i]?.poster ?? null }));
  return { items, remoteIds: items.map((m) => m.mediaId ?? m.id) };
}

/* ── dirty state ── */

export interface EditListingMediaDirtyFlags {
  hasLocalItems: boolean;
  removedRemoteIds: string[];
  remoteMediaOrder: string[];
  initialRemoteOrder: string[];
}

export function computeEditListingHasChanges(
  listing: ListingApiItem | null,
  fields: EditListingFieldValues,
  media: EditListingMediaDirtyFlags,
  categoryNames: string[] = [],
): boolean {
  if (!listing) return false;
  const originalCategory = resolveEditCategoryName(listing.category, categoryNames);
  const originalOriginalPrice = listing.originalPriceGbp ? String(listing.originalPriceGbp) : '';
  const originalMinOfferPct = listing.minOfferPct != null ? String(listing.minOfferPct) : '';
  const originalShippingMethod = listing.shippingMethod ?? null;
  const originalShippingPayer = listing.shippingPayer ?? null;

  const originalWeightKg = listing.weightKg != null ? String(listing.weightKg) : '';
  // Order-insensitive tag compare — a re-tap in a different order is not a
  // change; the PATCH contract is a set, not a sequence.
  const originalTags = listing.sustainabilityTags ?? [];
  const tagsChanged =
    fields.sustainabilityTags.length !== originalTags.length ||
    fields.sustainabilityTags.some((tag) => !originalTags.includes(tag));

  return (
    fields.title !== listing.title ||
    fields.description !== (listing.description ?? '') ||
    fields.price !== String(listing.priceGbp ?? '') ||
    fields.originalPrice !== originalOriginalPrice ||
    fields.minOfferPct !== originalMinOfferPct ||
    fields.acceptsOffers !== (listing.acceptsOffers !== false) ||
    resolveEditCategoryName(fields.category, categoryNames) !== originalCategory ||
    fields.subcategory !== (listing.subcategory ?? '') ||
    fields.brand !== (listing.brand ?? '') ||
    fields.size !== (listing.size ?? '') ||
    fields.condition !== (listing.condition ?? '') ||
    tagsChanged ||
    fields.materialComposition !== (listing.materialComposition ?? '') ||
    fields.weightKg !== originalWeightKg ||
    fields.shippingMethod !== originalShippingMethod ||
    fields.shippingPayer !== originalShippingPayer ||
    media.hasLocalItems ||
    media.removedRemoteIds.length > 0 ||
    media.remoteMediaOrder.length !== media.initialRemoteOrder.length ||
    media.remoteMediaOrder.some((id, i) => id !== media.initialRemoteOrder[i])
  );
}

/* ── completeness + validation ── */

/**
 * Resolve a stored category/subcategory display name to its taxonomy id
 * for the policy lookup. `evaluateListingCompleteness` keys its policies
 * on ids ('women', 'women-shoes') while the form stores display names
 * ('Women', 'Shoes') — without the mapping, every listing degrades to the
 * default policy and a size-bound policy like shoes can never bind. Child
 * names repeat across parents ('Shoes' exists under women, men, designer,
 * kids), so the subcategory match is scoped to the picked root's children.
 */
function resolvePolicyTaxonomyIds(
  rawCategory: string,
  rawSubcategory: string,
  categories: TaxonomyNode[] | undefined,
): { categoryId: string | null; subcategoryId: string | null } {
  const fallback = {
    categoryId: rawCategory || null,
    subcategoryId: rawSubcategory || null,
  };
  if (!categories || categories.length === 0) return fallback;
  const matchIn = (nodes: TaxonomyNode[], raw: string): TaxonomyNode | undefined => {
    const v = raw.trim();
    if (!v) return undefined;
    return (
      nodes.find((n) => n.id === v || n.displayKey === v) ??
      nodes.find((n) => n.name.toLowerCase() === v.toLowerCase())
    );
  };
  const root = matchIn(
    categories.filter((n) => n.parentId === null),
    rawCategory,
  );
  const sub = matchIn(
    root ? categories.filter((n) => n.parentId === root.id) : [],
    rawSubcategory,
  );
  return {
    categoryId: root?.id ?? fallback.categoryId,
    subcategoryId: sub?.id ?? fallback.subcategoryId,
  };
}

/**
 * Shape a `ListingFieldValues` for the category-policy completeness check.
 * When the taxonomy nodes are supplied, stored display names resolve to
 * taxonomy ids so subcategory-scoped policies (e.g. shoes → size required)
 * actually bind — the same resolution the bulk path applies.
 */
export function buildEditListingPolicyValues(
  fields: EditListingFieldValues,
  mediaItems: ListingMediaDraftItem[],
  categories?: TaxonomyNode[],
): ListingFieldValues {
  const numericPrice = Number(sanitizeDecimalInput(fields.price));
  const { categoryId, subcategoryId } = resolvePolicyTaxonomyIds(
    fields.category,
    fields.subcategory,
    categories,
  );
  return {
    title: fields.title.trim() || null,
    description: fields.description.trim() || null,
    price: numericPrice > 0 ? numericPrice : null,
    category: categoryId,
    subcategory: subcategoryId,
    brand: fields.brand || null,
    size: fields.size || null,
    condition: fields.condition || null,
    images: mediaItems.length > 0 ? mediaItems.map((m) => m.publicUrl || m.uri) : null,
    shippingMethod: fields.shippingMethod || null,
    shippingPayer: fields.shippingPayer || null };
}

/** Field caps matching the create form's contract (the sell surface caps
 *  title at 80 and description at 600) so an edit can't grow a field past
 *  what the create flow would allow. */
export const EDIT_LISTING_TITLE_MAX = 80;
export const EDIT_LISTING_DESCRIPTION_MAX = 600;

export const EDIT_LISTING_FIELD_LABELS: Record<ListingFieldKey, string> = {
  title: 'title',
  description: 'description',
  price: 'price',
  category: 'category',
  subcategory: 'subcategory',
  brand: 'brand',
  size: 'size',
  condition: 'condition',
  images: 'photos',
  shippingMethod: 'shipping method',
  shippingPayer: 'shipping payer' };

export function buildEditCompletenessLabel(c: ListingCompletenessResult): string {
  return c.canActivate
    ? 'Ready to publish'
    : `Missing: ${c.missingRequired.map((f) => EDIT_LISTING_FIELD_LABELS[f]).join(', ')}`;
}

export function buildEditRecommendedLabel(c: ListingCompletenessResult): string | null {
  return c.missingRecommended.length > 0
    ? `Suggested: ${c.missingRecommended.map((f) => EDIT_LISTING_FIELD_LABELS[f]).join(', ')}`
    : null;
}

/**
 * Category-aware validation: check the completeness result's missing
 * required fields instead of universal brand/size assumptions. Brandless
 * vintage and sizeless home goods are valid when the policy says so.
 * Returns a localized error message, or '' when the form is valid.
 */
export function validateEditListingFields(
  fields: EditListingFieldValues,
  mediaCount: number,
  missingRequired: ListingFieldKey[],
): string {
  const trimmedTitle = fields.title.trim();
  const trimmedDesc = fields.description.trim();
  const numericPrice = Number(sanitizeDecimalInput(fields.price));

  for (const field of missingRequired) {
    switch (field) {
      case 'title': if (!trimmedTitle) return t('listing.create.errorAddTitle'); break;
      case 'category': if (!fields.category) return t('listing.create.errorSelectCategoryField'); break;
      case 'brand': if (!fields.brand) return t('listing.create.errorSelectBrandField'); break;
      case 'size': if (!fields.size) return t('listing.create.errorSelectSizeField'); break;
      case 'condition': if (!fields.condition) return t('listing.create.errorSelectConditionField'); break;
      case 'images': if (mediaCount === 0) return t('listing.create.errorAddPhoto'); break;
      case 'description':
        if (!trimmedDesc || trimmedDesc.length < 10) return t('listing.create.errorAddDescription');
        break;
      case 'price':
        if (!Number.isFinite(numericPrice) || numericPrice <= 0) return t('listing.create.errorValidPrice');
        break;
      default: break;
    }
  }

  // Create/patch contract minimums (POST /listings + listingPatchSchema:
  // title >= 3 chars, description >= 10 chars). A short-but-non-empty
  // value isn't "missing" so the loop above can't catch it — without this
  // the PATCH fails a 400 the client could have explained.
  if (trimmedTitle.length > 0 && trimmedTitle.length < 3) {
    return t('listing.create.errorTitleTooShort');
  }
  if (trimmedDesc.length > 0 && trimmedDesc.length < 10) {
    return t('listing.create.errorAddDescription');
  }

  // Offer floor — the contract is an integer 0–100 or unset (null clears).
  const trimmedFloor = fields.minOfferPct.trim();
  if (trimmedFloor !== '') {
    const n = Number(trimmedFloor);
    if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0 || n > 100) {
      return t('listing.create.errorMinOfferPct');
    }
  }

  // Weight — PATCH contract is a positive number ≤ 1000 kg; an
  // out-of-contract value would fail server-side as an unexplained 400.
  const trimmedWeight = fields.weightKg.trim();
  if (trimmedWeight !== '') {
    const w = Number(sanitizeDecimalInput(trimmedWeight));
    if (!Number.isFinite(w) || w <= 0 || w > 1000) {
      return namespaceT('listing')('create.errorValidWeight');
    }
  }
  return '';
}

/* ── pricing derived values ── */

export function computeEditDiscount(
  price: string,
  originalPrice: string,
): { hasDiscount: boolean; discountPercent: number } {
  const orig = Number(originalPrice);
  const curr = Number(price);
  const hasDiscount = orig > 0 && curr > 0 && curr < orig;
  return {
    hasDiscount,
    discountPercent: hasDiscount ? Math.round(((orig - curr) / orig) * 100) : 0 };
}

export type PriceVsMarket = 'below' | 'above' | 'in_range' | null;

export function computePriceVsMarket(
  soldComps: SoldCompsResult,
  numericPrice: number,
  hasValidPrice: boolean,
): PriceVsMarket {
  if (!soldComps.hasComps || !hasValidPrice) return null;
  if (soldComps.minPrice != null && numericPrice < soldComps.minPrice * 0.8) return 'below';
  if (soldComps.maxPrice != null && numericPrice > soldComps.maxPrice * 1.2) return 'above';
  return 'in_range';
}

/* ── save manifest ── */

/**
 * Build the attachment manifest from the current mediaItems order.
 * Remote items map to their backend mediaId; newly uploaded local items map
 * to the deterministic attachment id used by createListingImageOnApi. This
 * is what tells the backend the final order, removals and cover.
 */
export function buildEditAttachmentManifest(
  mediaItems: ListingMediaDraftItem[],
  queueItems: UploadQueueItem[],
  removedRemoteIds: string[],
  itemId: string,
): {
  attachmentOrder: string[];
  coverMediaId: string | undefined;
  coverItem: ListingMediaDraftItem | undefined;
  coverUri: string | undefined;
  coverFinalizationId: string | undefined;
  uploadedItems: UploadQueueItem[];
} {
  // Attach only uploads that produced both a canonical URL and a
  // finalization handle.
  const uploadedItems = queueItems.filter(
    (q) => q.state === 'uploaded' && !!q.publicUrl && !!q.finalizationId,
  );
  const attachmentOrder: string[] = [];
  for (const m of mediaItems) {
    if (m.source === 'remote') {
      const remoteId = m.mediaId ?? m.id;
      if (!removedRemoteIds.includes(remoteId)) {
        attachmentOrder.push(remoteId);
      }
    } else {
      const qi = uploadedItems.find((q) => q.id === m.id);
      if (qi) {
        attachmentOrder.push(`${itemId}_media_${qi.id}`);
      }
    }
  }

  // Determine the cover media id — the first item in the final order.
  let coverMediaId: string | undefined;
  const coverItem = mediaItems[0];
  if (coverItem) {
    if (coverItem.source === 'remote') {
      coverMediaId = coverItem.mediaId ?? coverItem.id;
    } else {
      const qi = uploadedItems.find((q) => q.id === coverItem.id);
      if (qi) {
        coverMediaId = `${itemId}_media_${qi.id}`;
      }
    }
  }

  // The queue result is fresher than state — the setMediaItems during the
  // upload stage has not re-rendered into this closure, so read the cover's
  // uploaded URL from the queue items first. A local file:// URI is useless
  // to the API: with no canonical remote URL the save fails through the
  // existing error path instead of sending one.
  const coverUri = coverItem
    ? (uploadedItems.find((q) => q.id === coverItem.id)?.publicUrl || coverItem.publicUrl)
    : undefined;

  const coverFinalizationId = coverItem?.source === 'local'
    ? queueItems.find((item) => item.id === coverItem.id)?.finalizationId ?? undefined
    : undefined;

  return { attachmentOrder, coverMediaId, coverItem, coverUri, coverFinalizationId, uploadedItems };
}

/* ── listing status ── */

/**
 * The word for a listing's state, from the shared listing vocabulary — the same answer the inventory
 * row, the Manage surface and the product page give. This surface's own copy of the vocabulary
 * ('listing.edit.status*') was missing the held listing entirely: the key it named existed in no
 * locale file, only in the English fallback table, so a held listing was called "Under review" in
 * English and in no other language this app ships.
 *
 * A hold is read from its provenance, not from the status word. An item another buyer's checkout is
 * holding is not a listing this seller paused, and calling it "Paused" on the surface where they are
 * about to edit it says the opposite of what is true.
 *
 * No status at all is not a status claim: that answers null, and the Edit surface renders no chip.
 */
export function resolveListingStatusLabel(row: ListingHoldCarrier | null | undefined): string | null {
  const status = typeof row?.status === 'string' ? row.status : undefined;
  if (!status || !status.trim()) return null;
  const hold = listingHoldOf(row);
  return namespaceT('listing')(listingHoldLabelKey(hold?.source) ?? listingStatusLabelKey(status));
}
