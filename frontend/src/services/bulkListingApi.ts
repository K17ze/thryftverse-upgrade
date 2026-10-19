import { formatFiatAmount } from '../utils/currency';
import { DEFAULT_CURRENCY_CODE } from '../constants/currencies';
import { CONDITION_NAMES } from '../contracts/taxonomy';
import { MediaUploadQueue } from './mediaUploadQueue';
import { executePublication } from './listingPublication';
import type { ListingMediaDraftItem } from '../utils/mediaUploadAsset';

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
  condition: string;
  brand?: string;
  size?: string;
  images: string[];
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
 * Client-side validation for a single bulk listing draft.
 * Mirrors the field rules enforced by the full SellScreen publish flow so the
 * user sees the same constraints before batch submission.
 */
export function validateBulkListing(item: BulkListingItem): ValidationResult {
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

  return { valid: errors.length === 0, errors };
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
  // item's upload state never leaks into the next listing.
  const queue = new MediaUploadQueue();

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    try {
      const mediaDraftItems: ListingMediaDraftItem[] = item.images.map((uri, idx) => ({
        id: `${item.tempId}_photo_${idx}`,
        uri,
        fileName: uri.split('/').pop() || `photo_${idx}.jpg`,
        mimeType: 'image/jpeg',
        kind: 'image' as const,
        source: 'local' as const,
        status: 'draft' as const,
      }));
      const result = await executePublication(
        {
          mode: 'sell_now',
          mediaDraftItems,
          title: item.title.trim(),
          description: item.description.trim(),
          priceGbp: item.price,
          category: item.category || undefined,
          brand: item.brand || undefined,
          size: item.size || undefined,
          condition: item.condition || undefined,
          sellerId,
        },
        queue,
      );
      if (!result.ok || !result.listingId) {
        results.push({ success: false, tempId: item.tempId, error: result.error ?? 'Failed to create listing.' });
      } else {
        results.push({
          success: true,
          listingId: result.listingId,
          tempId: item.tempId,
          status: result.status,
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
      // never write its result into the next item's publication.
      await queue.reset();
    }
    onProgress?.(i + 1, total);
  }

  queue.destroy();
  return results;
}
