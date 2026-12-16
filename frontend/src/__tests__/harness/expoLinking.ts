import { vi } from 'vitest';

/**
 * Test harness surface for `expo-linking`.
 *
 * Measured reaching React Native: the real package's entry
 * (expo-linking/src/Linking.ts → RNLinking.ts) imports `Linking` from
 * `react-native`, which the test env's react-native surface does not define —
 * any suite whose import graph touches expo-linking failed to collect with
 * "No 'Linking' export is defined on the react-native mock". The graph grew
 * one via navigation/deepLinkGate (the deep-link hold's replay channel),
 * which linking.ts imports, which linking.test.ts imports.
 *
 * The app uses four calls, all recorded here:
 *  - `openURL` — the deep-link replay channel (deepLinkGate's held-link
 *    replay, useDeepLinkAuth's post-login replay).
 *  - `parse`, `getInitialURL`, `addEventListener` — the capture side.
 *
 * `parse` models the shape the capture side reads (the path after the scheme
 * and host, query stripped). Actual OS delivery, universal-link / App Link
 * verification and scheme registration are device behaviour and are not
 * represented here.
 */

export const openURL = vi.fn((_url: string) => Promise.resolve(true));

export const parse = vi.fn((url: string) => {
  const withoutScheme = url
    .replace(/^[^:]+:\/\//, '')
    .replace(/^[^/]+\//, '');
  const path = withoutScheme.split('?')[0];
  return { path, queryParams: {} as Record<string, string> };
});

export const getInitialURL = vi.fn(() => Promise.resolve(null));

export const addEventListener = vi.fn(
  (_type: string, _handler: unknown) => ({ remove: vi.fn() }),
);

export default {
  openURL,
  parse,
  getInitialURL,
  addEventListener,
};
