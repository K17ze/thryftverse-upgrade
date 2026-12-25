'use client';

/**
 * /offers — the offer lifecycle surface. Received / Sent tabs (keyed on
 * AUTHORSHIP — received = rows the counterparty authored, sent = rows the
 * viewer authored), an All / Pending / Closed status filter over the
 * server-paged window, actionable rows (accept / decline / counter /
 * withdraw), a confirmation sheet ahead of every money/exit write (port of
 * the native OffersScreen's ConfirmationSheet ceremony), a live 15s poll
 * while mounted, ?listing= scoping for the manage-listing "View offers"
 * deep link, and skeleton + per-tab empty states.
 */

import { Fragment, Suspense, useId } from 'react';
import dynamic from 'next/dynamic';
import { Skeleton } from '@/components/ui/Skeleton';
import { Tabs, tabId, tabPanelId } from '@/components/ui/Tabs';
import { RowSkeleton } from '@/components/orders/RowSkeleton';
import { OfferConfirmSheet } from '@/components/offers/OfferConfirmSheet';
import { OffersScopeBanner } from '@/components/offers/OffersScopeBanner';
import { OffersListContent } from '@/components/offers/OffersListContent';
import { useOffersWorkflow, type OfferStatusFilter } from '@/components/offers/useOffersWorkflow';
import { DECLINE_REASON_LABEL } from '@/lib/commerce/offerLabels';

// The sheet mounts only behind counterTarget — lazy keeps it off the
// offers route's initial bundle (same grammar as the PDP consumers).
const OfferSheet = dynamic(
  () => import('@/components/pdp/OfferSheet').then((m) => m.OfferSheet),
  { ssr: false },
);

/** The window's status filter — the server-side predicate under the
 *  segment rail. 'all' sends no status param; the other two are the
 *  route's family arms. */
const STATUS_FILTERS: readonly { key: OfferStatusFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'pending', label: 'Pending' },
  { key: 'closed', label: 'Closed' },
];

/** Decline-reason options — derived from the canonical label map so the
 *  picker and the row that shows the reason under "Declined" can never
 *  drift. */
const DECLINE_REASON_OPTIONS: readonly { value: string; label: string }[] =
  Object.entries(DECLINE_REASON_LABEL).map(([value, label]) => ({ value, label }));

function OffersView() {
  const {
    router,
    user,
    sessionLoading,
    viewerId,
    scopedListingId,
    scopedListing,
    tab,
    setTab,
    statusFilter,
    setStatusFilter,
    tabCounts,
    offers,
    loadError,
    retryLoad,
    visible,
    nowMs,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    loadMore,
    handleAction,
    confirm,
    confirmBusy,
    confirmListing,
    setConfirm,
    declineReason,
    setDeclineReason,
    runConfirmed,
    counterTarget,
    counterListing,
    setCounterTarget,
    handleSendCounter,
  } = useOffersWorkflow();
  const tabsId = useId();

  return (
    <div className="mx-auto max-w-205 px-4 py-8 sm:px-6 lg:max-w-shell">
      <h1 className="text-screen-title text-text-primary">Offers</h1>

      {/* Listing scope — the manage-listing "View offers" deep link names
          the item and carries the reset back to the full list. */}
      <OffersScopeBanner
        scopedListingId={scopedListingId}
        scopedListing={scopedListing}
      />

      <Tabs
        className="-mx-4 mt-4 sm:-mx-6"
        railClassName="px-1 sm:px-3"
        tabs={[
          { key: 'received', label: 'Received', count: tabCounts.received },
          { key: 'sent', label: 'Sent', count: tabCounts.sent },
        ]}
        active={tab}
        onChange={setTab}
        ariaLabel="Offer sections"
        idBase={tabsId}
      />

      {/* Status filter — the window's server-side predicate, flat text
          toggles under the segment rail (the same selection grammar the
          composer's expiry row uses): the segments own the selection
          indicator, the filter owns weight + colour — never colour
          alone. A filter change opens a new window (the key carries it);
          the rows on screen were fetched under the previous predicate. */}
      <div
        className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1"
        role="group"
        aria-label="Offer status"
      >
        {STATUS_FILTERS.map((filter, index) => {
          const active = statusFilter === filter.key;
          return (
            <Fragment key={filter.key}>
              {index > 0 ? (
                <span aria-hidden className="h-3.5 w-px bg-border-subtle" />
              ) : null}
              <button
                type="button"
                aria-pressed={active}
                onClick={() => setStatusFilter(filter.key)}
                className={`pressable relative py-1 text-body after:absolute after:-inset-y-1 after:content-[""] ${
                  active
                    ? 'font-semibold text-text-primary'
                    : 'font-medium text-text-secondary hover:text-text-primary'
                }`}
              >
                {filter.label}
              </button>
            </Fragment>
          );
        })}
      </div>

      <div
        className="mt-5"
        role="tabpanel"
        id={tabPanelId(tabsId, tab)}
        aria-labelledby={tabId(tabsId, tab)}
      >
        <OffersListContent
          sessionLoading={sessionLoading}
          user={user}
          offers={offers}
          loadError={loadError}
          retryLoad={retryLoad}
          visible={visible}
          tab={tab}
          statusFilter={statusFilter}
          scopedListingId={scopedListingId}
          viewerId={viewerId}
          nowMs={nowMs}
          hasNextPage={hasNextPage}
          isFetchingNextPage={isFetchingNextPage}
          isFetchNextPageError={isFetchNextPageError}
          onLoadMore={loadMore}
          onAction={handleAction}
          onNavigateAuth={() => router.push('/auth')}
          onNavigateExplore={() => router.push('/explore')}
        />
      </div>

      {/* Confirmation ceremony — every accept/decline/cancel waits here
          until the confirm button fires the mutation. */}
      <OfferConfirmSheet
        confirm={confirm}
        viewerId={viewerId}
        listingTitle={confirmListing?.title}
        busy={confirmBusy}
        reasons={DECLINE_REASON_OPTIONS as Array<{ value: string; label: string }>}
        selectedReason={declineReason}
        onSelectReason={setDeclineReason}
        reasonsLabel="Decline reason"
        onConfirm={runConfirmed}
        onClose={() => {
          setDeclineReason(null);
          setConfirm(null);
        }}
      />

      {/* Counter sheet — reuses the PDP offer grammar */}
      {counterTarget && counterListing ? (
        <OfferSheet
          open={!!counterTarget}
          onClose={() => setCounterTarget(null)}
          listing={counterListing}
          counterTo={{
            amount: counterTarget.amount,
            label: counterTarget.counterRound > 0 ? 'Their counter' : 'Their offer',
          }}
          onSend={handleSendCounter}
        />
      ) : null}
    </div>
  );
}

export default function OffersPage() {
  return (
    // OffersView reads ?listing= via useSearchParams — the boundary keeps
    // the prerender bailout painting structure, not blank (same grammar
    // as /sell and /settings).
    <Suspense
      fallback={
        <div role="status"
          className="mx-auto max-w-205 px-4 py-8 sm:px-6 lg:max-w-shell"
          aria-busy
          aria-label="Loading offers"
        >
          <Skeleton className="h-8 w-32" />
          <Skeleton className="mt-4 h-10 w-72" />
          <div className="mt-5">
            <RowSkeleton variant="offer" />
          </div>
        </div>
      }
    >
      <OffersView />
    </Suspense>
  );
}
