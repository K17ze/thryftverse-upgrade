/**
 * TrayExpandedContent — the expanded content block of LookSourceTray:
 * tab bar, search input, loading/error/empty states and the horizontal
 * item scroll of DraggableProductCards. Extracted verbatim from
 * LookSourceTray.tsx.
 */
import React from 'react';
import {
  View,
  Text,
  ScrollView,
  TextInput,
  type StyleProp,
  type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppIcon } from '../../../components/common/AppIcon';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { FlagshipState } from '../../../components/flagship/FlagshipState';
import Reanimated, { type SharedValue, type AnimatedStyle } from 'react-native-reanimated';
import { IconGrammar, HitSlop } from '../../../theme/designTokens';
import type { ThemeColors } from '../../../theme/ThemeContext';
import { useHaptic } from '../../../hooks/useHaptic';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import type { TabKey, TrayItem } from './lookSourceTrayShared';
import { DraggableProductCard } from './DraggableProductCard';
import { styles } from './lookSourceTrayStyles';

interface TrayExpandedContentProps {
  colors: ThemeColors;
  expanded: boolean;
  availableHeight?: number;
  contentAnimStyle: StyleProp<AnimatedStyle<ViewStyle>>;
  tabs: { key: TabKey; label: string; icon: keyof typeof Ionicons.glyphMap; hint: string }[];
  activeTab: TabKey;
  onTabChange: (tab: TabKey) => void;
  searchQuery: string;
  onSearchQueryChange: (query: string) => void;
  isSearching: boolean;
  isSyncing: boolean;
  lastError: string | null;
  /** The last search request failed — distinct from "no results". */
  searchFailed: boolean;
  onSearchRetry: () => void;
  /** Re-runs the feed sync behind the Discover/Closet/Listings tabs. */
  onItemsRetry: () => void;
  /** The user has saved products even when none appear in the loaded feed. */
  hasSavedProducts?: boolean;
  isEmpty: boolean;
  currentItems: TrayItem[];
  onItemPress: (item: TrayItem) => void;
  onDragStart: (item: TrayItem) => void;
  onDragEnd: (item: TrayItem, x: number, y: number, isOverCanvas: boolean) => void;
  previewX: SharedValue<number>;
  previewY: SharedValue<number>;
  previewVisible: SharedValue<number>;
  trayYSV: SharedValue<number>;
  onCanvasListingIds?: Set<string>;
}

