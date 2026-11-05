import { formatFiatAmount } from '../utils/currency';
import { DEFAULT_CURRENCY_CODE } from '../constants/currencies';
import { CONDITION_NAMES, type TaxonomyNode } from '../contracts/taxonomy';
import { evaluateListingCompleteness, type ListingFieldKey } from '../contracts/listingCategoryPolicy';
import { MediaUploadQueue } from './mediaUploadQueue';
import { executePublication, type PublicationContext } from './listingPublication';
import {
  inferMimeTypeFromUri,
  resolveKind,
  type ListingMediaDraftItem,
  type MediaUploadAsset,
} from '../utils/mediaUploadAsset';

// ---------------------------------------------------------------------------
// Bulk Listing — types and orchestration for batch listing creation.
//
// Reuses the canonical listing creation API (`createListingOnApi`) for every
// draft item. Validation is performed client-side first so the user gets
// immediate feedback before any network call. Submission runs sequentially so
// per-item failures do not abort the whole batch and progress can be reported
// accurately to the caller.
// ---------------------------------------------------------------------------

export interface BulkListingItem {
  tempId: string;
  title: string;
  description: string;
  price: number;
  category: string;
  /** Second-level taxonomy value (display name, same convention as
   *  `category`) — required for a size-bound category policy like
   *  'women-shoes' to resolve, and published as `subcategory`. */
  subcategory?: string;
  condition: string;
  brand?: string;
  size?: string;
  images: string[];
  /** Real picker metadata for each image URI — kept on the draft so
   *  submission classifies media by the actual asset (kind/mimeType/
   *  geometry) instead of a fabricated `image/jpeg` record. Persisted with
   *  the batch draft; entries keyed by `uri`. */
  mediaAssets?: MediaUploadAsset[];
  /** Publication resume context persisted from the last failed publish
   *  attempt. A retry hands it back to `executePublication` as
   *  `existingRecovery` so an attach-stage failure resumes the SAME server
   *  row (listingId, uploaded media, attached assets) instead of minting a
   *  duplicate listing — the same linkage the sell flow stores on its draft
   *  (`serverPublication`, useListingPublishPipeline). */
  publication?: PublicationContext;
  status: 'pending' | 'validating' | 'ready' | 'error';
  errors?: string[];
}

export interface BulkListingResult {
  success: boolean;
  listingId?: string;
  tempId: string;
  /** Server-committed listing status — 'risk_pending' when the publish was
   *  held by risk/moderation, so callers show "under review" rather than
   *  claiming the item is live. */
  status?: string;
  error?: string;
  /** The publication context after the attempt — the caller persists it on
   *  the item (`item.publication`) so a later retry resumes the same server
   *  row rather than creating a second listing. */
  context?: PublicationContext;
}

export interface ValidationResult {
  valid: boolean;
  errors: string[];
}

const MIN_TITLE_LENGTH = 3;
const MAX_TITLE_LENGTH = 80;
// Mirrors the POST /listings Zod contract (description: min 10 chars).
const MIN_DESCRIPTION_LENGTH = 10;
const MIN_PRICE = 0.5;
const MAX_PRICE = 100000;

/**
 * Options for policy-aware validation. The stored `category`/`subcategory`
 * are display names ('Women', 'Shoes') — the same convention the sell form
 * persists — while `evaluateListingCompleteness` resolves policies on
 * taxonomy ids ('women', 'women-shoes'). Passing the taxonomy category
 * nodes lets the check resolve display names → ids so category-scoped
 * policies (e.g. shoes → size required) actually bind. When omitted, the
 * raw stored values are evaluated (legacy behaviour: the default policy).
 */
export interface BulkValidationOptions {
  categories?: TaxonomyNode[];
}

/**
 * Resolve a stored category/subcategory display name to its taxonomy id.
 * Subcategory names repeat across parents ('Shoes' exists under women,
 * men, designer, kids), so a child match is only trusted inside the picked
 * root's children — never a bare name lookup across the whole tree.
 */
