/**
 * The visitor-facing trust seam on the public profile (profile/identity
 * department, item 3).
 *
 * The evidence gap this closes: seller trust depth existed on the PDP
 * (SellerInfoCard's standing subline, SellerStandardsBadges' earned chips)
 * but nowhere on the profile — a visitor's first viewport showed no rating,
 * no badges, no sales count; the rating appeared only on the Reviews tab and
 * only when reviews existed. The seam composes the EXISTING owners only —
 * `describeSellerStanding` (the one rating grammar), `SellerStandardsBadges`
 * (backend-decided badges, fail-closed on `trust.badges`) and the record's
 * completed-sales count — and renders NOTHING when the record states nothing.
 *
 * What is locked here, in the order the failures would actually appear:
 *
 *   1. Composition — the seam renders the standing phrase, the sold count and
 *      the earned badge chips from the seller record, and nothing it derived
 *      itself (source contract: it imports the owners; no fourth rating
 *      grammar, no client-side badge derivation).
 *   2. Fail-closed — a seller with no evidence rows renders no chips; a
 *      seller the record says nothing about renders no seam at all (no
 *      placeholder, no dash row).
 *   3. A11y — the metadata line announces as one composed unit ("Rated 4.8
 *      out of 5 from 23 reviews, 1,234 sold"), never isolated glyphs, while
 *      each earned badge stays an individually labelled button so the
 *      tap-to-explain disclosure survives for a screen-reader user.
 *   4. Dynamic type — the seam line carries the utility tier (1.3), the
 *      ceiling the profile family's dynamic-type sweeps publish.
 *   5. Placement — UserProfileHeader orders hero → seam → tab rail, so the
 *      rating is in the first viewport and the rail's measured Y still
 *      reflects persistent identity chrome only.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { UserProfileTrustSeam } from '../components/userprofile/UserProfileTrustSeam';
import { UserProfileHeader } from '../components/userprofile/UserProfileHeader';
import { MAX_FONT_SCALE } from '../theme/typography.v2';
import type { SellerTrustSummary } from '../platform/product';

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
// The curated rail is the header's media band, not this test's subject — and
// it reads the currency context, which the header render does not mount.
vi.mock('../components/profile/ShopRail', () => ({
  ShopRail: () => null,
}));
// The explain sheet is the badge owner's own contract (shipped on the PDP);
// the seam's tests are about what the chips announce, not the sheet body.
vi.mock('../components/BottomSheet', () => ({
  BottomSheet: () => null,
}));

/** A seller record as GET /sellers/:id states it — evidence-backed badges. */
function trust(overrides: Partial<SellerTrustSummary> = {}): SellerTrustSummary {
  return {
    id: 'seller-1',
    username: 'sellerone',
    rating: 4.8,
    reviewCount: 23,
    completedSales: 1234,
    badges: ['topSeller', 'fastShipper'],
    ...overrides,
  };
}

