import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import type { ExploreTabParamList } from '../types';
import {
  ScreenBoundaryLayout,
  withScreenErrorBoundary,
} from '../../components/ScreenErrorBoundary';

const Stack = createNativeStackNavigator<ExploreTabParamList>();

const pushScreenOptions = {
  headerShown: false,
  gestureEnabled: true,
};

// FilterScreen renders its own sheet chrome (overlay, snap points,
// pan-to-dismiss). A native formSheet/modal produced double chrome and two
// competing drag gestures — transparentModal hands the whole presentation
// to the screen's own sheet, matching the root stack's Filter registration.
const filterScreenOptions = {
  presentation: 'transparentModal' as const,
  headerShown: false,
  gestureEnabled: false,
};

/**
 * Per-tab native-stack navigator for the Explore tab.
 *
 * The tab opens on Browse — categories, filters, sorted results, the signal rail,
 * and the entry points into the category tree and saved searches.
 *
 * It used to open on SearchScreen. That screen autofocuses an empty query on
 * mount and renders trending searches and taxonomy chips underneath it, so every
 * arrival at Explore produced a search sheet with recommendations in front of
 * someone who had asked to explore. Search remains available in this tab as a
 * control (BrowseHeader carries it, and UnifiedDiscovery is registered in the
 * root stack); it is no longer the destination the tab exists to reach.
 *
 * 'Browse' stays registered alongside 'Explore' because CategoryDetail pushes it
 * with a category seed — the drill-down contract is unchanged; only the tab's
 * entry point moved off search. Category drill-down, filters and saved searches
 * remain scoped to this tab, and its history is preserved independently of the
 * other tabs. All screens are lazy-loaded via `getComponent`.
 *
 * Every screen here is wrapped with ScreenErrorBoundary, the same contract
 * HomeStack uses: a render failure on one surface shows the recoverable fallback
 * instead of taking the tab's whole stack down.
 */
export function ExploreStack() {
  return (
    <Stack.Navigator screenOptions={pushScreenOptions} layout={ScreenBoundaryLayout}>
      <Stack.Screen
        name="Explore"
        getComponent={withScreenErrorBoundary(
          () => require('../../screens/BrowseScreen').default,
          'Explore',
        )} />
      <Stack.Screen
        name="CategoryDetail"
        getComponent={withScreenErrorBoundary(
          () => require('../../screens/CategoryDetailScreen').default,
          'CategoryDetail',
        )} />
      <Stack.Screen
        name="CategoryTree"
        getComponent={withScreenErrorBoundary(
          () => require('../../screens/CategoryTreeScreen').default,
          'CategoryTree',
        )} />
      <Stack.Screen
        name="Browse"
        getComponent={withScreenErrorBoundary(
          () => require('../../screens/BrowseScreen').default,
          'Browse',
        )} />
      <Stack.Screen name="Filter" getComponent={() => require('../../screens/FilterScreen').default} options={filterScreenOptions} />
      <Stack.Screen
        name="SavedSearches"
        getComponent={withScreenErrorBoundary(
          () => require('../../screens/SavedSearchesScreen').default,
          'SavedSearches',
        )} />
      <Stack.Screen
        name="CollectionDetail"
        getComponent={withScreenErrorBoundary(
          () => require('../../screens/CollectionDetailScreen').default,
          'CollectionDetail',
        )} />
      {/* Discovery surfaces (PulseFeed, Galleria, ConversationalSearch) are
         registered in the root stack only for cross-tab navigation. */}
    </Stack.Navigator>
  );
}
