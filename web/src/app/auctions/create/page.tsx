'use client';

/**
 * /auctions/create — put one of your listings under the hammer.
 *
 * Orchestrated with domain components (<400 LOC standard):
 *  - AuctionItemPicker
 *  - AuctionPricingFields
 *  - AuctionScheduleFields
 *  - AuctionCommitSection
 *  - useCreateAuctionWorkflow
 *
 * ?relist=<auctionId> prefills the form from a prior unsold run — the
 * item binds to that auction's listing and its pricing/duration carry
 * over; the window starts fresh from now.
 */

import { Suspense } from 'react';
import { EmptyState } from '@/components/ui/EmptyState';
import { StateGate } from '@/components/flagship/StateGate';
import { UnknownOutcomeState } from '@/components/flagship/UnknownOutcomeState';
import { AppImage } from '@/components/ui/AppImage';
import { Icon } from '@/components/ui/Icon';
import { useCreateAuctionWorkflow } from '@/components/auctions/create/useCreateAuctionWorkflow';
import { AuctionItemPicker } from '@/components/auctions/create/AuctionItemPicker';
import { AuctionPricingFields } from '@/components/auctions/create/AuctionPricingFields';
import { AuctionScheduleFields } from '@/components/auctions/create/AuctionScheduleFields';
import { AuctionCommitSection } from '@/components/auctions/create/AuctionCommitSection';

