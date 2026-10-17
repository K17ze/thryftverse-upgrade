import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * The Explore tab exists to reach the app's browse features, and a route nobody
 * can navigate to is a feature nobody has. Both halves of that are cheap to
 * break silently — a tab's root screen can be repointed at a search box, and a
 * screen can lose its last entry point in a refactor — so both are asserted here.
 *
 * Measured on 17 October 2026, before the fix this change made: 180 routes were
 * registered across the navigators, and CategoryTree had no call site anywhere in
 * the app while SavedSearches had exactly one, inside VisualSearchScreen. The
 * Explore tab's own root was `SearchScreen`, which autofocuses an empty query on
 * mount and renders trending searches beneath it — so arriving at Explore
 * produced a search sheet with recommendations rather than a browse surface.
 */

const SRC = join(__dirname, '..');
const NAV = join(SRC, 'navigation');

/** Reading source files, not rendering them: this walks the source tree, so it is
 *  given an explicit budget instead of the default per-test timeout. */
const WALK_TIMEOUT_MS = 60_000;

function sourceFiles(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const abs = join(dir, name);
      if (statSync(abs).isDirectory()) walk(abs);
      else if (/\.(ts|tsx)$/.test(name) && !/__tests__|\.test\.|\.spec\./.test(name)) out.push(abs);
    }
  };
  walk(SRC);
  return out;
}

const NAVIGATION_CALL =
  /(navigate|push|replace)\(\s*['"]([A-Za-z]\w*)['"]|navigate\(\s*\{\s*name:\s*['"]([A-Za-z]\w*)['"]|screen:\s*['"]([A-Za-z]\w*)['"]/g;

function read(path: string): string {
  return readFileSync(path, 'utf8');
}

/** Route name -> the navigator files that declare it as a screen. */
function registrations(): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const abs of [
    join(NAV, 'AppNavigator.tsx'),
    join(NAV, 'TabNavigator.tsx'),
    ...readdirSync(join(NAV, 'tabStacks')).map((name) => join(NAV, 'tabStacks', name)),
  ]) {
    if (!/\.(ts|tsx)$/.test(abs)) continue;
    for (const match of read(abs).matchAll(/<(?:Stack|Tab)\.Screen\s+name="([A-Za-z]\w*)"/g)) {
      const rel = relative(SRC, abs).replace(/\\/g, '/');
      if (!map.has(match[1])) map.set(match[1], []);
      map.get(match[1])!.push(rel);
    }
  }
  return map;
}

/** Route name -> files that navigate to it. */
function inbound(): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const abs of sourceFiles()) {
    const rel = relative(SRC, abs).replace(/\\/g, '/');
    const text = read(abs);
    let match: RegExpExecArray | null;
    NAVIGATION_CALL.lastIndex = 0;
    while ((match = NAVIGATION_CALL.exec(text))) {
      const route = match[2] ?? match[3] ?? match[4];
      if (!route) continue;
      if (!map.has(route)) map.set(route, []);
      if (!map.get(route)!.includes(rel)) map.get(route)!.push(rel);
    }
  }
  // A deep link is an entry point a person can actually follow from a share URL.
  const linking = read(join(NAV, 'linking.ts'));
  for (const match of linking.matchAll(/^\s*([A-Za-z]\w*):\s*'[^']*'/gm)) {
    if (!map.has(match[1])) map.set(match[1], []);
    map.get(match[1])!.push('deep link');
  }
  return map;
}

