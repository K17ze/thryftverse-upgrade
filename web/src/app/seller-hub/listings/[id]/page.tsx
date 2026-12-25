'use client';

/**
 * /seller-hub/listings/[id] — per-listing manage surface (mobile
 * ManageListingScreen parity). Media rail, identity, a buyer-activity
 * metric strip, then the action set: share, preview, offer-to-likers,
 * promote, pause/resume, mark sold/relist, delete. Stats open the shared
 * ListingStatsSheet — one stats contract, no duplicated metrics.
 */

import { use, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { StateGate } from '@/components/flagship/StateGate';
import { Icon } from '@/components/ui/Icon';
import { Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { SellerSectionNav } from '@/components/seller/SellerSectionNav';
import { listingStatusOf } from '@/components/seller/listingManagementModel';
import { useMyListings } from '@/lib/hooks/queries';
import {
  useAdjustListingPrice,
  useFulfilmentCounts,
  useLikerOfferHistory,
  useListingBatchCommand,
  useListingStats,
  useListingStatusPatch,
} from '@/lib/hooks/seller-queries';
import { ApiRequestError, isRecord } from '@/lib/api/http';
import { DATA_MODE } from '@/lib/api/client';
import { relistListing, scheduleListing, unscheduleListing } from '@/lib/api/services/listings';
import { useLocale } from '@/lib/i18n';
import { formatPrice } from '@/lib/utils/format';
import { ListingManageMediaRail } from '@/components/seller/detail/ListingManageMediaRail';
import { ListingManageIdentity } from '@/components/seller/detail/ListingManageIdentity';
import { ListingManageActivityMetrics } from '@/components/seller/detail/ListingManageActivityMetrics';
import {
  ListingManageActionMenu,
  type ListingLifecycleCommand,
  type ListingPendingAction,
} from '@/components/seller/detail/ListingManageActionMenu';
import { ListingManageSheets } from '@/components/seller/detail/ListingManageSheets';
import { CouponBlastSheet } from '@/components/seller/CouponBlastSheet';
import { ListingScheduleSheet } from '@/components/seller/ListingScheduleSheet';
import { SmartSellCard } from '@/components/sell/SmartSellCard';

export default function ManageListingPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const router = useRouter();
  const { show } = useToast();
  const { t } = useLocale();
  const queryClient = useQueryClient();
  const counts = useFulfilmentCounts();
  const batch = useListingBatchCommand();
  const statusPatch = useListingStatusPatch();
  const priceAdjust = useAdjustListingPrice();

  const { data, isLoading, isError, refetch } = useMyListings();
  const listing = useMemo(
    () => (data ?? []).find((l) => l.id === id) ?? null,
    [data, id],
  );
  const status = listing ? listingStatusOf(listing) : null;
  const stats = useListingStats(listing?.id ?? null, '30d');
  const lastOffer = useLikerOfferHistory(listing?.id ?? null);

  const [statsOpen, setStatsOpen] = useState(false);
  const [offerOpen, setOfferOpen] = useState(false);
  // Coupon blast (eBay SendCouponActivity grammar) — live mode only; the
  // menu row is absent in fixture mode rather than dead.
  const [couponBlastOpen, setCouponBlastOpen] = useState(false);
  const [promoteOpen, setPromoteOpen] = useState(false);
  const [bumpOpen, setBumpOpen] = useState(false);
  const [priceOpen, setPriceOpen] = useState(false);
  const [priceDraft, setPriceDraft] = useState('');
  const [pending, setPending] = useState<ListingPendingAction | null>(null);
  // Go-live picker for a queued row — the schedule grammar as its own
  // sheet so a scheduled listing can move its slot instead of being
  // unscheduled and recreated.
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [reschedulePending, setReschedulePending] = useState(false);

  const share = async () => {
    if (!listing) return;
    const url = `${window.location.origin}/item/${listing.id}`;
    const payload = { title: listing.title, text: listing.title, url };
    try {
      if (navigator.share) {
        await navigator.share(payload);
        return;
      }
      await navigator.clipboard.writeText(url);
      show('Link copied', 'success');
    } catch {
      // AbortError = share sheet dismissed — not an error state
    }
  };

  const act = () => {
    if (!listing || !pending) return;
    const done = pending;
    if (done.kind === 'mark-sold') {
      statusPatch.mutate(
        { listingId: listing.id, status: 'sold' },
        {
          onSuccess: () => {
            setPending(null);
            show(`“${listing.title}” marked as sold`, 'success');
          },
          onError: () => show("Couldn't update that listing — try again", 'error'),
        },
      );
      return;
    }
    batch.mutate(
      {
        command: done.kind === 'pause' ? 'pause' : done.kind === 'resume' ? 'resume' : 'delete',
        listingIds: [listing.id],
      },
      {
        onSuccess: (result) => {
          const receipt = result.results[0];
          setPending(null);
          if (receipt?.state === 'applied') {
            if (done.kind === 'delete') {
              show(`“${listing.title}” deleted`, 'success');
              router.replace('/seller-hub/listings');
            } else {
              show(
                done.kind === 'pause' ? 'Listing paused' : 'Listing back on sale',
                'success',
              );
            }
          } else {
            show(receipt?.reason ?? 'That action was rejected', 'info');
          }
        },
        onError: () => show('Something went wrong — try again', 'error'),
      },
    );
  };

  /**
   * The two commands the API runs as its own operations rather than as a status
   * transition, so neither goes through a confirm sheet — the same shape the
   * native inventory uses (ManageListingScreen).
   *
   * `relist` answers with a NEW listing id and the status that listing actually
   * landed in: the category checks and the publish-risk gate decide between live,
   * draft and held. So the destination follows the answer, never the expectation —
   * a draft clone opens the editor, anything else opens that row's manage page.
   * A 404 means the endpoint isn't deployed here, and the honest fallback is the
   * app's existing local seed path.
   */
  const runCommand = async (command: ListingLifecycleCommand) => {
    if (!listing) return;
    if (!DATA_MODE || DATA_MODE !== 'live') {
      // Fixtures hold no clone or queue to operate on. `Sell similar` is the
      // app's local equivalent of a relist; a fixture queue entry is simply
      // returned to the draft state the command reports.
      if (command.kind === 'relist') {
        router.push(`/sell?similar=${listing.id}`);
        return;
      }
      show('Not available in the sample data.', 'info');
      return;
    }
    if (command.kind === 'reschedule') {
      // The picker opens on the row's own slot; the confirm posts the
      // upsert below (handleReschedule).
      setRescheduleOpen(true);
      return;
    }
    if (command.kind === 'unschedule') {
      try {
        await unscheduleListing(listing.id);
        show(t('listing.status.scheduled.outcome'), 'success');
        router.refresh();
      } catch {
        show(t('stateCopy.variants.inventory.errorRecovery'), 'error');
      }
      return;
    }
    try {
      const res = await relistListing(listing.id);
      show(t('listing.manage.relist.success'), 'success');
      router.replace(
        (res.status ?? 'draft') === 'draft'
          ? `/sell?draft=${res.listingId}`
          : `/seller-hub/listings/${res.listingId}`,
      );
    } catch (e) {
      if (e instanceof ApiRequestError && e.status === 404) {
        router.push(`/sell?similar=${listing.id}`);
        return;
      }
      if (e instanceof ApiRequestError && e.status === 409) {
        show(t('listing.manage.relist.notEligible'), 'error');
        return;
      }
      show(t('listing.manage.relist.failed'), 'error');
    }
  };

  /**
   * Move a queued listing's go-live — POST /schedule is an upsert (a
   * 'scheduled' row moves its slot; eBay's editable-while-queued
   * grammar), so this never round-trips through unschedule. The
   * committed instant is the server's answer, not the request's; the
   * shelf re-read reflects it. When the response says the draft would
   * NOT actually activate when due, the seller hears that now — the
   * route re-validates on the slot, so a quiet "rescheduled" over a
   * listing missing its required fields would be a false promise.
   */
  const handleReschedule = async (scheduledAtIso: string) => {
    if (!listing || reschedulePending) return;
    setReschedulePending(true);
    try {
      const res = await scheduleListing(listing.id, scheduledAtIso);
      // The shelf re-read is what reflects the new slot on the row — the
      // page holds no local copy of scheduledAt to patch.
      void queryClient.invalidateQueries({ queryKey: ['my-listings'] });
      if (res.activationReady === false && (res.missingRequired?.length ?? 0) > 0) {
        show(
          `Scheduled — still missing: ${res.missingRequired!.join(', ')}`,
          'info',
        );
      } else {
        show(t('listing.manage.rescheduled'), 'success');
      }
      setRescheduleOpen(false);
      router.refresh();
    } catch {
      show(t('stateCopy.variants.inventory.errorRecovery'), 'error');
    } finally {
      setReschedulePending(false);
    }
  };

  const parsedPrice = Number(priceDraft);
  const priceValid =
    Number.isFinite(parsedPrice) &&
    parsedPrice > 0 &&
    parsedPrice <= 1_000_000;

  const submitPrice = () => {
    if (!listing || !priceValid) return;
    priceAdjust.mutate(
      { listingId: listing.id, newPriceGbp: Math.round(parsedPrice * 100) / 100 },
      {
        onSuccess: (result) => {
          setPriceOpen(false);
          setPriceDraft('');
          show(`Price updated — ${formatPrice(result.newPriceGbp)}`, 'success');
        },
        onError: (err) =>
          show(
            err instanceof ApiRequestError &&
              isRecord(err.details) &&
              typeof err.details.error === 'string'
              ? err.details.error
              : err instanceof Error && err.message
                ? err.message
                : 'Could not update the price — try again',
            'error',
          ),
      },
    );
  };

  const likerCount = listing?.likes ?? 0;

  return (
    <div className="mx-auto w-full max-w-page px-4 pb-16 pt-8 sm:px-6 md:pt-12 lg:max-w-shell">
      <div className="flex items-center gap-3">
        <Link
          href="/seller-hub/listings"
          aria-label="Back to listings"
          className="pressable inline-flex h-11 w-11 items-center justify-center rounded-md text-text-primary hover:bg-surface-alt"
        >
          <Icon name="back" size={20} />
        </Link>
        <h1 className="text-screen-title text-text-primary">Manage listing</h1>
      </div>
      <SellerSectionNav toPost={counts.toPost} posted={counts.posted} />

      <StateGate
        domain="inventory"
        isLoading={isLoading}
        isError={isError}
        isEmpty={!listing}
        skeleton={
          <div role="status" className="mt-6" aria-busy aria-label="Loading listing">
            <div className="flex gap-2">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-40 w-32 shrink-0 rounded-md" />
              ))}
            </div>
            <Skeleton className="mt-4 h-5 w-64" />
            <Skeleton className="mt-2 h-4 w-40" />
          </div>
        }
        onRetry={() => void refetch()}
        copy={{
          error: "Couldn't load this listing",
          errorRecovery: 'Check your connection and try again.',
          empty: 'Listing not found — it may have sold, been deleted, or belong to another account.',
        }}
        emptyAction={{
          label: 'Back to listings',
          onClick: () => router.replace('/seller-hub/listings'),
        }}
      >
        {listing ? (
        <div className="lg:mt-6 lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start lg:gap-12">
          <div>
            <ListingManageMediaRail listing={listing} status={status} />
            <ListingManageIdentity listing={listing} status={status} />
            <ListingManageActivityMetrics listing={listing} stats={stats.data} />
          </div>

          <div>
            <ListingManageActionMenu
              listing={listing}
              status={status}
              likerCount={likerCount}
              lastOfferCreatedAt={lastOffer.data?.createdAt}
              onShare={() => void share()}
              onOpenStats={() => setStatsOpen(true)}
              onOpenOffer={() => setOfferOpen(true)}
              onOpenCouponBlast={
                DATA_MODE === 'live' ? () => setCouponBlastOpen(true) : undefined
              }
              onOpenPromote={() => setPromoteOpen(true)}
              onOpenBump={() => setBumpOpen(true)}
              onOpenPrice={() => {
                setPriceDraft(listing.price > 0 ? listing.price.toFixed(2) : '');
                setPriceOpen(true);
              }}
              onSelectAction={setPending}
              onRunCommand={runCommand}
            />

            {/* Smart Sell policy — real listing ids only; the card reads the
                same /smart-sell contract mobile uses (preview store in
                fixture mode, labelled honestly). Same visibility gate as the
                repricing action — no policy surface on sold/draft rows. */}
            {status === 'active' || status === 'paused' ? (
              <SmartSellCard listingId={listing.id} listingPrice={listing.price} />
            ) : null}
          </div>
        </div>
        ) : null}
      </StateGate>

      <ListingManageSheets
        listing={listing}
        statsOpen={statsOpen}
        offerOpen={offerOpen}
        promoteOpen={promoteOpen}
        bumpOpen={bumpOpen}
        priceOpen={priceOpen}
        priceDraft={priceDraft}
        priceValid={priceValid}
        isPricePending={priceAdjust.isPending}
        pending={pending}
        isActionPending={batch.isPending || statusPatch.isPending}
        likerCount={likerCount}
        onCloseStats={() => setStatsOpen(false)}
        onCloseOffer={() => setOfferOpen(false)}
        onClosePromote={() => setPromoteOpen(false)}
        onCloseBump={() => setBumpOpen(false)}
        onClosePrice={() => setPriceOpen(false)}
        onPriceDraftChange={setPriceDraft}
        onSubmitPrice={submitPrice}
        onClosePending={() => setPending(null)}
        onConfirmAction={act}
      />

      {/* Go-live picker for the queued row — the confirm posts the upsert
          and the shelf re-read reflects the new slot. */}
      <ListingScheduleSheet
        open={rescheduleOpen}
        scheduledAt={listing?.scheduledAt ?? null}
        pending={reschedulePending}
        onConfirm={(iso) => void handleReschedule(iso)}
        onClose={() => setRescheduleOpen(false)}
      />

      {/* Share a coupon with likers (eBay SendCouponActivity grammar) — the
          sheet lists only ACTIVE coupons and states the real reach. */}
      <CouponBlastSheet
        open={couponBlastOpen}
        listingId={listing?.id ?? null}
        listingTitle={listing?.title ?? null}
        onClose={() => setCouponBlastOpen(false)}
      />
    </div>
  );
}
