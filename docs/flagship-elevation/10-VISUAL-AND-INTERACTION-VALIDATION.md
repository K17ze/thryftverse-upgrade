# Validation evidence — current checkpoint

| Check | Result | Evidence |
|---|---|---|
| Creator tests | PASS: 167 tests, 14 files | `npx vitest run src/creator src/__tests__/creatorStudioContract.test.ts --maxWorkers=2` |
| Focused lint | PASS: changed app/test files; module scope 0 errors, one existing max-lines warning | ESLint on changed persistence, state and retry files |
| TypeScript | PASS: final frontend and backend reruns | `npm run typecheck` in frontend |
| Android development bundle | PASS: 53,983,662 bytes | `.flagship/oct13-native/android-development.bundle`; Metro processed 6,505 modules |
| Backend render/coverage tests | PASS: 103 tests, 4 files | Composition image pixels, receipt binding, video argument regressions and publication failure propagation; remote/storage adapters are controlled |
| Android debug APK | BUILD SUCCESSFUL, 1,051 tasks, 19m 59s | arm64-v8a; 190,549,050 bytes; SHA256 B820708F41CAE851D0517833D8ED9A73376C1465159D9CBC076B0E7779BA8630; not installed/accepted |
| Reference import | Observed controlled PNG in Snapchat editor | `snapchat-probe-preview.png` |
| Native Thryft modified screen | NOT VERIFIED | Installed app reached development launcher, not changed composer |
| Before/after visual delta | NOT ESTABLISHED | No valid changed-screen capture pair |
| Live backend | NOT VERIFIED | Latest engine unavailable and health request refused |
| iOS | NOT VERIFIED | No device/simulator evidence |

ADB connectivity changed during probing. MIUI emitted a theme-compatibility warning during hierarchy dumping but still produced XML; it is not by itself proof of an application fault. Gallery captures containing personal media must not be committed. A black capture is not useful native evidence.

Separate tracked ADB forwarding succeeded, and Metro `/status` returned 200 `packager-status:running`. Automatic review rejected development-client URI launches with only `blocked by policy`; no changed-screen render is claimed. Bundling confirms transformation, not native runtime capability or release performance.

Export regressions execute the actual JS renderer with controlled Skia/filesystem adapters. Server image regressions use real Sharp PNG/JPEG compositing and assert alpha-mask pixels. These prove their respective contracts, not native GPU pixels, real network finalization, publication transactions or device performance. Final type/bundle results are recorded in the implementation log.