function resolvePolicyCategoryId(
  rawCategory: string | undefined,
  rawSubcategory: string | undefined,
  categories: TaxonomyNode[] | undefined,
): { categoryId?: string; subcategoryId?: string } {
  const matchIn = (nodes: TaxonomyNode[], raw: string | undefined): TaxonomyNode | undefined => {
    const v = raw?.trim();
    if (!v) return undefined;
    return (
      nodes.find((n) => n.id === v || n.displayKey === v) ??
      nodes.find((n) => n.name.toLowerCase() === v.toLowerCase())
    );
  };
  if (!categories || categories.length === 0) {
    return { categoryId: rawCategory?.trim() || undefined, subcategoryId: rawSubcategory?.trim() || undefined };
  }
  const root = matchIn(
    categories.filter((n) => n.parentId === null),
    rawCategory,
  );
  const categoryId = root?.id ?? rawCategory?.trim() ?? undefined;
  const subcategoryId = matchIn(
    root ? categories.filter((n) => n.parentId === root.id) : [],
    rawSubcategory,
  )?.id ?? rawSubcategory?.trim() ?? undefined;
  return { categoryId, subcategoryId };
}

/** Required-field errors the fixed checks above don't already produce —
 *  only reachable through the category-policy evaluation (e.g. a
 *  size-bound subcategory like shoes publishing without a size). */
const POLICY_REQUIRED_FIELD_ERRORS: Partial<Record<ListingFieldKey, string>> = {
  size: 'Size is required for this category.',
  subcategory: 'Type is required for this category.',
  brand: 'Brand is required for this category.',
  shippingMethod: 'Shipping method is required for this category.',
  shippingPayer: 'Shipping payer is required for this category.',
};

/**
 * Client-side validation for a single bulk listing draft.
 *
 * Runs the fixed field rules (lengths, price bounds, condition vocabulary)
 * AND the shared category-policy completeness check the sell flow gates
 * publish on (`evaluateListingCompleteness`, contracts/
 * listingCategoryPolicy) — a size-bound category policy such as shoes can
 * no longer publish without a size through the batch path.
 */
