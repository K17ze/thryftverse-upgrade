import React, { useCallback, useMemo, useState } from 'react';
import {
  View,
  ScrollView,
  StyleSheet,
   } from 'react-native';
import { AppRefreshControl } from '../components/AppRefreshControl';
import { useFocusEffect } from '@react-navigation/native';
import { NativeStackScreenProps, RootStackParamList } from '../navigation/types';
import { useAppTheme } from '../theme/ThemeContext';
import { AppIcon } from '../components/common/AppIcon';
import { IconSize } from '../theme/iconTokens';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { FlagshipScreen, FlagshipHeader, FlagshipState, SkeletonBlock, SkeletonTextLine } from '../components/flagship';
import { Control, Radius, Space } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { EmptyState } from '../components/EmptyState';
import { ConfirmationSheet } from '../components/ConfirmationSheet';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { BumpListingSheet, PromoteListingSheet, SellerPromotionsPanel } from '../components/promotions';
import { OfferSettingsSheet } from '../components/offers/OfferSettingsSheet';
import { ScheduleListingSheet } from '../components/listing/ScheduleListingSheet';
import { SyncRetryBanner } from '../components/SyncRetryBanner';
import { useToast } from '../context/ToastContext';
import type { ListingApiItem } from '../services/listingsApi';
import {
  useInventoryData,
  useInventoryFilters,
  useInventorySelection,
  useInventoryActions,
  useInventoryTabLabels,
  useSellerPromotions } from '../hooks/inventory';
import type { InventoryFilterTab, InventoryTabCounts } from '../hooks/inventory/types';
import {
  InventorySearchBar,
  InventorySummaryRow,
  InventoryFilterRail,
  InventorySortMenu,
  InventoryList,
  InventoryBulkActionsBar,
  InventoryRowActionsSheet,
  BulkEditSheet,
  createInventoryScreenStyles } from '../components/inventory';

type Props = NativeStackScreenProps<RootStackParamList, 'InventoryManagement'>;

/**
 * Per-tab empty-state keys (eBay REA grammar: "You don't have any active
 * items." / "You don't have any drafts." + "Start a listing" CTA).
 * Resolved through the `inventory` i18n namespace.
 */
const EMPTY_STATE_KEYS: Record<InventoryFilterTab, { titleKey: string; ctaKey?: string }> = {
  all: { titleKey: 'empty.all', ctaKey: 'empty.startListing' },
  active: { titleKey: 'empty.active', ctaKey: 'empty.startListing' },
  offers: { titleKey: 'empty.offers' },
  scheduled: { titleKey: 'empty.scheduled' },
  paused: { titleKey: 'empty.paused' },
  draft: { titleKey: 'empty.draft', ctaKey: 'empty.startListing' },
  underReview: { titleKey: 'empty.underReview' },
  sold: { titleKey: 'empty.sold' },
};

