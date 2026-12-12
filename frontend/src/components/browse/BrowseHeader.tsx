import React from 'react';
import { View, Text } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { AppIconButton } from '../common/AppIconButton';
import { useAppTheme } from '../../theme/ThemeContext';
import { Radius } from '../../theme/designTokens';
import { useSavedSearchAlerts } from '../../hooks/useSavedSearchAlerts';
// Side-effect import: initializes i18next so namespaced copy resolves even
// when this view mounts outside the app shell (tests, previews).
import '../../i18n/i18n';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { BrowseStyles } from './browseStyles';

interface BrowseHeaderProps {
  styles: BrowseStyles;
  title: string;
  displayCount: number;
  backendLoading: boolean;
}

/**
 * Browse's title row. One heading, one count, three icon actions — the page's
 * only chrome block. The full-width "All categories" disclosure band that used
 * to sit beneath it restated the heading and reserved 56pt of the first
 * viewport before any result; the category tree now lives as the first chip of
 * the refinement rail (BrowseFilterBar), which shares this row's page rail.
 */
export function BrowseHeader({
  styles,
  title,
  displayCount,
  backendLoading }: BrowseHeaderProps) {
  const navigation = useNavigation<any>();
  const { t } = useAppTranslation('browse');
  /* A count is only said when there is something to count. With nothing on the
     page the line read "0 shown" directly above the surface that already explains
     why — a failed fetch, or no listings matching — which is a number stating a
     fact the page has just stated in words. While loading, the count would be a
     partial reading presented as a total. The old "Loading…" placeholder is gone
     for the same reason the count is gated: it was a label in a count slot, and
     the loading state already has a shape of its own in the grid skeleton
     (eBay browse rule — a blank slot renders nothing, never a placeholder label). */
  const showCount = !backendLoading && displayCount > 0;

  return (
    <View style={styles.header}>
      {/* BrowseScreen is the Explore tab's root screen, where there is nothing
          to go back to and a back button would sit inert in the chrome. It is
          also pushed with a category seed from CategoryDetail, where going back
          is the way out. The control appears only when it can do something. */}
      {navigation.canGoBack() ? (
        <AppIconButton
          name="back"
          onPress={() => navigation.goBack()}
          accessibilityLabel={t('common:accessibility.goBack')}
        />
      ) : (
        null
      )}
      <View style={styles.titleContainer}>
        <Text style={styles.hugeTitle} accessibilityRole="header" numberOfLines={1}>{title}</Text>
        {showCount ? (
          <Text style={styles.itemCountText} accessibilityLiveRegion="polite">{t('header.shown', { count: displayCount })}</Text>
        ) : null}
      </View>
      <View style={styles.headerActions}>
        {/* Pulse + saved searches are header icons, not menu rows — compact
            buttons beside search. The grid-density toggle is gone: the
            browse grid ships one compact density so a page packs more
            product in. */}
        <AppIconButton
          name="fire"
          onPress={() => navigation.navigate('PulseFeed')}
          accessibilityLabel={t('header.pulseFeedA11y')}
        />
        {/* Depop DEP-053: the saved-search toolbar affordance carries a
            highlight dot when a saved search has new matches — the same
            "N new" signal the SavedSearchesScreen rows badge. */}
        <SavedSearchAlertDot>
          <AppIconButton
            name="bookmark"
            onPress={() => navigation.navigate('SavedSearches')}
            accessibilityLabel={t('header.savedSearchesA11y')}
          />
        </SavedSearchAlertDot>
        <AppIconButton
          name="search"
          onPress={() => navigation.navigate('UnifiedDiscovery')}
          accessibilityLabel={t('header.searchA11y')}
        />
      </View>
    </View>
  );
}

/**
 * Wraps the saved-searches entry point with Depop DEP-053's
 * `savedSearchHighlight` affordance: a small brand dot while any alert-enabled
 * saved search has new matches. The dot is decorative — the button's
 * accessibility label stays "Saved searches" (the count itself is announced on
 * the SavedSearchesScreen rows, which is the detail surface).
 */
function SavedSearchAlertDot({ children }: { children: React.ReactNode }) {
  const { colors } = useAppTheme();
  const alertResults = useSavedSearchAlerts();
  const hasNew = alertResults.some((r) => r.newMatches > 0);
  return (
    <View>
      {children}
      {hasNew ? (
        <View
          pointerEvents="none"
          accessible={false}
          style={{
            position: 'absolute',
            top: 4,
            right: 4,
            width: 8,
            height: 8,
            borderRadius: Radius.sm,
            backgroundColor: colors.brand,
            borderWidth: 1.5,
            borderColor: colors.background,
          }}
        />
      ) : null}
    </View>
  );
}
