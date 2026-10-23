import { createRequire } from 'node:module';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Guards the native dependency contract that the Android build enforces, so a
 * mismatch is reported by a 50 ms test instead of by Gradle after a two and a
 * half minute build.
 *
 * Measured on 2026-10-21, not recalled: `:app:assembleDebug` failed at
 * `:react-native-reanimated:assertWorkletsVersionTask` with
 *
 *   Your installed version of Worklets (0.10.4) is not compatible with
 *   installed version of Reanimated (4.7.1).
 *
 * `react-native-reanimated` and `react-native-worklets` are a coupled pair: the
 * Reanimated package declares which Worklets minors it can run against, and its
 * own Gradle task refuses the build when the installed pair disagrees. Both were
 * declared in `package.json` with caret ranges (`^4.5.1`, `^0.10.1`), so a fresh
 * resolution moved Reanimated to 4.7.1 - whose Worklets requirement is `0.13.x` -
 * while Worklets stayed on 0.10.x. A range on a coupled pair lets the two halves
 * drift apart, which is the defect this file exists to catch.
 *
 * The first assertion does not restate the rule. It calls the same module the
 * Gradle task runs, `react-native-reanimated/scripts/validate-worklets-version.js`
 * (wired to the task through `validateWorkletsBuildResult` in
 * `android/build.gradle.kts`), so the JS gate and the native gate cannot
 * disagree about a pairing.
 *
 * The second assertion holds the pair to the version matrix the Expo SDK
 * publishes in `expo/bundledNativeModules.json`. `npx expo install --check`
 * compares against the same file and reported both entries as wrong before the
 * fix; the SDK's matrix is the compatibility contract for an Expo app, because
 * the other native modules in the build were compiled against it.
 */

const require = createRequire(import.meta.url);

type PackageManifest = {
  name?: string;
  version?: string;
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
};

const readManifest = (specifier: string): { dir: string; manifest: PackageManifest } => {
  const dir = dirname(require.resolve(`${specifier}/package.json`));
  return { dir, manifest: JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as PackageManifest };
};

const readJson = <T>(absolutePath: string): T =>
  JSON.parse(readFileSync(absolutePath, 'utf8')) as T;

const appManifest = readJson<PackageManifest>(join(process.cwd(), 'package.json'));

/** The two packages Reanimated's own validator couples together. */
const COUPLED_PAIR = ['react-native-reanimated', 'react-native-worklets'] as const;

/** Native modules whose install script produces a file the Gradle build reads. */
const POSTINSTALL_ARTIFACTS = [
  {
    package: '@shopify/react-native-skia',
    // scripts/install-libs.js copies the per-ABI Skia static libraries out of
    // react-native-skia-android into libs/android. android/build.gradle reads
    // that directory as `jniLibs { srcDirs += [skiaLibsPath] }` (:187) and as
    // `-DSKIA_LIBS_PATH=${skiaLibsPath}` (:169), so an unrun postinstall leaves
    // the native module compiling against an empty library path.
    artifact: 'libs/android',
  },
] as const;

