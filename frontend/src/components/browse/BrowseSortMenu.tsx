import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
// Side-effect import: initializes i18next so namespaced copy resolves even
// when this menu mounts outside the app shell (tests, previews).
import '../../i18n/i18n';
import { useContextualSortOptions } from '../filters/useContextualSortOptions';
import type { ThemeColors } from '../../theme/ThemeContext';
import { MAX_FONT_SCALE } from '../../theme/typography.v2';
import { HitSlop } from '../../theme/designTokens';
import type { BrowseStyles } from './browseStyles';

interface BrowseSortMenuProps {
  styles: BrowseStyles;
  colors: ThemeColors;
  categoryId: string;
  searchQuery?: string;
  activeSort: string;
  onSelect: (sortValue: string) => void;
}

export function BrowseSortMenu({
  styles,
  colors,
  categoryId,
  searchQuery,
  activeSort,
  onSelect }: BrowseSortMenuProps) {
  // Words come from the shared sort vocabulary, so this menu, the filter
  // sheet's sort section and the category menu can never show three names
  // for one sort.
  const sortOptions = useContextualSortOptions(categoryId, searchQuery);
  return (
    <View style={styles.sortMenu}>
      {sortOptions.map((opt, idx) => {
        const isActive = activeSort === opt.value;
        return (
          <Pressable
            key={opt.value}
            onPress={() => onSelect(opt.value)}
            style={[styles.sortMenuItem, idx === sortOptions.length - 1 && { borderBottomWidth: 0 }]}
            hitSlop={HitSlop.around(IconSize.sm)}
            accessibilityRole="radio"
            accessibilityLabel={opt.accessibilityLabel}
            // Radios report through `checked`; VoiceOver only voices
            // `selected` for tab roles, so the active sort was silent.
            accessibilityState={{ checked: isActive }}
          >
            <Text style={[styles.sortMenuItemText, isActive && styles.sortMenuItemTextActive]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              {opt.label}
            </Text>
            {isActive ? <AppIcon concept="check" size={IconSize.sm} color="brand" accessible={false} /> : null}
          </Pressable>
        );
      })}
    </View>
  );
}