describe('Explore tab: the browse surface, not a search field', () => {
  it('does not open the Explore tab on a search screen', () => {
    const stack = read(join(NAV, 'tabStacks', 'ExploreStack.tsx'));
    const rootScreen = stack.match(/<Stack\.Screen\s*\n?\s*name="Explore"[\s\S]*?\/>/);
    expect(rootScreen, 'the Explore tab must declare a root screen').not.toBeNull();

    const loaded = rootScreen![0];
    expect(loaded, `the Explore tab root loads a search screen: ${loaded.trim()}`).not.toMatch(/screens\/[A-Za-z]*Search/);
    expect(loaded, 'the Explore tab root should be the browse surface').toMatch(/screens\/BrowseScreen/);
  }, WALK_TIMEOUT_MS);

  it('keeps every route the Explore tab declares reachable from somewhere', () => {
    const types = read(join(NAV, 'types.ts'));
    const block = types.match(/export type ExploreTabParamList = \{([\s\S]*?)\n\};/);
    expect(block, 'ExploreTabParamList is not readable').not.toBeNull();
    const declared = [...block![1].matchAll(/^\s*([A-Za-z]\w*):/gm)].map((m) => m[1]);
    expect(declared.length).toBeGreaterThan(4);

    const reached = inbound();
    const stackFile = 'navigation/tabStacks/ExploreStack.tsx';
    const unreachable = declared.filter((route) => {
      const inbound = (reached.get(route) ?? []).filter((file) => file !== stackFile);
      return inbound.length === 0;
    });
    expect(unreachable, `Explore routes with nothing that navigates to them: ${unreachable.join(', ')}`).toEqual([]);
  }, WALK_TIMEOUT_MS);

  it('exposes the category tree and saved searches from the browse surface', () => {
    const browse = read(join(SRC, 'screens', 'BrowseScreen.tsx'));
    expect(browse, 'BrowseScreen does not render the feature entry points').toContain('BrowseExploreEntries');

    const entries = read(join(SRC, 'components', 'browse', 'BrowseExploreEntries.tsx'));
    expect(entries).toMatch(/navigate\('CategoryTree'\)/);
    expect(entries).toMatch(/navigate\('SavedSearches'\)/);

    // Labels come from copy that already exists in every locale, so reaching a
    // feature does not introduce English-only text.
    const dictionary = JSON.parse(read(join(SRC, 'i18n', 'locales', 'en.json'))) as Record<string, any>;
    const strings = dictionary.en ?? dictionary;
    for (const path of [
      ['search', 'sections', 'browseCategories'],
      ['search', 'sections', 'savedSearches'],
      ['filters', 'categoryTreeHint'],
    ]) {
      const value = path.reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], strings);
      expect(typeof value === 'string' && value.length > 0, `unresolvable copy: ${path.join('.')}`).toBe(true);
    }
  }, WALK_TIMEOUT_MS);
});

describe('Primary tab roots survive a render failure', () => {
  it('wraps every tab stack root screen in the screen error boundary', () => {
    const dir = join(NAV, 'tabStacks');
    const unwrapped: string[] = [];
    for (const name of readdirSync(dir)) {
      if (!/Stack\.tsx$/.test(name)) continue;
      const text = read(join(dir, name));
      const root = text.match(/<Stack\.Screen\s+name="([A-Za-z]\w*)"([\s\S]*?)(?:\/>|<\/Stack\.Screen>)/);
      if (!root) continue;
      if (!root[2].includes('withScreenErrorBoundary')) unwrapped.push(`${name}: ${root[1]}`);
    }
    expect(unwrapped, `tab roots with no screen-attributed fallback: ${unwrapped.join(', ')}`).toEqual([]);
  }, WALK_TIMEOUT_MS);
});

describe('Registered routes stay reachable', () => {
  /**
   * Screens the app builds that no navigation and no deep link reaches. Each one
   * is a feature that exists in the product and not in the experience. They are
   * pinned rather than forbidden: a new orphan fails this test, and closing one
   * means editing this list, so the count only moves in the right direction.
   *
   * `Create` is listed because the tab bar's centre button is documented as an
   * action that opens a modal and deliberately never navigates — it is the one
   * entry here that is intentional.
   */
  const KNOWN_ORPHANS = [
    'AIPoweredListing',
    'AccountSettings',
    'AgeVerification',
    'Appeal',
    'BiometricLogin',
    'Create',
    'ExploreCollection',
    'KYCVerification',
    'PosterArchive',
    'SellerVerification',
    'SustainabilityPreferences',
  ].sort();

  it('has no built-and-registered surface beyond the known list of unreachable ones', () => {
    const declared = registrations();
    const reached = inbound();
    const orphans = [...declared.keys()]
      .filter((route) => {
        const declaredIn = declared.get(route)!;
        const inbound = (reached.get(route) ?? []).filter((file) => !declaredIn.includes(file));
        return inbound.length === 0;
      })
      .sort();

    const newlyOrphaned = orphans.filter((route) => !KNOWN_ORPHANS.includes(route));
    const closedOff = KNOWN_ORPHANS.filter((route) => !orphans.includes(route));
    expect(newlyOrphaned, `routes nobody can reach any more: ${newlyOrphaned.join(', ')}`).toEqual([]);
    expect(
      closedOff,
      `${closedOff.join(', ')} became reachable — remove it from KNOWN_ORPHANS so this list stays the truth`,
    ).toEqual([]);
  }, WALK_TIMEOUT_MS);
});
