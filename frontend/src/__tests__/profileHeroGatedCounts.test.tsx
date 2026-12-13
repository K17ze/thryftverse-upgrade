import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';
import { ProfileHero } from '../components/profile/ProfileHero';
import type { PublicProfileStats, PublicProfileViewer } from '../services/profileApi';

// i18n initialises on import (expo-localization is mocked in setup.ts);
// the real 'profile' namespace resource drives the rendered copy.
import '../i18n/i18n';

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({
    colors: {
      background: '#FFFFFF',
      surfaceAlt: '#F5F5F5',
      border: '#DDDDDD',
      borderSubtle: '#E5E5E5',
      textPrimary: '#111111',
      textSecondary: '#666666',
      textMuted: '#999999',
      textInverse: '#FFFFFF',
      brand: '#0A66C2',
      successText: '#1A7F37',
      ratingStar: '#D49454',
    },
    isDark: false,
  }),
}));
vi.mock('expo-linear-gradient', () => {
  const React = require('react');
  return {
    LinearGradient: (props: Record<string, unknown>) =>
      React.createElement('LinearGradient', props),
  };
});
vi.mock('../components/flagship', () => {
  const React = require('react');
  return {
    FlagshipProfileMedia: (props: Record<string, unknown>) =>
      React.createElement('FlagshipProfileMedia', props),
  };
});
vi.mock('../components/CachedImage', () => {
  const React = require('react');
  return {
    CachedImage: (props: Record<string, unknown>) =>
      React.createElement('CachedImage', props),
  };
});
vi.mock('../hooks/useReducedMotion', () => ({ useReducedMotion: () => false }));
vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({ light: vi.fn(), medium: vi.fn(), heavy: vi.fn(), selection: vi.fn() }),
}));

const BASE_STATS: PublicProfileStats = {
  activeListingCount: 12,
  soldListingCount: 47,
  publishedLookCount: 3,
  followerCount: 210,
  followingCount: 87,
  reviewCount: 23,
  ratingAverage: 4.8,
};

/** The aggregate's gated projection: social counts zeroed for a non-follower. */
const GATED_STATS: PublicProfileStats = {
  ...BASE_STATS,
  publishedLookCount: 0,
  followerCount: 0,
  followingCount: 0,
};

function viewer(overrides: Partial<PublicProfileViewer> = {}): PublicProfileViewer {
  return {
    isSelf: false,
    isFollowing: false,
    isBlocked: false,
    isBlockedByTarget: false,
    canMessage: true,
    ...overrides,
  };
}

function renderHero(props: Partial<React.ComponentProps<typeof ProfileHero>> = {}) {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(
      <ProfileHero
        targetProfile={{ username: 'sellerone', displayName: 'Seller One', createdAt: '2024-06-01T00:00:00Z' }}
        displayUsername="sellerone"
        displayCover=""
        viewer={viewer()}
        stats={BASE_STATS}
        activeCount={BASE_STATS.activeListingCount}
        soldCount={BASE_STATS.soldListingCount}
        memberSince="June 2024"
        followPending={false}
        isBlocked={false}
        scrollY={{ value: 0 } as never}
        reducedMotion
        onFollowToggle={() => {}}
        onMessage={() => {}}
        onMore={() => {}}
        onOpenConnections={() => {}}
        onTabSelect={() => {}}
        onShopSegmentSelect={() => {}}
        {...props}
      />,
    );
  });
  return renderer;
}

function allText(renderer: TestRenderer.ReactTestRenderer): string[] {
  return renderer.root
    .findAll((node) => String(node.type) === 'Text')
    .flatMap((n) => {
      const children = n.props.children;
      if (typeof children === 'string') return [children];
      if (Array.isArray(children)) {
        const joined = children
          .filter((c): c is string | number => typeof c === 'string' || typeof c === 'number')
          .join('');
        return joined ? [joined] : [];
      }
      return [];
    });
}

function findByA11yLabel(renderer: TestRenderer.ReactTestRenderer, label: string) {
  // RN-web forwards accessibilityLabel to the host element, so both the
  // composite and the host child carry it — keep only the outermost match.
  return renderer.root.findAll(
    (node) =>
      node.props.accessibilityLabel === label &&
      !(node.parent && node.parent.props?.accessibilityLabel === label),
  );
}

describe('ProfileHero gated follower count (private profile, non-follower)', () => {
  it('renders a dash — never a factual zero — for a withheld follower count', () => {
    const renderer = renderHero({
      viewer: viewer({ canViewSocialContent: false }),
      stats: GATED_STATS,
    });
    const texts = allText(renderer);
    expect(texts).toContain('—');
    expect(texts).not.toContain('0');
    act(() => renderer.unmount());
  });

  it('carries no count and no connections affordance in the gated stat accessibility', () => {
    const renderer = renderHero({
      viewer: viewer({ canViewSocialContent: false }),
      stats: GATED_STATS,
    });
    // The factual-zero label and the "view followers" action claim are gone.
    expect(findByA11yLabel(renderer, '0 followers — view followers')).toHaveLength(0);
    expect(
      renderer.root.findAll(
        (node) =>
          typeof node.props.accessibilityLabel === 'string' &&
          /view followers/.test(node.props.accessibilityLabel),
      ),
    ).toHaveLength(0);
    // The withheld stat is information, not a control: labelled, inert.
    const gatedStat = findByA11yLabel(renderer, 'followers');
    expect(gatedStat).toHaveLength(1);
    expect(gatedStat[0].props.onPress).toBeUndefined();
    act(() => renderer.unmount());
  });

  it('renders the dash when the stats projection is missing (unknown, not zero)', () => {
    const renderer = renderHero({ stats: null });
    const texts = allText(renderer);
    expect(texts).toContain('—');
    expect(texts).not.toContain('0');
    act(() => renderer.unmount());
  });

  it('does not fire the gate on a legacy payload without the canViewSocialContent flag', () => {
    // The flag has always shipped with the aggregate; an absent flag is an
    // older cached payload whose counts were never zeroed — render them.
    const legacyViewer: PublicProfileViewer = {
      isSelf: false,
      isFollowing: false,
      isBlocked: false,
      isBlockedByTarget: false,
      canMessage: true,
    };
    const renderer = renderHero({ viewer: legacyViewer });
    const texts = allText(renderer);
    expect(texts).toContain('210');
    expect(texts).not.toContain('—');
    act(() => renderer.unmount());
  });
});

describe('ProfileHero ungated follower count (public profile / follower)', () => {
  it('renders the real count and keeps the connections entry point', () => {
    const onOpenConnections = vi.fn();
    const renderer = renderHero({
      viewer: viewer({ canViewSocialContent: true }),
      onOpenConnections,
    });
    expect(allText(renderer)).toContain('210');
    const followers = findByA11yLabel(renderer, '210 followers — view followers')[0];
    expect(followers).toBeDefined();
    act(() => followers.props.onPress());
    expect(onOpenConnections).toHaveBeenCalledWith('followers');
    act(() => renderer.unmount());
  });

  it('renders the real count for a follower of a private profile', () => {
    // A follower of a private profile sees the real counts — the gate is
    // about the follow edge, not the profile privacy alone.
    const renderer = renderHero({
      viewer: viewer({ isFollowing: true, canViewSocialContent: true }),
      stats: { ...BASE_STATS, followerCount: 1 },
    });
    expect(allText(renderer)).toContain('1');
    act(() => renderer.unmount());
  });
});