import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Guards the boundary that five test suites failed on, so it cannot return
 * silently when a dependency is added, upgraded, or a new component starts
 * importing something Node cannot load.
 *
 * The mechanism, measured rather than assumed: this harness resolves
 * `react-native` to the test surface in reactNativeTestSurface.ts. That
 * resolution only applies to modules Vitest's runner resolves. A node_modules
 * dependency left external is loaded by Node's own loader, and its internal
 * `react-native` import then reaches React Native's real entry, which is Flow
 * source Node cannot parse. The whole test file fails to collect, reported as
 * `SyntaxError: Unexpected token 'typeof'` with no frames naming the package
 * that caused it - which is how four suites sat broken while looking like
 * application failures.
 *
 * frontend/vitest.config.ts answers that by aliasing those dependencies to the
 * harness surfaces under src/__tests__/harness/. Each entry there was measured
 * reaching React Native through Node before it was added.
 */

const harnessProvides = [
  '@expo/vector-icons',
  'react-native-svg',
  'react-native-gesture-handler',
  'react-native-keyboard-controller',
  '@callstack/liquid-glass',
  '@react-navigation/native',
  '@react-navigation/native-stack',
  '@react-navigation/bottom-tabs',
  '@react-navigation/core',
  '@react-navigation/routers',
  '@shopify/flash-list',
  'expo-video',
  'posthog-react-native',
  'expo-linking',
  // Measured 2026-12-16: the wallet ledger CSV export's share chain
  // (WalletTransactionHistory → services/walletLedgerExport) reaches React
  // Native through both — the FileSystem module and react-native-share's
  // component entry — which broke every suite rendering the history list.
  'expo-file-system/legacy',
  'react-native-share',
];

/**
 * Product code that could not be imported at all while the boundary was
 * unhandled. These are the modules the affected suites render.
 */
const appCodeThatMustBeReachable = [
  '../components/common/AppIcon',
  '../components/common/AppIconButton',
  '../components/SwipeableMessage',
  '../components/coown/asset-detail/CoOwnDossierRibbon',
  '../components/agents/AgentStudioAgentsSection',
  '../hooks/useAgentStudioResources',
  // The shared sheet hosts: every surface that presents a bottom sheet renders
  // through these, so a suite that asserts on a sheet must be able to load them.
  '../components/BottomSheet',
  '../components/sheets/ActionSheet',
];

describe('test harness dependency boundary', () => {
  it('names the real cause: the react-native entry is Flow source', () => {
    const require = createRequire(import.meta.url);
    const entry = readFileSync(require.resolve('react-native'), 'utf8');

    // The exact syntax Node rejects, quoted from the file that contains it.
    expect(entry).toMatch(/import typeof /);
  });

  it('keeps the harness surface complete for the calls libraries make', async () => {
    const reactNative = await import('react-native');

    // Each of these was a real load failure measured against this harness:
    // a missing PixelRatio.get broke a drawing library, a missing AppState
    // broke a session library, a missing DeviceEventEmitter broke a dev
    // client, and a missing findNodeHandle broke a native view wrapper.
    expect(reactNative.Platform.OS).toBe('ios');
    expect(reactNative.PixelRatio.get()).toBe(3);
    expect(reactNative.AppState.currentState).toBe('active');
    expect(reactNative.DeviceEventEmitter.listenerCount('harness-event')).toBe(0);
    expect(typeof reactNative.findNodeHandle).toBe('function');
    expect(typeof reactNative.NativeEventEmitter).toBe('function');
  });

  it.each(harnessProvides)(
    'provides %s without reaching React Native through Node',
    async (name) => {
      await expect(import(name)).resolves.toBeDefined();
    },
  );

  it.each(appCodeThatMustBeReachable)(
    'renders %s in a test',
    async (modulePath) => {
      const module = await import(modulePath);
      expect(Object.keys(module).length).toBeGreaterThan(0);
    },
  );
});
