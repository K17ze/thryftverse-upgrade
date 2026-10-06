'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueries } from '@tanstack/react-query';
import { useToast } from '@/components/ui/Toast';
import { useStore } from '@/lib/store/useStore';
import { useBagListings } from '@/lib/store/useBagListings';
import { DATA_MODE } from '@/lib/api/client';
import * as listingsService from '@/lib/api/services/listings';
import { sellerGroups } from '@/lib/data/fixtures';
import { bundleSuggestions } from '@/lib/data/fixtures-commerce';
import { checkoutTotals } from '@/lib/commerce/postage';
import { liveBundlePlan } from '@/lib/commerce/bundlePricing';
import { useSellerBundlePcts } from '@/lib/hooks/pdp-queries';
import type { BundleSuggestionGroup } from './BagBundleSuggestions';

export function useBagWorkflow() {
  const router = useRouter();
  const { show } = useToast();
  const bag = useStore((s) => s.bag);
  const removeFromBag = useStore((s) => s.removeFromBag);
  const addToBag = useStore((s) => s.addToBag);
  const isWishlisted = useStore((s) => s.isWishlisted);
  const toggleWishlist = useStore((s) => s.toggleWishlist);

  // Zustand persist rehydrates from localStorage — wait for it so the
  // first render doesn't flash the empty state.
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);

  const [appliedPromo, setAppliedPromo] = useState<{
    code: string;
    discountPct: number;
  } | null>(null);

  // Mode-aware resolution — fixture ids map onto the catalogue; live ids
  // batch-fetch GET /listings/:id. A live entry that can't be resolved is
  // dropped honestly (counted below), never replaced by a fixture row.
  const {
    items,
    soldOutCount,
    unresolvedCount,
    isLoading: listingsLoading,
  } = useBagListings(bag);

  const groups = useMemo(() => sellerGroups(items), [items]);

  // Sellers already in the bag — resolved early so the bundle reads can
  // key off them (the stock rail uses the same list below).
  const bagIds = useMemo(() => new Set(items.map((l) => l.id)), [items]);
  const bagSellerIds = useMemo(
    () => [...new Set(items.map((l) => l.sellerId))],
    [items],
  );

  // W26-B: the live bundle ledger — each seller's authoritative pct comes
  // from GET /sellers/:id; liveBundlePlan runs the same integer-pence
  // math POST /orders applies (per-item discount, fee on the net). A
  // seller who offers nothing emits no line anywhere.
  const { pctBySeller: bundlePcts, minItemsBySeller: bundleMinItems } =
    useSellerBundlePcts(bagSellerIds);
  const liveBundle = useMemo(
    () =>
      DATA_MODE === 'live'
        ? // Per-seller published min-item thresholds gate each line.
          liveBundlePlan(items, bundlePcts, bundleMinItems)
        : null,
    [items, bundlePcts, bundleMinItems],
  );

  const totals = useMemo(() => {
    const t = checkoutTotals(items);
    // When a real discount prices, Buyer Protection charges on the
    // discounted subtotal — server parity, not a second estimate.
    if (DATA_MODE === 'live' && liveBundle && liveBundle.discountGbp > 0) {
      return {
        ...t,
        protectionFee: liveBundle.protectionFeeGbp,
        total: Math.round((t.items + liveBundle.protectionFeeGbp + t.shippingFee) * 100) / 100,
      };
    }
    return t;
  }, [items, liveBundle]);
  const bundleDiscount = useMemo(
    () =>
      DATA_MODE === 'live'
        ? (liveBundle?.discountGbp ?? 0)
        : groups.reduce((sum, g) => sum + g.discount, 0),
    [groups, liveBundle],
  );

  // Live honesty: promo codes are fixture-demo only (POST /orders carries
  // no promo field). The bundle discount IS real in live now — the seller's
  // bundle_discount_pct (migration 346) prices through the shared
  // server-side function, so the figure above is the charge, not a claim.
  const promoDiscount = useMemo(
    () =>
      DATA_MODE !== 'live' && appliedPromo
        ? Math.round(totals.items * appliedPromo.discountPct * 100) / 100
        : 0,
    [appliedPromo, totals.items],
  );

  // Live honesty: postage can't be quoted without a delivery address
  // (POST /shipping/quote binds one), so a payable bag's postage is
  // deferred to checkout — the bag total is items + protection only,
  // mirroring the native "Calculated at checkout" grammar. W27-D: every
  // item defers — the order write bills postage per item regardless of
  // shipping_payer, so a seller-covered bag showing £0.00 would be a lie.
  const postageDeferred = DATA_MODE === 'live' && items.length > 0;

  const payableTotal = Math.max(
    0,
    Math.round(
      ((postageDeferred
        ? totals.items + totals.protectionFee
        : totals.total) -
        bundleDiscount -
        promoDiscount) * 100,
    ) / 100,
  );

  // Live mode sources the same rail from the seller's public active
  // listings (mobile parity: the storefront feed) — one read per bagged
  // seller, excluding rows already in the bag or no longer buyable.
  const sellerStock = useQueries({
    queries:
      DATA_MODE === 'live'
        ? bagSellerIds.map((sellerId) => ({
            queryKey: ['seller-listings', 'bundle', sellerId] as const,
            queryFn: ({ signal }: { signal: AbortSignal }) =>
              listingsService.fetchSellerListings(sellerId, { limit: 16 }, signal),
            staleTime: 60_000,
          }))
        : [],
  });
  const bundleGroups = useMemo<BundleSuggestionGroup[]>(() => {
    return bagSellerIds
      .map((sellerId, i) => ({
        sellerId,
        username: items.find((l) => l.sellerId === sellerId)?.seller?.username ?? null,
        suggestions:
          DATA_MODE === 'live'
            ? (sellerStock[i]?.data?.items ?? [])
                .filter((l) => !bagIds.has(l.id) && l.status === 'active')
                .slice(0, 8)
            : bundleSuggestions(sellerId, bagIds),
      }))
      .filter((g) => g.suggestions.length > 0);
  }, [items, bagIds, bagSellerIds, sellerStock]);

  // Urgency notice: a bagged listing that is under active live auction
  const liveAuctionCount = useMemo(
    () =>
      items.filter(
        (l) => l.auctionEndsAt != null && new Date(l.auctionEndsAt).getTime() > Date.now(),
      ).length,
    [items],
  );

  const handleRemoveItem = (listingId: string) => {
    removeFromBag(listingId);
    show('Removed from bag', 'info');
  };

  const handleSaveForLater = (listingId: string) => {
    // Bag removal is local — it moves regardless. The
    // wishlist write resolves honestly: only claim "Saved"
    // once it lands, and say so if it doesn't.
    removeFromBag(listingId);
    if (!isWishlisted(listingId)) {
      void toggleWishlist(listingId).then((ok) =>
        show(
          ok
            ? 'Saved for later — it’s in your Saved items'
            : 'Removed from bag — the save didn’t sync',
          ok ? 'success' : 'error',
        ),
      );
    } else {
      show('Saved for later — it’s in your Saved items', 'success');
    }
  };

  const handleAddToBag = (listingId: string) => {
    addToBag(listingId);
    show('Added to bag', 'success');
  };

  const handleApplyPromo = (code: string, discountPct: number) => {
    setAppliedPromo({ code, discountPct });
    show(`Promo code ${code} applied!`, 'success');
  };

  const handleRemovePromo = () => {
    setAppliedPromo(null);
    show('Promo code removed', 'info');
  };

  const handleCheckout = () => {
    router.push('/checkout');
  };

  return {
    hydrated,
    listingsLoading,
    items,
    soldOutCount,
    unresolvedCount,
    groups,
    bundleGroups,
    liveAuctionCount,
    totals,
    bundleDiscount,
    bundlePcts,
    liveBundle,
    promoDiscount,
    postageDeferred,
    payableTotal,
    appliedPromo,
    handleRemoveItem,
    handleSaveForLater,
    handleAddToBag,
    handleApplyPromo,
    handleRemovePromo,
    handleCheckout,
  };
}
