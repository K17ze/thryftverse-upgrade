/**
 * listingValidation.ts — the one validation grammar for the sell lanes.
 *
 * Policy-aware completeness + publish-gate errors, extracted from
 * useSellScreenForm/sellScreenLogic so every flow that gates a listing
 * write (sell form today; bulk items and the AI flow via F4/F5) consumes
 * the same rules instead of re-deriving them per surface:
 *
 *  - `evaluateListingCompleteness` (re-exported from the shared contract):
 *    category-policy aware "can this activate" — required/recommended
 *    fields vary by category (brandless vintage and sizeless home goods
 *    are valid where the policy says so).
 *  - `buildPublishErrors`: the missing-field → inline-error map used on
 *    publish, including mode-specific floors (auction starting bid,
 *    co-own share math + auth photos).
 *  - `evaluatePublishReady`: the single publish-enable predicate the form
 *    hook's `publishReady` memo wraps — completeness floor + mode gates.
 *  - `draftMinimumViolations`: the POST /listings schema floor for a
 *    server-side draft save (title ≥3, description ≥10, finite price) —
 *    distinct from activation completeness and kept honest to the
 *    backend's own minimums.
 *
 * Signatures are frozen — F4 (bulk) imports these names directly.
 */

import { sanitizeDecimalInput } from '../../utils/currencyAuthoringFlows';
import {
  evaluateListingCompleteness,
  type ListingCompletenessResult,
  type ListingFieldKey,
} from '../../contracts/listingCategoryPolicy';
import type { ListingMode } from '../../components/listing/ListingModeSelector';
import {
  validateListingAttributes,
  type ListingAttributes,
} from '../../services/categoryAttributes';

export {
  evaluateListingCompleteness,
  resolveListingCategoryPolicy,
  isBrandlessValid,
  isSizelessValid,
} from '../../contracts/listingCategoryPolicy';
export type {
  ListingCompletenessResult,
  ListingFieldKey,
  ListingFieldValues,
  ListingCategoryPresentationPolicy,
} from '../../contracts/listingCategoryPolicy';

/* ── Publish errors ────────────────────────────────────────────────────── */

export interface PublishErrorInput {
  missingRequired: ListingFieldKey[];
  listingMode: ListingMode;
  trimmedDescription: string;
  numericPrice: number;
  shareCountInput: string;
  sharePriceInput: string;
  authPhotosLength: number;
  startingBid: string;
  /** Category context + authored item specifics (FE1). When `attributes`
   *  is provided the category-attribute registry validates the map —
   *  missing required specifics, undeclared keys and constraint
   *  violations all fail. `undefined` means the surface does not carry
   *  attributes (the lenient legacy contract; bulk/AI flows omit it). */
  category?: string;
  subcategory?: string;
  condition?: string;
  attributes?: ListingAttributes;
}

/**
 * Map missing/invalid fields to inline error copy keyed by form slot.
 * Field names are the errors-record keys the screens render next to each
 * input (`errors.photos`, `errors.shareCount`, …) — do not rename without
 * the render sites.
 */
