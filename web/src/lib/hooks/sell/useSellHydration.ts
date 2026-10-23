'use client';

/**
 * useSellHydration — manages target resolution for ?edit=<id>, ?draft=<id>
 * and the sell-similar seeds (?from=<id> / ?similar=<id>) in SellFlow, as
 * well as inventory retrieval for the edit picker.
 */

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { User } from '@/lib/contracts/domain';
import { DATA_MODE } from '@/lib/api/client';
import * as listingsService from '@/lib/api/services/listings';
import { MY_LISTINGS, listingById } from '@/lib/data/fixtures';
import { sellerDraftById } from '@/lib/data/fixtures-seller';
import { useMyListings } from '@/lib/hooks/queries';
import { useImportDrafts } from '@/components/catalogimport/useImportDrafts';

interface UseSellHydrationOptions {
  editId: string | null;
  draftParam: string | null;
  /** ?from=<id> — "sell one like this" (eBay grammar): prefill taxonomy
   *  fields from ANY listing (not ownership-gated — the source is a
   *  reference, not a record being republished). */
  fromId: string | null;
  /** ?similar=<id> — the native "Sell similar" on the seller's own piece.
   *  Resolves through the same detail read as ?from; the caller decides
   *  seed depth from ownership (the ?relist= gate), so this hook only
   *  resolves the listing. */
  similarId: string | null;
  user: User | null;
  sessionLoading: boolean;
}

export function useSellHydration({
  editId,
  draftParam,
  fromId,
  similarId,
  user,
  sessionLoading,
}: UseSellHydrationOptions) {
  const importDrafts = useImportDrafts();
  const myListings = useMyListings();

  const editQuery = useQuery({
    queryKey: ['sell-edit-listing', editId],
    queryFn: ({ signal }) => listingsService.fetchListingById(editId ?? '', signal),
    enabled: DATA_MODE === 'live' && Boolean(editId),
  });

  const liveEditing = useMemo(() => {
    const listing = editQuery.data;
    if (!listing) return null;
    const terminal =
      listing.status === 'sold' ||
      listing.status === 'deleted' ||
      listing.status === 'removed' ||
      listing.isSold === true;
    if (terminal) return null;
    return user && listing.sellerId === user.id ? listing : null;
  }, [editQuery.data, user]);

  const editing = useMemo(() => {
    if (!editId) return null;
    if (DATA_MODE === 'live') return liveEditing;
    return (
      MY_LISTINGS.find((l) => l.id === editId && !l.isSold && l.status !== 'sold') ?? null
    );
  }, [editId, liveEditing]);

  const editLoading = Boolean(
    editId && DATA_MODE === 'live' && (editQuery.isLoading || sessionLoading),
  );
  const editNotFound = Boolean(editId && !editing && !editLoading);

  // ?draft=<id> — the draft-resume target. In live mode the id can be a
  // real listings row left at status 'draft' by an interrupted publish
  // (the seller hub links draft rows here), so it resolves through the
  // same owner-gated fetch ?edit= uses — but only while the row is still
  // a draft. An already-active id isn't a draft target (it's an edit),
  // and a foreign or terminal row resolves to not-found, never an
  // accidental publish-over.
  const draftQuery = useQuery({
    queryKey: ['sell-draft-listing', draftParam],
    queryFn: ({ signal }) => listingsService.fetchListingById(draftParam ?? '', signal),
    enabled: DATA_MODE === 'live' && Boolean(draftParam) && !editId,
  });

  const liveDraftListing = useMemo(() => {
    const listing = draftQuery.data;
    if (!listing || listing.status !== 'draft') return null;
    return user && listing.sellerId === user.id ? listing : null;
  }, [draftQuery.data, user]);

  const draftListing = useMemo(() => {
    if (!draftParam || editId) return null;
    // Local shelf + import drafts exist in both modes; the server draft
    // row is live-mode only. Prefer the server row — it's the
    // publish-over target, the local shelf copy is its mirror.
    return (
      liveDraftListing ??
      sellerDraftById(draftParam) ??
      (importDrafts.data ?? []).find((d) => d.id === draftParam) ??
      null
    );
  }, [draftParam, editId, liveDraftListing, importDrafts.data]);

  const draftLoading = Boolean(
    draftParam &&
      !draftListing &&
      (importDrafts.isLoading ||
        (DATA_MODE === 'live' && (draftQuery.isLoading || sessionLoading))),
  );
  const draftNotFound = Boolean(
    draftParam &&
      !draftListing &&
      !importDrafts.isLoading &&
      (DATA_MODE !== 'live' || (!draftQuery.isLoading && !sessionLoading)),
  );

  // ?from=<id> — the reference listing for a sell-similar draft. Unlike
  // ?edit it is NOT ownership-gated (any listing can seed a new draft)
  // and it never produces a publish-over target. Sold sources are fine —
  // they're the main use ("my piece sold, I have another like it").
  const fromQuery = useQuery({
    queryKey: ['sell-from-listing', fromId],
    queryFn: ({ signal }) => listingsService.fetchListingById(fromId ?? '', signal),
    enabled: DATA_MODE === 'live' && Boolean(fromId) && !editId,
  });
  const fromListing = useMemo(() => {
    if (!fromId || editId) return null;
    if (DATA_MODE === 'live') return fromQuery.data ?? null;
    return listingById(fromId) ?? null;
  }, [fromId, editId, fromQuery.data]);
  const fromLoading = Boolean(
    fromId && !editId && DATA_MODE === 'live' && (fromQuery.isLoading || sessionLoading),
  );
  const fromNotFound = Boolean(fromId && !editId && !fromListing && !fromLoading);

  // ?similar=<id> — the deep sell-similar source. Same resolution shape
  // as ?from (any listing id resolves here; ownership gates seed DEPTH
  // in the workflow, the same check ?relist= runs before prefilling).
  const similarQuery = useQuery({
    queryKey: ['sell-similar-listing', similarId],
    queryFn: ({ signal }) => listingsService.fetchListingById(similarId ?? '', signal),
    // A draft target outranks the seed — no fetch it can never use.
    enabled:
      DATA_MODE === 'live' && Boolean(similarId) && !editId && !draftParam,
  });
  const similarListing = useMemo(() => {
    if (!similarId || editId) return null;
    if (DATA_MODE === 'live') return similarQuery.data ?? null;
    return listingById(similarId) ?? null;
  }, [similarId, editId, similarQuery.data]);
  const similarLoading = Boolean(
    similarId &&
      !editId &&
      DATA_MODE === 'live' &&
      (similarQuery.isLoading || sessionLoading),
  );
  const similarNotFound = Boolean(
    similarId && !editId && !similarListing && !similarLoading,
  );

  const ownListings = useMemo(
    () =>
      (DATA_MODE === 'live' ? (myListings.data ?? []) : (myListings.data ?? MY_LISTINGS)).filter(
        (l) => !l.isSold && l.status !== 'sold' && l.status !== 'deleted',
      ),
    [myListings.data],
  );

  return {
    editing,
    editLoading,
    editNotFound,
    draftListing,
    /** True when the draft target resolved to a real server listings row —
     *  publish resumes it with a PATCH instead of creating a twin. */
    draftIsServerRow: Boolean(liveDraftListing),
    draftLoading,
    draftNotFound,
    fromListing,
    fromLoading,
    fromNotFound,
    similarListing,
    similarLoading,
    similarNotFound,
    ownListings,
    importDrafts,
  };
}
