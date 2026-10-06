import React from 'react';
import { View, Text, RefreshControl } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Radius } from '../../theme/designTokens';
import { DISCOVERY_GRID_PADDING } from '../discovery/unifiedDiscoveryStyles';
import { AppButton } from '../ui/AppButton';
import { EmptyState } from '../EmptyState';
import { PinterestMasonryGrid } from '../discover/PinterestMasonryGrid';
import { DiscoverySectionHeader } from '../discover/DiscoverySectionHeader';
import { PremiumSkeletonTile } from '../discover/PremiumSkeletonTile';
import type { Listing } from '../../domain';
import type { ResultStatus } from './visualSearchTypes';
import type { DiscoveryListingSummary } from '../../contracts/DiscoveryListingSummary';
import { createVisualSearchStyles } from './visualSearchStyles';

interface Props {
  status: ResultStatus;
  results: Listing[];
  honestNoteText?: string;
  /**
   * F08: total listings matching the full filter scope (pre-limit). When
   * it exceeds the rendered count the kicker says "N of M items" — the
   * honest scope total, not just what's on screen.
   */
  matchCount?: number;
  /** W26-G: embedding-leg coverage line ("N of M items scored by visual
   *  match"), surfaced only when the leg ran. */
  coverageText?: string;
  /** O27: quiet per-item provenance summary ("3 items matched on filters
   *  only") — only when displayed items carry a weaker match leg than the
   *  pool-level claim. */
  provenanceText?: string;
  refreshing: boolean;
  onRefresh: () => void;
  onPressItem: (item: Listing) => void;
  isCurrentSaved: boolean;
  onSaveSearch: () => void;
  hasActiveFilters: boolean;
  onClearFilters: () => void;
  availableCategories: Array<{ category: string; count: number }>;
  onBrowseCategory: (categoryId: string, categoryTitle: string) => void;
  onRetry: () => void;
  onItemSaveToggle?: (listing: DiscoveryListingSummary) => void;
  onItemSaveLongPress?: (listing: DiscoveryListingSummary) => void;
  isItemSaved?: (listingId: string) => boolean;
}

