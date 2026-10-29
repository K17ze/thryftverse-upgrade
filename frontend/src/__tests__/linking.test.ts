import { describe, expect, it } from 'vitest';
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