describe('native module pairing contract', () => {
  it("satisfies Reanimated's own worklets rule, by calling its own validator", () => {
    const { dir, manifest } = readManifest('react-native-reanimated');
    const reanimatedVersion = manifest.version;
    expect(reanimatedVersion).toBeTypeOf('string');

    // Loaded through Node's own require rather than Vitest's transform, because
    // the module is CommonJS and pulls semver subpaths from Reanimated's own
    // node_modules - the same resolution the Gradle task performs.
    const validateWorkletsVersion = require(join(dir, 'scripts', 'validate-worklets-version.js')) as (
      version: string,
    ) => { ok: boolean; message?: string };

    const result = validateWorkletsVersion(reanimatedVersion as string);

    // The message is Reanimated's own sentence, so a failure names the installed
    // pair and the range that was expected instead of only reporting `false`.
    expect(result.message ?? 'compatible').toBe('compatible');
    expect(result.ok).toBe(true);
  });

  it('applies a real rule, rather than the validator bailing out with nothing to check', () => {
    const { dir, manifest } = readManifest('react-native-reanimated');
    const compatibility = readJson<{
      fabric: Record<string, Record<string, string[]>>;
    }>(join(dir, 'compatibility.json'));

    // validate-worklets-version.js returns `{ ok: true }` without checking
    // anything when no key in this table matches the installed Reanimated
    // (its `supportedWorkletsVersions.length === 0` branch). That escape hatch
    // would make the assertion above pass vacuously, so this test proves the
    // table carries a live entry for the installed minor and that the entry's
    // range is the one the installed Worklets actually satisfies.
    const [major, minor] = (manifest.version as string).split('.');
    const key = `${major}.${minor}.x`;
    const entry = compatibility.fabric[key];

    expect(entry, `compatibility.json has no fabric entry for ${key}`).toBeTypeOf('object');

    const supportedRanges = entry['react-native-worklets'];
    expect(supportedRanges, `${key} declares no worklets range`).toBeInstanceOf(Array);
    expect(supportedRanges.length).toBeGreaterThan(0);

    const installedWorklets = readManifest('react-native-worklets').manifest.version as string;
    const [wMajor, wMinor] = installedWorklets.split('.');
    const installedLine = `${wMajor}.${wMinor}.x`;

    expect(
      supportedRanges,
      `installed worklets ${installedWorklets} is not in ${key}'s ranges`,
    ).toContain(installedLine);
  });

  it('holds the coupled pair to the version matrix the Expo SDK publishes', () => {
    const published = readJson<Record<string, string>>(
      require.resolve('expo/bundledNativeModules.json'),
    );

    for (const name of COUPLED_PAIR) {
      const installed = readManifest(name).manifest.version;
      const expected = published[name];

      // Both halves of the matrix must exist; a renamed key would otherwise make
      // this loop silently assert nothing.
      expect(expected, `${name} is absent from expo/bundledNativeModules.json`).toBeTypeOf('string');
      expect(installed, `${name} installed version`).toBe(expected);
    }
  });

  it('declares the coupled pair exactly, so the halves cannot drift apart', () => {
    for (const name of COUPLED_PAIR) {
      const declared = appManifest.dependencies?.[name];

      expect(declared, `${name} is not a direct dependency`).toBeTypeOf('string');
      // A caret, tilde or comparator re-opens the drift that broke the build: a
      // fresh resolution may then pick a Reanimated whose Worklets requirement
      // the pinned half does not meet.
      expect(declared, `${name} must be pinned exactly`).toMatch(/^\d+\.\d+\.\d+$/);
    }
  });

  it('installs the native artifacts the build reads, rather than only the packages', () => {
    for (const { package: name, artifact } of POSTINSTALL_ARTIFACTS) {
      const dir = dirname(require.resolve(`${name}/package.json`));
      const artifactPath = join(dir, artifact);

      // Measured before the fix: the directory existed but was empty, because
      // pnpm had skipped the postinstall and `libs/` is created by the script.
      const populated = existsSync(artifactPath) && readdirSync(artifactPath).length > 0;

      expect(
        populated,
        `${name}/${artifact} is empty - its install script did not run, so the native build has no libraries to link`,
      ).toBe(true);
    }
  });

  it('runs the install scripts those artifacts depend on, by name', () => {
    // pnpm reads `allowBuilds` from pnpm-workspace.yaml. Measured on
    // 2026-10-21: the file shipped with the literal placeholder text
    // "set this to true or false" as each value, so all three scripts were
    // skipped and `pnpm install` exited 1 with ERR_PNPM_IGNORED_BUILDS.
    const workspace = readFileSync(join(process.cwd(), 'pnpm-workspace.yaml'), 'utf8');

    for (const name of ['@shopify/react-native-skia', 'esbuild', '@sentry/cli']) {
      expect(workspace, `${name} must be allowed to run its install script`).toMatch(
        new RegExp(`['"]?${name.replace(/[/@]/g, (c) => `\\${c}`)}['"]?:\\s*true`),
      );
    }
  });
});
