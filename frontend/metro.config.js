const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
// Shared contracts/domain modules contain no native dependencies. Metro must
// watch them as well as the app so native and browser consume the same code.
config.watchFolders = [...new Set([...(config.watchFolders || []), path.resolve(__dirname, '../packages')])];

// Ensure transitive CJS helpers are resolvable from all packages.
config.resolver = config.resolver || {};
// File-map exclusions must match absolute paths and every descendant. Expo's
// relative native-directory patterns do not match this Windows checkout.
// Native builds remain available to Gradle/Xcode; Metro only needs their JS bridges.
const generatedDirectories = ['android', 'ios', '.expo/types', '.expo/web/cache', '.expo/dev/logs', 'dist', 'coverage'];
const generatedBlockList = generatedDirectories.map((directory) => {
  const escaped = path.resolve(__dirname, directory).split(path.sep)
    .map((segment) => segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[/\\\\]');
  // Expo combines the patterns and requires matching flags with its defaults.
  return new RegExp(`^${escaped}(?:[/\\\\]|$)`);
});
const existingBlockList = config.resolver.blockList;
config.resolver.blockList = [
  ...(Array.isArray(existingBlockList) ? existingBlockList : existingBlockList ? [existingBlockList] : []),
  ...generatedBlockList,
];
config.resolver.extraNodeModules = {
  ...(config.resolver.extraNodeModules || {}),
  tslib: path.resolve(__dirname, 'node_modules/tslib'),
};

// ── inlineRequires — deferred module evaluation for faster cold start ──
// Metro's inlineRequires transform moves each require() from the top of the
// module factory to the first place the binding is used. The module's
// top-level code then runs lazily — only when the first code path that
// needs it executes. This is a TTI lever (not a bundle-size lever): the
// module is still in the bundle, but its side effects and top-level
// computations are deferred.
//
// Expo disables inlineRequires by default (PR #25089 → reverted in #25680)
// because the transform does not respect module side-effects — a module
// that patches globals or registers middleware at top level may be
// evaluated late or never. We opt in with a blockList for known
// side-effect modules, following the 2026 best-practice pattern.
//
// Complementary to React Navigation's getComponent(() => require(...))
// pattern: getComponent defers screen modules; inlineRequires defers the
// non-screen modules (utilities, components, libraries) imported eagerly
// throughout the dependency graph. Together they reduce cold-start
// metroRequire time — a large Android app profiled 2.8s of synchronous
// metroRequire calls that this transform defers.
//
// Sources:
//   https://andrei-calazans.com/posts/2026-06-02-how-metro-inlined-requires-work/
//   https://reactnative.dev/docs/optimizing-javascript-loading
//   https://github.com/expo/expo/pull/25680
config.transformer = config.transformer || {};
config.transformer.getTransformOptions = async () => ({
  transform: {
    experimentalImportSupport: true, // Expo default — enables default/namespace import inlining
    inlineRequires: {
      // Per-file opt-out for modules with required side effects.
      // require() calls inside these files will NOT be inlined.
      // Add modules that mutate globals, register stores/sagas/middleware,
      // or patch prototypes at top level here.
      blockList: {
        // Example (uncomment if a side-effect module breaks):
        // [require.resolve('./src/polyfills/setup.js')]: true,
      },
    },
  },
});

// ── Web shims for native-only modules ────────────────────────────────
// Intercept resolution on web only; native platforms use the real module.
const stripeShimPath = path.resolve(__dirname, 'src/platform/stripe-web-shim.ts');
const opSqliteShimPath = path.resolve(__dirname, 'src/platform/op-sqlite-web-shim.ts');
const defaultResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (platform === 'web') {
    // @stripe/stripe-react-native imports codegenNativeCommands which
    // crashes Metro on web.
    if (moduleName === '@stripe/stripe-react-native') {
      return { type: 'sourceFile', filePath: stripeShimPath };
    }
    // @op-engineering/op-sqlite's web build requires @sqlite.org/sqlite-wasm
    // and a Web Worker. The app's storage layer already guards all access
    // with isDbAvailable() (returns false on web), so the database is never
    // opened in the browser. This shim avoids pulling the wasm worker into
    // the web bundle.
    if (moduleName === '@op-engineering/op-sqlite') {
      return { type: 'sourceFile', filePath: opSqliteShimPath };
    }
  }
  if (defaultResolveRequest) {
    return defaultResolveRequest(context, moduleName, platform);
  }
  // Fallback to Metro's built-in resolvers via context
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
