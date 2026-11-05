import React from 'react';
import { View, Text } from 'react-native';
import { useNavigation } from '@react-navigation/native';

import { AppIconButton } from '../common/AppIconButton';
import { FlagshipNavigationRow } from '../flagship/FlagshipNavigationRow';
import type { BrowseStyles } from './browseStyles';

interface BrowseHeaderProps {
  styles: BrowseStyles;
  title: string;
  displayCount: number;
  backendLoading: boolean;
}

export function BrowseHeader({
  styles,
  title,
  displayCount,
  backendLoading }: BrowseHeaderProps) {
  const navigation = useNavigation<any>();

  return (
    <>
      {/* Search and layout stay reachable while the feed controls scroll. */}
      <View style={styles.header}>
        {/* BrowseScreen is the Explore tab's root screen, where there is nothing
            to go back to and a back button would sit inert in the chrome. It is
            also pushed with a category seed from CategoryDetail, where going back
            is the way out. The control appears only when it can do something. */}
        {navigation.canGoBack() ? (
          <AppIconButton
            name="back"
            onPress={() => navigation.goBack()}
            accessibilityLabel="Go back"
          />
        ) : (
          null
        )}
        <View style={styles.titleContainer}>
          <Text style={styles.hugeTitle} accessibilityRole="header" numberOfLines={2}>{title}</Text>
          <Text style={styles.itemCountText} accessibilityLiveRegion="polite">{backendLoading ? 'Loading…' : `${displayCount} items`}</Text>
        </View>
        <View style={styles.headerActions}>
          {/* Pulse + saved searches are header icons, not menu rows — compact
              buttons beside search. The grid-density toggle is gone: the
              browse grid ships one compact density so a page packs more
              product in. */}
          <AppIconButton
            name="fire"
            variant="outline"
            onPress={() => navigation.navigate('PulseFeed')}
            accessibilityLabel="Pulse feed"
          />
          <AppIconButton
            name="bookmark"
            variant="outline"
            onPress={() => navigation.navigate('SavedSearches')}
            accessibilityLabel="Saved searches"
          />
          <AppIconButton
            name="search"
            onPress={() => navigation.navigate('UnifiedDiscovery')}
            accessibilityLabel="Search listings"
          />
        </View>
      </View>

      {/* The taxonomy index is the fourth thing this header has to reach, and a
          fourth 48pt icon would not fit the existing grammar: four 48pt boxes
          plus 4pt gaps (204pt) against 32pt of horizontal padding and a 44pt
          back control leave the flexing title under 80pt on a 360dp screen —
          less on a 320dp one. It is a full-width labelled row instead, at the
          canonical `Control.row` 48pt height, so the header stays legible and
          the entry stays a real target. */}
      <FlagshipNavigationRow
        title="All categories"
        icon="grid-outline"
        onPress={() => navigation.navigate('CategoryTree')}
        accessibilityLabel="All categories"
        accessibilityHint="Browse the full category tree"
        separator={false}
      />

    </>
  );
}
