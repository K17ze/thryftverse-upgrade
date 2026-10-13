import React from 'react';
import { vi } from 'vitest';

/**
 * Test harness surface for `@react-navigation/native`.
 *
 * Why it exists: the real package reaches React Native through its own module
 * loader and cannot be loaded in Node at all, so every test that imports a
 * component using `useNavigation` fails before a single assertion runs.
 *
 * What it is: the behaviour a single-screen test needs, kept honest. A mounted
 * component is a focused screen, so `useFocusEffect` runs its effect on mount
 * and runs the cleanup on unmount - that is the contract the app's data
 * loading relies on, and it is the contract these tests are about. Navigation
 * calls are recorded so a test can assert what the app asked for instead of
 * what a stack really did; nothing here pretends to be a navigator, and no
 * transition, stack behaviour or deep-link parsing is verified by it.
 */

export const createNavigationRecorder = () => ({
  navigate: vi.fn(),
  push: vi.fn(),
  pop: vi.fn(),
  goBack: vi.fn(),
  popToTop: vi.fn(),
  reset: vi.fn(),
  dispatch: vi.fn(),
  setOptions: vi.fn(),
  setParams: vi.fn(),
  getState: vi.fn(() => ({ index: 0, routes: [] })),
  canGoBack: vi.fn(() => true),
  isFocused: vi.fn(() => true),
  addListener: vi.fn(() => ({ unsubscribe: () => {} })),
  addListeners: vi.fn(() => ({ unsubscribe: () => {} })),
  removeListener: vi.fn(),
});

const navigationRef = React.createRef<{ current: ReturnType<typeof createNavigationRecorder> }>();

const getNavigation = () => {
  if (!navigationRef.current) {
    const holder = { current: createNavigationRecorder() };
    navigationRef.current = holder;
  }
  return navigationRef.current.current;
};

export const useNavigation = () => getNavigation();
export const useRoute = () => ({ key: 'harness-route', name: 'HarnessScreen', params: {} });
export const useIsFocused = () => true;
export const useScrollToTop = (_ref: unknown) => {};
export const usePreventRemove = (_enabled: boolean, _callback: () => void) => {};

/**
 * A mounted screen is a focused screen here. The effect callback is invoked on
 * mount and any cleanup it returns is invoked on unmount, matching the shape of
 * the real hook's contract without a navigation state behind it.
 */
export const useFocusEffect = (effect: () => void | (() => void)) => {
  React.useEffect(() => effect(), [effect]);
};

export const NavigationContainer = ({ children }: { children?: React.ReactNode }) => children ?? null;

export const NavigationContainerRefContext = React.createContext<unknown>(null);
export const ThemeContext = React.createContext<unknown>(undefined);
export const DefaultTheme = { colors: {} };
export const DarkTheme = { colors: {} };

export const CommonActions = {
  navigate: vi.fn((name: string, params?: unknown) => ({ type: 'NAVIGATE', payload: { name, params } })),
  back: vi.fn(() => ({ type: 'GO_BACK' })),
  reset: vi.fn(() => ({ type: 'RESET' })),
  setParams: vi.fn(() => ({ type: 'SET_PARAMS' })),
};

export const createNavigationContainerRef = () => createNavigationRecorder();
