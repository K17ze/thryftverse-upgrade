'use client';

import React from 'react';
import { Badge } from '@/components/ui/Badge';
import { listingNamespacedKey } from '@/lib/commerce/capabilities';
import type { TParams } from '@/lib/i18n/locales';
import {
  getListingStatusTone,
  listingStatusExplanationKey,
  listingStatusLabelKey,
  type ResolvedListingStatus,
} from '../../../../../packages/domain/listingStatus';

/**
 * What a status looks like on this surface.
 *
 * The word and the tone are not authored here: they come from
 * `packages/domain/listingStatus.js`, the same vocabulary the native inventory
 * row reads and the API's own mapper resolves rows through. The tone is semantic
 * and shared with the order surfaces; how a tone looks *here* is this table's
 * own palette, which is the split the native row uses too (InventoryRow's
 * `STATUS_ACCENT_BY_TONE`). Colour follows the meaning — it is not the meaning,
 * and the word is always present beside it (§13).
 *
 * `pending` covers the states that are real but not live yet — a draft, a queued
 * listing — which is why a scheduled row no longer recedes into the neutral grey
 * it used to share with an unrelated backend exception.
 *
 * The shared resolvers answer in the listing namespace (`status.draft.label`)
 * because native callers pass them to a listing-namespaced translator; this
 * client's tree is rooted, so every key is qualified through
 * `listingNamespacedKey` — the same helper the product page's state copy uses.
 * Unqualified, a badge renders its own key path.
 */
const BADGE_VARIANT_BY_TONE: Record<
  ReturnType<typeof getListingStatusTone>,
  'success' | 'warning' | 'neutral'
> = {
  active: 'success',
  pending: 'warning',
  warning: 'warning',
  muted: 'neutral',
};

const META_TEXT_BY_TONE: Record<ReturnType<typeof getListingStatusTone>, string> = {
  active: 'text-success-text',
  pending: 'text-warning-text',
  warning: 'text-warning-text',
  muted: '',
};

type Translate = (key: string, params?: TParams) => string;

/** The status word, in the reader's language. Used by the compact meta line on
 *  small screens, where there is no room for a badge. */
export function statusWord(t: Translate, status: ResolvedListingStatus): string {
  return t(listingNamespacedKey(listingStatusLabelKey(status)));
}

/** The colour the compact status word carries. Derived from the same tone as the
 *  badge, so the short form and the full form cannot disagree. */
export function statusWordTextClass(status: ResolvedListingStatus): string {
  return META_TEXT_BY_TONE[getListingStatusTone(status)];
}

export function statusBadge(t: Translate, status: ResolvedListingStatus) {
  return (
    <Badge variant={BADGE_VARIANT_BY_TONE[getListingStatusTone(status)]}>
      {t(listingNamespacedKey(listingStatusLabelKey(status)))}
    </Badge>
  );
}

/**
 * The reason a row isn't live, stated under the badge.
 *
 * Only two states carry an explanation in the shared vocabulary — a hold for
 * review, and a queue — which is exactly the pair this table used to hide behind
 * one "On hold" word. Rendering the reason is what makes the state actionable
 * rather than alarming (§11: no failure without a recovery).
 */
export function statusExplanation(
  t: Translate,
  status: ResolvedListingStatus,
): string | null {
  const key = listingNamespacedKey(listingStatusExplanationKey(status));
  return key ? t(key) : null;
}
