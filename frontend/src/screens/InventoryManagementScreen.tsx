import React, { useCallback, useMemo, useState } from 'react';
import {
  View,
  ScrollView,
  RefreshControl } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { NativeStackScreenProps, RootStackParamList } from '../navigation/types';
import { useAppTheme } from '../theme/ThemeContext';
import { AppIcon } from '../components/common/AppIcon';
import { IconSize } from '../theme/iconTokens';
import { t } from '../i18n';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { FlagshipScreen, FlagshipHeader, FlagshipState } from '../components/flagship';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { EmptyState } from '../components/EmptyState';
import { ConfirmationSheet } from '../components/ConfirmationSheet';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { PromoteListingSheet, SellerPromotionsPanel } from '../components/promotions';
import { useToast } from '../context/ToastContext';
import type { ListingApiItem } from '../services/listingsApi';
import {
  useInventoryData,
  useInventoryFilters,
  useInventorySelection,
  useInventoryActions,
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
  // The listing currently being promoted (drives the flat-fee sheet).
  const [promoteTarget, setPromoteTarget] = useState<ListingApiItem | null>(null);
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

  const {
    listings,
    setListings,
    isLoading,
    isRefreshing,
    isLoadingMore,
    loadMoreError,
    isOffline,
    error,
    summary,
    load,
    loadMore,
    retryLoadMore,
    onRefresh } = useInventoryData();

  const {
    searchQuery,
    setSearchQuery,
    activeFilter,
    setActiveFilter,
    sortOption,
    setSortOption,
    sortMenuOpen,
    setSortMenuOpen,
    filteredListings } = useInventoryFilters(listings);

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
   * Tab counts (eBay "Active (12)"). Status buckets come from the server
   * totals when available and fall back to the loaded page — the partial
   * note in the summary strip discloses that scope. 'offers' and
   * 'underReview' have no totals bucket, so they count the loaded set,
   * which is exactly what the tab reveals when tapped.
   */
  const tabCounts = useMemo<InventoryTabCounts>(() => ({
    all: summary.total,
    active: summary.active,
    sold: summary.sold,
    paused: summary.paused,
    draft: summary.draft,
    offers: listings.filter((l) => (l.engagement?.activeOfferCount ?? 0) > 0).length,
    underReview: listings.filter((l) => l.status === 'risk_pending').length,
  }), [summary, listings]);

  const allSelected = filteredListings.length > 0
    && filteredListings.every((l) => selectedIds.has(l.id));

  // ── States ──
  if (isLoading) {
    return (
      <FlagshipScreen header={<FlagshipHeader title={t('inventory.title')} onBack={() => navigation.goBack()} />}>
        <FlagshipState variant="loading" title={t('inventory.loading')} />
      </FlagshipScreen>
    );
  }

  if (error && listings.length === 0) {
    return (
      <FlagshipScreen header={<FlagshipHeader title={t('inventory.title')} onBack={() => navigation.goBack()} />}>
        <FlagshipState
          variant={isOffline ? 'offline' : 'error'}
          title={isOffline ? t('inventory.offlineTitle') : t('inventory.loadErrorTitle')}
          subtitle={error}
          actionLabel={t('inventory.retry')}
          onAction={() => void load()}
        />
      </FlagshipScreen>
    );
  }

  const showFilteredEmpty = listings.length > 0 && filteredListings.length === 0;
  const emptyKeys = EMPTY_STATE_KEYS[activeFilter];

  return (
    <FlagshipScreen
      header={
        <FlagshipHeader
          title={t('inventory.title')}
          onBack={() => navigation.goBack()}
          rightAction={
            <View style={styles.headerActions}>
              <AnimatedPressable
                style={styles.headerAction}
                onPress={() => setPromotionsOpen(true)}
                accessibilityRole="button"
                accessibilityLabel={t('inventory.managePromotions')}
                hapticFeedback="light"
              >
                <AppIcon name="megaphone-outline" size={IconSize.lg} color="textPrimary" opticalCenter accessible={false} />
              </AnimatedPressable>
              <AnimatedPressable
                style={styles.headerAction}
                onPress={() => navigation.navigate('Sell')}
                accessibilityRole="button"
                accessibilityLabel={t('inventory.createListing')}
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
          value={searchQuery}
          onChangeText={setSearchQuery}
          colors={colors}
          styles={styles}
        />

        {/* ── Summary header — flat canvas, hairline separators ── */}
        {listings.length > 0 ? (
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
          colors={colors}
          styles={styles}
        />

        {/* ── Inventory list ── */}
        {listings.length === 0 ? (
          <ScrollView
            contentContainerStyle={styles.emptyScroll}
            refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} tintColor={colors.textMuted} />}
          >
            <EmptyState
              icon="bag-handle-outline"
              title={t('inventory.emptyTitle')}
              subtitle={t('inventory.emptySubtitle')}
              ctaLabel={t('inventory.emptyCta')}
              onCtaPress={() => navigation.navigate('Sell')}
            />
          </ScrollView>
        ) : showFilteredEmpty ? (
          <View style={styles.filteredEmptyWrap}>
            <EmptyState
              icon="filter-outline"
              title={searchQuery
                ? t('inventory.filteredEmptyTitle')
                : ti(emptyKeys.titleKey)}
              subtitle={searchQuery
                ? t('inventory.filteredEmptySearch', { query: searchQuery, filter: activeFilter })
                : undefined}
              ctaLabel={!searchQuery && emptyKeys.ctaKey ? ti(emptyKeys.ctaKey) : undefined}
              onCtaPress={!searchQuery && emptyKeys.ctaKey ? () => navigation.navigate('Sell') : undefined}
              density="compact"
            />
          </View>
        ) : (
          <InventoryList
            listings={filteredListings}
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
          totalCount={filteredListings.length}
          allSelected={allSelected}
          onSelectAll={() => setAllSelected(filteredListings.map((l) => l.id), !allSelected)}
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
        onPromote={setPromoteTarget}
        onDelete={handleDelete}
      />

      {/* ── Flat-fee promotion sheet — labelled Sponsored slots, daily charge ── */}
      <PromoteListingSheet
        visible={promoteTarget !== null}
        listing={promoteTarget}
        existingPromotion={
          promoteTarget ? promotions.liveByListingId.get(promoteTarget.id) ?? null : null
        }
        onCreated={() => {
          showToast(t('inventory.promotionStarted'), 'success');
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
