/**
 * Listing templates — the composer's reusable field scaffolding.
 *
 * A template is the SellDraft field subset worth repeating across items:
 * category, subcategory, condition, size, brand, description boilerplate,
 * discovery tags, price defaults, sustainability claims and postage
 * choices. Two draft fields are deliberately excluded and can never be
 * templated:
 *
 *   - `title`  — per-item identity; a templated title produces duplicate
 *     listings, not a shortcut.
 *   - `photos` — media is always per-item (the backend's strict schema
 *     rejects media keys too, so this holds in both directions).
 *
 * Storage mirrors the draft mechanism the composer already uses: a
 * versioned localStorage store in fixture mode and as the graceful
 * fallback, the `listing_templates` table (migration 347) in live mode.
 */

import {
  canonicalCategoryId,
  canonicalCondition,
  canonicalSubcategoryId,
} from '../taxonomy';
import {
  isShippingMethod,
  isShippingPayer,
  type SellDraft,
  type ShippingMethod,
  type ShippingPayer,
} from './sellDraftTypes';
import type { ListingCondition } from '@/lib/contracts/domain';

/** The draft fields a template owns — everything minus per-item data. */
export interface ListingTemplateFields {
  brand: string;
  category: string;
  subcategory: string;
  condition: ListingCondition | '';
  size: string;
  description: string;
  tags: string[];
  price: string;
  originalPrice: string;
  sustainabilityTags: string[];
  shippingMethod: ShippingMethod | '';
  shippingPayer: ShippingPayer | '';
}

export interface ListingTemplate {
  id: string;
  name: string;
  fields: ListingTemplateFields;
  useCount: number;
  lastUsedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export const EMPTY_TEMPLATE_FIELDS: ListingTemplateFields = {
  brand: '',
  category: '',
  subcategory: '',
  condition: '',
  size: '',
  description: '',
  tags: [],
  price: '',
  originalPrice: '',
  sustainabilityTags: [],
  shippingMethod: '',
  shippingPayer: '',
};

/** Capture the current form as template fields — photos/title excluded. */
export function templateFieldsFromDraft(draft: SellDraft): ListingTemplateFields {
  return {
    brand: draft.brand,
    category: draft.category,
    subcategory: draft.subcategory,
    condition: draft.condition,
    size: draft.size,
    description: draft.description,
    tags: [...draft.tags],
    price: draft.price,
    originalPrice: draft.originalPrice,
    sustainabilityTags: [...draft.sustainabilityTags],
    shippingMethod: draft.shippingMethod,
    shippingPayer: draft.shippingPayer,
  };
}

/**
 * A template worth saving — at least one field beyond a bare draft.
 * Saving an empty template would offer a picker row that applies nothing.
 */
export function templateFieldsHaveContent(fields: ListingTemplateFields): boolean {
  return Boolean(
    fields.brand.trim() ||
      fields.category ||
      fields.subcategory ||
      fields.condition ||
      fields.size ||
      fields.description.trim() ||
      fields.tags.length ||
      fields.price.trim() ||
      fields.originalPrice.trim() ||
      fields.sustainabilityTags.length ||
      fields.shippingMethod ||
      fields.shippingPayer,
  );
}

/**
 * Project a stored field payload onto the template contract. The wire and
 * the localStorage record share this normaliser: unknown keys drop, wrong
 * types reset, so a stale or foreign record can never inject media or
 * malformed values into the composer.
 */
export function normaliseTemplateFields(value: unknown): ListingTemplateFields {
  const src = (value && typeof value === 'object' ? value : {}) as Record<
    string,
    unknown
  >;
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  const strArr = (v: unknown, max: number) =>
    Array.isArray(v)
      ? v.filter((t): t is string => typeof t === 'string').slice(0, max)
      : [];
  return {
    brand: str(src.brand),
    category: str(src.category),
    subcategory: str(src.subcategory),
    condition: str(src.condition) as ListingCondition | '',
    size: str(src.size),
    description: str(src.description),
    tags: strArr(src.tags, 16),
    price: str(src.price),
    originalPrice: str(src.originalPrice),
    sustainabilityTags: strArr(src.sustainabilityTags, 12),
    shippingMethod: str(src.shippingMethod) as ShippingMethod | '',
    shippingPayer: str(src.shippingPayer) as ShippingPayer | '',
  };
}

/**
 * Template → draft patch for the composer. Taxonomy values restore through
 * the same canonicalisers as draft resume — a template saved before the
 * canonical vocabulary shipped normalises to known ids or clears for an
 * explicit re-pick rather than republishing an unrecognisable value.
 * Photos and title are never touched: the patch carries no key for them.
 */
export function draftPatchFromTemplate(
  fields: ListingTemplateFields,
): Partial<SellDraft> {
  const category = canonicalCategoryId(fields.category);
  return {
    brand: fields.brand,
    category,
    subcategory: canonicalSubcategoryId(category, fields.subcategory),
    condition: canonicalCondition(fields.condition),
    size: fields.size,
    description: fields.description,
    tags: [...fields.tags],
    price: fields.price,
    originalPrice: fields.originalPrice,
    sustainabilityTags: [...fields.sustainabilityTags],
    shippingMethod: isShippingMethod(fields.shippingMethod)
      ? fields.shippingMethod
      : '',
    shippingPayer: isShippingPayer(fields.shippingPayer)
      ? fields.shippingPayer
      : '',
  };
}
