import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import type { ProfileTabParamList } from '../types';
import {
  ScreenBoundaryLayout,
  withScreenErrorBoundary,
} from '../../components/ScreenErrorBoundary';

const Stack = createNativeStackNavigator<ProfileTabParamList>();

const pushScreenOptions = {
  headerShown: false,
  gestureEnabled: true,
};

/**
 * Per-tab native-stack navigator for the Profile tab.
 *
 * Preserves the Profile tab's navigation history (settings drill-down,
 * followers/following, verification flows) independently of other tabs.
 * All screens are lazy-loaded via `getComponent`.
 *
 * The root screen is wrapped with ScreenErrorBoundary, the contract HomeStack
 * and the root stack already use for primary surfaces. Without it a render
 * failure on the profile surface has no screen-attributed fallback to land on:
 * the failure is reported by the app-level boundary instead, which cannot say
 * which surface broke, and the person has no way back other than closing the
 * app. With it the fallback names the surface and offers Try again / Go back.
 */
export function ProfileStack() {
  return (
    <Stack.Navigator screenOptions={pushScreenOptions} layout={ScreenBoundaryLayout}>
      <Stack.Screen
        name="Profile"
        getComponent={withScreenErrorBoundary(
          () => require('../../screens/MyProfileScreen').default,
          'Profile',
        )} />
    </Stack.Navigator>
  );
}
