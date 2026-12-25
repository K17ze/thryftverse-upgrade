'use client';

/**
 * A listing this reader cannot be shown.
 *
 * The item exists; the market is not carrying it for this reader right now —
 * held by another checkout, being sold in an auction, paused, queued, under
 * review. The product page must say which, because the difference is what the
 * reader acts on: "reserved" means someone else's checkout may fail, "in an
 * auction" means there is a way in, "doesn't exist" means leave.
 *
 * The reason arrives as a code from the backend (resolved by
 * packages/domain/listingCapabilities.js) and the words come from the shared
 * catalogue. Nothing here is authored locally, and nothing here is a retry:
 * re-asking the same question about a paused item returns the same answer, so
 * the recovery offered is somewhere else to go.
 */

import { EmptyState } from '@/components/ui/EmptyState';
import { useTransitionRouter } from '@/lib/transitions';
import { useStateCopyActions } from '@/lib/state-copy';
import { useLocale } from '@/lib/i18n';
import { listingNotAvailableCopy } from './listingNotAvailableModel';
import {
  LISTING_VISIBILITY_REASONS,
  type ListingVisibilityReason,
} from '../../../../packages/domain/listingCapabilities';

export function ListingUnavailable({
  reason,
  auctionId,
}: {
  reason: ListingVisibilityReason | null;
  /** The lot's live auction id when the 403 named one — the run holding this
   *  listing. Present, "in an auction" stops being a fact with no door and
   *  becomes the bid surface itself. */
  auctionId?: string | null;
}) {
  const { t } = useLocale();
  const actions = useStateCopyActions();
  const router = useTransitionRouter();
  const copy = listingNotAvailableCopy(reason);
  const auctionHref =
    reason === LISTING_VISIBILITY_REASONS.inAuction && auctionId
      ? `/auctions/${auctionId}`
      : null;

  return (
    <EmptyState
      icon="pricetag"
      titleAs="h1"
      announce
      title={t(copy.titleKey)}
      subtitle={t(copy.bodyKey)}
      actionLabel={auctionHref ? t('listing.detail.viewAuction') : actions.browseListings}
      onAction={() => router.push(auctionHref ?? '/explore')}
    />
  );
}
