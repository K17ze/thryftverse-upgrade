'use client';

/**
 * useCheckoutDeliveryState — live vs fixture quote resolution, per-parcel
 * quote matching, and reactive effective delivery derivation.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Listing, Address, CommerceOrder } from '@/lib/contracts/domain';
import type { SellerGroup } from '@/lib/data/fixtures';
import {
  PARCEL_DELIVERY_QUOTES,
  defaultParcelQuote,
  type CheckoutDeliveryQuote,
} from '@/lib/data/fixtures-checkout';
import {
  parcelSellerCovered,
  pickItemShippingQuote,
  selectRefreshedShippingQuote,
  sellerCombinedOptIn,
  type DeliverySelection,
} from './checkoutViewModel';
import type { ParcelDeliveryVm } from './DeliveryPicker';
import type { SellerPolicySnapshot } from '@/lib/api/services/storefront';
import { DATA_MODE } from '@/lib/api/client';
import * as checkoutService from '@/lib/api/services/checkout';
import { sessionEpoch } from '@/lib/session/identityEpoch';

const EMPTY_QUOTES: Record<string, CheckoutDeliveryQuote[]> = {};
const EMPTY_RECOMMENDED: Record<string, CheckoutDeliveryQuote> = {};
const EMPTY_POLICIES: Record<string, SellerPolicySnapshot> = {};
const EMPTY_FAILED_IDS: ReadonlySet<string> = new Set();

interface UseCheckoutDeliveryStateOptions {
  items: Listing[];
  groups: SellerGroup[];
  user: { id: string } | null;
  selectedAddress: Address | null;
  liveAddressNumericId: number;
  boundOrder?: CommerceOrder | null;
  delivery: DeliverySelection;
  /** W30-A: sellerId → server-published combined-postage opt-in. */
  combinedPostage?: ReadonlyMap<string, boolean>;
}