export function TrayExpandedContent({
  colors,
  expanded,
  availableHeight,
  contentAnimStyle,
  tabs,
  activeTab,
  onTabChange,
  searchQuery,
  onSearchQueryChange,
  isSearching,
  isSyncing,
  lastError,
  searchFailed,
  onSearchRetry,
  onItemsRetry,
  hasSavedProducts = false,
  isEmpty,
  currentItems,
  onItemPress,
  onDragStart,
  onDragEnd,
  previewX,
  previewY,
  previewVisible,
  trayYSV,
  onCanvasListingIds }: TrayExpandedContentProps) {
  const haptic = useHaptic();
  const { t } = useAppTranslation('creator');

  // The feed sync only gates the feed-backed tabs — a search result set
  // must not blank out because the home feed happens to be re-syncing in
  // the background.
  const feedBusy = isSyncing && activeTab !== 'search';
  const searchErrored = activeTab === 'search' && searchFailed && !isSearching && searchQuery.trim().length >= 2;

  return (
    /* ── Expanded content ── */
    <Reanimated.View
      style={[styles.content, availableHeight == null ? undefined : { height: availableHeight }, contentAnimStyle]}
      pointerEvents={expanded ? 'auto' : 'none'}
    >
      {/* Tab bar */}
      <ScrollView
        horizontal
        keyboardShouldPersistTaps="handled"
        showsHorizontalScrollIndicator={false}
        style={[styles.tabBar, { borderBottomColor: colors.border }]}
        contentContainerStyle={styles.tabBarContent}
      >
        {tabs.map((tab) => {
          const isActive = activeTab === tab.key;
          return (
            <AnimatedPressable
              key={tab.key}
              onPress={() => onTabChange(tab.key)}
              style={styles.tabBtn}
              accessibilityLabel={t('look.sourceTray.tabA11y', { label: tab.label })}
              accessibilityHint={tab.hint}
              accessibilityRole="tab"
              accessibilityState={{ selected: isActive }}
            >
              <AppIcon
                name={tab.icon}
                size="lg"
                color={isActive ? 'brand' : 'textSecondary'}
                decorative
              />
              <Text
                style={[
                  styles.tabLabel,
                  { color: isActive ? colors.brand : colors.textSecondary },
                ]}
                numberOfLines={1}
              >
                {tab.label}
              </Text>
              {isActive && (
                <View style={[styles.tabIndicator, { backgroundColor: colors.brand }]} />
              )}
            </AnimatedPressable>
          );
        })}
      </ScrollView>

      {/* Search input (only on search tab) */}
      {activeTab === 'search' && (
        <View style={[styles.searchRow, { borderBottomColor: colors.border }]}>
          <AppIcon concept="search" size="sm" color="textMuted" decorative />
          <TextInput
            style={[styles.searchInput, { color: colors.textPrimary }]}
            placeholder={t('look.sourceTray.searchPlaceholder')}
            placeholderTextColor={colors.textMuted}
            value={searchQuery}
            onChangeText={onSearchQueryChange}
            returnKeyType="search"
            accessibilityLabel={t('look.sourceTray.searchA11y')}
            accessibilityHint={t('look.sourceTray.searchHint')}
          />
          {searchQuery.length > 0 && (
            <AnimatedPressable
              onPress={() => { haptic.light(); onSearchQueryChange(''); }}
              hitSlop={HitSlop.around(IconGrammar.metadata)}
              accessibilityLabel={t('look.sourceTray.clearSearchA11y')}
              accessibilityHint={t('look.sourceTray.clearSearchHint')}
              accessibilityRole="button"
            >
              <AppIcon name="close-circle" size="sm" color="textMuted" decorative />
            </AnimatedPressable>
          )}
        </View>
      )}

      <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" style={styles.resultScroll}>
      {/* Loading state — compact FlagshipState grammar (wave-38): an
          inline shimmer beside the line it belongs to. */}
      {(isSearching || (feedBusy && currentItems.length === 0)) && (
        <FlagshipState compact variant="loading" title={isSearching ? t('look.sourceTray.searching') : t('look.sourceTray.loadingItems')} />
      )}

      {/* Feed error state — retry re-runs the listing sync. */}
      {!isSearching && !feedBusy && lastError && activeTab !== 'search' && isEmpty && (
        <FlagshipState
          compact
          variant="error"
          title={t('look.sourceTray.itemsErrorTitle')}
          subtitle={t('look.sourceTray.itemsErrorSubtitle')}
          actionLabel={t('common:buttons.retry')}
          onAction={onItemsRetry}
        />
      )}

      {/* Search error state — a failed query is not "no results". */}
      {searchErrored && (
        <FlagshipState
          compact
          variant="error"
          title={t('look.sourceTray.searchErrorTitle')}
          subtitle={t('look.sourceTray.itemsErrorSubtitle')}
          actionLabel={t('common:buttons.retry')}
          onAction={onSearchRetry}
        />
      )}

      {/* Empty state (wave-38): the tab empties render through the shared
          compact surface. The search-prompt line stays plain inline copy:
          it is guidance beside the search field while the user types, not
          a state surface. */}
      {!isSearching && !feedBusy && !(lastError && activeTab !== 'search') && !searchErrored && isEmpty && (
        activeTab === 'search' && searchQuery.trim().length < 2 ? (
          <View style={styles.stateContainer}>
            <Text style={[styles.stateText, { color: colors.textSecondary }]}>
              {t('look.sourceTray.searchPrompt')}
            </Text>
          </View>
        ) : (
          <FlagshipState
            compact
            variant="empty"
            title={
              activeTab === 'foryou' ? t('look.sourceTray.emptyDiscover')
              : activeTab === 'closet'
                ? (hasSavedProducts ? t('look.sourceTray.emptyClosetFeed') : t('look.sourceTray.emptyCloset'))
              : activeTab === 'listings' ? t('look.sourceTray.emptyListings')
              : t('look.sourceTray.emptySearch')
            }
          />
        )
      )}

      {/* Item thumbnails — horizontal scroll with draggable cards */}
      {!isSearching && !feedBusy && !isEmpty && !(lastError && activeTab !== 'search' && currentItems.length === 0) && !searchErrored && (
        <ScrollView keyboardShouldPersistTaps="handled"
          horizontal
          nestedScrollEnabled
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.itemScroll}
        >
          {currentItems.map((item) => (
            <DraggableProductCard
              key={item.id}
              item={item}
              onPress={onItemPress}
              onDragStart={onDragStart}
              onDragEnd={onDragEnd}
              previewX={previewX}
              previewY={previewY}
              previewVisible={previewVisible}
              trayYSV={trayYSV}
              colors={colors}
              onCanvas={onCanvasListingIds?.has(item.id) ?? false}
            />
          ))}
        </ScrollView>
      )}
      </ScrollView>
    </Reanimated.View>
  );
}
