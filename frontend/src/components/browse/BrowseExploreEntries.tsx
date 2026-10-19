import React from 'react';
import { View, Text } from 'react-native';
import { useNavigation } from '@react-navigation/native';

import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/designTokens';
// Side-effect import: initializes i18next so the reused copy resolves when this
// row mounts outside the app shell (tests, previews).
import '../../i18n/i18n';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { ThemeColors } from '../../theme/ThemeContext';
import type { BrowseStyles } from './browseStyles';

interface BrowseExploreEntriesProps {
  styles: BrowseStyles;
  colors: ThemeColors;
}

/**
 * Entry points for the two browse features that had no way in.
 *
 * `CategoryTreeScreen` and `SavedSearchesScreen` are fully built and registered
 * in both the Explore tab stack and the root stack, yet a search of every call
 * site found exactly one navigation to either of them in the whole app — a
 * "Saved searches" link inside VisualSearchScreen — and none at all to the
 * category tree. A route nobody can reach is a feature nobody has, which is why
 * the Explore tab opened on a search box instead: the surfaces a browse tab is
 * supposed to lead into were never reachable from it.
 *
 * Copy is reused from the namespaces that already carry these labels in every
 * locale (`search.sections.*`, `filters.categoryTreeHint`). This adds reach to
 * features the app has already committed to, not new copy to translate.
 *
 * Glyphs come from the semantic concept registry ('explore', 'bookmark',
 * 'forward'), not from raw glyph names, so the row resolves through the same
 * outline/filled mapping as the rest of the app.
 */
export function BrowseExploreEntries({ styles, colors }: BrowseExploreEntriesProps) {
  const navigation = useNavigation<any>();
  const { t: searchT } = useAppTranslation('search');
  const { t: filtersT } = useAppTranslation('filters');
  const { t: discoveryT } = useAppTranslation('discovery');

  const entries = [
    {
      key: 'categories',
      concept: 'explore' as const,
      label: searchT('sections.browseCategories'),
      hint: filtersT('categoryTreeHint'),
      testID: 'browse-open-category-tree',
      onPress: () => navigation.navigate('CategoryTree'),
    },
    {
      // PulseFeed is registered + deep-linked but had no in-app entry.
      key: 'pulse',
      concept: 'fire' as const,
      label: discoveryT('modes.pulse'),
      hint: undefined,
      testID: 'browse-open-pulse-feed',
      onPress: () => navigation.navigate('PulseFeed'),
    },
    {
      key: 'saved-searches',
      concept: 'bookmark' as const,
      label: searchT('sections.savedSearches'),
      hint: undefined,
      testID: 'browse-open-saved-searches',
      onPress: () => navigation.navigate('SavedSearches'),
    },
  ];

  return (
    <View style={styles.exploreEntries}>
      {entries.map((entry) => (
        <AnimatedPressable
          key={entry.key}
          testID={entry.testID}
          style={styles.exploreEntry}
          onPress={entry.onPress}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={entry.label}
          accessibilityHint={entry.hint}>
          <AppIcon
            concept={entry.concept}
            size={IconSize.md}
            color="textPrimary"
            accessible={false}
          />
          <View style={{ flex: 1 }}>
            <Text style={styles.exploreEntryLabel}>{entry.label}</Text>
          </View>
          <AppIcon concept="forward" size={IconSize.sm} color="textMuted" accessible={false} />
        </AnimatedPressable>
      ))}
    </View>
  );
}
