import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import type { InboxTabParamList } from '../types';
import {
  ScreenBoundaryLayout,
  withScreenErrorBoundary,
} from '../../components/ScreenErrorBoundary';

const Stack = createNativeStackNavigator<InboxTabParamList>();

const pushScreenOptions = {
  headerShown: false,
  gestureEnabled: true,
};

/**
 * Per-tab native-stack navigator for the Inbox tab.
 *
 * The inbox list is the root of this stack. Individual conversations
 * (Chat, GroupChat, etc.) live in the root stack because they are
 * reachable from multiple tabs (item detail, profile, push notifications).
 * All screens are lazy-loaded via `getComponent`.
 *
 * The root list is wrapped with ScreenErrorBoundary, the contract the Home,
 * Explore and Profile tab stacks use, so every primary tab root in the app has
 * the same recoverable, screen-attributed fallback.
 */
export function InboxStack() {
  return (
    <Stack.Navigator screenOptions={pushScreenOptions} layout={ScreenBoundaryLayout}>
      <Stack.Screen
        name="Inbox"
        getComponent={withScreenErrorBoundary(
          () => require('../../screens/InboxScreen').default,
          'Inbox',
        )} />
    </Stack.Navigator>
  );
}