// ── Results section ───────────────────────────────────────────────────────
// Status machine: loading → skeleton grid (kicker "Matching colours" —
// honest about the heuristic method, never "Analyzing image"), empty →
// recovery state, error → retry, offline/partial → cached-result banners,
// populated → masonry grid. Save-search action labels the current scope.
function VisualSearchResultsBase({
  status,
  results,
  honestNoteText,
  matchCount,
  coverageText,
  provenanceText,
  refreshing,
  onRefresh,
  onPressItem,
  isCurrentSaved,
  onSaveSearch,
  hasActiveFilters,
  onClearFilters,
  availableCategories,
  onBrowseCategory,
  onRetry,
  onItemSaveToggle,
  onItemSaveLongPress,
  isItemSaved,
}: Props) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createVisualSearchStyles(colors), [colors]);

  // ── Loading skeleton grid ─────────────────────────────────────────────
  const renderSkeletonGrid = () => (
    <View style={styles.skeletonGrid}>
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <View
          key={i}
          style={[
            styles.skeletonTile,
            { aspectRatio: i % 2 === 0 ? 0.8 : 1.2 },
          ]}
        >
          <PremiumSkeletonTile width="100%" height="100%" borderRadius={Radius.lg} />
        </View>
      ))}
    </View>
  );

  // ── Empty / filtered-empty recovery ───────────────────────────────────
  const renderEmptyState = () => (
    <EmptyState
      icon="eye-outline"
      title="No matches found"
      subtitle="Try clearing filters or broadening your description."
      {...(hasActiveFilters
        ? { ctaLabel: 'Clear filters', onCtaPress: onClearFilters }
        : {})}
      {...(availableCategories.length > 0
        ? {
            suggestedActions: availableCategories.slice(0, 4).map(({ category }) => ({
              label: category,
              onPress: () => onBrowseCategory(category, category) })) }
        : {})}
    />
  );

  // ── Error state with retry ────────────────────────────────────────────
  const renderErrorState = () => (
    <View style={styles.emptyState}>
      <Ionicons name="cloud-offline-outline" size={36} color={colors.textMuted} accessible={false} aria-hidden={true} />
      <Text style={styles.emptyTitle}>Couldn't load results</Text>
      <Text style={styles.emptyText}>Check your connection and try again.</Text>
      <AppButton
        title="Retry"
        variant="primary"
        size="md"
        onPress={onRetry}
        style={styles.emptyAction}
      />
    </View>
  );

  const renderOfflineBanner = () => (
    <View style={styles.offlineBanner}>
      <Ionicons name="cloud-offline-outline" size={16} color={colors.textSecondary} accessible={false} aria-hidden={true} />
      <Text style={styles.offlineBannerText}>Offline — showing cached results</Text>
    </View>
  );

  const renderPartialIndicator = () => (
    <View style={styles.partialIndicator}>
      <Ionicons name="save-outline" size={14} color={colors.textMuted} accessible={false} aria-hidden={true} />
      <Text style={styles.partialIndicatorText}>Some results from your saved data</Text>
    </View>
  );

  const renderHonestNote = () => {
    // The disclosure line carries the coverage + per-item provenance truth
    // in one quiet run — a second muted text under the method note, not a
    // badge rail.
    const disclosureLine = [coverageText, provenanceText].filter(Boolean).join(' · ');
    if (!honestNoteText && !disclosureLine) return null;
    return (
      <View style={styles.honestNote}>
        <Ionicons name="information-circle-outline" size={16} color={colors.textSecondary} accessible={false} aria-hidden={true} />
        <View style={styles.honestNoteBody}>
          {honestNoteText ? <Text style={styles.honestNoteText}>{honestNoteText}</Text> : null}
          {disclosureLine ? <Text style={styles.honestNoteMeta}>{disclosureLine}</Text> : null}
        </View>
      </View>
    );
  };

  const renderGrid = () => (
    <PinterestMasonryGrid
      items={results}
      onPressItem={onPressItem}
      numColumns={3}
      onItemSaveToggle={onItemSaveToggle}
      onItemSaveLongPress={onItemSaveLongPress}
      isItemSaved={isItemSaved}
      horizontalPadding={DISCOVERY_GRID_PADDING}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
          tintColor={colors.brand}
          colors={[colors.brand]}
        />
      }
    />
  );

  const renderHeader = () => (
    <DiscoverySectionHeader
      title="Results"
      // matchCount is the full-scope total before the limit trim — when it
      // exceeds the rendered set, "N of M items" is the honest count.
      kicker={
        typeof matchCount === 'number' && matchCount > results.length
          ? `${results.length} of ${matchCount} items`
          : `${results.length} item${results.length === 1 ? '' : 's'}`
      }
      actionLabel={isCurrentSaved ? 'Saved' : 'Save search'}
      onAction={isCurrentSaved ? undefined : onSaveSearch}
    />
  );

  if (status === 'loading') {
    return (
      <View style={styles.resultsSection}>
        <DiscoverySectionHeader title="Results" kicker="Matching colours…" />
        {renderSkeletonGrid()}
      </View>
    );
  }
  if (status === 'empty') {
    return (
      <View style={styles.resultsSection}>
        <DiscoverySectionHeader title="Results" kicker="No matches" />
        {renderEmptyState()}
      </View>
    );
  }
  if (status === 'error') {
    return (
      <View style={styles.resultsSection}>
        <DiscoverySectionHeader title="Results" kicker="Error" />
        {renderErrorState()}
      </View>
    );
  }
  if (status === 'offline' && results.length > 0) {
    return (
      <View style={styles.resultsSection}>
        {renderHeader()}
        {renderOfflineBanner()}
        {renderHonestNote()}
        {renderGrid()}
      </View>
    );
  }
  if (status === 'partial' && results.length > 0) {
    return (
      <View style={styles.resultsSection}>
        {renderHeader()}
        {renderPartialIndicator()}
        {renderHonestNote()}
        {renderGrid()}
      </View>
    );
  }
  if (status === 'populated' && results.length > 0) {
    return (
      <View style={styles.resultsSection}>
        {renderHeader()}
        {renderHonestNote()}
        {renderGrid()}
      </View>
    );
  }
  return null;
}

const VisualSearchResults = React.memo(VisualSearchResultsBase);
VisualSearchResults.displayName = 'VisualSearchResults';
export { VisualSearchResults };
