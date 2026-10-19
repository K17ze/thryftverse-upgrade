import React from 'react';
import { View, Text } from 'react-native';
import { useNavigation } from '@react-navigation/native';

import { AppIconButton } from '../common/AppIconButton';
import type { BrowseStyles } from './browseStyles';
import type { GridDensity } from '../../hooks/browse/useBrowseGridDensity';

interface BrowseHeaderProps {
  styles: BrowseStyles;
  title: string;
  displayCount: number;
  backendLoading: boolean;
  gridDensity: GridDensity;
  onToggleGridDensity: (density: GridDensity) => void;
}

export function BrowseHeader({
  styles,
  title,
  displayCount,
  backendLoading,
  gridDensity,
  onToggleGridDensity }: BrowseHeaderProps) {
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
          <AppIconButton
            name={gridDensity === 'comfortable' ? 'grid-outline' : 'grid'}
            onPress={() => onToggleGridDensity(gridDensity === 'comfortable' ? 'compact' : 'comfortable')}
            accessibilityLabel={gridDensity === 'comfortable' ? 'Switch to compact 3 column grid' : 'Switch to comfortable 2 column grid'}
            selected={true}
          />
          <AppIconButton
            name="search"
            onPress={() => navigation.navigate('UnifiedDiscovery')}
            accessibilityLabel="Search listings"
          />
        </View>
      </View>

    </>
  );
}