function CreateAuctionPageInner() {
  const workflow = useCreateAuctionWorkflow();

  const {
    router,
    isGuest,
    isLoading,
    isError,
    refetch,
    available,
    listingId,
    relist,
    relistBound,
    relistPending,
    startingBid,
    setStartingBid,
    durationHours,
    setDurationHours,
    buyNowOn,
    setBuyNowOn,
    buyNowInput,
    setBuyNowInput,
    reserveOn,
    setReserveOn,
    reserveInput,
    setReserveInput,
    schedule,
    setSchedule,
    startAt,
    setStartAt,
    minStart,
    errors,
    setErrors,
    creating,
    liveMode,
    createOutcome,
    setCreateOutcome,
    checkingStatus,
    checkCreateStatus,
    pick,
    submit,
  } = workflow;

  if (isLoading || relistPending || isError) {
    return (
      <StateGate
        domain="inventory"
        isLoading={isLoading || relistPending}
        isError={isError}
        skeleton={
          <div className="mx-auto w-full max-w-measure px-4 pt-6 sm:px-6">
            <div role="status" className="flex flex-col gap-4" aria-busy aria-label="Loading your listings">
              <div className="skeleton h-7 w-56 rounded-md" />
              <div className="flex gap-3">
                <div className="skeleton h-24 w-24 rounded-lg" />
                <div className="flex flex-1 flex-col gap-2 pt-2">
                  <div className="skeleton h-4 w-2/3 rounded-sm" />
                  <div className="skeleton h-3 w-24 rounded-sm" />
                </div>
              </div>
            </div>
          </div>
        }
        onRetry={() => void refetch()}
        copy={{
          error: "Couldn't load your listings",
          errorRecovery: 'Check your connection and try again.',
        }}
      >
        {null}
      </StateGate>
    );
  }

  if (isGuest) {
    return (
      <EmptyState
        icon="auction"
        title="Sign in to create an auction"
        subtitle="Auctions are built from your listings — sign in to list and sell."
        actionLabel="Sign in"
        onAction={() => router.push('/auth')}
      />
    );
  }

  if (createOutcome === 'unknown') {
    return (
      <div className="mx-auto w-full max-w-measure px-4 pb-16 pt-6 sm:px-6">
        <UnknownOutcomeState
          body="The confirmation was lost — the auction may have been created. Check your auctions before submitting again; resubmitting replays the same request and can't double-list it."
          onCheckStatus={() => void checkCreateStatus()}
          checking={checkingStatus}
          onDismiss={() => setCreateOutcome(null)}
          dismissLabel="Back to form"
        />
      </div>
    );
  }

  if (available.length === 0 && !relistBound) {
    return (
      <EmptyState
        icon="inventory"
        title="Nothing to auction yet"
        subtitle="List an item first — auctions are built from your active listings."
        actionLabel="List an item"
        onAction={() => router.push('/sell')}
      />
    );
  }

  return (
    <div className="mx-auto w-full max-w-measure px-4 pb-16 pt-6 sm:px-6">
      <h1 className="text-screen-title text-text-primary">
        {relist != null ? 'Relist item' : 'Create auction'}
      </h1>
      {relist != null ? (
        <p className="mt-1 text-body text-text-secondary">
          Same item, fresh window — the prior run’s settings carried over.
        </p>
      ) : null}

      {relist != null ? (
        <p className="mt-4 rounded-md bg-surface-alt px-3 py-2.5 text-caption text-text-secondary">
          Relisting{' '}
          <span className="font-semibold text-text-primary">{relist.title}</span>
        </p>
      ) : null}

      {/* Workspace: the selected item owns the left context lane on
          wide viewports and the first DOM position on both — the form
          reads item → pricing → timing → commit in one order. */}
      <form
        onSubmit={submit}
        className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-[320px_minmax(0,1fr)] lg:gap-10"
      >
        {relist != null ? (
          /* The item is bound on a relist — the ended run's listing goes
             again, so the picker gives way to the bound row. */
          <div>
            <span className="text-label text-text-secondary">Item</span>
            <div className="mt-3 flex items-center gap-3">
              <div className="relative h-[72px] w-[72px] shrink-0 overflow-hidden rounded-md bg-surface-alt">
                {relist.image ? (
                  <AppImage
                    src={relist.image}
                    alt={relist.title}
                    fill
                    sizes="72px"
                    className="h-full w-full"
                  />
                ) : (
                  <span className="flex h-full w-full items-center justify-center">
                    <Icon name="image" size={20} className="text-text-muted" />
                  </span>
                )}
              </div>
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="clamp-2 text-body font-medium text-text-primary">
                  {relist.title}
                </span>
                <span className="text-caption text-text-muted">
                  Same item as the ended auction
                </span>
              </span>
            </div>
          </div>
        ) : (
          <AuctionItemPicker
            available={available}
            listingId={listingId}
            error={errors.item}
            onPick={pick}
          />
        )}

        <div className="flex flex-col gap-8">
          <section aria-labelledby="auction-pricing">
            <h2
              id="auction-pricing"
              className="text-section-title font-semibold text-text-primary"
            >
              Pricing
            </h2>
            <div className="mt-4 flex flex-col gap-5">
              <AuctionPricingFields
            startingBid={startingBid}
            onStartingBidChange={(val) => {
              setStartingBid(val);
              setErrors((e) => (e.startingBid ? { ...e, startingBid: undefined } : e));
            }}
            buyNowOn={buyNowOn}
            onToggleBuyNow={() => setBuyNowOn((on) => !on)}
            buyNowInput={buyNowInput}
            onBuyNowInputChange={(val) => {
              setBuyNowInput(val);
              setErrors((e) => (e.buyNow ? { ...e, buyNow: undefined } : e));
            }}
            reserveOn={reserveOn}
            onToggleReserve={() => setReserveOn((on) => !on)}
            reserveInput={reserveInput}
            onReserveInputChange={(val) => {
              setReserveInput(val);
              setErrors((e) => (e.reserve ? { ...e, reserve: undefined } : e));
            }}
                liveMode={liveMode}
                errors={errors}
              />
            </div>
          </section>

          <section aria-labelledby="auction-timing">
            <h2
              id="auction-timing"
              className="text-section-title font-semibold text-text-primary"
            >
              Timing
            </h2>
            <div className="mt-4 flex flex-col gap-5">
              <AuctionScheduleFields
                schedule={schedule}
                onScheduleChange={setSchedule}
                startAt={startAt}
                onStartAtChange={(val) => {
                  setStartAt(val);
                  setErrors((e) => (e.schedule ? { ...e, schedule: undefined } : e));
                }}
                minStart={minStart}
                durationHours={durationHours}
                onDurationChange={setDurationHours}
                error={errors.schedule}
              />
            </div>
          </section>

          <AuctionCommitSection
            creating={creating}
            schedule={schedule}
            liveMode={liveMode}
          />
        </div>
      </form>
    </div>
  );
}

export default function CreateAuctionPage() {
  // useCreateAuctionWorkflow reads ?relist= via useSearchParams — the
  // boundary is required under static rendering (same grammar as
  // /sell's ?edit= and /offers' ?listing=).
  return (
    <Suspense fallback={null}>
      <CreateAuctionPageInner />
    </Suspense>
  );
}
