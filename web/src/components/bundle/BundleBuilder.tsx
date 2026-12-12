'use client';

/**
 * BundleBuilder — the per-seller bundle-building surface, the web port of
 * mobile's BundleBagScreen (frontend/src/screens/BundleBagScreen.tsx):
 * pick 2+ items from one seller and they post together as a single
 * parcel. Where mobile hands off to per-item checkout, the web bag
 * already prices seller groups — the CTA writes the selection into the
 * shared bag store and hands off to /bag, where the same
 * sellerGroups/BUNDLE_RULE math (lib/data/fixtures) computes the discount
 * the tray projects. Nothing here invents a second pricing path.
 *
 * Eligibility mirrors the PDP buy gate: listingCapabilities().isAvailable
 * keeps sold/paused/draft/removed stock out of the grid, and an
 * away/suspended seller earns a notice line rather than silently dead
 * picks. Items already in the bag count as selected — they're part of
 * the parcel either way — and deselecting one removes it from the bag,
 * the same grammar BundleUpsellRow uses.
 *
 * Deep-link: ?item=<id> pre-stages the listing a PDP visitor came from.
 * Guests can browse and stage; the submit gates behind the purchase
 * signup wall, matching the PDP's add-to-bag posture.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import type { Listing } from '@/lib/contracts/domain';
import { Avatar } from '@/components/ui/Avatar';
import { EmptyState } from '@/components/ui/EmptyState';
import { Icon } from '@/components/ui/Icon';
import { Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { StickyFooter } from '@/components/flagship/StickyFooter';
import { useSignupWall } from '@/components/auth/SignupWall';
import { useSellerListings, useUserByUsername } from '@/lib/hooks/queries';
import { useSellerTrustSummary } from '@/lib/hooks/pdp-queries';
import { useSession } from '@/lib/session/SessionProvider';
import { useHydrated, useStore } from '@/lib/store/useStore';
import { DATA_MODE } from '@/lib/api/client';
import { BUNDLE_RULE, BUNDLE_RULE_LABEL } from '@/lib/data/fixtures';
import { bundleProgressFor } from '@/lib/data/fixtures-commerce';
import { checkoutTotals } from '@/lib/commerce/postage';
import { liveBundlePlan } from '@/lib/commerce/bundlePricing';
import {
  listingCapabilities,
  listingStateCopyKeys,
  resolveListingStateCopy,
} from '@/lib/commerce/capabilities';
import { useLocale } from '@/lib/i18n';
import { formatCount, formatPrice } from '@/lib/utils/format';
import { ClosetFilterControls } from '@/components/closet/ClosetFilterControls';
import {
  applyClosetFilters,
  EMPTY_CLOSET_FILTERS,
  sortClosetListings,
  type ClosetFilters,
  type ClosetSortKey,
} from '@/components/closet/closetFilters';
import { BundleItemCard } from './BundleItemCard';
import { BundleTray } from './BundleTray';
import { BUNDLE_MIN_ITEMS } from './bundleRules';

const pctLabel = `${Math.round(BUNDLE_RULE.discountPct * 100)}%`;
const LIVE = DATA_MODE === 'live';

export function BundleBuilderSkeleton() {
  return (
    <div role="status"
      className="mx-auto max-w-measure px-4 pt-6 sm:px-6"
      aria-busy
      aria-label="Loading bundle builder"
    >
      <div className="flex items-center justify-between">
        <Skeleton className="h-8 w-44" />
        <Skeleton className="h-6 w-32 rounded-md" />
      </div>
      <div className="mt-4 flex items-center gap-3">
        <Skeleton className="h-10 w-10 rounded-full" />
        <div className="flex-1">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="mt-1.5 h-3 w-24" />
        </div>
      </div>
      <div className="mt-6 grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i}>
              <Skeleton className="aspect-product w-full rounded-xl" />
              <Skeleton className="mt-2 h-3.5 w-3/4" />
              <Skeleton className="mt-1 h-3 w-1/2" />
            </div>
          ))}
        </div>
        <div>
          <Skeleton className="h-4 w-24" />
          <div className="mt-4 flex flex-col gap-2.5 border-y border-border-subtle py-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="flex justify-between">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-4 w-14" />
              </div>
            ))}
          </div>
          <Skeleton className="mt-4 h-12 rounded-md" />
        </div>
      </div>
    </div>
  );
}

export function BundleBuilder({ username }: { username: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user: me } = useSession();
  const { t } = useLocale();
  const { requireAuth, wall } = useSignupWall();
  const { show } = useToast();
  const hydrated = useHydrated();
  const bag = useStore((s) => s.bag);
  const addManyToBag = useStore((s) => s.addManyToBag);
  const removeFromBag = useStore((s) => s.removeFromBag);

  const { data: user, isLoading, isError, isFetched, refetch } =
    useUserByUsername(username);
  const { data: sellerListings, isLoading: listingsLoading } = useSellerListings(
    user?.id ?? '',
  );
  // W26-B: the seller's authoritative bundle offer — GET /sellers/:id
  // publishes the same pct order pricing applies. 0 = no advertised saving.
  const { data: sellerTrust } = useSellerTrustSummary(user?.id);
  const livePct = LIVE ? (sellerTrust?.bundleDiscountPct ?? 0) : 0;
  const liveMinItems = sellerTrust?.bundleDiscountMinItems ?? 2;

  const [picked, setPicked] = useState<Set<string>>(new Set());
  const preselectDone = useRef(false);

  // Picker filtering — the same closet facet grammar the seller's shop
  // page uses (search + brand + size + condition + category + price
  // drops + sort), so a buyer can find "blue dress, size S, good
  // condition" inside a deep inventory. Filtering narrows what the grid
  // shows; it never touches the selection — a filtered-out pick stays in
  // the parcel and stays visible in the tray.
  const [filters, setFilters] = useState<ClosetFilters>(EMPTY_CLOSET_FILTERS);
  const [sort, setSort] = useState<ClosetSortKey>('newest');

  // Your own closet isn't bundleable — route to the owner surface, the
  // same redirect /u/[username] performs.
  useEffect(() => {
    if (user?.id && me?.id === user.id) router.replace('/profile');
  }, [user?.id, me?.id, router]);

  // The buyable subset — the same listingCapabilities gate the PDP buy
  // panel applies, so a sold or paused item can never enter a parcel.
  const eligible = useMemo(
    () =>
      (sellerListings ?? []).filter(
        (l) => listingCapabilities(l, me?.id).isAvailable,
      ),
    [sellerListings, me?.id],
  );
  const excludedCount = (sellerListings?.length ?? 0) - eligible.length;

  // The pickable window — facets derive from `eligible`, never the raw
  // seller list, so counts only ever promise items that can actually
  // enter a parcel.
  const visible = useMemo(
    () => sortClosetListings(applyClosetFilters(eligible, filters), sort),
    [eligible, filters, sort],
  );

  // ?item=<id> — the PDP deep link pre-stages the listing you came from.
  const preselectId = searchParams.get('item');
  useEffect(() => {
    if (preselectDone.current || !sellerListings) return;
    preselectDone.current = true;
    if (preselectId && eligible.some((l) => l.id === preselectId)) {
      setPicked(new Set([preselectId]));
    }
  }, [sellerListings, eligible, preselectId]);

  // This seller's items already in the bag are part of the parcel —
  // count them rather than pretending the parcel starts empty.
  const baggedIds = useMemo(
    () => new Set(hydrated ? bag.map((b) => b.listingId) : []),
    [hydrated, bag],
  );
  const selected = useMemo(() => {
    const ids = new Set(picked);
    for (const l of eligible) if (baggedIds.has(l.id)) ids.add(l.id);
    return ids;
  }, [picked, eligible, baggedIds]);
  const bundleListings = useMemo(
    () => eligible.filter((l) => selected.has(l.id)),
    [eligible, selected],
  );
  const progress = useMemo(() => bundleProgressFor(bundleListings), [bundleListings]);
  const totals = useMemo(() => checkoutTotals(bundleListings), [bundleListings]);
  // Live mirrors the tray/bag: the seller's published pct prices the same
  // integer-pence projection the order write runs; postage stays deferred.
  const livePlan = useMemo(
    () =>
      LIVE && livePct > 0 && user?.id
        ? liveBundlePlan(
            bundleListings,
            new Map([[user.id, livePct]]),
            liveMinItems,
          )
        : null,
    [bundleListings, livePct, liveMinItems, user?.id],
  );
  const liveDiscount = livePlan?.discountGbp ?? 0;
  const payable = Math.round(
    (LIVE && totals.shippingFee > 0
      ? totals.items +
        (livePlan && liveDiscount > 0 ? livePlan.protectionFeeGbp : totals.protectionFee) -
        liveDiscount
      : totals.total - (LIVE ? liveDiscount : progress.discount)) * 100,
  ) / 100;
  const freshCount = bundleListings.filter((l) => !baggedIds.has(l.id)).length;
  const canSubmit = progress.count >= BUNDLE_MIN_ITEMS;

  // Seller-level gate — away or restricted sellers can't transact, but a
  // staged bundle is harmless, so the notice informs rather than blocks.
  const sellerNotice = useMemo(() => {
    const first = sellerListings?.[0];
    if (!first) return null;
    const caps = listingCapabilities(first, me?.id);
    if (!caps.sellerAway && !caps.sellerSuspended) return null;
    return {
      // The icon follows the capability that was detected, not the words it
      // rendered in: a reader in any language gets the same notice treatment.
      away: caps.sellerAway,
      copy: resolveListingStateCopy(t, listingStateCopyKeys(caps, first.seller ?? null)),
    };
  }, [sellerListings, me?.id, t]);

  if (isLoading) return <BundleBuilderSkeleton />;
  if (isError) {
    return (
      <div className="mx-auto max-w-measure">
        <EmptyState
          icon="warning"
          title="Couldn't load this seller"
          subtitle="Check your connection and try again."
          actionLabel="Try again"
          onAction={() => void refetch()}
        />
      </div>
    );
  }
  if (isFetched && !user) {
    return (
      <div className="mx-auto max-w-measure">
        <EmptyState
          icon="profile"
          title="Member not found"
          subtitle="This profile doesn't exist or may have been removed."
          actionLabel="Explore"
          onAction={() => router.push('/explore')}
        />
      </div>
    );
  }
  if (!user || user.id === me?.id) return null;

  const shopHref = `/u/${user.username}`;

  const toggleItem = (item: Listing) => {
    if (baggedIds.has(item.id)) {
      // Already part of the parcel via the bag — deselecting removes it.
      removeFromBag(item.id);
      setPicked((prev) => {
        if (!prev.has(item.id)) return prev;
        const next = new Set(prev);
        next.delete(item.id);
        return next;
      });
      show('Removed from bag', 'info');
      return;
    }
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(item.id)) next.delete(item.id);
      else next.add(item.id);
      return next;
    });
  };

  const handleSubmit = () => {
    if (!canSubmit) return;
    if (!requireAuth('purchase')) return;
    if (freshCount === 0) {
      router.push('/bag');
      return;
    }
    addManyToBag(bundleListings.map((l) => l.id));
    show(
      LIVE
        ? liveDiscount > 0
          ? `Bundle of ${progress.count} in your bag — you save ${formatPrice(liveDiscount)}`
          : `Bundle of ${progress.count} in your bag — posts together`
        : progress.qualifies
          ? `Bundle of ${progress.count} in your bag — you save ${formatPrice(progress.discount)}`
          : `Added ${freshCount} ${freshCount === 1 ? 'item' : 'items'} — ${progress.missing} more from this seller for ${pctLabel} off`,
      'success',
    );
    router.push('/bag');
  };

  return (
    <div className="mx-auto max-w-measure">
      <div className="px-4 pt-6 sm:px-6">
        <div className="flex items-center justify-between gap-4">
          <h1 className="text-screen-title text-text-primary">Build a bundle</h1>
          {/* The tier chip only exists where the discount is real —
              fixture reads BUNDLE_RULE; live reads the seller's own
              published pct and renders nothing when they offer none. */}
          {LIVE ? (
            livePct > 0 ? (
              <span className="shrink-0 rounded-md bg-brand-subtle px-2.5 py-1 text-meta text-text-primary">
                {livePct}% off {liveMinItems}+ items
              </span>
            ) : null
          ) : (
            <span className="shrink-0 rounded-md bg-brand-subtle px-2.5 py-1 text-meta text-text-primary">
              {BUNDLE_RULE_LABEL}
            </span>
          )}
        </div>

        {/* Seller identity — one row, links back to the shop. */}
        <Link
          href={shopHref}
          aria-label={`Visit @${user.username}'s shop`}
          className="pressable mt-4 flex items-center gap-3 rounded-md py-1"
        >
          <Avatar src={user.avatar} name={user.username} size={40} />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1 text-body text-text-primary">
              <span className="clamp-1">@{user.username}</span>
              {user.isVerified ? (
                <Icon name="verified" size={14} className="shrink-0 text-commerce-trust" />
              ) : null}
            </span>
            <span className="mt-0.5 flex items-center gap-1 text-meta text-text-secondary">
              {typeof user.rating === 'number' ? (
                <>
                  <Icon name="star" filled size={12} className="text-rating-star" />
                  <span className="tnum">{user.rating.toFixed(1)}</span>
                  {user.reviewCount > 0 ? (
                    <span>· {formatCount(user.reviewCount)} reviews</span>
                  ) : null}
                </>
              ) : null}
              {listingsLoading ? null : (
                <span>
                  · <span className="tnum">{eligible.length}</span> for sale
                </span>
              )}
            </span>
          </span>
          <Icon name="forward" size={16} className="shrink-0 text-text-muted" />
        </Link>

        <p className="mt-3 text-caption text-text-secondary">
          {LIVE
            ? // Live bills postage per item — "one parcel, one postage"
              // would promise a combined charge the server never makes
              // (W27-D).
              `Select ${BUNDLE_MIN_ITEMS} or more items — postage is calculated per item at checkout.`
            : `Select ${BUNDLE_MIN_ITEMS} or more items — they post together in one parcel, one postage.`}
        </p>

        {sellerNotice?.copy ? (
          <p className="mt-3 flex items-start gap-2 border-y border-border-subtle py-2.5 text-caption text-text-secondary">
            <Icon
              name={sellerNotice.away ? 'clock' : 'warning'}
              size={16}
              className="mt-px shrink-0 text-warning-text"
            />
            {sellerNotice.copy.label}
            {sellerNotice.copy.subtitle ? <> — {sellerNotice.copy.subtitle}</> : null}
          </p>
        ) : null}
      </div>

      {listingsLoading ? (
        <div className="mt-6 px-4 sm:px-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i}>
                <Skeleton className="aspect-product w-full rounded-xl" />
                <Skeleton className="mt-2 h-3.5 w-3/4" />
              </div>
            ))}
          </div>
        </div>
      ) : eligible.length === 0 ? (
        <EmptyState
          icon="bag"
          title="Nothing to bundle"
          subtitle={
            (sellerListings?.length ?? 0) > 0
              ? `Everything from @${user.username} has sold or is unavailable right now.`
              : `@${user.username} has no active listings to bundle.`
          }
          actionLabel="Visit shop"
          onAction={() => router.push(shopHref)}
        />
      ) : (
        <div className="mt-5 grid grid-cols-1 gap-10 px-4 sm:px-6 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="min-w-0">
            {eligible.length < BUNDLE_MIN_ITEMS ? (
              <p className="mb-3 flex items-center gap-1.5 text-caption text-text-muted">
                <Icon name="info" size={14} className="shrink-0" />
                Only {eligible.length} item listed — a bundle needs at least{' '}
                {BUNDLE_MIN_ITEMS}.
              </p>
            ) : null}
            {/* Closet-grade filtering once the inventory exceeds a glance
                — at BUNDLE_MIN_ITEMS or fewer the whole parcel is already
                on screen and the chrome would be noise. */}
            {eligible.length > BUNDLE_MIN_ITEMS ? (
              <ClosetFilterControls
                items={eligible}
                filters={filters}
                onFiltersChange={setFilters}
                sort={sort}
                onSortChange={setSort}
                filteredCount={visible.length}
                searchPlaceholder="Search this seller's items"
                padded={false}
                sticky="header"
              />
            ) : null}
            {visible.length === 0 ? (
              <EmptyState
                icon="filter"
                title="No items match"
                subtitle="Nothing in this seller's stock fits those filters — try removing one."
                actionLabel="Clear filters"
                onAction={() => setFilters(EMPTY_CLOSET_FILTERS)}
                compact
              />
            ) : (
              <div
                role="list"
                aria-label={`Items available from @${user.username}`}
                className="grid grid-cols-2 gap-3 sm:grid-cols-3"
              >
                {visible.map((l) => (
                  <BundleItemCard
                    key={l.id}
                    listing={l}
                    selected={selected.has(l.id)}
                    inBag={baggedIds.has(l.id)}
                    onToggle={() => toggleItem(l)}
                  />
                ))}
              </div>
            )}
            {excludedCount > 0 ? (
              <p className="mt-3 text-meta text-text-muted">
                {excludedCount} {excludedCount === 1 ? 'item' : 'items'} sold or
                unavailable — excluded.
              </p>
            ) : null}
          </div>

          <BundleTray
            username={user.username}
            items={bundleListings}
            baggedIds={baggedIds}
            bundlePct={livePct}
            bundleMinItems={liveMinItems}
            onRemove={toggleItem}
            onSubmit={handleSubmit}
          />
        </div>
      )}

      {/* Persistent action bar on <lg — mobile BundleBagScreen parity.
          The full ledger lives in the tray; this keeps the handoff
          reachable from anywhere in the grid. */}
      {progress.count > 0 ? (
        <StickyFooter
          layout="row"
          className="lg:hidden"
          actions={[
            {
              label: !canSubmit
                ? `Select ${BUNDLE_MIN_ITEMS}+ items`
                : freshCount === 0
                  ? 'View bag'
                  : `Add ${freshCount} to bag · ${formatPrice(payable)}`,
              icon: 'bag',
              disabled: !canSubmit,
              onClick: handleSubmit,
            },
          ]}
        />
      ) : null}

      {wall}
    </div>
  );
}
