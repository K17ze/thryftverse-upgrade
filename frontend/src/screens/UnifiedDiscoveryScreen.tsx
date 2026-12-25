/**
 * UnifiedDiscoveryScreen — flagship discovery surface entered from the Home
 * search button.
 *
 * Combines into ONE personalised surface:
 *  - Search bar (transitions to text-search results on submit)
 *  - Category pills driven by the user's real intent signals
 *  - Hero editorial (from Galleria)
 *  - For You personalised listings masonry (useForYouFeed + discoveryFeedAssembly)
 *  - Curated collections rail (from Galleria)
 *  - Looks, moodboards, pulse integrated into the heterogeneous feed
 *
 * Design principles (AGENTS.md §4):
 *  - Media-as-color: real imagery is the primary visual anchor
 *  - Authored rhythm: heterogeneous modules interrupt the base grid
 *  - One masonry implementation (PinterestMasonryGrid / FlashList)
 *  - No decorative chrome, no card-on-card, no AI-slop
 *  - Full state coverage: loading, empty, error, offline, populated
 *
 * Orchestrator only — data/state lives in hooks/discovery/*, presentation in
 * components/discovery/*. Masonry geometry, aspect ratios and media sizing
 * are owned by PinterestMasonryGrid and are not touched here.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useAppTheme } from '../theme/ThemeContext';
import { useHaptic } from '../hooks/useHaptic';
import { useConnectivity } from '../hooks/useConnectivity';
import { useSaveToCollectionPicker } from '../hooks/useSaveToCollectionPicker';
import { useStore } from '../store/useStore';
import { SaveToCollectionModal } from '../components/ui/SaveToCollectionModal';
import {
  useDiscoveryCategories,
  useDiscoveryContent,
  useDiscoveryFeed,
  useDiscoverySearch,
  useDiscoveryTypeahead,
  useSearchRecovery } from '../hooks/discovery';
import { FlagshipScreen } from '../components/flagship';
import {
  DiscoveryFeedView,
  DiscoverySearchHeader,
  DiscoverySearchLanding,
  DiscoverySearchResultsView,
  createUnifiedDiscoveryStyles } from '../components/discovery';
import type { DiscoveryFeedUnit } from '../contracts/discoveryFeedUnit';
import type { DiscoveryListingSummary } from '../contracts/DiscoveryListingSummary';
import type { GalleriaEditorial } from '../services/galleriaApi';
import { openProductDetail } from '../platform/product/openProductDetail';
import { browseFilterSignature, savedSearchFilterSignature } from '../utils/savedSearchIdentity';
import { DISCOVERY_BROWSE_CONTEXT, getBrowseContextFilters } from '../store/browseFilterContexts';
import { AppIcon } from '../components/common/AppIcon';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { IconSize } from '../theme/iconTokens';
import { Control, FontFamily, HitSlop, Radius, Space } from '../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../theme/typography.v2';
import { FeedExplanationSheet } from '../components/algorithm/FeedExplanationSheet';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { namespaceT } from '../i18n/i18n';
import { useToast } from '../context/ToastContext';
import {
  markItemNotInterested,
  showFewerLikeThis,
  undoItemNotInterested,
  type FeedbackAttribution } from '../services/recommendationFeedbackApi';

type Props = NativeStackScreenProps<RootStackParamList, 'UnifiedDiscovery'>;

// Feed-control sheet — flat canvas, hairline-free rows, same idiom as the
// DiscoverScene feed-control sheet and the YourAlgorithm topic sheet. Only
// static geometry lives here; the scrim and every surface colour are applied
// from the theme at the call site, as they are for the sheet itself below.
const feedbackStyles = StyleSheet.create({
  sheetScrim: {
    flex: 1,
    justifyContent: 'flex-end' },
  sheet: {
    borderTopLeftRadius: Radius.lg,
    borderTopRightRadius: Radius.lg,
    paddingHorizontal: Space.md,
    paddingTop: Space.lg,
    paddingBottom: Space.xl },
  sheetTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: FontFamily.semibold,
    marginBottom: Space.sm },
  sheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    minHeight: Control.row,
    borderRadius: Radius.md,
    paddingHorizontal: Space.sm },
  sheetRowText: {
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.medium } });

// Feed-control notice — a single bottom-anchored strip (hairline top edge,
// meta-size copy, text actions). Same grammar as the page-failure strip in
// DiscoverySearchResultsView; no new chrome (S20-05).
const noticeStyles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    paddingHorizontal: Space.md,
    paddingVertical: Space.smPlus,
    borderTopWidth: StyleSheet.hairlineWidth },
  text: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.regular },
  action: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.semibold } });

/**
 * Feedback notice states (S20-05):
 *  - 'queued': the hide is applied locally; the durable write fires when the
 *    undo window lapses — Undo in this window is a true reversal because
 *    nothing has been persisted yet.
 *  - 'saving': the write is in flight; Undo still works — a compensating
 *    `usual` mutation lifts the exclusion if the write lands.
 *  - 'saved': persisted — no fake undo (the logged interaction can't be
 *    retracted), the notice is a brief confirmation.
 *  - 'session': guest — nothing can persist; the hide is session-local and
 *    the copy says so.
 *  - 'failed': the write didn't persist — retry re-issues the same writes.
 */
