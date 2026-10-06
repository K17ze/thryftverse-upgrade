'use client';

/**
 * Imported-draft session state — the react-query cache doubles as the
 * session draft store, mirroring the mobile import batch's draft records.
 * Starts empty; each completed import prepends drafts that survive in-app
 * navigation for the whole client session. A hard reload resets — honest
 * fixture-mode behaviour (mirrors useSupportTickets.ts).
 *
 * Live mode reads the owner's real draft inventory — `GET /users/:me/listings`
 * rows with status 'draft'. That is also where published import items land
 * (publication → draft_listing_id), so the shelf is the same set of drafts
 * the backend knows about, not a client-side illusion. Deletes go through
 * `DELETE /listings/:id`.
 */

import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Listing } from '@/lib/contracts/domain';
import { DATA_MODE } from '@/lib/api/client';
import * as listingsService from '@/lib/api/services/listings';

const DRAFTS_KEY = ['catalog-import-drafts'] as const;
export const IMPORT_DRAFTS_KEY = DRAFTS_KEY;

const tick = (ms = 240) => new Promise((r) => setTimeout(r, ms));

async function fetchDrafts(): Promise<Listing[]> {
  if (DATA_MODE === 'live') {
    // Server-side draft filter — fetching every status then filtering
    // client-side would page past real drafts on a big inventory.
    const drafts: Listing[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 10; page += 1) {
      const res = await listingsService.fetchMyListings({
        status: 'draft',
        ...(cursor ? { cursor } : {}),
      });
      drafts.push(...res.items.filter((l) => l.status === 'draft'));
      if (!res.nextCursor) break;
      cursor = res.nextCursor;
    }
    return drafts;
  }
  await tick();
  return [];
}

/** Session-scoped draft list — fixture: cache only; live: real draft rows. */
export function useImportDrafts() {
  return useQuery({
    queryKey: DRAFTS_KEY,
    queryFn: fetchDrafts,
    staleTime: DATA_MODE === 'live' ? 30_000 : Infinity,
    gcTime: DATA_MODE === 'live' ? undefined : Infinity,
  });
}

/** Draft mutations — cache-local in fixture; live delete hits the backend. */
export function useImportDraftActions() {
  const queryClient = useQueryClient();

  return {
    /** Commit a completed import — newest drafts first (fixture only: a live
     *  batch publishes to real draft rows the query refetches). */
    appendDrafts: (drafts: Listing[]) => {
      if (DATA_MODE === 'live') return;
      queryClient.setQueryData<Listing[]>(DRAFTS_KEY, (old) => [
        ...drafts,
        ...(old ?? []),
      ]);
    },
    /**
     * The sell composer writes back through this when a resumed imported
     * draft is edited — the draft keeps living in its source store.
     */
    updateDraft: (id: string, patch: Partial<Listing>) => {
      queryClient.setQueryData<Listing[]>(DRAFTS_KEY, (old) =>
        (old ?? []).map((d) => (d.id === id ? { ...d, ...patch, id: d.id } : d)),
      );
    },
    /** Publish or discard — the draft leaves the shelf. Live mode deletes
     *  the real listing row; resolves false when the backend rejects it. */
    removeDraft: async (id: string): Promise<boolean> => {
      if (DATA_MODE === 'live') {
        try {
          await listingsService.deleteListing(id);
        } catch {
          return false;
        }
      }
      queryClient.setQueryData<Listing[]>(DRAFTS_KEY, (old) =>
        (old ?? []).filter((d) => d.id !== id),
      );
      return true;
    },
  };
}
