import React from 'react';
import type { User } from '@/lib/contracts/domain';
import { EmptyState } from '@/components/ui/EmptyState';
import { ListEnd } from '@/components/ui/ListEnd';
import { RowSkeleton } from '@/components/orders/RowSkeleton';
import {
  OfferRow,
  OFFER_ROW_GRID,
  type OfferRowAction,
} from '@/components/orders/OfferRow';
import type { CommerceOffer } from '@/lib/data/fixtures-commerce';
import type { OfferTab } from './useOffersWorkflow';

export function OffersListContent({
  sessionLoading,
  user,
  offers,
  loadError,
  retryLoad,
  visible,
  tab,
  scopedListingId,
  viewerId,
  nowMs,
  onAction,
  onNavigateAuth,
  onNavigateExplore,
}: {
  sessionLoading: boolean;
  user: User | null;
  offers: CommerceOffer[] | null;
  loadError: boolean;
  retryLoad: () => void;
  visible: CommerceOffer[];
  tab: OfferTab;
  scopedListingId: string | null;
  viewerId: string;
  nowMs: number;
  onAction: (offer: CommerceOffer, action: OfferRowAction) => void;
  onNavigateAuth: () => void;
  onNavigateExplore: () => void;
}) {
  if (sessionLoading) {
    return <RowSkeleton variant="offer" />;
  }

  if (!user) {
    return (
      <EmptyState
        icon="profile"
        title="Sign in to view your offers"
        subtitle="Offers you send and receive are tied to your account."
        actionLabel="Sign in"
        actionVariant="primary"
        onAction={onNavigateAuth}
      />
    );
  }

  if (offers === null) {
    if (loadError) {
      return (
        <EmptyState
          icon="alert"
          title="Couldn't load offers"
          subtitle="Check your connection and try again — your offers are safe."
          actionLabel="Try again"
          actionVariant="primary"
          onAction={retryLoad}
        />
      );
    }
    return <RowSkeleton variant="offer" />;
  }

  if (visible.length === 0) {
    return (
      <EmptyState
        icon="offer"
        title={tab === 'received' ? 'No offers received' : 'No offers sent'}
        subtitle={
          scopedListingId
            ? 'No offers on this item yet — clear the filter to see every offer.'
            : tab === 'received'
              ? 'When a buyer offers on your listings, you can accept, decline or counter here.'
              : 'Offers you make on listings show up here so you can track the response.'
        }
        actionLabel="Browse items"
        actionVariant="primary"
        onAction={onNavigateExplore}
      />
    );
  }

  return (
    <>
    {/* Board column header — desktop table grammar; shares the row grid
        so labels sit over their columns. The list's border-t supplies
        the hairline under it. Visual signpost only. */}
    <div
      aria-hidden="true"
      className={`hidden lg:grid ${OFFER_ROW_GRID} lg:gap-x-5 lg:pb-2`}
    >
      <span />
      <span className="text-label text-text-muted">Item</span>
      <span className="text-label text-text-muted">
        {tab === 'received' ? 'From' : 'To'}
      </span>
      <span className="text-right text-label text-text-muted">Offer</span>
      <span className="text-right text-label text-text-muted">Status</span>
      <span />
    </div>

    {/* The standing set mutates under the reader (accept / decline /
        counter / expire) — polite announcements keep the negotiation's
        state honest without a focus steal. */}
    <ul
      className="divide-y divide-border-subtle border-y border-border-subtle"
      role="list"
      aria-label={tab === 'received' ? 'Received offers' : 'Sent offers'}
      aria-live="polite"
      aria-atomic="false"
      aria-relevant="additions removals"
    >
      {visible.map((offer) => (
        <OfferRow
          key={offer.id}
          offer={offer}
          direction={tab}
          viewerId={viewerId}
          nowMs={nowMs}
          onAction={onAction}
        />
      ))}
    </ul>

    {/* Non-paginated board — sign the standing set off rather than
        letting it die into whitespace; browsing stays the one real
        forward step (same destination the empty state offers). */}
    <ListEnd action={{ href: '/explore', label: 'Browse items' }} />
    </>
  );
}