type FeedbackNotice = {
  listing: DiscoveryListingSummary;
  attribution: FeedbackAttribution;
  action: 'not_interested' | 'show_fewer';
  status: 'queued' | 'saving' | 'saved' | 'session' | 'failed';
  /** Account that made the choice, captured at action time (S21-03). The
   *  delayed write binds to this identity — if the session signs out or
   *  switches inside the undo window, the service drops the write rather
   *  than attributing it to the now-current account. */
  actorUserId: string | null;
};

// Grace window during which "Undo" cancels the pending durable write.
const UNDO_WINDOW_MS = 4000;
// Dwell for confirmation states; a failed notice stays longer so the retry
// remains reachable.
const NOTICE_DISMISS_MS = 3200;
const NOTICE_FAILED_DISMISS_MS = 8000;

export default function UnifiedDiscoveryScreen({ navigation, route }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('discovery');
  const { t: ts } = useAppTranslation('search');
  const { show: showToast } = useToast();
  const haptic = useHaptic();
  const { isOffline } = useConnectivity();
  const styles = useMemo(() => createUnifiedDiscoveryStyles(colors), [colors]);
  const scrollRef = useRef<any>(null);

  // ── Two-tier save — tap = quick-save to Saved, long-press = file to a
  //  collection (same contract as SearchScreen/DiscoverScene). The hook
  //  also owns the one-shot "Add to a list" teaching toast. ──
  const isSavedProduct = useStore((state) => state.isSavedProduct);
  const { savePickerItemId, savePickerPreview, handleQuickSave, handleSaveLongPress, closeSavePicker } = useSaveToCollectionPicker();

  const content = useDiscoveryContent();
  const categories = useDiscoveryCategories();
  const search = useDiscoverySearch(route.params?.initialQuery);
  // Typeahead landing — the focused search-intent surface (Pinterest
  // `search_guide_*`/`search_autocomplete_*` evidence): recents bubbles,
  // backend trending rows, and ranked suggestions while the draft is
  // uncommitted — at any length, including past the live-search minimum
  // where the contract puts the flat suggestion list (GAP-DISC-03). Active
  // only while the field is focused AND results mode isn't committed.
  const showSearchLanding = search.isSearchFocused && !search.isSearchingMode;
  const typeahead = useDiscoveryTypeahead(showSearchLanding, search.query);

  // ── Zero-result recovery (GAP-DISC-05): the items lane can never dead-end.
  //  When a committed search settles on zero units, the real trending terms
  //  are readied as tappable paths forward — the query-frequency tracker's
  //  truth, never an invented list. Fetched only while the zero state can
  //  show, so a normal search session never pays for it. ──
  const searchZeroState =
    search.isSearchingMode &&
    search.searchScope === 'items' &&
    search.searchResults.length === 0 &&
    !search.isSearching &&
    !search.searchError;
  const recoveryTerms = useSearchRecovery(searchZeroState);

  // ── Save-search: persist the live query + applied filters with match
  //  alerts enabled. Truthful saved-state: "Saved" only when a stored
  //  search matches the FULL live selection — query plus every filter
  //  dimension. Matching on the query alone would show "Saved" while the
  //  stored search silently lacks the user's price bounds or facets. ──
  const savedSearches = useStore((s) => s.savedSearches);
  const addSavedSearch = useStore((s) => s.addSavedSearch);
  const discoveryFilters = useStore(state => getBrowseContextFilters(state, DISCOVERY_BROWSE_CONTEXT));
  const normalizedQuery = search.query.trim().toLowerCase();
  // "Saved" means the FULL live selection matches — the same identity the
  // store dedupes on and the server matcher keys on. Comparing query alone
  // would show "Saved" while the stored search silently lacks the user's
  // price bounds or facets.
  const liveFilterSignature = browseFilterSignature(discoveryFilters);
  const isSearchSaved = savedSearches.some(
    (s) =>
      s.syncStatus === 'confirmed' &&
      s.query.trim().toLowerCase() === normalizedQuery &&
      savedSearchFilterSignature(s.filters) === liveFilterSignature,
  );
  const handleSaveSearch = useCallback(async function saveSearch() {
    if (search.query.trim().length < 2 || isSearchSaved) return;
    haptic.light();
    const filters = getBrowseContextFilters(useStore.getState(), DISCOVERY_BROWSE_CONTEXT);
    const result = await addSavedSearch({
      query: search.query.trim(),
      filters: {
        brands: filters.brands,
        sizes: filters.sizes,
        condition: filters.condition,
        sort: filters.sort,
        minPrice: filters.priceMin ?? undefined,
        maxPrice: filters.priceMax ?? undefined,
        // Persist the offer/rating/delivery facets too. Without them the server alert
        // matcher would have nothing to evaluate and the replay would come back
        // wider than what was saved.
        openToOffers: filters.openToOffers || undefined,
        freeDelivery: filters.freeDelivery || undefined,
        minSellerRating: filters.minSellerRating ?? undefined },
      alertsEnabled: true });
    if (result.status === 'confirmed') showToast(ts('saveSearch.saved'), 'success');
    else if (result.status === 'queued') showToast(ts('saveSearch.queued', { defaultValue: 'Saved on this device. Sync is pending.' }), 'info');
    else if (result.status === 'unknown') showToast(ts('saveSearch.unknown', { defaultValue: 'Could not confirm the save. Check your saved searches, then retry if it is missing.' }), 'info', {
      action: { label: ts('saveSearch.retry', { defaultValue: 'Retry' }), onPress: () => { void saveSearch(); } },
    });
    else showToast(ts('saveSearch.failed', { defaultValue: 'Saved on this device, but could not sync.' }), 'error', {
      action: { label: ts('saveSearch.retry', { defaultValue: 'Retry' }), onPress: () => { void saveSearch(); } },
    });
  }, [search.query, isSearchSaved, addSavedSearch, haptic, showToast, ts]);
  const feed = useDiscoveryFeed({
    activeCategory: categories.activeCategory,
    activeSignalChip: categories.activeSignalChip,
    looks: content.looks,
    posters: content.posters,
    moodboards: content.moodboards,
    isDiscoveryLoading: content.isDiscoveryLoading,
    discoveryFailed: content.discoveryFailed,
  });

  // ── Feed controls — long-press a listing tile for "Not interested" /
  //  "Show less like this" / "Why am I seeing this?". Same intent-profile
  //  contract as DiscoverScene: suppressions write to the backend intent
  //  epoch and locally hide immediately regardless of which feed source
  //  served the tile. ──
  const [feedbackItem, setFeedbackItem] = useState<DiscoveryListingSummary | null>(null);
  const [explanationItemId, setExplanationItemId] = useState<string | null>(null);
  const [hiddenListingIds, setHiddenListingIds] = useState<Set<string>>(new Set());

  const feedbackAttribution = useCallback(
    (listing: DiscoveryListingSummary): FeedbackAttribution => {
      // Search results are served by /search/listings — no impression
      // request id exists for them, so the write is unattributed and the
      // surface is named honestly. The personalised-feed leg keeps its
      // serve attribution (a 422 on a missing impression row is avoided by
      // only attaching a requestId the serve actually issued).
      if (search.isSearchingMode) {
        return { surface: 'search' };
      }
      const served = feed.forYouFeed.items.find((vm) => vm.listing.id === listing.id);
      return {
        surface: 'discover',
        // Only attach serve attribution when the item came from the
        // personalised serve — the backend 422s an interaction whose
        // requestId has no matching impression row for this listing.
        requestId: served ? feed.forYouFeed.requestId : undefined,
        position: served?.position,
        model: served?.model,
        policyVersion: served ? feed.forYouFeed.policyVersion : undefined,
      };
    },
    [feed.forYouFeed.items, feed.forYouFeed.requestId, feed.forYouFeed.policyVersion, search.isSearchingMode],
  );

  const hideListing = useCallback(
    (listingId: string) => {
      setHiddenListingIds((prev) => {
        if (prev.has(listingId)) return prev;
        const next = new Set(prev);
        next.add(listingId);
        return next;
      });
      feed.forYouFeed.dismissListing(listingId);
    },
    [feed.forYouFeed],
  );

  const handleListingLongPress = useCallback(
    (listing: DiscoveryListingSummary) => {
      haptic.selection();
      setFeedbackItem(listing);
    },
    [haptic],
  );

  // ── Feedback persistence notice (S20-05) ──
  // The hide applies locally at once; the durable write fires after the undo
  // window so Undo is a genuine reversal. The notice states are honest:
  // queued → saving → saved / session (guest) / failed (retryable).
  const [feedbackNotice, setFeedbackNotice] = useState<FeedbackNotice | null>(null);
  // Queued hides awaiting the end of their undo window, keyed by listing id.
  // The notice rides along so an unmount flush (or a superseded visible
  // notice) can still persist an explicit user choice.
  const pendingHidesRef = useRef(
    new Map<string, { notice: FeedbackNotice; timer: ReturnType<typeof setTimeout> }>(),
  );
  // Listings whose hide was undone while a write was in flight — when that
  // write lands, a compensating `usual` mutation lifts the exclusion.
  const undoneHideIdsRef = useRef(new Set<string>());
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  const clearNoticeTimer = useCallback(() => {
    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
  }, []);

  // Auto-dismiss transient notices; 'failed' lingers longer so the retry
  // stays reachable, then clears rather than staling forever.
  const scheduleNoticeDismiss = useCallback((listingId: string, delayMs: number) => {
    clearNoticeTimer();
    noticeTimerRef.current = setTimeout(() => {
      noticeTimerRef.current = null;
      setFeedbackNotice((prev) =>
        prev && prev.listing.id === listingId ? null : prev);
    }, delayMs);
  }, [clearNoticeTimer]);

  // Apply a settled write result to the notice for this listing — a stale
  // resolution can never overwrite a newer notice.
  const settleFeedbackNotice = useCallback(
    (notice: FeedbackNotice, persisted: boolean, failure?: 'anonymous' | 'unavailable' | 'identity_changed') => {
      if (!mountedRef.current) return;
      if (persisted) {
        setFeedbackNotice((prev) =>
          prev && prev.listing.id === notice.listing.id && prev.action === notice.action
            ? { ...prev, status: 'saved' }
            : prev);
        scheduleNoticeDismiss(notice.listing.id, NOTICE_DISMISS_MS);
        return;
      }
      // Identity changed mid-window (logout / account switch): the write
      // was dropped rather than misattributed — the previous account's
      // outcome does not belong on the new account's screen.
      if (failure === 'identity_changed') {
        setFeedbackNotice((prev) =>
          prev && prev.listing.id === notice.listing.id && prev.action === notice.action
            ? null
            : prev);
        return;
      }
      const status = failure === 'anonymous' ? 'session' : 'failed';
      setFeedbackNotice((prev) =>
        prev && prev.listing.id === notice.listing.id && prev.action === notice.action
          ? { ...prev, status }
          : prev);
      scheduleNoticeDismiss(
        notice.listing.id,
        status === 'failed' ? NOTICE_FAILED_DISMISS_MS : NOTICE_DISMISS_MS,
      );
    },
    [scheduleNoticeDismiss],
  );

  const persistNotInterested = useCallback(
    (notice: FeedbackNotice) => {
      const listingId = notice.listing.id;
      setFeedbackNotice((prev) =>
        prev && prev.listing.id === listingId && prev.status === 'queued'
          ? { ...prev, status: 'saving' }
          : prev);
      void markItemNotInterested(
        notice.listing,
        notice.attribution,
        { userId: notice.actorUserId },
      ).then((result) => {
        if (undoneHideIdsRef.current.has(listingId)) {
          // Undo raced the in-flight write — lift the exclusion if it landed.
          if (result.persisted) {
            void undoItemNotInterested(notice.listing, { userId: notice.actorUserId });
          }
          return;
        }
        settleFeedbackNotice(notice, result.persisted, result.failure);
      });
    },
    [settleFeedbackNotice],
  );

  const unhideListing = useCallback((listingId: string) => {
    setHiddenListingIds((prev) => {
      if (!prev.has(listingId)) return prev;
      const next = new Set(prev);
      next.delete(listingId);
      return next;
    });
  }, []);

  const handleUndoHide = useCallback(() => {
    const notice = feedbackNotice;
    if (!notice || notice.action !== 'not_interested') return;
    haptic.light();
    const listingId = notice.listing.id;
    const pending = pendingHidesRef.current.get(listingId);
    if (pending) {
      // Still inside the undo window — the write never fires, so nothing
      // was persisted and the reversal is exact.
      clearTimeout(pending.timer);
      pendingHidesRef.current.delete(listingId);
    }
    undoneHideIdsRef.current.add(listingId);
    unhideListing(listingId);
    clearNoticeTimer();
    setFeedbackNotice(null);
    // The dismissed tile was filtered from the served page — refetch so it
    // returns now rather than on the next cold load.
    void feed.forYouFeed.refresh();
  }, [feedbackNotice, haptic, unhideListing, clearNoticeTimer, feed.forYouFeed]);

  const handleRetryNotice = useCallback(() => {
    const notice = feedbackNotice;
    if (!notice || notice.status !== 'failed') return;
    haptic.light();
    const retrying: FeedbackNotice = { ...notice, status: 'saving' };
    setFeedbackNotice(retrying);
    clearNoticeTimer();
    const write = notice.action === 'not_interested'
      ? markItemNotInterested(notice.listing, notice.attribution, { userId: notice.actorUserId })
      : showFewerLikeThis(notice.listing, notice.attribution, { userId: notice.actorUserId });
    void write.then((result) => {
      if (notice.action === 'not_interested' && undoneHideIdsRef.current.has(notice.listing.id)) {
        if (result.persisted) {
          void undoItemNotInterested(notice.listing, { userId: notice.actorUserId });
        }
        return;
      }
      if (result.persisted && notice.action === 'show_fewer') {
        void feed.forYouFeed.refresh();
      }
      settleFeedbackNotice(notice, result.persisted, result.failure);
    });
  }, [feedbackNotice, haptic, clearNoticeTimer, settleFeedbackNotice, feed.forYouFeed]);

  // Flush queued hides on unmount — an explicit user choice should still
  // reach the backend when the surface closes inside the undo window.
  useEffect(() => {
    mountedRef.current = true;
    const pendingHides = pendingHidesRef.current;
    const undoneIds = undoneHideIdsRef.current;
    return () => {
      mountedRef.current = false;
      clearNoticeTimer();
      for (const [listingId, pending] of pendingHides) {
        clearTimeout(pending.timer);
        if (!undoneIds.has(listingId)) {
          // Flush under the identity captured at hide-time — never the
          // account that happens to be signed in at unmount (S21-03).
          void markItemNotInterested(
            pending.notice.listing,
            pending.notice.attribution,
            { userId: pending.notice.actorUserId },
          );
        }
      }
      pendingHides.clear();
    };
  }, [clearNoticeTimer]);

  const handleNotInterested = useCallback(() => {
    const target = feedbackItem;
    if (!target) return;
    haptic.medium();
    setFeedbackItem(null);
    hideListing(target.id);
    undoneHideIdsRef.current.delete(target.id);
    clearNoticeTimer();
    const notice: FeedbackNotice = {
      listing: target,
      attribution: feedbackAttribution(target),
      action: 'not_interested',
      status: 'queued',
      actorUserId: useStore.getState().currentUser?.id ?? null };
    pendingHidesRef.current.set(target.id, {
      notice,
      timer: setTimeout(() => {
        pendingHidesRef.current.delete(target.id);
        persistNotInterested(notice);
      }, UNDO_WINDOW_MS) });
    setFeedbackNotice(notice);
  }, [feedbackItem, haptic, hideListing, feedbackAttribution, persistNotInterested, clearNoticeTimer]);

  const handleShowLess = useCallback(() => {
    const target = feedbackItem;
    if (!target) return;
    haptic.light();
    setFeedbackItem(null);
    const notice: FeedbackNotice = {
      listing: target,
      attribution: feedbackAttribution(target),
      action: 'show_fewer',
      status: 'saving',
      actorUserId: useStore.getState().currentUser?.id ?? null };
    void showFewerLikeThis(target, notice.attribution, { userId: notice.actorUserId }).then((result) => {
      if (result.persisted) {
        // The mutation bumps the intent epoch; refetch so the down-ranking
        // is visible rather than only applying on the next cold load.
        void feed.forYouFeed.refresh();
        return;
      }
      // A failed preference write must not be silent — surface a retry.
      clearNoticeTimer();
      setFeedbackNotice({ ...notice, status: result.failure === 'anonymous' ? 'session' : 'failed' });
      scheduleNoticeDismiss(
        target.id,
        result.failure === 'anonymous' ? NOTICE_DISMISS_MS : NOTICE_FAILED_DISMISS_MS,
      );
    });
  }, [feedbackItem, haptic, feedbackAttribution, feed.forYouFeed, clearNoticeTimer, scheduleNoticeDismiss]);

  const handleWhySeeing = useCallback(() => {
    const target = feedbackItem;
    if (!target) return;
    haptic.selection();
    setFeedbackItem(null);
    setExplanationItemId(target.id);
  }, [feedbackItem, haptic]);

  // ── Long-press "Search image" — seed the visual-search surface with the
  //  tile's own photo (remote URIs are passed to the backend as imageUrl,
  //  same as the camera surface's capture path). ──
  const handleSearchImage = useCallback(() => {
    const target = feedbackItem;
    const seedUri = target?.images?.[0];
    if (!target || !seedUri) return;
    haptic.selection();
    setFeedbackItem(null);
    navigation.navigate('VisualSearch', { initialImageUri: seedUri });
  }, [feedbackItem, haptic, navigation]);

  const handleExplanationChanged = useCallback(() => {
    void feed.forYouFeed.refresh();
  }, [feed.forYouFeed]);

  // Real serve attribution for the explanation sheet — reason codes and
  // component scores are the authoritative "why" for personalised serves.
  const explanationServedContext = useMemo(() => {
    if (!explanationItemId) return null;
    const vm = feed.forYouFeed.items.find((item) => item.listing.id === explanationItemId);
    if (!vm) return null;
    return {
      reasonCodes: vm.reasonCodes,
      componentScores: vm.componentScores,
      score: vm.score,
      policy: vm.policy,
      itemTitle: vm.listing.title,
      itemThumbnail: vm.listing.images?.[0] ?? '',
    };
  }, [explanationItemId, feed.forYouFeed.items]);

  // ── Search results are already feed units (built in the effect) ──
  const searchFeedUnits = search.searchResults;
  const activeUnits = useMemo<DiscoveryFeedUnit[]>(() => {
    // S20-05: "Not interested" is a recommendation preference — it filters
    // the personalised feed only. An explicit text search is direct user
    // intent and must still surface a hidden item if it matches.
    if (search.isSearchingMode) return searchFeedUnits;
    if (hiddenListingIds.size === 0) return feed.feedUnits;
    return feed.feedUnits.filter(
      (unit) => unit.type !== 'listing' || !hiddenListingIds.has(unit.listing.id),
    );
  }, [search.isSearchingMode, searchFeedUnits, feed.feedUnits, hiddenListingIds]);

  // ── Hero editorial → the piece's own article screen (FRESH-08, S21-02).
  //  The editorial record carries a stable ID and full body content, so the
  //  tap lands on the named story — not another teaser. ──
  const handleEditorialPress = useCallback((editorial: GalleriaEditorial) => {
    haptic.selection();
    navigation.navigate('GalleriaEditorial', { editorialId: editorial.id });
  }, [haptic, navigation]);

  // ── Hero editorial (first one) ──
  const heroEditorial = content.editorials[0];

  // ── Handlers ──
  // Pull-to-refresh drives a real spinner: the RefreshControl stays active
  // until every feed source settles, so the gesture never lies about a
  // refresh that is still in flight.
  const [isRefreshing, setIsRefreshing] = useState(false);
  const handleRefresh = useCallback(() => {
    if (isRefreshing) return;
    // Pull haptic owned by AppRefreshControl — fires once per gesture.
    setIsRefreshing(true);
    void Promise.allSettled([
      Promise.resolve(content.loadDiscoveryContent()),
      Promise.resolve(feed.forYouFeed.refresh()),
      Promise.resolve(feed.refreshListings()),
    ]).finally(() => setIsRefreshing(false));
  }, [isRefreshing, haptic, content.loadDiscoveryContent, feed.forYouFeed, feed.refreshListings]);

  const handleListingPress = useCallback((item: DiscoveryListingSummary, initialMediaUri?: string) => {
    // DiscoveryListingSummary carries id + sellerId — route via canonical resolver.
    // Traffic source, honestly derived: a committed item search is 'search'.
    // Discovery mode renders a mixed personalised feed (recommendation-ranked
    // with backfill) — neither purely search nor purely recommendations — so
    // its taps carry no source rather than a guessed one.
    openProductDetail(navigation, {
      referenceKind: 'listing',
      canonicalId: item.id,
      sourceSurface: 'UnifiedDiscovery',
      initialMediaUri,
      trafficSource: search.isSearchingMode ? 'search' : undefined,
    });
  }, [navigation, search.isSearchingMode]);

  const handleLookPress = useCallback((lookId: string) => {
    navigation.navigate('LookDetail', { lookId });
  }, [navigation]);

  // The Looks chapter break opens the paged ranked-looks destination — the
  // chapter shows two tiles; the destination walks the whole lane.
  const handleLooksSeeAll = useCallback(() => {
    navigation.navigate('LooksExplore');
  }, [navigation]);

  const handlePosterPress = useCallback((storyId: string) => {
    navigation.navigate('PosterViewer', { storyId });
  }, [navigation]);

  const handleMoodboardPress = useCallback((moodboardId: string) => {
    navigation.navigate('MoodboardEditor', { moodboardId });
  }, [navigation]);

  const handleCollectionPress = useCallback((collectionId: string) => {
    navigation.navigate('GalleriaCollectionDetail', { collectionId });
  }, [navigation]);

  const handleUserPress = useCallback((userId: string) => {
    navigation.navigate('UserProfile', { userId });
  }, [navigation]);



  // ── Search bar header — back button + search bar + camera, all in the
  //  header so the search bar sits right below the status bar with no
  //  extra content padding pushing it down. ──
  const header = (
    <DiscoverySearchHeader
      query={search.query}
      onQueryChange={search.setQuery}
      onSearchFocusChange={search.setIsSearchFocused}
      onSubmitSearch={search.handleSubmitSearch}
      onBack={() => navigation.goBack()}
      onVisualSearch={() => navigation.navigate('VisualSearch')}
      // Search band's single trailing affordance — the filter sheet. Only in
      // committed item search: browse mode keeps Back + field + camera, and a
      // people-scope search has no item facets to refine.
      onRefine={search.isSearchingMode && search.searchScope === 'items' ? () => navigation.navigate('Filter', {
        categoryId: 'search',
        browseContextKey: DISCOVERY_BROWSE_CONTEXT,
        searchQuery: search.committedQuery,
      }) : undefined}
      activeFilterCount={search.activeSearchFilterCount}
    />
  );

  return (
    <FlagshipScreen header={header} scrollEnabled={false} contentStyle={{ paddingTop: 0, paddingHorizontal: 0 }}>
      <View style={styles.container}>
        {/* Search mode: show scope tabs + results */}
        {search.isSearchingMode ? (
          <DiscoverySearchResultsView
            units={activeUnits}
            isSearching={search.isSearching}
            isSearchingPeople={search.isSearchingPeople}
            peopleResults={search.peopleResults}
            peopleError={search.peopleError}
            onRetryPeople={search.retryPeopleSearch}
            peopleHasMore={search.peopleHasMore}
            peopleIsLoadingMore={search.peopleIsLoadingMore}
            peoplePageError={search.peoplePageError}
            onEndReachedPeople={search.loadMorePeople}
            onRetryPeoplePage={search.retryPeoplePage}
            searchScope={search.searchScope}
            searchError={search.searchError}
            isOffline={isOffline}
            pageError={search.searchPageError}
            onRetryPage={search.retrySearchPage}
            onRetry={search.retrySearch}
            onScopeChange={search.setSearchScope}
            activeFilterCount={search.activeSearchFilterCount}
            onClearFilters={search.clearSearchFilters}
            appliedFilters={search.appliedFilters}
            onRemoveFilter={search.removeSearchFilter}
            usedFallback={search.searchUsedFallback}
            searchCorrection={search.searchCorrection}
            recoveryTerms={recoveryTerms}
            onSelectRecoveryTerm={search.pickSearchTerm}
            resultCount={search.searchResultTotal ?? search.searchResults.length}
            resultCountExact={search.searchResultTotal !== undefined}
            searchQuery={search.query}
            itemScrollIdentity={search.itemWindowIdentity}
            peopleScrollIdentity={search.peopleWindowIdentity}
            sort={search.activeSort}
            onSortChange={search.setSort}
            hasMore={search.searchHasMore}
            isLoadingMore={search.isSearchingMore}
            onEndReached={search.loadMoreSearch}
            onClearSearch={search.clearSearch}
            onSaveSearch={handleSaveSearch}
            isSearchSaved={isSearchSaved}
            onListingPress={handleListingPress}
            onLookPress={handleLookPress}
            onPosterPress={handlePosterPress}
            onMoodboardPress={handleMoodboardPress}
            onUserPress={handleUserPress}
            onItemSaveToggle={handleQuickSave}
            onItemSaveLongPress={handleSaveLongPress}
            // Same gesture, same sheet as the feed lane — one control
            // system. Search-mode negatives reach the exclusion machinery
            // (the not_interested write and the intent ledger) exactly
            // like feed-mode ones; per S20-05 the explicit search itself
            // still surfaces the match, so the tile is not hidden locally.
            onListingLongPress={handleListingLongPress}
            isItemSaved={isSavedProduct}
          />
        ) : (
          /* Discovery mode: unified personalised feed */
          <DiscoveryFeedView
            units={activeUnits}
            isLoading={feed.showLoadingSkeleton}
            showError={feed.showError}
            showEmpty={feed.showEmpty}
            showFilteredEmpty={feed.showFilteredEmpty}
            isOffline={isOffline}
            activeCategory={categories.activeCategory}
            onCategoryChange={categories.handleCategoryChange}
            categoryPills={categories.categoryPills}
            heroEditorial={heroEditorial}
            collections={content.collections}
            onListingPress={handleListingPress}
            onLookPress={handleLookPress}
            onLooksSeeAll={handleLooksSeeAll}
            looksSeeAllLabel={namespaceT('home')('looks.seeAll')}
            onPosterPress={handlePosterPress}
            onMoodboardPress={handleMoodboardPress}
            onCollectionPress={handleCollectionPress}
            onRefresh={handleRefresh}
            onModuleRetry={content.retryModule}
            onRetryListings={() => { void feed.refreshListings(); }}
            staleModules={content.staleModules}
            loadingModules={content.loadingModules}
            listingsError={feed.lastError}
            onEditorialPress={handleEditorialPress}
            isRefreshing={isRefreshing}
            hasMore={feed.feedHasMore}
            isLoadingMore={feed.feedIsLoadingMore}
            onEndReached={feed.loadMore}
            pageError={feed.feedPageError}
            onRetryPage={() => void feed.retryPage()}
            scrollRef={scrollRef}
            onItemSaveToggle={handleQuickSave}
            onItemSaveLongPress={handleSaveLongPress}
            onListingLongPress={handleListingLongPress}
            isItemSaved={isSavedProduct}
          />
        )}

        {/* Search landing overlay — covers the feed only while the field is
            focused and the draft has not been committed to results (the
            focused suggestion layer owns every uncommitted query, including
            ones at live-search length — GAP-DISC-03). Absolute overlay (not
            a branch swap) so the FlashList feed stays mounted behind it and
            keeps its scroll position when the layer dismisses on blur. */}
        {showSearchLanding ? (
          <View
            style={[StyleSheet.absoluteFill, { backgroundColor: colors.background }]}
            accessibilityLabel={t('filterNav.title')}
          >
            <DiscoverySearchLanding
              query={search.query}
              recentSearches={typeahead.recentSearches}
              trendingSearches={typeahead.trendingSearches}
              suggestions={typeahead.suggestions}
              suggestionsLoading={typeahead.suggestionsLoading}
              suggestionsAreLocal={typeahead.suggestionsAreLocal}
              onPickTerm={search.pickSearchTerm}
              onPickCategory={(categoryId) => {
                search.setIsSearchFocused(false);
                navigation.navigate('CategoryDetail', { categoryId });
              }}
              onClearRecent={typeahead.clearRecent}
            />
          </View>
        ) : null}

        {/* Feed-control notice — honest persistence state for "Not
            interested" / "Show less": queued (undoable), saved, session-only
            (guest), or failed with retry. One quiet strip, no modal. */}
        {feedbackNotice && (
          <View
            style={[noticeStyles.bar, { backgroundColor: colors.surface, borderTopColor: colors.border }]}
            accessibilityLiveRegion="polite"
          >
            <Text
              style={[noticeStyles.text, { color: colors.textSecondary }]}
              numberOfLines={1}
              maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
            >
              {feedbackNotice.action === 'not_interested'
                ? feedbackNotice.status === 'saved'
                  ? t('feedback.hiddenSaved')
                  : feedbackNotice.status === 'session'
                    ? t('feedback.hiddenSession')
                    : feedbackNotice.status === 'failed'
                      ? t('feedback.hiddenFailed')
                      : t('feedback.hiddenQueued')
                : feedbackNotice.status === 'session'
                  ? t('feedback.sessionOnly')
                  : t('feedback.hiddenFailed')}
            </Text>
            {feedbackNotice.status === 'failed' && (
              <AnimatedPressable
                onPress={handleRetryNotice}
                accessibilityRole="button"
                accessibilityLabel={t('feedback.retrySave')}
                hitSlop={HitSlop.around(IconSize.compact)}
                activeOpacity={0.6}
              >
                <Text style={[noticeStyles.action, { color: colors.brand }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                  {t('feedback.retry')}
                </Text>
              </AnimatedPressable>
            )}
            {feedbackNotice.action === 'not_interested' &&
              (feedbackNotice.status === 'queued' ||
                feedbackNotice.status === 'saving' ||
                feedbackNotice.status === 'failed') && (
              <AnimatedPressable
                onPress={handleUndoHide}
                accessibilityRole="button"
                accessibilityLabel={t('feedback.undoHide', { title: feedbackNotice.listing.title })}
                hitSlop={HitSlop.around(IconSize.compact)}
                activeOpacity={0.6}
              >
                <Text style={[noticeStyles.action, { color: colors.textPrimary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                  {t('feedback.undo')}
                </Text>
              </AnimatedPressable>
            )}
          </View>
        )}
      </View>

      {/* ── Feed control sheet — long-press a listing tile. Honest actions:
          search similar by the tile's photo, suppress the item, down-rank
          the topic, or inspect why it was served. ── */}
      <Modal
        visible={feedbackItem !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setFeedbackItem(null)}
      >
        <Pressable
          style={[feedbackStyles.sheetScrim, { backgroundColor: colors.overlay }]}
          onPress={() => setFeedbackItem(null)}
          accessibilityRole="button"
          accessibilityLabel={t('feedback.dismissA11y')}
        >
          <View
            style={[feedbackStyles.sheet, { backgroundColor: colors.surface }]}
            onStartShouldSetResponder={() => true}
          >
            {feedbackItem && (
              <>
                <Text style={[feedbackStyles.sheetTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                  {feedbackItem.title}
                </Text>

                {feedbackItem.images[0] ? (
                  <AnimatedPressable
                    style={feedbackStyles.sheetRow}
                    onPress={handleSearchImage}
                    accessibilityRole="button"
                    accessibilityLabel={t('feedback.searchImageA11y', { title: feedbackItem.title })}
                    accessibilityHint={t('feedback.searchImageHint')}
                    activeOpacity={0.7}
                    // The sheet row draws the 48pt box its style declares
                    // (unifiedDiscoveryStyles.ts:87-90); its clearance is derived from it.
                    hitSlop={HitSlop.around(Control.row)}
                  >
                    <AppIcon name="images-outline" size={IconSize.md} color="textPrimary" accessible={false} />
                    <Text style={[feedbackStyles.sheetRowText, { color: colors.textPrimary }]}>
                      {t('feedback.searchImage')}
                    </Text>
                  </AnimatedPressable>
                ) : null}

                <AnimatedPressable
                  style={feedbackStyles.sheetRow}
                  onPress={handleNotInterested}
                  accessibilityRole="button"
                  accessibilityLabel={t('feedback.notInterestedA11y', { title: feedbackItem.title })}
                  accessibilityHint={t('feedback.notInterestedHint')}
                  activeOpacity={0.7}
                  hitSlop={HitSlop.around(Control.row)}
                >
                  <AppIcon concept="eye-off" size={IconSize.md} color="textPrimary" accessible={false} />
                  <Text style={[feedbackStyles.sheetRowText, { color: colors.textPrimary }]}>
                    {t('feedback.notInterested')}
                  </Text>
                </AnimatedPressable>

                <AnimatedPressable
                  style={feedbackStyles.sheetRow}
                  onPress={handleShowLess}
                  accessibilityRole="button"
                  accessibilityLabel={t('feedback.showLessA11y', { title: feedbackItem.title })}
                  accessibilityHint={t('feedback.showLessHint')}
                  activeOpacity={0.7}
                  hitSlop={HitSlop.around(Control.row)}
                >
                  <AppIcon name="remove-circle-outline" size={IconSize.md} color="textPrimary" accessible={false} />
                  <Text style={[feedbackStyles.sheetRowText, { color: colors.textPrimary }]}>
                    {t('feedback.showLess')}
                  </Text>
                </AnimatedPressable>

                {/* "Why am I seeing this?" explains a PERSONALISED serve —
                    its signals, scores and topics. A search result was not
                    placed by feed signals; it matched the query, and the
                    explanation sheet's no-attribution fallback would cite
                    profile topics as fabricated placement reasons. The row
                    is honest only where the serve is real. */}
                {!search.isSearchingMode ? (
                  <AnimatedPressable
                    style={feedbackStyles.sheetRow}
                    onPress={handleWhySeeing}
                    accessibilityRole="button"
                    accessibilityLabel={t('feedback.whySeeingA11y', { title: feedbackItem.title })}
                    accessibilityHint={t('feedback.whySeeingHint')}
                    activeOpacity={0.7}
                    hitSlop={HitSlop.around(Control.row)}
                  >
                    <AppIcon concept="info" size={IconSize.md} color="textMuted" accessible={false} />
                    <Text style={[feedbackStyles.sheetRowText, { color: colors.textSecondary }]}>
                      {t('feedback.whySeeing')}
                    </Text>
                  </AnimatedPressable>
                ) : null}
              </>
            )}
          </View>
        </Pressable>
      </Modal>

      {/* ── "Why am I seeing this?" explanation sheet — reasons carry real
          topic controls wired to the intent profile. ── */}
      <FeedExplanationSheet
        visible={explanationItemId !== null}
        itemId={explanationItemId}
        servedContext={explanationServedContext}
        onDismiss={() => setExplanationItemId(null)}
        onSeeMoreLikeThis={handleExplanationChanged}
        onShowLessLikeThis={handleExplanationChanged}
        onTopicRemoved={handleExplanationChanged}
      />
      <SaveToCollectionModal
        visible={savePickerItemId != null}
        itemId={savePickerItemId ?? ''}
        itemPreview={savePickerPreview}
        onClose={closeSavePicker}
      />
    </FlagshipScreen>
  );
}
