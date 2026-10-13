'use client';

/**
 * Shop rail — the pinned "featured items" window on a profile (mobile
 * shopRailItems / eBay featured grammar). Data: live mode reads
 * GET /storefronts/:sellerId featuredListings; fixture mode resolves
 * FEATURED_LISTING_IDS. Owner pins persist in a localStorage overlay and
 * write through to PUT /storefronts/me/featured-listings in live mode
 * (backend caps the rail at 8).
 */

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { DATA_MODE } from '@/lib/api/client';
import * as socialService from '@/lib/api/services/social';
import { listingById } from '@/lib/data/fixtures';
import { getListingCoverUri } from '@/lib/utils/media';
import { useHydrated } from '@/lib/store/useStore';
import { useSession } from '@/lib/session/SessionProvider';
import { sessionEpoch, sessionIdentityIsCurrent } from '@/lib/session/identityEpoch';
import { ApiRequestError } from '@/lib/api/http';
import { fetchMyStorefront } from '@/lib/api/services/storefront';
import type { Listing } from '@/lib/contracts/domain';
import { FEATURED_LISTING_IDS } from './fixtures';

export const MAX_FEATURED = 8;

export interface ShopRailItem {
  id: string;
  title: string;
  /** GBP pounds — fixture listings carry decimal prices. */
  price: number;
  imageUri: string;
  brand: string | null;
  isSold?: boolean;
}

const tick = (ms = 260) => new Promise((r) => setTimeout(r, ms));

// ── Owner pin state — null = follow the fixture/storefront truth ──────

interface ShopRailState {
  /** Owner-curated pin order; null until the member first edits pins. */
  pinsByOwner: Record<string, string[]>;
  setPinnedIds: (ownerId: string, ids: string[]) => void;
}

export const useShopRailPins = create<ShopRailState>()(
  persist(
    (set) => ({
      pinsByOwner: {},
      setPinnedIds: (ownerId, ids) => set((state) => ({
        pinsByOwner: { ...state.pinsByOwner, [ownerId]: [...new Set(ids)].slice(0, MAX_FEATURED) },
      })),
    }),
    {
      name: 'thryftverse.web.shopRail',
      storage: createJSONStorage(() => localStorage),
      version: 1,
      // A live acknowledgment is valid only for this session. Unknown legacy
      // pins have no owner attribution and must never cross into another shop.
      partialize: (s) => ({ pinsByOwner: DATA_MODE === 'live' ? {} : s.pinsByOwner }),
      migrate: () => ({ pinsByOwner: {} }),
      merge: (persisted, current) => {
        const stored = persisted as { pinsByOwner?: Record<string, unknown> } | null;
        const pinsByOwner: Record<string, string[]> = {};
        if (DATA_MODE !== 'live' && stored?.pinsByOwner) {
          for (const [ownerId, ids] of Object.entries(stored.pinsByOwner)) {
            if (Array.isArray(ids) && ids.every((id) => typeof id === 'string' && id.trim())) {
              pinsByOwner[ownerId] = [...new Set(ids)].slice(0, MAX_FEATURED);
            }
          }
        }
        return { ...current, pinsByOwner };
      },
    },
  ),
);

/** Effective pinned ids for a member — the owner's override wins, then the
 *  fixture storefront truth. */
export function featuredIdsFor(ownerId: string, override: string[] | null): string[] {
  if (override) return override;
  return FEATURED_LISTING_IDS[ownerId] ?? [];
}

/**
 * Rail items for a profile. `isOwner` applies the member's pin overlay;
 * public profiles read the seller's featured ids as published.
 */
