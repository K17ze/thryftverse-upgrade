import React from 'react';

/**
 * Test harness surface for the navigators (`@react-navigation/native-stack`,
 * `@react-navigation/bottom-tabs`).
 *
 * The app imports two kinds of thing from these packages: types
 * (`NativeStackScreenProps`, `NativeStackNavigationProp`), which carry no
 * runtime cost, and `createNativeStackNavigator` / `createBottomTabNavigator`,
 * which build a navigator the Node harness has no reason to run. Tests render
 * one screen at a time and pass a navigation object in, which is what the
 * screens themselves ask for.
 *
 * A Navigator here renders its children unchanged. Screen registration, stack
 * behaviour, animations and header configuration are not modelled and are not
 * claimed; those belong to the device.
 */

const navigator = () => ({
  Navigator: ({ children }: { children?: React.ReactNode }) => children ?? null,
  Screen: ({ children }: { children?: React.ReactNode }) => children ?? null,
  Group: ({ children }: { children?: React.ReactNode }) => children ?? null,
});

export const createNativeStackNavigator = navigator;
export const createBottomTabNavigator = () => ({
  ...navigator(),
  Tab: ({ children }: { children?: React.ReactNode }) => children ?? null,
});

export const BottomTabBar = ({ children }: { children?: React.ReactNode }) => children ?? null;
