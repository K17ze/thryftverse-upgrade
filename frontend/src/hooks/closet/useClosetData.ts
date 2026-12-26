import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStore, type Collection } from '../../store/useStore';
import { getAccountScope, isAccountScopeCurrent } from '../../lib/accountScope';
import { useBackendData } from '../../context/BackendDataContext';
import { fetchSavedList, type SavedListResult } from '../../services/savedListsApi';
import { fetchLooksFromApi, type LookApiItem } from '../../services/looksApi';
import type { Listing } from '../../domain';
import {
  sortClosetItems,
  filterClosetListings,
  filterClosetNamed,
  countClosetPriceDrops,
  computeClosetStats,
  extractClosetBrands,
  buildClosetBoards,
  buildClosetOutfitThumbs,
  closetSearchPlaceholder,
  closetTabCount,
  type ClosetTabKey,
  type ClosetSortOption,
} from '../../domain/closet';
import {
  countLiveAuctions,
  filterLiveAuctionsSoonest,
} from '../../components/saved/savedItemSignals';

interface UseClosetDataParams {
  activeTab: ClosetTabKey;
  searchQuery: string;
  sortBy: ClosetSortOption;
  showPriceDropsOnly: boolean;
  /** Narrow the item grid to live auctions ordered soonest-first. The
   *  screen only exposes the toggle while `endingSoonCount > 0`. */
  endingSoonOnly: boolean;
  activeBrand: string | null;
}

/** One page of the Saved-looks rail. The backend read is cursor-paginated;
 *  the rail's depth is deliberate — saves are a considered action, and a
 *  rail that pages itself would paginate content nobody asked to scroll. */
const SAVED_LOOKS_PAGE_SIZE = 24;

/** Migration 434 — stable empty archive list for the selector fallback. */
const EMPTY_COLLECTION_LIST: Collection[] = [];

/**
 * Owns the closet data lifecycle: store subscriptions (saved, wishlist,
 * collections, outfits), the backend listing snapshot, the collections
 * sync effect with its error/loading state, pull-to-refresh (listings +
 * collections, with the 350ms refresh-indicator settle), and every
 * derived projection (filtered sets, stats, brands, boards, outfit cards,
 * tab count, search placeholder).
 */