function renderSeam(sellerTrust: SellerTrustSummary | null | undefined) {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(<UserProfileTrustSeam sellerTrust={sellerTrust} />);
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

describe('UserProfileTrustSeam — composition of the existing owners', () => {
  it('renders the standing phrase, the sold count and the earned badges from the record', () => {
    const renderer = renderSeam(trust());
    const order = textOrder(renderer);
    // The standing phrase is the one every trading surface renders — the
    // checkout item card's grammar, plural-correct, never a fourth form.
    // The line is one Text node, so the assertions are substring ones.
    expect(order.some((text) => text.includes('4.8 · 23 reviews'))).toBe(true);
    // The completed-sales count, compact for the eye.
    expect(order.some((text) => text.includes('1.2K sold'))).toBe(true);
    // The earned chips, labelled from the catalogue the badge owner reads.
    expect(order).toContain('Top Seller');
    expect(order).toContain('Fast Shipper');
    act(() => renderer.unmount());
  });

  it('renders no chip for a badge the record did not earn', () => {
    // No evidence rows → the backend emits no badges → the owner renders no
    // chips. The standing (a real review aggregate) still renders.
    const renderer = renderSeam(trust({ badges: [] }));
    const order = textOrder(renderer);
    expect(order.some((text) => text.includes('4.8 · 23 reviews'))).toBe(true);
    expect(order).not.toContain('Top Seller');
    expect(order).not.toContain('Fast Shipper');
    act(() => renderer.unmount());
  });

  it('renders only the badges when the record carries evidence but no rating', () => {
    const renderer = renderSeam(
      trust({ rating: null, reviewCount: null, completedSales: 0, badges: ['responsive'] }),
    );
    const order = textOrder(renderer);
    expect(order).toContain('Responsive');
    // No standing, no sales — nothing else to say.
    expect(order.some((text) => text.includes('sold'))).toBe(false);
    act(() => renderer.unmount());
  });
});

describe('UserProfileTrustSeam — fail-closed absence', () => {
  it('renders nothing at all for a seller the record says nothing about', () => {
    // No reviews, no sales, no evidence rows: no placeholder, no dash row,
    // no empty chip rail. The layout is untouched.
    const renderer = renderSeam(
      trust({ rating: null, reviewCount: 0, completedSales: 0, badges: [] }),
    );
    expect(textOrder(renderer)).toEqual([]);
    expect(renderer.toJSON()).toBeNull();
    act(() => renderer.unmount());
  });

  it('renders nothing while the seller query has not answered', () => {
    const renderer = renderSeam(null);
    expect(renderer.toJSON()).toBeNull();
    act(() => renderer.unmount());
  });

  it('renders nothing for a zero rating or a negative count the record cannot carry', () => {
    // The database bounds a rating to 1–5 and a count to positive whole
    // numbers; a zero rating and an absent rating mean the same thing, and a
    // client-invented "0.0" on a trust signal is the lie this owner exists
    // to prevent.
    const renderer = renderSeam(
      trust({ rating: 0, reviewCount: 0, completedSales: 0, badges: [] }),
    );
    expect(renderer.toJSON()).toBeNull();
    act(() => renderer.unmount());
  });
});

describe('UserProfileTrustSeam — accessibility', () => {
  it('announces the metadata line as one composed unit, not isolated glyphs', () => {
    const renderer = renderSeam(trust());
    // The visible line is ONE Text node carrying the whole phrase — never
    // "4.8", "23" and "1.2K" as isolated fragments.
    const line = textOrder(renderer).find((text) => text.includes('sold'));
    expect(line).toBe('4.8 · 23 reviews · 1.2K sold');
    // The accessible name is the composed spoken unit the owners publish —
    // the standing's spoken pair joined with the exact sales figure.
    const spoken = renderer.root
      .findAll((node) => node.props.accessible === true)
      .map((node) => node.props.accessibilityLabel);
    // (composite + host layers of the same node both carry the props; the
    // distinct labels are what the contract is about.)
    expect([...new Set(spoken)]).toEqual([
      'Rated 4.8 out of 5 from 23 reviews, 1,234 sold',
    ]);
    act(() => renderer.unmount());
  });

  it('keeps every earned badge an individually labelled button', () => {
    // Folding the chips into the line's label would bury the tap-to-explain
    // disclosure a screen-reader user is owed the same as a sighted one.
    const renderer = renderSeam(trust());
    const chips = renderer.root
      .findAll((node) => node.props.accessibilityRole === 'button')
      .map((node) => node.props.accessibilityLabel);
    expect(chips).toContain('Top Seller');
    expect(chips).toContain('Fast Shipper');
    act(() => renderer.unmount());
  });
});

describe('UserProfileTrustSeam — dynamic type', () => {
  it('caps the seam line at the utility tier the profile family publishes', () => {
    const renderer = renderSeam(trust());
    const line = renderer.root
      .findAll((node) => String(node.type) === 'Text')
      .find((node) => typeof node.props.children === 'string' && node.props.children.includes('sold'));
    expect(line).toBeTruthy();
    // Compact metadata inside fixed chrome — the utility ceiling (1.3), the
    // tier the profile hero's stat labels and utility rail already carry.
    expect(line!.props.maxFontSizeMultiplier).toBe(MAX_FONT_SCALE.utility);
    act(() => renderer.unmount());
  });
});

describe('UserProfileTrustSeam — source contract', () => {
  const seamSource = readFileSync(
    join(__dirname, '..', 'components/userprofile/UserProfileTrustSeam.tsx'),
    'utf8',
  );

  it('imports the standing resolver and the badge owner — never re-derives', () => {
    expect(seamSource).toMatch(/import \{ describeSellerStanding \} from '\.\.\/\.\.\/utils\/sellerStanding'/);
    expect(seamSource).toMatch(
      /import \{ SellerStandardsBadges, deriveSellerBadges \} from '\.\.\/commerce\/detail\/SellerStandardsBadges'/,
    );
  });

  it('carries no fourth rating grammar and no client-side badge derivation', () => {
    // Every retired rating form hand-formatted a number (`toFixed`); every
    // retired badge derivation parsed labels or compared thresholds. The
    // seam holds neither — it hands the facts to the owners and renders
    // what they return.
    expect(seamSource).not.toMatch(/toFixed\(/);
    expect(seamSource).not.toMatch(/new RegExp\(|\.match\(|\.test\(/);
    // The badge criteria the backend programme owns (100+/200+ dispatches,
    // 4.8+ rating, 2h response) never appear as client-side thresholds.
    expect(seamSource).not.toMatch(/(?:>=|>)\s*(?:100|200|4\.8|90)\b/);
  });
});

describe('UserProfileHeader — hero → seam → tab rail', () => {
  /** The header takes the full wire contract; the seam test only reads the
   *  identity band, so the unused fields carry their null/zero states. */
  const targetProfile = {
    id: 'seller-1',
    username: 'sellerone',
    displayName: 'Seller One',
    bio: null,
    location: null,
    website: null,
    avatar: null,
    coverPhoto: null,
    coverVideo: null,
    role: 'user',
    emailVerified: true,
    createdAt: '2024-06-01T00:00:00Z',
  };

  function renderHeader(sellerTrust: SellerTrustSummary | null) {
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <UserProfileHeader
          targetProfile={targetProfile}
          displayUsername="sellerone"
          displayCover=""
          viewer={{
            isSelf: false,
            isFollowing: false,
            isBlocked: false,
            isBlockedByTarget: false,
            canMessage: true,
          }}
          stats={{
            activeListingCount: 12,
            soldListingCount: 47,
            publishedLookCount: 3,
            followerCount: 210,
            followingCount: 87,
            reviewCount: 23,
            ratingAverage: 4.8,
          }}
          activeCount={12}
          soldCount={47}
          reviewCount={23}
          memberSince="June 2024"
          sellerTrust={sellerTrust}
          traderDisclosure={null}
          awayState={null}
          storefrontSummary={null}
          shopRailItems={[]}
          followPending={false}
          isBlocked={false}
          scrollY={{ value: 0 } as never}
          reducedMotion
          activeTab="Listings"
          shopSegment="forsale"
          tabs={[
            { key: 'Listings', label: 'Listings', count: 59 },
            { key: 'About', label: 'About' },
          ]}
          reviewSummary={null}
          onFollowToggle={() => {}}
          onMessage={() => {}}
          onMore={() => {}}
          onOpenConnections={() => {}}
          onTabChange={() => {}}
          onSegmentChange={() => {}}
          onTabRailLayout={() => {}}
          onPressShopItem={() => {}}
        />,
      );
    });
    return renderer;
  }

  it('places the trust seam between the hero and the tab rail in document order', () => {
    const renderer = renderHeader(trust());
    const order = textOrder(renderer);
    const nameIndex = order.findIndex((text) => text.includes('Seller One'));
    const seamIndex = order.findIndex((text) => text.includes('4.8 · 23 reviews'));
    const railIndex = order.findIndex((text) => text === 'Listings');
    expect(nameIndex).toBeGreaterThanOrEqual(0);
    expect(seamIndex).toBeGreaterThanOrEqual(0);
    expect(railIndex).toBeGreaterThanOrEqual(0);
    // The rating is in the first viewport, below identity, above the rail.
    expect(nameIndex).toBeLessThan(seamIndex);
    expect(seamIndex).toBeLessThan(railIndex);
    act(() => renderer.unmount());
  });

  it('leaves the header untouched for a seller the record says nothing about', () => {
    const renderer = renderHeader(
      trust({ rating: null, reviewCount: 0, completedSales: 0, badges: [] }),
    );
    const order = textOrder(renderer);
    // No seam text anywhere — the hero and the rail render exactly as before.
    // (The hero's own "sold" stat label is hero content, not the seam.)
    expect(order.some((text) => text.includes('4.8 · 23 reviews'))).toBe(false);
    expect(order.some((text) => text.includes('Top Seller'))).toBe(false);
    expect(order.some((text) => text.includes('Fast Shipper'))).toBe(false);
    act(() => renderer.unmount());
  });
});