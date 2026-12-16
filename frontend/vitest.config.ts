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
      // Measured 2026-12-16: expo-linking's entry imports `Linking` from
      // react-native (RNLinking.ts), which the test surface does not define.
      // The graph reached it via navigation/deepLinkGate → linking.ts →
      // linking.test.ts; the alias keeps the deep-link replay channel
      // observable instead of uncollectable.
      'expo-linking': harness('expoLinking.ts'),
      // Measured 2026-12-16: the wallet ledger CSV export's share chain
      // (components/wallet/WalletTransactionHistory.tsx →
      // services/walletLedgerExport.ts) reaches React Native through both
      // packages — expo-file-system/legacy's FileSystem module and
      // react-native-share's component entry — so every suite that renders
      // the transaction history failed to collect. The aliases keep the
      // export importable; suites that assert on the export mock the
      // modules per-test, as the wallet export's tests do.
      'expo-file-system/legacy': harness('expoFileSystemLegacy.ts'),
      'react-native-share': harness('reactNativeShare.ts'),
    },
  },
  test: {
    environment: 'node',
    setupFiles: ['./src/__tests__/setup.ts'],
    // Whole-tree contract readers (controlBox, buttonBox, shapeRole, brand,
    // stickerCard parity, taxonomy) read and parse src/ on every run. Alone
    // they finish in 1–7s; under full-suite load they slow 3–5×. Measured:
    // 2026-11-02 — 10/10 full-suite failures were "Test timed out in 5000ms"
    // (10/10 pass alone); 2026-11-03 — brandContract took 24.3s under a
    // 519-file run after passing alone in 5.4s. Ceiling sits above the worst
    // measured contention case, not open-ended: a real assertion still fails
    // on its own terms, and a test needing more than 45s is a test bug.
    testTimeout: 45000,
    hookTimeout: 45000,
  },
});