export default function InventoryManagementScreen({ navigation }: Props) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createInventoryScreenStyles(colors), [colors]);
  const { formatFromFiat } = useFormattedPrice();
  const { show: showToast } = useToast();
  const { t: ti } = useAppTranslation('inventory');
  // The word for the tab the seller is standing in — the same word the rail and each row's badge
  // use. The search-empty message names the filter, so it must not name the internal key.
  const tabLabel = useInventoryTabLabels();
  // The listing currently being promoted (drives the flat-fee sheet).
  const [promoteTarget, setPromoteTarget] = useState<ListingApiItem | null>(null);
  // The listing currently being bumped (drives the one-off bump sheet,
  // migration 423 — the counterpart of the flat-fee promote).
  const [bumpTarget, setBumpTarget] = useState<ListingApiItem | null>(null);
  // The listing whose offer rules are being managed (drives the per-listing
  // offer settings sheet — the eBay "View offer settings" action).
  const [offerSettingsTarget, setOfferSettingsTarget] = useState<ListingApiItem | null>(null);
  // The queued row whose go-live is being moved (drives the schedule sheet).
  const [rescheduleTarget, setRescheduleTarget] = useState<ListingApiItem | null>(null);
  // Promotions management surface (full-screen modal, not a nav route).
  const [promotionsOpen, setPromotionsOpen] = useState(false);
  const promotions = useSellerPromotions();

  // Fetch the seller's promotions on focus so rows can render the Sponsored
  // state chip instead of dead-ending into a 409 on promote.
  useFocusEffect(
    useCallback(() => {
      void promotions.refresh();
      // `refresh` is referentially stable — the controller object is not.
    }, [promotions.refresh])
  );

  // The scope is asked for before the rows: the tab, ordering and search term
  // *are* the request, so the list on screen is the server's answer to it rather
  // than a window filtered locally.
  const {
    searchText,
    setSearchText,
    searchQuery,
    clearSearch,
    activeFilter,
    setActiveFilter,
    sortOption,
    setSortOption,
    sortMenuOpen,
    setSortMenuOpen,
    scope } = useInventoryFilters();

  const {
    listings,
    setListings,
    isLoading,
    isScopeLoading,
    isRefreshing,
    isLoadingMore,
    loadMoreError,
    isOffline,
    error,
    refreshError,
    summary,
    load,
    loadMore,
    retryLoadMore,
    onRefresh } = useInventoryData(scope);

  const {
    selectionMode,
    selectedIds,
    enterSelectionMode,
    toggleSelection,
    setAllSelected,
    exitSelectionMode } = useInventorySelection();

  const {
    pendingActionIds,
    confirmSheet,
    dismissConfirmSheet,
    bulkEditVisible,
    bulkEditSubmitting,
    openBulkEdit,
    closeBulkEdit,
    handleBulkEdit,
    rowActionsTarget,
    openRowActions,
    closeRowActions,
    handleEdit,
    handleSellSimilar,
    handleRelist,
    handleResumeDraft,
    handleReschedule,
    handleTogglePause,
    handleDelete,
    handleBulkPause,
    handleBulkDelete } = useInventoryActions({
    navigation,
    listings,
    setListings,
    selectedIds,
    exitSelectionMode,
    load });

  const selectedListings = useMemo(
    () => listings.filter((l) => selectedIds.has(l.id)),
    [listings, selectedIds],
  );

  /**
   * Tab counts (eBay "Active (12)"). Every bucket the rail offers — the status
   * buckets and the pending-offer filter — is counted by the server aggregate
   * with the same definition its rows are served with, so a tab's number and the
   * rows under it cannot drift. When that aggregate is unreachable the rail
   * shows bare labels: a window of one bucket says nothing about the others, and
   * `null` means no number rather than a guessed one.
   */
  const tabCounts = useMemo<InventoryTabCounts>(() => (
    summary
      ? {
        all: summary.total,
        active: summary.active,
        sold: summary.sold,
        paused: summary.paused,
        draft: summary.draft,
        scheduled: summary.scheduled,
        underReview: summary.underReview,
        offers: summary.offers,
      }
      : {}
  ), [summary]);

  const allSelected = listings.length > 0 && listings.every((l) => selectedIds.has(l.id));

  // ── States ──
  if (isLoading) {
    return (
      <FlagshipScreen header={<FlagshipHeader title={ti('title')} onBack={() => navigation.goBack()} />}>
        {/* EBAY-011: same-slot skeleton reserving the list's final geometry
            (search bar, summary strip, filter rail, sort row, item rows)
            instead of a generic centred shimmer. */}
        <InventoryLoadingSkeleton />
      </FlagshipScreen>
    );
  }

  if (error && listings.length === 0) {
    return (
      <FlagshipScreen header={<FlagshipHeader title={ti('title')} onBack={() => navigation.goBack()} />}>
        <FlagshipState
          variant={isOffline ? 'offline' : 'error'}
          title={isOffline ? ti('offlineTitle') : ti('loadErrorTitle')}
          subtitle={error}
          actionLabel={ti('retry')}
          onAction={() => void load()}
        />
      </FlagshipScreen>
    );
  }

  /**
   * Three different "nothing here" states, needing different words and different
   * actions: the store is empty, this bucket is empty, or this search found
   * nothing. Telling the first two apart needs a store-wide count — which is why
   * a seller with 37 sold listings used to be shown the first-run "Nothing for
   * sale yet / List your first piece" panel the moment they opened a tab that
   * happened to have no rows in the loaded window. `summary` is the only thing
   * here that speaks for the store, so it decides which of the two is claimed.
   */
  const storeEmpty = !error && summary !== null && summary.total === 0;
  const showScopeEmpty = !storeEmpty && !isScopeLoading && listings.length === 0;
  const emptyKeys = EMPTY_STATE_KEYS[activeFilter];

  return (
    <FlagshipScreen
      header={
        <FlagshipHeader
          title={ti('title')}
          onBack={() => navigation.goBack()}
          rightAction={
            <View style={styles.headerActions}>
              <AnimatedPressable
                style={styles.headerAction}
                onPress={() => setPromotionsOpen(true)}
                accessibilityRole="button"
                accessibilityLabel={ti('managePromotions')}
                hapticFeedback="light"
              >
                <AppIcon name="megaphone" size={IconSize.lg} color="textPrimary" opticalCenter accessible={false} />
              </AnimatedPressable>
              <AnimatedPressable
                style={styles.headerAction}
                onPress={() => navigation.navigate('Sell')}
                accessibilityRole="button"
                accessibilityLabel={ti('createListing')}
                hapticFeedback="light"
              >
                <AppIcon name="add-circle-outline" size={IconSize.lg} color="textPrimary" opticalCenter accessible={false} />
              </AnimatedPressable>
            </View>
          }
        />
      }
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
    >
      <View style={styles.root}>
        {/* ── Search bar ── */}
        <InventorySearchBar
          value={searchText}
          onChangeText={setSearchText}
          onClear={clearSearch}
          colors={colors}
          styles={styles}
        />

        {/* ── Summary header — flat canvas, hairline separators ── */}
        {/* The store's own figures, from the store-wide aggregate. They stay put
            while the seller moves between tabs, because they are not about the
            tab. */}
        {summary && summary.total > 0 ? (
          <InventorySummaryRow
            summary={summary}
            valueLabel={formatFromFiat(summary.totalValue, 'GBP')}
            colors={colors}
            styles={styles}
          />
        ) : null}

        {/* ── Filter tabs — underline indicator (eBay seller-listings rail,
            counts included per seller_hub_lists_filter_all "All (%1$s)") ── */}
        <InventoryFilterRail
          activeFilter={activeFilter}
          onSelectFilter={setActiveFilter}
          counts={tabCounts}
          colors={colors}
          styles={styles}
        />

        {/* ── Sort dropdown ── */}
        <InventorySortMenu
          sortOption={sortOption}
          sortMenuOpen={sortMenuOpen}
          onToggleMenu={() => setSortMenuOpen((v) => !v)}
          onSelectOption={(option) => { setSortOption(option); setSortMenuOpen(false); }}
          styles={styles}
        />

        {/* ── Inventory list ──
            A new scope clears the rows it cannot answer, so the list area
            skeletonises while the search bar, the rail and the sort row stay
            where the seller's thumb already is. */}
        {/* A failed revalidation never replaces the seller's rows: the retained
            listings stay and the inline notice names the failure
            (useInventoryData's refreshError channel — the useWalletData
            split). */}
        {refreshError !== null ? (
          <View style={styles.refreshNotice}>
            <SyncRetryBanner
              message={refreshError}
              onRetry={() => void load(true)}
              retryLabel={ti('retry')}
              telemetryContext="inventory_sync"
            />
          </View>
        ) : null}
        {isScopeLoading ? (
          <InventoryLoadingSkeleton slots="list" />
        ) : storeEmpty ? (
          <ScrollView
            contentContainerStyle={styles.emptyScroll}
            refreshControl={<AppRefreshControl refreshing={isRefreshing} onRefresh={onRefresh} tintColor={colors.textMuted} />}
          >
            <EmptyState
              icon="bag-handle-outline"
              title={ti('emptyTitle')}
              subtitle={ti('emptySubtitle')}
              ctaLabel={ti('emptyCta')}
              onCtaPress={() => navigation.navigate('Sell')}
            />
          </ScrollView>
        ) : showScopeEmpty ? (
          <View style={styles.filteredEmptyWrap}>
            <EmptyState
              icon="filter-outline"
              title={searchQuery
                ? ti('filteredEmptyTitle')
                : ti(emptyKeys.titleKey)}
              subtitle={searchQuery
                ? ti('filteredEmptySearch', { query: searchQuery, filter: tabLabel(activeFilter) })
                : undefined}
              ctaLabel={!searchQuery && emptyKeys.ctaKey ? ti(emptyKeys.ctaKey) : undefined}
              onCtaPress={!searchQuery && emptyKeys.ctaKey ? () => navigation.navigate('Sell') : undefined}
              density="compact"
            />
          </View>
        ) : (
          <InventoryList
            listings={listings}
            colors={colors}
            styles={styles}
            selectionMode={selectionMode}
            selectedIds={selectedIds}
            pendingActionIds={pendingActionIds}
            onLongPress={enterSelectionMode}
            onPressRow={(item) => {
              if (selectionMode) {
                toggleSelection(item.id);
              } else if (item.status === 'draft') {
                // Drafts-bucket grammar: tapping a draft resumes it into
                // the Sell composer (serverListingId linkage intact) —
                // EditListing remains reachable via the row's overflow.
                handleResumeDraft(item);
              } else {
                navigation.navigate('ManageListing', { itemId: item.id });
              }
            }}
            onOverflow={openRowActions}
            livePromotions={promotions.liveByListingId}
            onManagePromotions={() => setPromotionsOpen(true)}
            onToggleSelect={toggleSelection}
            isRefreshing={isRefreshing}
            onRefresh={() => {
              onRefresh();
              void promotions.refresh();
            }}
            onEndReached={loadMore}
            isLoadingMore={isLoadingMore}
            loadMoreError={loadMoreError}
            onRetryLoadMore={retryLoadMore}
            selectionBarHeight={selectionMode ? 80 : 0}
          />
        )}
      </View>

      {/* ── Bulk actions bar — eBay "N of M selected" + verb grammar ── */}
      {selectionMode ? (
        <InventoryBulkActionsBar
          selectedCount={selectedIds.size}
          totalCount={listings.length}
          allSelected={allSelected}
          onSelectAll={() => setAllSelected(listings.map((l) => l.id), !allSelected)}
          onEdit={openBulkEdit}
          onPause={() => void handleBulkPause(false)}
          onResume={() => void handleBulkPause(true)}
          onDelete={handleBulkDelete}
          onDone={exitSelectionMode}
          colors={colors}
          styles={styles}
        />
      ) : null}

      {/* ── Row overflow sheet — Edit / Pause|Resume / Sell similar /
          Promote / End listing, gated on the row's real lifecycle. ── */}
      <InventoryRowActionsSheet
        listing={rowActionsTarget}
        promotion={
          rowActionsTarget ? promotions.liveByListingId.get(rowActionsTarget.id) ?? null : null
        }
        onDismiss={closeRowActions}
        onEdit={handleEdit}
        onTogglePause={(item) => void handleTogglePause(item)}
        onSellSimilar={handleSellSimilar}
        onResumeDraft={handleResumeDraft}
        onRelist={(item) => void handleRelist(item)}
        onReschedule={(item) => setRescheduleTarget(item)}
        onPromote={setPromoteTarget}
        onBump={setBumpTarget}
        onOfferSettings={setOfferSettingsTarget}
        onDelete={handleDelete}
      />

      {/* ── Go-live picker for a queued row — the composer's schedule
          grammar (buildScheduleOptions) as its own sheet; the confirm
          posts the upsert and the row's slot updates in place. ── */}
      <ScheduleListingSheet
        visible={rescheduleTarget !== null}
        scheduledAt={rescheduleTarget?.scheduledAt}
        onConfirm={(iso) => {
          const target = rescheduleTarget;
          setRescheduleTarget(null);
          if (target) void handleReschedule(target, iso);
        }}
        onDismiss={() => setRescheduleTarget(null)}
      />

      {/* ── Flat-fee promotion sheet — labelled Sponsored slots, daily charge ── */}
      <PromoteListingSheet
        visible={promoteTarget !== null}
        listing={promoteTarget}
        existingPromotion={
          promoteTarget ? promotions.liveByListingId.get(promoteTarget.id) ?? null : null
        }
        onCreated={() => {
          showToast(ti('promotionStarted'), 'success');
          void promotions.refresh();
        }}
        onManagePromotions={() => {
          setPromoteTarget(null);
          setPromotionsOpen(true);
        }}
        onOpenWallet={() => {
          setPromoteTarget(null);
          navigation.navigate('Wallet');
        }}
        onDismiss={() => setPromoteTarget(null)}
      />

      {/* ── One-off bump sheet (migration 423) — server-priced windows,
          charged once from the payable balance, honest "Bumped" marker. ── */}
      <BumpListingSheet
        visible={bumpTarget !== null}
        listing={bumpTarget}
        onCreated={() => {
          showToast(ti('bumpStarted'), 'success');
        }}
        onOpenWallet={() => {
          setBumpTarget(null);
          navigation.navigate('Wallet');
        }}
        onDismiss={() => setBumpTarget(null)}
      />

      {/* ── Per-listing offer rules sheet — the offers opt-out (migration
          378) and minimum floor (migration 362), both server-enforced. The
          save re-reads the row so the sheet never shows stale rules. ── */}
      <OfferSettingsSheet
        visible={offerSettingsTarget !== null}
        listing={offerSettingsTarget}
        onSaved={() => void onRefresh()}
        onDismiss={() => setOfferSettingsTarget(null)}
      />

      {/* ── Promotions management surface — pause/resume/end + spend ── */}
      <SellerPromotionsPanel
        visible={promotionsOpen}
        controller={promotions}
        onClose={() => setPromotionsOpen(false)}
        onOpenWallet={() => {
          setPromotionsOpen(false);
          navigation.navigate('Wallet');
        }}
      />

      <BulkEditSheet
        visible={bulkEditVisible}
        listings={selectedListings}
        submitting={bulkEditSubmitting}
        onSubmit={handleBulkEdit}
        onDismiss={closeBulkEdit}
      />

      <ConfirmationSheet
        visible={confirmSheet.visible}
        onDismiss={dismissConfirmSheet}
        title={confirmSheet.title}
        message={confirmSheet.message}
        confirmLabel={confirmSheet.confirmLabel}
        cancelLabel={confirmSheet.cancelLabel}
        onConfirm={() => { confirmSheet.onConfirm(); dismissConfirmSheet(); }}
        variant={confirmSheet.variant}
      />
    </FlagshipScreen>
  );
}

