# 14 — Test harness dependency boundary (13 October 2026)

Status: **closed for the failures that were measured; open as a boundary that is
now stated instead of discovered by accident.**

## What was wrong

Four mobile test suites could not run at all, and a fifth reported two failures.
All five looked like application failures. None were.

```
FAIL  src/__tests__/agentStudioResources.test.tsx
FAIL  src/__tests__/coownDossierSheetRegression.test.tsx
FAIL  src/__tests__/iconographySystem.test.tsx
FAIL  src/__tests__/messageBubbleA11y.test.tsx
SyntaxError: Unexpected token 'typeof'
```

A whole test file failed to *collect*, with no frame naming the dependency that
caused it. That absence of a frame is why the problem survived for so long.

## The mechanism, measured

`vi.mock('react-native')` and `resolve.alias` apply only to modules Vitest's own
runner resolves. A `node_modules` dependency left external is loaded by Node's
CommonJS or ESM loader, and the `react-native` import **inside** it bypasses the
harness and reaches `node_modules/react-native/index.js`, which is Flow source
Node cannot parse. `import typeof` at line 27 is the token Node rejects.

Two facts settled it:

- A direct `import('@expo/vector-icons')` from a test file succeeded. The same
  package reached through `AppIcon` failed. The difference was not the package —
  it was which loader resolved its `require('react-native')`.
- `AppIcon` looked innocent until its graph was walked. `AppIcon` →
  `components/common/HouseGlyphs` → `react-native-svg`, a native drawing library
  that cannot load in Node at all. Nine app modules, five third-party
  specifiers, one line of transitive depth.

`test.server.deps.inline` was tried first and had no measurable effect. Inlining
does not change who resolves the require inside a CommonJS dependency. That
attempt is gone from the config rather than left there looking authoritative.

## The rule that follows

A dependency that reaches React Native must be **aliased to a harness surface**.
An aliased dependency is no longer external: Vitest resolves it, its React Native
import is answered by the harness, and the app code that uses it can be loaded.

`frontend/vitest.config.ts` now holds that rule in one place. Each entry is a
package measured reaching React Native through Node before it was added:

| Package | App imports | Why it could not load |
|---|---:|---|
| `@expo/vector-icons` | 623 | `require('react-native')` from its own build |
| `react-native-svg` | 17 | native drawing module; reached through the house glyph set |
| `react-native-gesture-handler` | 80 | `require('react-native')` |
| `@react-navigation/native`, `/native-stack`, `/bottom-tabs`, `/core`, `/routers` | 397 | `require('react-native')` |
| `@shopify/flash-list` | 67 | `require('react-native')` |
| `expo-video` | 11 | imports `react-native/Libraries/Image/resolveAssetSource`, a subpath Node resolves itself |
| `posthog-react-native` | 2 | `require('react-native')` |

The React Native surface itself moved from an anonymous factory inside `vi.mock`
into `src/__tests__/reactNativeTestSurface.ts`, so the harness and anything the
runner loads share one object rather than two that look alike, and the `default`
export that compiled CommonJS interop expects exists. Four members that
third-party code actually calls were missing and are now present:
`PixelRatio.get` (a drawing library failed without it), `AppState` (a session
library), `DeviceEventEmitter` (a dev client), `findNodeHandle` and
`NativeEventEmitter` (native view wrappers).

`src/__tests__/dependencyResolution.test.ts` guards it: it quotes the Flow
syntax out of the installed React Native file, asserts the harness members
libraries call, loads every aliased package, and imports the app modules that
previously could not be imported. Remove an alias or break a surface and a test
fails with the reason in its name.

## What each surface refuses to claim

- **Icons** render as host elements carrying the requested glyph name, size,
  colour and accessibility label. The glyph is a TrueType drawing produced on the
  device; nothing here says anything about it.
- **Gestures**: a detector renders its children so interaction tests can reach
  what is behind the gesture, but no gesture is performed. Node has no gesture
  system. Drawing and chat interaction tests exercise the app's own callbacks.
- **FlashList** renders every item the app asked for. Recycling is exactly what
  cannot be observed here, so no recycling, windowing or scroll performance claim
  is made.
- **Navigation**: a mounted screen is a focused screen, so `useFocusEffect` runs
  its effect on mount and its cleanup on unmount — the contract the app's data
  loading is written against. No stack, transition, header or deep link is
  simulated.
- **SVG** forwards attributes so geometry and accessibility assertions work. It
  rasterises nothing.

## Still unloadable, stated rather than discovered later

`react-native-screens`, `@shopify/react-native-skia`, `react-native-vision-camera`
and its skia/mlkit companions, `@stripe/stripe-react-native`,
`lottie-react-native`, `react-native-keyboard-controller`,
`react-native-nitro-modules`, `react-native-share`, `react-native-shared-hero`,
`@livekit/react-native`, `@livekit/react-native-webrtc`,
`@intercom/intercom-react-native`, `@callstack/liquid-glass`. Separately: the
`expo`, `expo-audio`, `expo-media-library`, `expo-observe`, `expo-screen-capture`
builds import extensionless internal paths (`./ImportMetaRegistry`),
`@expo/metro-runtime` and `@op-engineering/op-sqlite` do the same, and
`@expo-google-fonts/*` require binary font files Node cannot parse.

A test that needs any of those needs a harness surface for it, added with the
same rule: measure first, alias second, state the limit in the file.

## Measured gates for this change

| Gate | Before | After |
|---|---|---|
| `vitest run --dir src` | 151 files passed / 5 failed, 2471 tests passed, 2 failed, 4 suites never collected | **159 files passed, 2553 tests passed, 2 skipped, 0 failed** |
| `tsc --noEmit` | — | exit 0 |
| `lint:design-tokens` | 0 findings | 0 findings |

Removed as part of this: `src/__tests__/diagImport.test.tsx`, a scratch suite
whose job — naming which import failed — is now a guard test with a name.

## Adjacent finding, not fixed here

`npm run check:visual-gates` on the current tree reports **53 P0 violations and
33 P1** (mode: strict, fails on P0), concentrated in app components rather than
in anything this change touched — `[no-hardcoded-color]` in
`src/components/auction/AuctionBidLadderPreview.tsx:142`,
`src/screens/CreateAuctionScreen.tsx:1190`, `src/components/product/ListingQA.tsx`
`[missing-accessibility-role]`, and more. `check:release-config` also still
fails on the `eas.json` placeholder credentials (`EAS_APPLE_ID`,
`EAS_ANDROID_SERVICE_ACCOUNT_KEY_PATH`, bundle identifiers). Both are open,
named items for the next changeset, not passed gates.