export function useShopRail(
  ownerId: string,
  isOwner = false,
  ownerListings: Listing[] = [],
) {
  const hydrated = useHydrated();
  const { user } = useSession();
  const override = useShopRailPins((s) => s.pinsByOwner[ownerId] ?? null);

  const query = useQuery<{ items: ShopRailItem[]; pinIds: string[] | null; needsOwnerItems?: boolean }>({
    queryKey: [
      'shop-rail',
      ownerId,
      DATA_MODE,
      user?.id ?? 'guest',
      isOwner,
      DATA_MODE !== 'live' && isOwner && hydrated ? (override?.join(',') ?? '') : '',
    ],
    enabled: !!ownerId && (!isOwner || user?.id === ownerId),
    queryFn: async ({ signal }) => {
      if (DATA_MODE === 'live') {
        try {
          const featured = await socialService.fetchStorefrontFeatured(ownerId, signal);
          return { pinIds: featured.map((f) => f.id), items: featured.map((f) => ({
            id: f.id, title: f.title, price: f.priceGbpMinor / 100,
            imageUri: f.imageUrl ?? '', brand: null, isSold: f.status === 'sold',
          })) };
        } catch (error) {
          if (!(error instanceof ApiRequestError && error.status === 404)) throw error;
          if (!isOwner) return { items: [], pinIds: [] };
          const storefront = await fetchMyStorefront(signal);
          if (storefront.sellerId !== ownerId) throw new ApiRequestError('Shop account changed');
          return { pinIds: storefront.featuredListingIds, items: [], needsOwnerItems: true };
        }
      }
      await tick();
      const ids = featuredIdsFor(ownerId, isOwner ? override : null);
      const items = ids
        .map((id) => listingById(id))
        .filter((l): l is NonNullable<typeof l> => !!l)
        .map((l) => ({
          id: l.id,
          title: l.title,
          price: l.price,
          imageUri: getListingCoverUri(l.images) ?? '',
          brand: l.brand ?? null,
          isSold: l.isSold === true || l.status === 'sold',
        }));
      return { items, pinIds: ids };
    },
  });

  const known = new Map(ownerListings.map((listing) => [listing.id, listing]));
  const items = query.data?.needsOwnerItems ? (query.data.pinIds ?? []).flatMap((id) => {
    const listing = known.get(id);
    return listing ? [{ id, title: listing.title, price: listing.price,
      imageUri: getListingCoverUri(listing.images) ?? '', brand: listing.brand ?? null,
      isSold: listing.isSold === true || listing.status === 'sold' }] : [];
  }) : query.data?.items ?? [];
  return { ...query, items, pinIds: query.data?.pinIds ?? null };
}

/** Apply pins after acknowledgment; fixture persistence is reported separately. */
export function useSetShopRailPins() {
  const queryClient = useQueryClient();
  const { user } = useSession();
  const account = useRef(user?.id);
  account.current = user?.id;
  const setPinnedIds = useShopRailPins((s) => s.setPinnedIds);
  return async (ownerId: string, ids: string[]): Promise<'server' | 'device' | 'session'> => {
    if (account.current !== ownerId) throw new Error('Shop account changed');
    const epoch = sessionEpoch();
    const next = [...new Set(ids)].slice(0, MAX_FEATURED);
    try {
      if (DATA_MODE === 'live') {
        await socialService.setFeaturedListings(next);
      }
      if (account.current !== ownerId || !sessionIdentityIsCurrent(ownerId, epoch)) throw new Error('Shop account changed');
      setPinnedIds(ownerId, next);
      if (DATA_MODE === 'live') return 'server';
      try {
        const saved = JSON.parse(localStorage.getItem('thryftverse.web.shopRail') ?? 'null');
        if (JSON.stringify(saved?.state?.pinsByOwner?.[ownerId]) === JSON.stringify(next)) return 'device';
      } catch { /* The in-memory selection still exists for this session. */ }
      return 'session';
    } finally {
      void queryClient.invalidateQueries({ queryKey: ['shop-rail', ownerId] });
      void queryClient.invalidateQueries({ queryKey: ['seller', 'storefront'] });
      void queryClient.invalidateQueries({ queryKey: ['profile-aggregate'] });
    }
  };
}
