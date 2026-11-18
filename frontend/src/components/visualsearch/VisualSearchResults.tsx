import React from 'react';
import { View, Text, useWindowDimensions } from 'react-native';
import { AppRefreshControl } from '../AppRefreshControl';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useAppTheme } from '../../theme/ThemeContext';
import { Radius, FeedLayout } from '../../theme/designTokens';
import { DISCOVERY_GRID_PADDING } from '../../presentation/unifiedDiscoveryStyles';
import { resolveDiscoveryFeedColumns } from '../../utils/discoveryFeedAssembly';
import { AppButton } from '../ui/AppButton';
import { EmptyState } from '../EmptyState';
import { PinterestMasonryGrid } from '../discover/PinterestMasonryGrid';
import { DiscoverySectionHeader } from '../discover/DiscoverySectionHeader';
import { PremiumSkeletonTile } from '../flagship/skeleton/PremiumSkeletonTile';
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

// Portrait-varied ladder around the 3:4 listing-media baseline — the
// stagger the populated masonry actually produces once media geometry
// resolves. The previous 0.8/1.2 alternation drew every other skeleton
// tile landscape, a shape listing covers almost never take, so the
// skeleton and the grid disagreed on silhouette, not just content.
const SKELETON_ASPECTS = [0.75, 0.68, 0.82, 0.7, 0.63, 0.78] as const;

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
  const { t } = useAppTranslation('visualSearch');
  const styles = React.useMemo(() => createVisualSearchStyles(colors), [colors]);
  const { width: windowWidth } = useWindowDimensions();
  // Packaged column ladder (`integer/pin_grid_cols` in Pinterest's
  // resources): 2 columns on phones, widening to 3 @ w590dp and beyond.
  // The hard-coded 3 shipped ~118pt tiles on a 390pt screen — half the
  // media a Pinterest closeup result gets — while the skeleton below drew
  // 2 columns regardless, so loading and populated never agreed.
  const numColumns = resolveDiscoveryFeedColumns(windowWidth);
  // Tile width called from the published source (FeedLayout.tileWidth — the
  // same formula the masonry renderer applies), so the skeleton lands on the
  // populated grid's rail pixel-for-pixel.
  const skeletonTileWidth = FeedLayout.tileWidth(windowWidth, numColumns);

  // ── Loading skeleton grid ─────────────────────────────────────────────
  const renderSkeletonGrid = () => (
    <View
      style={styles.skeletonGrid}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={t('results.loadingA11y')}
    >
      {Array.from({ length: numColumns * 3 }, (_, i) => (
        <View
          key={i}
          style={{ width: skeletonTileWidth, aspectRatio: SKELETON_ASPECTS[i % SKELETON_ASPECTS.length] }}
        >
          {/* Radius.xl matches ProductDiscoveryTile's 16pt media corner —
              the packaged `corner_radius_gs_lego` value every masonry tile
              in this app shares. */}
          <PremiumSkeletonTile width="100%" height="100%" borderRadius={Radius.xl} />
        </View>
      ))}
    </View>
  );

  // ── Empty / filtered-empty recovery ───────────────────────────────────
  const renderEmptyState = () => (
    <EmptyState
      icon="eye-outline"
      title={t('results.emptyTitle')}
      subtitle={t('results.emptySubtitle')}
      {...(hasActiveFilters
        ? { ctaLabel: t('results.clearFilters'), onCtaPress: onClearFilters }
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
      <AppIcon name="cloud-offline-outline" size={IconSize.hero} color="textMuted" accessible={false} />
      <Text style={styles.emptyTitle}>{t('results.errorTitle')}</Text>
      <Text style={styles.emptyText}>{t('results.errorSubtitle')}</Text>
      <AppButton
        title={t('results.retry')}
        variant="primary"
        size="md"
        onPress={onRetry}
        style={styles.emptyAction}
      />
    </View>
  );

  const renderOfflineBanner = () => (
    <View style={styles.offlineBanner}>
      <AppIcon name="cloud-offline-outline" size={IconSize.sm} color="textSecondary" accessible={false} />
      <Text style={styles.offlineBannerText}>{t('results.offlineBanner')}</Text>
    </View>
  );

  const renderPartialIndicator = () => (
    <View style={styles.partialIndicator}>
      <AppIcon name="save-outline" size={IconSize.xs} color="textMuted" accessible={false} />
      <Text style={styles.partialIndicatorText}>{t('results.partialBanner')}</Text>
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
        <AppIcon name="information-circle-outline" size={IconSize.sm} color="textSecondary" accessible={false} />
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
      numColumns={numColumns}
      onItemSaveToggle={onItemSaveToggle}
      onItemSaveLongPress={onItemSaveLongPress}
      isItemSaved={isItemSaved}
      horizontalPadding={DISCOVERY_GRID_PADDING}
      refreshControl={
        <AppRefreshControl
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
      title={t('results.title')}
      // matchCount is the full-scope total before the limit trim — when it
      // exceeds the rendered set, "N of M items" is the honest count.
      kicker={
        typeof matchCount === 'number' && matchCount > results.length
          ? t('results.itemsOf', { shown: results.length, total: matchCount })
          : t('results.items', { count: results.length })
      }
      actionLabel={isCurrentSaved ? t('results.saved') : t('results.saveSearch')}
      onAction={isCurrentSaved ? undefined : onSaveSearch}
    />
  );

  if (status === 'loading') {
    return (
      <View style={styles.resultsSection}>
        <DiscoverySectionHeader title={t('results.title')} kicker={t('results.matchingColours')} />
        {renderSkeletonGrid()}
      </View>
    );
  }
  if (status === 'empty') {
    return (
      <View style={styles.resultsSection}>
        <DiscoverySectionHeader title={t('results.title')} kicker={t('results.noMatches')} />
        {renderEmptyState()}
      </View>
    );
  }
  if (status === 'error') {
    return (
      <View style={styles.resultsSection}>
        <DiscoverySectionHeader title={t('results.title')} kicker={t('results.errorKicker')} />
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
