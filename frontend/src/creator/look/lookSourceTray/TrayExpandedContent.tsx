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
  Pressable,
  ScrollView,
  TextInput,
  type StyleProp,
  type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppIcon } from '../../../components/common/AppIcon';
import { FlagshipState } from '../../../components/flagship/FlagshipState';
import Reanimated, { type SharedValue, type AnimatedStyle } from 'react-native-reanimated';
import { IconGrammar, HitSlop } from '../../../theme/designTokens';
import type { ThemeColors } from '../../../theme/ThemeContext';
import { useHaptic } from '../../../hooks/useHaptic';
import type { TabKey, TrayItem } from './lookSourceTrayShared';
import { DraggableProductCard } from './DraggableProductCard';
import { styles } from './lookSourceTrayStyles';

interface TrayExpandedContentProps {
  colors: ThemeColors;
  expanded: boolean;
  contentAnimStyle: StyleProp<AnimatedStyle<ViewStyle>>;
  tabs: { key: TabKey; label: string; icon: keyof typeof Ionicons.glyphMap }[];
  activeTab: TabKey;
  onTabChange: (tab: TabKey) => void;
  searchQuery: string;
  onSearchQueryChange: (query: string) => void;
  isSearching: boolean;
  isSyncing: boolean;
  lastError: string | null;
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
  contentAnimStyle,
  tabs,
  activeTab,
  onTabChange,
  searchQuery,
  onSearchQueryChange,
  isSearching,
  isSyncing,
  lastError,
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

  return (
    /* ── Expanded content ── */
    <Reanimated.View
      style={[styles.content, contentAnimStyle]}
      pointerEvents={expanded ? 'auto' : 'none'}
    >
      {/* Tab bar */}
      <View style={[styles.tabBar, { borderBottomColor: colors.border }]}>
        {tabs.map((tab) => {
          const isActive = activeTab === tab.key;
          return (
            <Pressable
              key={tab.key}
              onPress={() => onTabChange(tab.key)}
              style={({ pressed }) => [
                styles.tabBtn,
                pressed && styles.tabBtnPressed,
              ]}
              accessibilityLabel={`${tab.label} tab`}
              accessibilityHint={`Shows items from your ${tab.label.toLowerCase()}`}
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
            </Pressable>
          );
        })}
      </View>

      {/* Search input (only on search tab) */}
      {activeTab === 'search' && (
        <View style={[styles.searchRow, { borderBottomColor: colors.border }]}>
          <AppIcon concept="search" size="sm" color="textMuted" decorative />
          <TextInput
            style={[styles.searchInput, { color: colors.textPrimary }]}
            placeholder="Search products..."
            placeholderTextColor={colors.textMuted}
            value={searchQuery}
            onChangeText={onSearchQueryChange}
            returnKeyType="search"
            accessibilityLabel="Search products"
            accessibilityHint="Search for products to add to your look"
          />
          {searchQuery.length > 0 && (
            <Pressable
              onPress={() => { haptic.light(); onSearchQueryChange(''); }}
              hitSlop={HitSlop.around(IconGrammar.metadata)}
              accessibilityLabel="Clear search"
              accessibilityHint="Clears the search text"
              accessibilityRole="button"
            >
              <AppIcon name="close-circle" size="sm" color="textMuted" decorative />
            </Pressable>
          )}
        </View>
      )}

      {/* Loading state — compact FlagshipState grammar (wave-38): an inline
          shimmer beside the line it belongs to, same as every other loading
          surface in the app. */}
      {(isSearching || (isSyncing && activeTab !== 'search' && currentItems.length === 0)) && (
        <FlagshipState compact variant="loading" title={isSearching ? 'Searching…' : 'Loading items…'} />
      )}

      {/* Error state — the shared error glyph + copy; no button because the
          tray's own pull gesture carries the retry ("Pull to retry."). */}
      {!isSearching && !isSyncing && lastError && activeTab !== 'search' && isEmpty && (
        <FlagshipState compact variant="error" title="Couldn't load items" subtitle="Pull to retry." />
      )}

      {/* Empty state (wave-38): the tab empties render through the shared
          compact surface — copy preserved verbatim. The search-prompt line
          stays plain inline copy: it is guidance beside the search field
          while the user types, not a state surface. */}
      {!isSearching && !isSyncing && !(lastError && activeTab !== 'search') && isEmpty && (
        activeTab === 'search' && searchQuery.trim().length < 2 ? (
          <View style={styles.stateContainer}>
            <Text style={[styles.stateText, { color: colors.textSecondary }]}>
              Type to search products
            </Text>
          </View>
        ) : (
          <FlagshipState
            compact
            variant="empty"
            title={
              activeTab === 'foryou' ? 'No recommendations available'
              : activeTab === 'closet' ? 'No saved items yet'
              : activeTab === 'listings' ? 'No active listings'
              : 'No products found'
            }
          />
        )
      )}

      {/* Item thumbnails — horizontal scroll with draggable cards */}
      {!isSearching && !isSyncing && !isEmpty && !(lastError && activeTab !== 'search' && currentItems.length === 0) && (
        <ScrollView keyboardShouldPersistTaps="handled"
          horizontal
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
    </Reanimated.View>
  );
}