// ── Inventory loading skeleton (EBAY-011 same-slot loading) ──
// Reserves the management list's final geometry rung for rung: the search
// bar, the three-cell summary strip, the filter tab rail, the sort row and
// Control.row-height item rows with the shared 52pt thumbnail box
// (Control.hit + Space.sm, the same expression InventoryRow declares).
// `slots="list"` is the same item rows on their own: on a tab, sort or search
// change the chrome is already real and already correct, so only the rows it
// cannot yet answer are reserved.
function InventoryLoadingSkeleton({ slots = 'full' }: { slots?: 'full' | 'list' }) {
  const thumb = Control.hit + Space.sm;
  return (
    <View style={invSkeletonStyles.root}>
      {slots === 'full' ? (
        <>
          <View style={invSkeletonStyles.searchBar}>
            <SkeletonBlock width="100%" height={Control.row} radius={Radius.md} />
          </View>
          <View style={invSkeletonStyles.summaryRow}>
            {[0, 1, 2].map((cell) => (
              <View key={cell} style={invSkeletonStyles.summaryCell}>
                <SkeletonTextLine width="52%" height={TypographyV2.body.size} />
                <SkeletonTextLine width="68%" height={TypographyV2.meta.size} />
              </View>
            ))}
          </View>
          <View style={invSkeletonStyles.filterRail}>
            {[56, 64, 48, 72, 52].map((w, i) => (
              <SkeletonTextLine key={i} width={w} height={TypographyV2.body.size} />
            ))}
          </View>
          <View style={invSkeletonStyles.sortRow}>
            <SkeletonTextLine width={72} height={TypographyV2.meta.lineHeight} />
          </View>
        </>
      ) : null}
      {Array.from({ length: 6 }).map((_, i) => (
        <View key={i} style={invSkeletonStyles.row}>
          <SkeletonBlock width={thumb} height={thumb} radius={Radius.md} />
          <View style={invSkeletonStyles.rowBody}>
            <SkeletonTextLine width="62%" height={TypographyV2.body.lineHeight} />
            <View style={invSkeletonStyles.rowPriceRow}>
              <SkeletonTextLine width="34%" height={TypographyV2.bodyStrong.lineHeight} />
              <SkeletonTextLine width="22%" height={TypographyV2.meta.lineHeight} />
            </View>
            <SkeletonTextLine width="48%" height={TypographyV2.meta.lineHeight} />
          </View>
          <SkeletonBlock width={Control.icon} height={Control.icon} radius={Radius.sm} />
        </View>
      ))}
    </View>
  );
}

const invSkeletonStyles = StyleSheet.create({
  root: { flex: 1 },
  searchBar: {
    marginHorizontal: Space.md,
    marginTop: Space.sm,
    marginBottom: Space.sm },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    paddingVertical: Space.sm,
    paddingHorizontal: Space.md },
  summaryCell: {
    flex: 1,
    alignItems: 'center',
    gap: Space.xxs,
    paddingHorizontal: Space.xs },
  filterRail: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Space.md,
    gap: Space.md,
    paddingVertical: Space.sm },
  sortRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    paddingHorizontal: Space.md,
    paddingVertical: Space.xs },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.smPlus },
  rowBody: {
    flex: 1,
    gap: Space.xxsXs,
    minWidth: 0 },
  rowPriceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs },
});
