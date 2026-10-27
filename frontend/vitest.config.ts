import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * Resolution boundary for this test harness, stated in one place.
 *
 * `vi.mock('react-native')` and `resolve.alias` only apply to modules Vitest's
 * own runner resolves. A node_modules dependency left external is loaded
 * through Node's CommonJS or ESM loader, and the `react-native` import inside
 * it therefore bypasses the harness entirely and reaches React Native's real
 * entry - Flow source that Node cannot parse. The failure appears as
 * `SyntaxError: Unexpected token 'typeof'` on the whole test file, with no
 * frame naming the dependency, or as an unresolved `react-native/...` subpath.
 *
 * Alias to a harness file, and the dependency stops being external: it is
 * resolved by Vitest, its React Native import is answered by the harness, and
 * the app code that uses it can be loaded and tested.
 *
 * Every entry below was measured reaching React Native before it was added. The
 * harness files say plainly which part of each library they model and which part
 * only a device can answer. src/__tests__/dependencyResolution.test.ts fails if
 * a new dependency reaches React Native through Node and nothing here covers it.
 */
const harness = (file: string) =>
  fileURLToPath(new URL(`./src/__tests__/harness/${file}`, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      'react-native': 'react-native-web',
      '@expo/vector-icons': harness('expoVectorIcons.tsx'),
      'react-native-svg': harness('reactNativeSvg.tsx'),
      'react-native-gesture-handler': harness('reactNativeGestureHandler.tsx'),
      // Measured through the shared sheet host: BottomSheet reaches the keyboard
      // controller through platform/keyboard/KeyboardProvider and the glass
      // backdrop through components/LiquidGlassBackdrop.
      'react-native-keyboard-controller': harness('reactNativeKeyboardController.tsx'),
      '@callstack/liquid-glass': harness('callstackLiquidGlass.tsx'),
      '@react-navigation/native-stack': harness('reactNavigationNavigators.tsx'),
      '@react-navigation/bottom-tabs': harness('reactNavigationNavigators.tsx'),
      '@react-navigation/native': harness('reactNavigationNative.ts'),
      '@react-navigation/core': harness('reactNavigationCore.ts'),
      '@react-navigation/routers': harness('reactNavigationCore.ts'),
      '@shopify/flash-list': harness('shopifyFlashList.tsx'),
      'expo-video': harness('expoVideo.tsx'),
      'posthog-react-native': harness('posthogReactNative.ts'),
    },
  },
  test: {
    environment: 'node',
    setupFiles: ['./src/__tests__/setup.ts'],
  },
});