export function useCheckoutDeliveryState({
  items,
  groups,
  user,
  selectedAddress,
  liveAddressNumericId,
  boundOrder,
  delivery,
  combinedPostage,
}: UseCheckoutDeliveryStateOptions) {
  const [quoteRefreshKey, setQuoteRefreshKey] = useState(0);
  const quoteContextKey = JSON.stringify([
    user?.id ?? null,
    sessionEpoch(),
    selectedAddress ? [selectedAddress.id, selectedAddress.street, selectedAddress.city, selectedAddress.postcode] : null,
    liveAddressNumericId,
    items.map((item) => [item.id, item.sellerId, item.price, item.shippingPayer]),
    boundOrder ? [boundOrder.id, boundOrder.listingId, boundOrder.shippingCarrierId, boundOrder.fulfilmentSnapshot?.carrierId, boundOrder.listSubtotalGbp, boundOrder.subtotalGbp] : null,
    quoteRefreshKey,
  ]);
  const activeQuoteContext = useRef(quoteContextKey);
  activeQuoteContext.current = quoteContextKey;
  const [quoteState, setQuoteState] = useState<{
    contextKey: string;
    quotes: Record<string, CheckoutDeliveryQuote[]>;
    /** Per-item server recommendation — selectRefreshedShippingQuote's
     *  third rung, populated from the quote response's recommendedQuote. */
    recommended: Record<string, CheckoutDeliveryQuote>;
    /** Immutable seller-policy snapshots, keyed by the persisted quoteId
     *  that captured them — the review block's quote-source lookup. */
    policies: Record<string, SellerPolicySnapshot>;
    failedIds: ReadonlySet<string>;
  } | null>(null);

  // Mask the old context during render, before effect cleanup or a new
  // request can run. The totals, delivery options and Pay gate all consume
  // this same current-context map, so no old-address quote stays payable.
  const currentQuoteState = DATA_MODE === 'live' && quoteState?.contextKey === quoteContextKey
    ? quoteState : null;
  const liveQuotes = currentQuoteState?.quotes ?? EMPTY_QUOTES;
  const liveRecommended = currentQuoteState?.recommended ?? EMPTY_RECOMMENDED;
  const quotePolicies = currentQuoteState?.policies ?? EMPTY_POLICIES;
  const failedQuoteIds = currentQuoteState?.failedIds ?? EMPTY_FAILED_IDS;

  useEffect(() => {
    if (
      DATA_MODE !== 'live' ||
      !user?.id ||
      !selectedAddress ||
      !Number.isFinite(liveAddressNumericId)
    ) {
      return;
    }
    const addressNum = liveAddressNumericId;
    const destinationPostcode = selectedAddress.postcode;
    let cancelled = false;

    const toDeliveryQuote = (q: {
      quoteId: string | null;
      carrierId: string;
      label: string;
      priceFromGbp: number;
      etaMinDays: number;
      etaMaxDays: number;
      tracking: boolean;
      live: boolean;
    }): CheckoutDeliveryQuote => ({
      quoteId: q.quoteId ?? '',
      carrierId: q.carrierId,
      serviceName: q.label,
      priceFromGbp: q.priceFromGbp,
      etaMinDays: q.etaMinDays,
      etaMaxDays: q.etaMaxDays,
      tracking: q.tracking,
      live: q.live,
    });

    const run = async () => {
      const next: Record<string, CheckoutDeliveryQuote[]> = {};
      const recommended: Record<string, CheckoutDeliveryQuote> = {};
      const policies: Record<string, SellerPolicySnapshot> = {};
      const failed = new Set<string>();
      await Promise.all(
        items.map(async (item) => {
          try {
            const res = await checkoutService.fetchCheckoutShippingQuote({
              buyerId: user.id,
              listingId: item.id,
              sellerId: item.sellerId,
              addressId: addressNum,
              destinationPostcode,
              preferredCarrierId: boundOrder
                ? (boundOrder.shippingCarrierId ??
                  boundOrder.fulfilmentSnapshot?.carrierId ??
                  undefined)
                : undefined,
              declaredValueGbp:
                boundOrder && item.id === boundOrder.listingId
                  ? // The item's declared value is its GROSS price —
                    // subtotalGbp is net of the bundle discount.
                    (boundOrder.listSubtotalGbp ?? boundOrder.subtotalGbp ?? undefined)
                  : item.price > 0
                    ? item.price
                    : undefined,
            });
            if (res.ok && res.quotes.length > 0) {
              next[item.id] = res.quotes.map(toDeliveryQuote);
              // The immutable policy snapshot rides each persisted quote —
              // keep it addressable by quoteId for the review block.
              for (const q of res.quotes) {
                if (q.quoteId && q.sellerPolicySnapshot) {
                  policies[q.quoteId] = q.sellerPolicySnapshot;
                }
              }
            } else {
              failed.add(item.id);
            }
            if (res.recommendedQuote) {
              recommended[item.id] = toDeliveryQuote(res.recommendedQuote);
            }
          } catch {
            failed.add(item.id);
          }
        }),
      );
      if (!cancelled && activeQuoteContext.current === quoteContextKey) {
        setQuoteState({
          contextKey: quoteContextKey,
          quotes: next,
          recommended,
          policies,
          failedIds: failed,
        });
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [items, user?.id, selectedAddress, liveAddressNumericId, quoteContextKey, boundOrder]);

  // Re-resolving the selected option against refreshed quotes uses the
  // native chain verbatim (selectRefreshedShippingQuote): exact quoteId →
  // unique same-carrier → the server's recommendation → first persisted.
  // A quote the refresh dropped is never re-invented by carrier guess.
  const liveParcelQuote = useCallback(
    (group: SellerGroup): CheckoutDeliveryQuote | null => {
      const itemId = group.items[0]?.id ?? '';
      return selectRefreshedShippingQuote(
        delivery[group.sellerId] ?? null,
        liveQuotes[itemId] ?? [],
        liveRecommended[itemId] ?? null,
      );
    },
    [liveQuotes, liveRecommended, delivery],
  );

  /**
   * The charge a live delivery option produces for the whole parcel —
   * the same rule the order write prices (W30-A): seller-covered items
   * bill £0; buyer-paid items bill each of their own quotes for the
   * carrier (the exact pick the payment path binds: orders are per
   * item), or share the group's MAX single-item quote when the seller
   * opted into combined postage. null while any buyer-paid item's
   * quotes are unresolved — a partial figure would under-read the
   * coming charge.
   */
  const parcelChargeFor = useCallback(
    (group: SellerGroup, carrierId: string | undefined): number | null => {
      const eachPence: number[] = [];
      for (const item of group.items) {
        // Seller-covered lines bill £0 regardless of the label price.
        if (item.shippingPayer === 'seller') continue;
        const pick = pickItemShippingQuote(liveQuotes[item.id] ?? [], carrierId);
        if (!pick) return null;
        eachPence.push(Math.round(pick.priceFromGbp * 100));
      }
      const pence =
        sellerCombinedOptIn(combinedPostage, group.sellerId) && eachPence.length > 1
          ? Math.max(...eachPence)
          : eachPence.reduce((sum, p) => sum + p, 0);
      return pence / 100;
    },
    [liveQuotes, combinedPostage],
  );

  const parcels = useMemo<ParcelDeliveryVm[]>(
    () =>
      groups.map((group, i) => {
        // W30-A: the order write honours listings.shipping_payer — a
        // fully seller-covered parcel bills the buyer £0 in live mode
        // too, so "seller pays" is honest in both modes now. The parcel
        // still binds a label quote per item at payment (POST /orders
        // requires shippingQuoteId), it just never charges the buyer.
        const covered = parcelSellerCovered(group);
        const itemId = group.items[0]?.id ?? '';
        const resolved = DATA_MODE === 'live' ? (liveQuotes[itemId] ?? null) : null;
        const quotes = covered
          ? []
          : DATA_MODE === 'live'
            ? (resolved ?? [])
            : PARCEL_DELIVERY_QUOTES;
        const selected = covered
          ? null
          : DATA_MODE === 'live'
            ? liveParcelQuote(group)
            : (delivery[group.sellerId] ?? quotes[0] ?? defaultParcelQuote());
        // Per-item truth: pending while ANY item's quote fetch is in
        // flight, failed when the fetch settled with a failure (pending
        // wins while siblings still resolve — retry lands below).
        const quotePending =
          DATA_MODE === 'live' &&
          !covered &&
          !!selectedAddress &&
          group.items.some(
            (item) => !liveQuotes[item.id] && !failedQuoteIds.has(item.id),
          );
        const quoteFailed =
          DATA_MODE === 'live' &&
          !covered &&
          !quotePending &&
          group.items.some((item) => failedQuoteIds.has(item.id));
        // Live: the Σ-per-item charge each option would bill the parcel —
        // keyed by quoteId for the option sheet. The carrier resolved is
        // the one the payment path would bind (liveParcelQuote's pick
        // rule applied to this option), not necessarily the option's own
        // — a carrier the parcel can't serve falls back to the first
        // server-issued quote. Omitted while pending so no row can show
        // a per-item figure as if it were the charge.
        let optionChargesGbp: Record<string, number> | undefined;
        if (DATA_MODE === 'live' && !covered) {
          optionChargesGbp = {};
          for (const q of quotes) {
            const boundCarrier = pickItemShippingQuote(
              resolved ?? [],
              q.carrierId,
            )?.carrierId;
            const charge = parcelChargeFor(group, boundCarrier);
            if (charge != null) optionChargesGbp[q.quoteId] = charge;
          }
        }
        return {
          sellerId: group.sellerId,
          sellerName: group.seller?.username ?? null,
          index: i + 1,
          count: groups.length,
          sellerCovered: covered,
          quotes,
          selected,
          chargedItemCount:
            DATA_MODE === 'live' && !covered
              ? // W30-A: seller-covered items bill £0 — the charged count
                // is the buyer-paid lines only.
                group.items.filter((item) => item.shippingPayer !== 'seller').length
              : undefined,
          optionChargesGbp,
          quotePending,
          quoteFailed,
        };
      }),
    [groups, delivery, liveQuotes, failedQuoteIds, liveParcelQuote, parcelChargeFor, selectedAddress],
  );

  const effectiveDelivery = useMemo<DeliverySelection>(() => {
    if (DATA_MODE !== 'live') return delivery;
    const out: DeliverySelection = {};
    for (const group of groups) {
      const q = liveParcelQuote(group);
      if (q) out[group.sellerId] = q;
    }
    return out;
  }, [delivery, groups, liveParcelQuote]);

  // Every buyer-paid ITEM must hold a pickable live quote — one order is
  // created per item and each binds its own quote, so a parcel whose
  // first item resolved but a sibling didn't would bill a charge the
  // ledger couldn't show. The carrier is the parcel's resolved pick
  // (liveParcelQuote — the same value payment binds as wantedCarrier),
  // never the raw selection, so readiness can't diverge from the charge.
  const liveQuotesReady =
    DATA_MODE !== 'live' ||
    (!!selectedAddress &&
      Number.isFinite(liveAddressNumericId) &&
      groups.every((g) =>
        g.items.every((item) => {
          const pick = pickItemShippingQuote(
            liveQuotes[item.id] ?? [],
            liveParcelQuote(g)?.carrierId,
          );
          return pick?.live === true && !!pick.quoteId;
        }),
      ));

  return {
    quoteRefreshKey,
    setQuoteRefreshKey,
    liveQuotes,
    quotePolicies,
    liveParcelQuote,
    parcels,
    effectiveDelivery,
    liveQuotesReady,
  };
}