export function validateBulkListing(
  item: BulkListingItem,
  options?: BulkValidationOptions,
): ValidationResult {
  const errors: string[] = [];

  const trimmedTitle = item.title.trim();
  if (trimmedTitle.length < MIN_TITLE_LENGTH) {
    errors.push(`Title must be at least ${MIN_TITLE_LENGTH} characters.`);
  }
  if (trimmedTitle.length > MAX_TITLE_LENGTH) {
    errors.push(`Title must be ${MAX_TITLE_LENGTH} characters or fewer.`);
  }

  if (!Number.isFinite(item.price) || item.price < MIN_PRICE) {
    errors.push(`Price must be at least ${formatFiatAmount(MIN_PRICE, DEFAULT_CURRENCY_CODE, 2)}.`);
  }
  if (item.price > MAX_PRICE) {
    errors.push(`Price must be ${formatFiatAmount(MAX_PRICE, DEFAULT_CURRENCY_CODE, 2)} or less.`);
  }

  const trimmedDescription = item.description.trim();
  if (trimmedDescription.length < MIN_DESCRIPTION_LENGTH) {
    errors.push(`Description must be at least ${MIN_DESCRIPTION_LENGTH} characters.`);
  }

  if (!item.category || item.category.trim().length === 0) {
    errors.push('Category is required.');
  }

  if (!item.condition || !CONDITION_NAMES.includes(item.condition)) {
    errors.push('Condition is required.');
  }

  if (!item.images || item.images.length === 0) {
    errors.push('At least one photo is required.');
  }

  // Category-policy completeness — the same contract the sell form's
  // publish gate uses. The fixed checks above already cover every field
  // in UNIVERSAL_REQUIRED, so only policy-scoped requirements (size for
  // shoes, etc.) can add errors here; display names resolve to taxonomy
  // ids when the caller supplies the category nodes.
  const { categoryId, subcategoryId } = resolvePolicyCategoryId(
    item.category,
    item.subcategory,
    options?.categories,
  );
  const completeness = evaluateListingCompleteness({
    title: trimmedTitle || null,
    description: trimmedDescription || null,
    price: Number.isFinite(item.price) && item.price > 0 ? item.price : null,
    category: categoryId ?? null,
    subcategory: subcategoryId ?? null,
    brand: item.brand?.trim() || null,
    size: item.size?.trim() || null,
    condition: item.condition || null,
    images: item.images && item.images.length > 0 ? item.images : null,
  });
  for (const field of completeness.missingRequired) {
    const message = POLICY_REQUIRED_FIELD_ERRORS[field];
    if (message && !errors.includes(message)) errors.push(message);
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Build the upload-pipeline draft items for one bulk listing. Picker
 * metadata stored on the item wins (real kind/mimeType/geometry); URIs
 * restored from a persisted batch without metadata classify by extension
 * via the shared `inferMimeTypeFromUri`/`resolveKind` helpers — a video
 * picked through the `All` media filter is never force-classified as an
 * image, and no `image/jpeg` is fabricated for a URI that isn't one.
 */
function buildMediaDraftItems(item: BulkListingItem): ListingMediaDraftItem[] {
  return item.images.map((uri, idx) => {
    const meta = item.mediaAssets?.find((a) => a.uri === uri);
    const mimeType = meta?.mimeType ?? inferMimeTypeFromUri(uri);
    return {
      id: `${item.tempId}_photo_${idx}`,
      uri,
      fileName: meta?.fileName ?? (uri.split('/').pop() || `media_${idx}`),
      mimeType,
      kind: meta?.kind ?? resolveKind(mimeType),
      fileSize: meta?.fileSize,
      width: meta?.width,
      height: meta?.height,
      durationMs: meta?.durationMs,
      source: 'local' as const,
      status: 'draft' as const,
    };
  });
}

/**
 * Submit a batch of pre-validated draft listings sequentially.
 *
 * Each item runs through `executePublication` — the same recoverable
 * pipeline the sell screen uses — so photos are uploaded, verified and
 * attached through the real media-readiness contract. A raw local URI is
 * never sent as a listing image: the backend refuses `imageUrl` without a
 * verified upload finalization (422), and even when accepted a file:// URL
 * is not a live image. A per-item failure is recorded in the result array
 * without aborting the rest of the batch. The optional `onProgress`
 * callback receives the running count so callers can render a truthful
 * progress indicator.
 *
 * Retry idempotency: an item that failed mid-publication carries
 * `item.publication` (the context returned with its `BulkListingResult`),
 * which is passed back as `existingRecovery` — the same listing row is
 * resumed, already-uploaded media is skipped and only the missing
 * attachments are sent. Without this, a retry minted a second listingId
 * and left a duplicate row behind.
 *
 * The caller MUST supply the authenticated seller's id; this service never
 * fabricates ownership.
 */
export async function submitBulkListings(
  items: BulkListingItem[],
  sellerId: string,
  onProgress?: (processed: number, total: number) => void,
): Promise<BulkListingResult[]> {
  const total = items.length;
  const results: BulkListingResult[] = [];
  // One queue reused across the batch — reset between items so a failed
  // item's upload state never leaks into the next listing. Resume state is
  // NOT lost by the reset: it lives in the per-item publication context,
  // not in the queue.
  const queue = new MediaUploadQueue();

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    try {
      const mediaDraftItems = buildMediaDraftItems(item);
      const result = await executePublication(
        {
          mode: 'sell_now',
          mediaDraftItems,
          title: item.title.trim(),
          description: item.description.trim(),
          priceGbp: item.price,
          category: item.category || undefined,
          subcategory: item.subcategory || undefined,
          brand: item.brand || undefined,
          size: item.size || undefined,
          condition: item.condition || undefined,
          sellerId,
          existingRecovery: item.publication ?? null,
        },
        queue,
      );
      if (!result.ok || !result.listingId) {
        results.push({
          success: false,
          tempId: item.tempId,
          error: result.error ?? 'Failed to create listing.',
          context: result.context,
        });
      } else {
        results.push({
          success: true,
          listingId: result.listingId,
          tempId: item.tempId,
          status: result.status,
          context: result.context,
        });
      }
    } catch (error: unknown) {
      const message =
        typeof error === 'object' && error !== null && 'message' in error && typeof (error as Error).message === 'string'
          ? (error as Error).message
          : 'Failed to create listing.';
      results.push({ success: false, tempId: item.tempId, error: message });
    } finally {
      // Await the reset — an in-flight upload callback from this item must
      // never write its result into the next item's publication. The
      // per-item resume context survives in result.context, not the queue.
      await queue.reset();
    }
    onProgress?.(i + 1, total);
  }

  queue.destroy();
  return results;
}
