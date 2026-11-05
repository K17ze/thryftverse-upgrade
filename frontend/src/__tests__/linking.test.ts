import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { linking, rewriteLegacyPath } from '../navigation/linking';

describe('deep-link path rewrites', () => {
  it('rewrites /@{username} share links to the profile resolver route', () => {
    expect(rewriteLegacyPath('@alice_shop')).toBe('user-resolve/alice_shop');
  });

  it('does not rewrite @ handles with extra segments', () => {
    expect(rewriteLegacyPath('@alice/likes')).toBe('@alice/likes');
  });

  it('leaves /u/{userId} and /user/{userId} untouched', () => {
    expect(rewriteLegacyPath('u/user_123')).toBe('u/user_123');
    expect(rewriteLegacyPath('user/user_123')).toBe('user/user_123');
  });

  it('still rewrites the legacy wallet/activity path', () => {
    expect(rewriteLegacyPath('wallet/activity')).toBe('wallet/history');
  });

  it('maps the resolver route in the linking config', () => {
    const screens = linking.config?.screens as Record<string, unknown>;
    expect(screens?.UserProfileResolve).toBe('user-resolve/:username');
  });
});


it('does not expose retired pool or market-wide tape routes', () => {
  const screens = linking.config?.screens as Record<string, unknown>;
  for (const route of ['MarketLedger', 'SyndicatePools', 'SyndicatePoolDetail', 'CreateSyndicatePool']) {
    expect(screens).not.toHaveProperty(route);
  }
});


it('lands retired pool and tape links in the active Co-Own hub', () => {
  for (const path of ['market', 'co-own/pools', 'co-own/pools/create', 'co-own/pools/old-id']) {
    expect(rewriteLegacyPath(path)).toBe('co-own');
  }
  expect(rewriteLegacyPath('co-own/asset-id')).toBe('co-own/asset-id');
});

/**
 * Regression: these seven screens are registered in the ROOT stack, so they
 * must be declared at root level in the linking config. While they were
 * declared inside the Home/Explore tab stacks, every one of these shared
 * links resolved to a navigator that has no such screen and opened nothing.
 *
 * `getStateFromPath` is a deliberate stub in this harness (see
 * src/__tests__/harness/reactNavigationCore.ts), so the invariant asserted
 * here is the one that actually broke: linking entry location versus the
 * navigator that registers the screen.
 */
describe('shared discovery links resolve to registered screens', () => {
  const appNavigator = readFileSync(resolve(__dirname, '../navigation/AppNavigator.tsx'), 'utf8');
  const registered = new Set(
    Array.from(appNavigator.matchAll(/<Stack\.Screen\s+name="([A-Za-z0-9_]+)"/g), (m) => m[1]),
  );
  const rootScreens = (linking.config?.screens ?? {}) as Record<string, unknown>;

  const cases: Array<[screen: string, path: string]> = [
    ['LookDetail', 'looks/:lookId'],
    ['GalleriaCollectionDetail', 'galleria/collections/:collectionId'],
    ['MoodboardHome', 'moodboards'],
    ['YourAlgorithm', 'algorithm'],
    ['PulseFeed', 'pulse'],
    ['Galleria', 'galleria'],
    ['ConversationalSearch', 'ai-search'],
  ];

  for (const [screen, path] of cases) {
    it(`${screen} is registered in the root navigator and declared at root with its path`, () => {
      expect(registered.has(screen)).toBe(true);
      expect(rootScreens[screen]).toBe(path);
    });
  }

  it('does not nest discovery screens under the tab stacks any more', () => {
    const tabs = rootScreens.MainTabs as { screens?: Record<string, { screens?: Record<string, unknown> }> } | undefined;
    const home = tabs?.screens?.Home?.screens ?? {};
    const explore = tabs?.screens?.Explore?.screens ?? {};
    for (const route of ['LookDetail', 'GalleriaCollectionDetail', 'MoodboardHome', 'YourAlgorithm']) {
      expect(home).not.toHaveProperty(route);
    }
    for (const route of ['PulseFeed', 'Galleria', 'ConversationalSearch']) {
      expect(explore).not.toHaveProperty(route);
    }
  });
});
