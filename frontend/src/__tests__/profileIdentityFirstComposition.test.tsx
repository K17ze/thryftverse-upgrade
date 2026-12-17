/**
 * Identity-first profile composition (2026-12-15 visual upgrade).
 *
 * The public hero used to open with three numbers: the stats seam row sat
 * between the cover and the seller's name, so the first content band was
 * instrumentation, not identity. The rebuild moves the name + handle beside
 * the avatar (the seam MyProfileIdentityHero already shipped) and recedes the
 * stats row below it — both heroes now publish one composition.
 *
 * Grounding: Depop `avatar_large`/`profile_image_large_size` = 100dp from the
 * repo's decoded resources.arsc evidence; fresh REA class reads were
 * unavailable this session (JADX inventory bug on Depop, obfuscated
 * Instagram class names) and the degradation is recorded in ProfileHero.
 *
 * These assertions are about document order and gated honesty — the two
 * observable properties of the rebuild — not about style names.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';
import { ProfileHero } from '../components/profile/ProfileHero';
import { MyProfileIdentityHero } from '../components/profile/MyProfileIdentityHero';
import type { PublicProfileStats, PublicProfileViewer } from '../services/profileApi';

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
vi.mock('../hooks/useSafeOpenURL', () => ({
  useSafeOpenURL: () => () => {},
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

function renderPublicHero(props: Partial<React.ComponentProps<typeof ProfileHero>> = {}) {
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

/** Flat list of rendered text strings in document (depth-first) order. */
function textOrder(renderer: TestRenderer.ReactTestRenderer): string[] {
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

function firstIndex(list: string[], needle: string): number {
  return list.findIndex((text) => text.includes(needle));
}

function renderOwner(props: Partial<React.ComponentProps<typeof MyProfileIdentityHero>> = {}) {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(
      <MyProfileIdentityHero
        avatarUri={null}
        displayName="Owner"
        username="ownerone"
        onEditProfile={() => {}}
        {...props}
      />,
    );
  });
  return renderer;
}

describe('public ProfileHero identity-first seam', () => {
  it('places the seller name and handle before the shop stats in document order', () => {
    const renderer = renderPublicHero();
    const order = textOrder(renderer);
    const nameIndex = firstIndex(order, 'Seller One');
    const handleIndex = firstIndex(order, '@sellerone');
    const forSaleIndex = firstIndex(order, 'for sale');
    const followersIndex = firstIndex(order, 'followers');
    expect(nameIndex).toBeGreaterThanOrEqual(0);
    expect(handleIndex).toBeGreaterThanOrEqual(0);
    expect(forSaleIndex).toBeGreaterThanOrEqual(0);
    expect(followersIndex).toBeGreaterThanOrEqual(0);
    // Identity is the first content band; the numbers recede below it.
    expect(nameIndex).toBeLessThan(forSaleIndex);
    expect(handleIndex).toBeLessThan(forSaleIndex);
    act(() => renderer.unmount());
  });

  it('keeps the gated follower count a dash, still below identity', () => {
    const renderer = renderPublicHero({
      viewer: viewer({ canViewSocialContent: false }),
      stats: { ...BASE_STATS, followerCount: 0 },
    });
    const order = textOrder(renderer);
    const nameIndex = firstIndex(order, 'Seller One');
    const dashIndex = order.indexOf('—');
    expect(nameIndex).toBeGreaterThanOrEqual(0);
    expect(dashIndex).toBeGreaterThanOrEqual(0);
    expect(nameIndex).toBeLessThan(dashIndex);
    // The withheld count never renders as a factual zero.
    expect(order).not.toContain('0');
    act(() => renderer.unmount());
  });
});

describe('owner MyProfileIdentityHero stat honesty', () => {
  it('renders the muted dash while follower counts are loading — never a fabricated zero', () => {
    const renderer = renderOwner({ followCountsStatus: 'loading', followerCount: 0 });
    const order = textOrder(renderer);
    expect(order).toContain('—');
    expect(order).not.toContain('0 followers');
    act(() => renderer.unmount());
  });

  it('renders the real counts once loaded', () => {
    const renderer = renderOwner({ followCountsStatus: 'loaded', followerCount: 210, followingCount: 87 });
    const order = textOrder(renderer);
    expect(order).toContain('210');
    expect(order).toContain('87');
    act(() => renderer.unmount());
  });
});

/**
 * One bio grammar across both heroes.
 *
 * The owner hero linkified URLs and truncated at 200 chars / 4 lines while
 * the public hero rendered the same bio as plain text cut at 125 / 3 — what
 * the owner edited was not what visitors read. Both heroes now import the
 * one BioText; these tests pin the observable consequences on each surface.
 */
describe('shared BioText — the owner writes it, visitors read it', () => {
  const URL_BIO = 'Shop my edits at https://thryft.example/shop — new drops weekly';
  const OWNER_GRAMMAR_BIO = 'a'.repeat(150); // past the public hero's old 125-char cut, under the shared 200

  /** Tappable inline spans — nested Text nodes carrying an onPress. */
  function pressableTexts(renderer: TestRenderer.ReactTestRenderer): string[] {
    return renderer.root
      .findAll((node) => String(node.type) === 'Text' && typeof node.props.onPress === 'function')
      .map((node) => node.children.filter((c): c is string => typeof c === 'string').join(''))
      .filter((text) => text.length > 0);
  }

  it('linkifies a URL on the public hero — the same tappable span the owner sees', () => {
    const renderer = renderPublicHero({
      targetProfile: { username: 'sellerone', displayName: 'Seller One', bio: URL_BIO, createdAt: '2024-06-01T00:00:00Z' },
    });
    expect(pressableTexts(renderer)).toContain('https://thryft.example/shop');
    act(() => renderer.unmount());
  });

  it('renders a 150-char bio in full on the public hero — the owner grammar, not a 125-char cut', () => {
    const renderer = renderPublicHero({
      targetProfile: { username: 'sellerone', displayName: 'Seller One', bio: OWNER_GRAMMAR_BIO, createdAt: '2024-06-01T00:00:00Z' },
    });
    const order = textOrder(renderer);
    expect(order).toContain(OWNER_GRAMMAR_BIO);
    // No see-more affordance under the shared 200-char threshold.
    expect(order.some((t) => t.includes(' more'))).toBe(false);
    act(() => renderer.unmount());
  });

  it('truncates past 200 chars with a catalogued see-more on both heroes', () => {
    const longBio = 'b'.repeat(240);
    const publicRenderer = renderPublicHero({
      targetProfile: { username: 'sellerone', displayName: 'Seller One', bio: longBio, createdAt: '2024-06-01T00:00:00Z' },
    });
    const ownerRenderer = renderOwner({ bio: longBio });
    for (const renderer of [publicRenderer, ownerRenderer]) {
      const order = textOrder(renderer);
      // Truncated at the shared 200-char cut with an ellipsis — never the full text.
      expect(order).toContain('b'.repeat(200) + '…');
      expect(order).not.toContain(longBio);
      // The see-more control keeps the a11y contract: a button announcing expansion.
      const seeMore = renderer.root.findAll(
        (node) => node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === 'Show more bio',
      );
      expect(seeMore.length).toBeGreaterThan(0);
      act(() => renderer.unmount());
    }
  });

  it('linkifies a URL on the owner hero — the shared component serves both surfaces', () => {
    const renderer = renderOwner({ bio: URL_BIO });
    expect(pressableTexts(renderer)).toContain('https://thryft.example/shop');
    act(() => renderer.unmount());
  });
});