export function useClosetData({
  activeTab,
  searchQuery,
  sortBy,
  showPriceDropsOnly,
  endingSoonOnly,
  activeBrand,
}: UseClosetDataParams) {
  const wishlistIds = useStore((state) => state.wishlist);
  const wishlistIntents = useStore((state) => state.wishlistIntents);
  const currentUserId = useStore((state) => state.currentUser?.id ?? null);
  const isAuthenticated = useStore((state) => state.isAuthenticated);
  const hydrateWishlist = useStore((state) => state.hydrateWishlist);
  const hydrateSavedLists = useStore((state) => state.hydrateSavedLists);
  const syncWishlistStoreChanges = useStore((state) => state.syncWishlistChanges);
  const dismissWishlistConflicts = useStore((state) => state.dismissWishlistConflicts);
  const savedProductIds = useStore((state) => state.savedProducts);
  const collections = useStore((state) => state.collections);
  // Migration 434 — the archive view's source (Pinterest archive_board grammar).
  // The stable module-level empty keeps the memo dependency stable for stores
  // that predate the field (test harnesses build partial state).
  const archivedCollections = useStore((state) => state.archivedCollections) ?? EMPTY_COLLECTION_LIST;
  const outfits = useStore((state) => state.outfits);
  const loadCollectionsFromApi = useStore((state) => state.loadCollectionsFromApi);
  // Migration 434 — the archive view's read (separate lane; a failure here
  // never raises the collections sync error the active list owns).
  const loadArchivedCollectionsFromApi = useStore((state) => state.loadArchivedCollectionsFromApi);
  const { listings, refreshListings, isSyncing, lastError } = useBackendData();

  const [collectionsSyncError, setCollectionsSyncError] = useState(false);
  const [collectionsLoading, setCollectionsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Server-hydrated saved/wishlist items — the saved tabs render these rather
  // than intersecting ids with the paginated feed snapshot (which made any
  // saved listing not in a loaded page invisible).
  const [hydratedSavedItems, setHydratedSavedItems] = useState<Listing[]>([]);
  const [hydratedWishlistItems, setHydratedWishlistItems] = useState<Listing[]>([]);
  const [hydratedOwnerId, setHydratedOwnerId] = useState<string | null | undefined>(undefined);
  const hydratedOwnerRef = useRef<string | null | undefined>(undefined);
  // Saved-list fetch truthfulness: `savedListsError` distinguishes a failed
  // sync from an empty list — previously a failed hydrate silently fell
  // through to the "No saved products yet" empty state, which lied about
  // the user's server-side saved items. `savedListsLoaded` gates the empty
  // state so the first fetch renders the skeleton, not a false "empty".
  const [savedListsError, setSavedListsError] = useState(false);
  const [savedListsLoaded, setSavedListsLoaded] = useState(false);
  const [wishlistSyncing, setWishlistSyncing] = useState(false);
  const [wishlistSyncIncludesConflicts, setWishlistSyncIncludesConflicts] = useState(false);
  const wishlistSyncInFlight = useRef(false);
  const savedListRequestRef = useRef(0);

  // ── Saved looks lane ──
  // The Closet's Saved tab reads the look saves back: GET /looks?saved=true,
  // newest save first, through the shared visibility gate — a look downgraded
  // after saving stops rendering for a viewer who no longer passes it
  // (fail-closed; the save row survives, the read does not). One page for the
  // rail: the backend read is cursor-paginated, and the rail's depth is a
  // product decision, not a feed's. Guests have no account-backed look saves,
  // so the lane stays empty and its section does not render.
  const [savedLooks, setSavedLooks] = useState<LookApiItem[]>([]);
  const [savedLooksLoading, setSavedLooksLoading] = useState(false);
  const [savedLooksError, setSavedLooksError] = useState(false);
  const [savedLooksLoaded, setSavedLooksLoaded] = useState(false);
  const savedLooksRequestRef = useRef(0);

  const loadSavedLooks = useCallback(async () => {
    const requestId = ++savedLooksRequestRef.current;
    const scope = getAccountScope();
    const isCurrentRequest = () => requestId === savedLooksRequestRef.current
      && isAccountScopeCurrent(scope)
      && scope.ownerId === (isAuthenticated ? currentUserId : null);
    if (!isAuthenticated) {
      setSavedLooks([]);
      setSavedLooksError(false);
      setSavedLooksLoaded(false);
      return;
    }
    setSavedLooksLoading(true);
    try {
      const res = await fetchLooksFromApi({ saved: true, limit: SAVED_LOOKS_PAGE_SIZE });
      if (!isCurrentRequest()) return;
      setSavedLooks(res.items ?? []);
      setSavedLooksError(false);
    } catch {
      if (!isCurrentRequest()) return;
      // Keep the last-good looks — the section shows a quiet retry instead of
      // claiming the saves are gone.
      setSavedLooksError(true);
    } finally {
      if (isCurrentRequest()) {
        setSavedLooksLoading(false);
        setSavedLooksLoaded(true);
      }
    }
  }, [currentUserId, isAuthenticated]);

  const loadSavedLists = useCallback(async () => {
    const scope = getAccountScope();
    const requestId = ++savedListRequestRef.current;
    const savedProductRevision = useStore.getState().getSavedProductRevision();
    const isCurrentRequest = () => requestId === savedListRequestRef.current
      && isAccountScopeCurrent(scope)
      && scope.ownerId === (isAuthenticated ? currentUserId : null);
    if (!isCurrentRequest()) return;
    try {
      let wishlistRes: SavedListResult;
      let savedRes: SavedListResult;
      if (isAuthenticated) {
        const reconciled = await hydrateSavedLists();
        if (!reconciled) throw new Error('Saved-list reconciliation was superseded.');
        wishlistRes = reconciled.wishlist;
        savedRes = reconciled.saved;
      } else {
        [wishlistRes, savedRes] = await Promise.all([
          hydrateWishlist(),
          fetchSavedList('saved', scope),
        ]);
      }
      if (!isCurrentRequest()) return;
      if (!isAuthenticated) {
        useStore.getState().commitSavedProductsFromHydration(savedRes.itemIds, savedProductRevision, scope);
      }
      setHydratedWishlistItems(wishlistRes.items);
      setHydratedSavedItems(savedRes.items);
      setHydratedOwnerId(scope.ownerId);
      hydratedOwnerRef.current = scope.ownerId;
      // Wishlist IDs and local intent overlays are committed by hydrateWishlist.
      // Authenticated saved-list IDs are reconciled and committed by the shared
      // store action; guest reads remain local-only and never rewrite account state.
      setSavedListsError(false);
    } catch {
      if (!isCurrentRequest()) return;
      // Keep the last-good hydrated items — the banner tells the user the
      // grid is a stale copy instead of pretending the sync succeeded.
      setSavedListsError(true);
    } finally {
      if (isCurrentRequest()) setSavedListsLoaded(true);
    }
  }, [currentUserId, hydrateSavedLists, hydrateWishlist, isAuthenticated]);

  const syncWishlistChanges = useCallback(async (includeConflicts = false) => {
    if (wishlistSyncInFlight.current || wishlistIntents.length === 0) return;
    const scope = getAccountScope();
    if (!isAccountScopeCurrent(scope) || scope.ownerId !== currentUserId) return;
    wishlistSyncInFlight.current = true;
    setWishlistSyncing(true);
    setWishlistSyncIncludesConflicts(includeConflicts);
    try {
      await syncWishlistStoreChanges(includeConflicts);
    } catch {
      // The durable intents remain visible and can be retried from this banner.
    } finally {
      wishlistSyncInFlight.current = false;
      setWishlistSyncing(false);
      setWishlistSyncIncludesConflicts(false);
    }
  }, [currentUserId, syncWishlistStoreChanges, wishlistIntents.length]);

  useEffect(() => {
    let mounted = true;
    const ownerId = isAuthenticated ? currentUserId : null;
    if (hydratedOwnerRef.current !== ownerId) {
      hydratedOwnerRef.current = ownerId;
      setHydratedOwnerId(ownerId);
      setHydratedSavedItems([]);
      setHydratedWishlistItems([]);
      setSavedListsError(false);
      setSavedListsLoaded(false);
      // The saved-looks lane belongs to the account too — a switch must never
      // render the previous account's saves, even for the frame before the
      // new owner's fetch lands.
      setSavedLooks([]);
      setSavedLooksError(false);
      setSavedLooksLoaded(false);
    }
    setCollectionsLoading(true);
    void loadCollectionsFromApi()
      .then(() => { if (mounted) { setCollectionsSyncError(false); setCollectionsLoading(false); } })
      .catch(() => { if (mounted) { setCollectionsSyncError(true); setCollectionsLoading(false); } });
    // Migration 434 — the archive lane loads alongside; it owns its own quiet
    // failure (the store's loader never throws), so the sync flag above stays
    // about the active list. The optional call tolerates partial store states
    // (test harnesses) that predate the action.
    void loadArchivedCollectionsFromApi?.();
    void loadSavedLists();
    void loadSavedLooks();
    return () => {
      mounted = false;
      savedListRequestRef.current += 1;
      savedLooksRequestRef.current += 1;
      if (refreshTimerRef.current) {
        clearTimeout(refreshTimerRef.current);
      }
    };
  }, [currentUserId, isAuthenticated, loadCollectionsFromApi, loadArchivedCollectionsFromApi, loadSavedLists, loadSavedLooks]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      // loadSavedLists owns its own error flag — a saved-list failure must
      // not masquerade as a collections sync error in the banner copy. The
      // saved-looks lane owns its own quiet retry the same way.
      await Promise.all([refreshListings(), loadCollectionsFromApi(), loadArchivedCollectionsFromApi?.(), loadSavedLists(), loadSavedLooks()]);
      setCollectionsSyncError(false);
    } catch {
      setCollectionsSyncError(true);
    } finally {
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = setTimeout(() => {
        refreshTimerRef.current = null;
        setRefreshing(false);
      }, 350);
    }
  }, [refreshListings, loadCollectionsFromApi, loadArchivedCollectionsFromApi, loadSavedLists, loadSavedLooks]);

  /** A confirmed unsave drops the row from the rail immediately — the save
   *  was the user's action, and the surface must not keep showing it. */
  const removeSavedLook = useCallback((lookId: string) => {
    setSavedLooks((previous) => previous.filter((look) => look.id !== lookId));
  }, []);

  // Hydrated items filtered by the live id lists (so removes reflect
  // instantly) plus any feed-resident listing for a just-added id the
  // hydrate predates.
  const savedItems = useMemo(() => {
    const ownerMatches = hydratedOwnerId === (isAuthenticated ? currentUserId : null);
    const hydrated = ownerMatches ? hydratedSavedItems : [];
    const ids = new Set(savedProductIds ?? []);
    const hydratedIds = new Set(hydrated.map((l) => l.id));
    return [
      ...hydrated.filter((l) => ids.has(l.id)),
      ...listings.filter((l) => ids.has(l.id) && !hydratedIds.has(l.id)),
    ];
  }, [currentUserId, hydratedOwnerId, hydratedSavedItems, isAuthenticated, listings, savedProductIds]);

  const wishlistItems = useMemo(() => {
    const ownerMatches = hydratedOwnerId === (isAuthenticated ? currentUserId : null);
    const hydrated = ownerMatches ? hydratedWishlistItems : [];
    const ids = new Set(wishlistIds ?? []);
    const hydratedIds = new Set(hydrated.map((l) => l.id));
    return [
      ...hydrated.filter((l) => ids.has(l.id)),
      ...listings.filter((l) => ids.has(l.id) && !hydratedIds.has(l.id)),
    ];
  }, [currentUserId, hydratedOwnerId, hydratedWishlistItems, isAuthenticated, listings, wishlistIds]);

  const sortItems = useCallback(
    (items: Listing[]) =>
      sortClosetItems(
        items,
        sortBy,
        activeTab === 'WISHLIST' ? wishlistIds : savedProductIds
      ),
    [sortBy, activeTab, wishlistIds, savedProductIds]
  );

  const filteredSaved = useMemo(() => {
    const filtered = sortItems(
      filterClosetListings(savedItems, { searchQuery, activeBrand })
    );
    return endingSoonOnly ? filterLiveAuctionsSoonest(filtered, Date.now()) : filtered;
  }, [savedItems, searchQuery, sortItems, activeBrand, endingSoonOnly]);

  const filteredWishlist = useMemo(() => {
    const filtered = sortItems(
      filterClosetListings(wishlistItems, {
        searchQuery,
        activeBrand,
        priceDropsOnly: showPriceDropsOnly,
      })
    );
    return endingSoonOnly ? filterLiveAuctionsSoonest(filtered, Date.now()) : filtered;
  }, [wishlistItems, searchQuery, sortItems, showPriceDropsOnly, activeBrand, endingSoonOnly]);

  // Live-auction counts per tab — the "Ending soon" segment chip is only
  // offered while the data supports it (server-sourced auctionEndsAt).
  const savedEndingSoonCount = useMemo(
    () => countLiveAuctions(savedItems, Date.now()),
    [savedItems]
  );
  const wishlistEndingSoonCount = useMemo(
    () => countLiveAuctions(wishlistItems, Date.now()),
    [wishlistItems]
  );

  const filteredCollections = useMemo(
    () => filterClosetNamed(collections, searchQuery),
    [collections, searchQuery]
  );

  const filteredOutfits = useMemo(
    () => filterClosetNamed(outfits, searchQuery),
    [outfits, searchQuery]
  );

  const priceDropCount = useMemo(
    () => countClosetPriceDrops(wishlistItems),
    [wishlistItems]
  );

  // Closet stats — total value and savings across saved + wishlist
  const closetStats = useMemo(
    () => computeClosetStats(savedItems, wishlistItems, collections.length),
    [savedItems, wishlistItems, collections]
  );

  // Brand filter — extract unique brands from the active tab's items
  const availableBrands = useMemo(
    () =>
      extractClosetBrands(activeTab === 'WISHLIST' ? wishlistItems : savedItems),
    [activeTab, savedItems, wishlistItems]
  );

  const collectionBoards = useMemo(
    () => buildClosetBoards(filteredCollections, listings),
    [filteredCollections, listings]
  );

  // Migration 434 — archived boards follow the same search filter as the
  // active grid, so a search narrows both views the same way.
  const archivedBoards = useMemo(
    () => buildClosetBoards(filterClosetNamed(archivedCollections, searchQuery), listings),
    [archivedCollections, searchQuery, listings]
  );

  const outfitCards = useMemo(
    () => buildClosetOutfitThumbs(filteredOutfits, listings),
    [filteredOutfits, listings]
  );

  const tabCount = useMemo(
    () =>
      closetTabCount(
        activeTab,
        filteredSaved,
        filteredWishlist,
        filteredCollections,
        filteredOutfits
      ),
    [activeTab, filteredSaved, filteredWishlist, filteredCollections, filteredOutfits]
  );

  const searchPlaceholder = useMemo(
    () => closetSearchPlaceholder(activeTab),
    [activeTab]
  );

  return {
    // raw sources
    listings,
    collections,
    outfits,
    savedItems,
    wishlistItems,
    savedLooks,
    // backend/sync state
    isSyncing,
    lastError,
    refreshing,
    collectionsLoading,
    collectionsSyncError,
    savedListsError,
    savedListsLoaded,
    savedLooksLoading,
    savedLooksError,
    savedLooksLoaded,
    wishlistIntents,
    wishlistSyncing,
    wishlistSyncIncludesConflicts,
    // derived projections
    filteredSaved,
    filteredWishlist,
    filteredCollections,
    collectionBoards,
    archivedBoards,
    outfitCards,
    priceDropCount,
    savedEndingSoonCount,
    wishlistEndingSoonCount,
    closetStats,
    availableBrands,
    tabCount,
    searchPlaceholder,
    // actions
    handleRefresh,
    syncWishlistChanges,
    dismissWishlistConflicts,
    removeSavedLook,
    // The lane's own re-read — the screen refocuses it when the user returns
    // from a pushed look detail, so a save/unsave made there is not stale here.
    reloadSavedLooks: loadSavedLooks,
  };
}