export function buildPublishErrors(input: PublishErrorInput): Record<string, string> {
  const nextErrors: Record<string, string> = {};

  for (const field of input.missingRequired) {
    switch (field) {
      case 'title': nextErrors.title = 'Add a title.'; break;
      case 'category': nextErrors.category = 'Select a category.'; break;
      case 'size': nextErrors.size = 'Choose a size.'; break;
      case 'condition': nextErrors.condition = 'Choose a condition.'; break;
      case 'images': nextErrors.photos = 'Add at least one photo before publishing.'; break;
      case 'description':
        if (!input.trimmedDescription || input.trimmedDescription.length < 10)
          nextErrors.description = 'Add a description with at least 10 characters.';
        break;
      case 'price':
        if (!Number.isFinite(input.numericPrice) || input.numericPrice <= 0)
          nextErrors.price = 'Enter a valid price greater than 0.';
        break;
      default: break;
    }
  }

  if (input.listingMode === 'co_own') {
    const shareCount = Math.floor(Number(input.shareCountInput));
    const sharePrice = Number(sanitizeDecimalInput(input.sharePriceInput));
    if (!Number.isFinite(shareCount) || shareCount <= 0) nextErrors.shareCount = 'Enter a valid share count.';
    if (!Number.isFinite(sharePrice) || sharePrice <= 0) nextErrors.sharePrice = 'Enter a valid share price.';
    if (input.authPhotosLength === 0) nextErrors.authPhotos = 'Attach authentication photos before issuing co-own units.';
  }

  if (input.listingMode === 'auction') {
    const bid = Number(sanitizeDecimalInput(input.startingBid));
    if (!Number.isFinite(bid) || bid <= 0) nextErrors.startingBid = 'Enter a valid starting bid greater than 0.';
  }

  // Item specifics (GAP #1 — eBay Essential/Optional grammar): the
  // registry is the single validator, so the client error lands on the
  // same field the server would reject. Condition violations stay on the
  // condition slot — the fix lives in the pricing section, not specifics.
  if (input.attributes !== undefined) {
    const validation = validateListingAttributes(
      input.category,
      input.attributes,
      input.condition,
      input.subcategory,
    );
    if (!validation.ok) {
      const missingRequired = validation.errors
        .filter((e) => e.code === 'missing_required_attribute' && e.attribute)
        .map((e) => e.attribute!);
      for (const err of validation.errors) {
        if (err.code === 'condition_not_allowed_for_category') {
          if (!nextErrors.condition) {
            nextErrors.condition = 'This condition is not valid for the selected category.';
          }
        } else if (!nextErrors.attributes) {
          nextErrors.attributes = missingRequired.length > 0
            ? `Add required specifics: ${missingRequired.join(', ')}.`
            : err.message;
        }
      }
    }
  }

  return nextErrors;
}

/* ── Publish readiness ─────────────────────────────────────────────────── */

export interface PublishReadinessInput {
  completeness: Pick<ListingCompletenessResult, 'canActivate'>;
  /** description ≥ 10 chars (the server's description minimum). */
  hasDescription: boolean;
  listingMode: ListingMode;
  hasValidPrice: boolean;
  hasValidStartingBid: boolean;
  hasValidShareCount: boolean;
  hasValidSharePrice: boolean;
  /** Co-own requires at least one authentication photo. */
  hasAuthPhotos: boolean;
}

/**
 * The publish-enable predicate: category-policy activation floor plus the
 * mode-specific financial requirements. SellScreen's publish button AND
 * the publish submit path both derive from this so the disabled state and
 * the error path never disagree.
 */
export function evaluatePublishReady(input: PublishReadinessInput): boolean {
  if (!input.completeness.canActivate) return false;
  if (!input.hasDescription) return false;
  if (input.listingMode === 'auction') return input.hasValidStartingBid;
  if (input.listingMode === 'co_own') {
    return (
      input.hasValidPrice &&
      input.hasValidShareCount &&
      input.hasValidSharePrice &&
      input.hasAuthPhotos
    );
  }
  return input.hasValidPrice;
}

/* ── Server-draft minimums ─────────────────────────────────────────────── */

export interface DraftMinimumsInput {
  trimmedTitle: string;
  trimmedDescription: string;
  numericPrice: number;
}

export interface DraftMinimumViolations {
  title: boolean;
  description: boolean;
  price: boolean;
}

/**
 * The POST /listings schema floor that applies even to `status: 'draft'`
 * saves: title ≥ 3, description ≥ 10, finite non-negative price. This is
 * deliberately NOT the activation gate — a draft may legitimately lack
 * photos/category — it mirrors only the backend's own field minimums so
 * the save round-trip never carries a body the schema would reject.
 */
export function draftMinimumViolations(input: DraftMinimumsInput): DraftMinimumViolations {
  return {
    title: input.trimmedTitle.length < 3,
    description: input.trimmedDescription.length < 10,
    price: !Number.isFinite(input.numericPrice) || input.numericPrice < 0,
  };
}

/**
 * Field labels for the completeness summary — the ListingFieldKey →
 * `sell:form.fields.*` i18n key map, hoisted to module scope so it is
 * stable across renders (the literal used to sit inside the hook and in
 * memo deps, recomputing every render).
 */
export const LISTING_FIELD_LABEL_KEYS: Record<ListingFieldKey, string> = {
  title: 'form.fields.title',
  description: 'form.fields.description',
  price: 'form.fields.price',
  category: 'form.fields.category',
  subcategory: 'form.fields.subcategory',
  brand: 'form.fields.brand',
  size: 'form.fields.size',
  condition: 'form.fields.condition',
  images: 'form.fields.images',
  shippingMethod: 'form.fields.shippingMethod',
  shippingPayer: 'form.fields.shippingPayer',
};
