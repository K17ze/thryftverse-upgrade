import React from 'react';
import { View, Text } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { AppInput } from '../ui/AppInput';
import type { ClosetSortOption } from '../../domain/closet';
import { closetStyles, useClosetThemedStyles } from './closetStyles';

interface ClosetToolbarProps {
  searchQuery: string;
  onSearchChange: (query: string) => void;
  placeholder: string;
  /** Sort/filter controls only apply to the Saved and Wishlist tabs. */
  showItemControls: boolean;
  sortBy: ClosetSortOption;
  onToggleSortMenu: () => void;
  showFilters: boolean;
  onToggleFilters: () => void;
  /** Whether a brand filter is active — drives the "1" badge. */
  brandFilterActive: boolean;
}

/**
 * Compact search + sort/filter toolbar — single icons, not chip walls.
 * The sort toggle intentionally has no haptic (unchanged from the screen).
 */
export function ClosetToolbar({
  searchQuery,
  onSearchChange,
  placeholder,
  showItemControls,
  sortBy,
  onToggleSortMenu,
  showFilters,
  onToggleFilters,
  brandFilterActive,
}: ClosetToolbarProps) {
  const { colors } = useAppTheme();
  const t = useClosetThemedStyles();
  return (
    <View style={closetStyles.closetToolbar}>
      <AppInput
        value={searchQuery}
        onChangeText={onSearchChange}
        placeholder={placeholder}
        prefix={<AppIcon concept="search" size="compact" color="textMuted" decorative />}
        suffix={
          searchQuery.length > 0 ? (
            <AnimatedPressable onPress={() => onSearchChange('')} accessibilityLabel="Clear search">
              <AppIcon name="close-circle" size="compact" color="textMuted" decorative />
            </AnimatedPressable>
          ) : null
        }
        containerStyle={{ flex: 1, marginBottom: 0 }}
      />
      {showItemControls ? (
        <>
          <AnimatedPressable
            style={closetStyles.closetToolbarBtn}
            onPress={onToggleSortMenu}
            accessibilityLabel={`Sort by ${sortBy}`}
            accessibilityRole="button"
          >
            <AppIcon name="swap-vertical" size="md" color="textPrimary" decorative />
          </AnimatedPressable>
          <AnimatedPressable
            style={closetStyles.closetToolbarBtn}
            onPress={onToggleFilters}
            accessibilityLabel={showFilters ? 'Close filters' : 'Open filters'}
            accessibilityRole="button"
          >
            <AppIcon concept="filter" size="md" color="textPrimary" decorative />
            {brandFilterActive ? (
              <View style={[closetStyles.closetToolbarBadge, t.closetToolbarBadge]}>
                <Text style={[closetStyles.closetToolbarBadgeText, t.closetToolbarBadgeText]}>1</Text>
              </View>
            ) : null}
          </AnimatedPressable>
        </>
      ) : null}
    </View>
  );
}
