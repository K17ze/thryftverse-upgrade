import React from 'react';
import type { User } from '@/lib/contracts/domain';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ListEnd } from '@/components/ui/ListEnd';
import { RowSkeleton } from '@/components/orders/RowSkeleton';
import {
  OfferRow,
  OFFER_ROW_GRID,
  type OfferRowAction,
} from '@/components/orders/OfferRow';
import type { CommerceOffer } from '@/lib/data/fixtures-commerce';
import type { OfferStatusFilter, OfferTab } from './useOffersWorkflow';

export function OffersListContent({
  sessionLoading,
  user,
  offers,
  loadError,
  retryLoad,
  visible,
  tab,
  statusFilter,
  scopedListingId,
  viewerId,
  nowMs,
  hasNextPage,
  isFetchingNextPage,
  isFetchNextPageError,
  onLoadMore,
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
  statusFilter: OfferStatusFilter;
  scopedListingId: string | null;
  viewerId: string;
  nowMs: number;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  isFetchNextPageError: boolean;
  onLoadMore: () => void;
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
    // A filtered-empty view is its own state: under an active status
    // filter the segment's plain "no offers" copy would claim an absence
    // the window does not have — the rows exist, they are just not in
    // this filter. Segments are keyed on AUTHORSHIP (received = rows the
    // counterparty authored — a buyer's offers AND a seller's counters
    // and private offers; sent = rows the viewer authored), so the copy
    // says "made to you" / "you make", never "from buyers".
    const empty = (() => {
      if (statusFilter === 'pending') {
        return {
          icon: 'offer' as const,
          title: tab === 'received' ? 'No pending offers received' : 'No pending offers sent',
          subtitle: 'Offers awaiting a response land here.',
        };
      }
      if (statusFilter === 'closed') {
        return {
          icon: 'offer' as const,
          title: tab === 'received' ? 'No closed offers received' : 'No closed offers sent',
          subtitle: 'Accepted, declined, expired and cancelled offers land here.',
        };
      }
      if (scopedListingId) {
        return {
          icon: 'offer' as const,
          title: 'No offers on this item',
          subtitle: 'Clear the item filter to see every offer.',
        };
      }
      return tab === 'received'
        ? {
            icon: 'offer' as const,
            title: 'No offers yet',
            subtitle: 'Offers made to you land here.',
          }
        : {
            icon: 'offer' as const,
            title: 'No offers sent',
            subtitle: 'Offers you make on listings land here.',
          };
    })();
    return (
      <EmptyState
        icon={empty.icon}
        title={empty.title}
        subtitle={empty.subtitle}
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

    {/* Load more — a deliberate step, not a scroll trap (the auctions
        board's grammar): the window walks the wire's nextCursor only when
        the reader asks. A failed append disarms to a quiet inline retry —
        the rows already on screen stay true. */}
    {hasNextPage || isFetchNextPageError ? (
      <div className="flex justify-center pt-6">
        {isFetchNextPageError ? (
          <button
            type="button"
            onClick={onLoadMore}
            className="pressable rounded-md px-3 py-2 text-caption font-semibold text-brand"
          >
            Couldn&apos;t load more — try again
          </button>
        ) : (
          <Button
            variant="outline"
            size="md"
            onClick={onLoadMore}
            disabled={isFetchingNextPage}
            aria-busy={isFetchingNextPage}
          >
            {isFetchingNextPage ? 'Loading…' : 'Load more'}
          </Button>
        )}
      </div>
    ) : (
      /* End of the window — sign the standing set off rather than letting
         it die into whitespace; browsing stays the one real forward step
         (same destination the empty state offers). */
      <ListEnd action={{ href: '/explore', label: 'Browse items' }} />
    )}
    </>
  );
}
