import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// ── Harness mocks ─────────────────────────────────────────────────────

vi.mock('../theme/ThemeContext', () => {
  const mockColors = {
    background: '#ffffff',
    surface: '#ffffff',
    surfaceElevated: '#ffffff',
    surfaceAlt: '#f0f0f0',
    textPrimary: '#000000',
    textSecondary: '#555555',
    textMuted: '#999999',
    textInverse: '#ffffff',
    border: '#e0e0e0',
    borderSubtle: '#eeeeee',
    brand: '#0066cc',
    success: '#00aa44',
    successText: '#007733',
    warning: '#ff9900',
    danger: '#cc0000',
    overlay: 'rgba(0,0,0,0.5)',
  };
  return {
    ThemeProvider: ({ children }: { children: React.ReactNode }) => children,
    useAppTheme: () => ({
      themePreference: 'light' as const,
      resolvedTheme: 'light' as const,
      colors: mockColors,
      isDark: false,
      setThemePreference: () => {},
    }),
  };
});

vi.mock('../components/CachedImage', () => ({
  CachedImage: (props: any) => React.createElement('CachedImage', props),
}));

const SHARE_STRINGS: Record<string, string> = {
  'card.soldCount': '{{count}} sold',
  'card.shopA11y': "Share card for @{{username}}'s shop",
  'card.listingA11y': 'Share card for {{title}}',
};

vi.mock('../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => {
      let s = SHARE_STRINGS[key] ?? key;
      if (opts) {
        for (const [k, v] of Object.entries(opts)) {
          s = s.replace(`{{${k}}}`, String(v));
        }
      }
      return s;
    },
  }),
}));

import { ShareCard } from '../components/share/ShareCard';
import {
  buildListingShareUrl,
  buildShopShareUrl,
  displayShareUrl,
  SHARE_WEB_HOST,
} from '../components/share/shareLinks';

// ── Helpers ───────────────────────────────────────────────────────────

function renderTree(el: React.ReactElement): TestRenderer.ReactTestRenderer {
  let renderer: TestRenderer.ReactTestRenderer | null = null;
  act(() => {
    renderer = TestRenderer.create(el);
  });
  return renderer!;
}

function findTextInstances(node: TestRenderer.ReactTestInstance | string | null): string[] {
  if (typeof node === 'string') return [node];
  if (!node) return [];
  const out: string[] = [];
  for (const child of (node as TestRenderer.ReactTestInstance).children ?? []) {
    out.push(...findTextInstances(child as TestRenderer.ReactTestInstance));
  }
  return out;
}

function getAllText(renderer: TestRenderer.ReactTestRenderer): string[] {
  return findTextInstances(renderer.root);
}

function hasText(renderer: TestRenderer.ReactTestRenderer, text: string): boolean {
  return getAllText(renderer).some((t) => t.includes(text));
}

const src = (rel: string) => readFileSync(join(__dirname, '..', rel), 'utf8');

// ── Runtime: shop variant ─────────────────────────────────────────────

describe('ShareCard — shop variant (Depop shop-identity card)', () => {
  it('renders display name, @username, trust row and canonical shop URL', () => {
    const r = renderTree(
      <ShareCard
        variant="shop"
        username="atelier_ana"
        displayName="Atelier Ana"
        avatarUri="https://img/avatar.jpg"
        verified
        rating={4.8}
        soldCount={132}
      />
    );
    expect(hasText(r, 'Atelier Ana')).toBe(true);
    expect(hasText(r, '@atelier_ana')).toBe(true);
    expect(hasText(r, '4.8')).toBe(true);
    expect(hasText(r, '132 sold')).toBe(true);
    expect(hasText(r, 'thryftverse.com/@atelier_ana')).toBe(true);
    act(() => r.unmount());
  });

  it('omits the trust row when the seller has no rating and no sales', () => {
    const r = renderTree(
      <ShareCard variant="shop" username="new_seller" soldCount={0} rating={null} />
    );
    expect(hasText(r, '@new_seller')).toBe(true);
    expect(hasText(r, 'sold')).toBe(false);
    act(() => r.unmount());
  });

  it('renders a monogram fallback when no avatar is available', () => {
    const r = renderTree(<ShareCard variant="shop" username="milo" displayName="Milo" />);
    expect(hasText(r, 'M')).toBe(true);
    act(() => r.unmount());
  });

  it('exposes an a11y summary label on the card root', () => {
    const r = renderTree(<ShareCard variant="shop" username="atelier_ana" />);
    const labelled = r.root.findAll(
      (n) =>
        n.props.accessibilityLabel === "Share card for @atelier_ana's shop" &&
        n.props.accessibilityRole === 'summary' &&
        n.props.accessible === true
    );
    expect(labelled.length).toBeGreaterThanOrEqual(1);
    act(() => r.unmount());
  });
});

// ── Runtime: listing variant ──────────────────────────────────────────

describe('ShareCard — listing variant', () => {
  it('renders title, brand, formatted price and seller footer', () => {
    const r = renderTree(
      <ShareCard
        variant="listing"
        title="Vintage Carhartt Detroit Jacket"
        imageUri="https://img/hero.jpg"
        formattedPrice="£86.00"
        brand="Carhartt"
        sellerUsername="atelier_ana"
      />
    );
    expect(hasText(r, 'Vintage Carhartt Detroit Jacket')).toBe(true);
    expect(hasText(r, 'Carhartt')).toBe(true);
    expect(hasText(r, '£86.00')).toBe(true);
    expect(hasText(r, `@atelier_ana · ${SHARE_WEB_HOST}`)).toBe(true);
    act(() => r.unmount());
  });

  it('falls back to the URL display form when no seller is present', () => {
    const url = buildListingShareUrl('abc-123');
    const r = renderTree(
      <ShareCard variant="listing" title="Tote" formattedPrice="£12.00" url={url} />
    );
    expect(hasText(r, displayShareUrl(url))).toBe(true);
    act(() => r.unmount());
  });
});

// ── shareLinks: canonical formats reuse the shipped URL shapes ────────

describe('shareLinks — canonical URL formats', () => {
  it('listing URL matches the shipped /item/{id} format', () => {
    expect(buildListingShareUrl('l1')).toBe('https://thryftverse.com/item/l1');
  });
  it('shop URL matches the shipped /@{username} format (depop.com/{user} parity)', () => {
    expect(buildShopShareUrl('milo')).toBe('https://thryftverse.com/@milo');
  });
  it('display form strips the protocol', () => {
    expect(displayShareUrl('https://thryftverse.com/@milo')).toBe('thryftverse.com/@milo');
  });
});

// ── Source contracts: design tokens, icon grammar, wiring ─────────────

describe('ShareCard source contract (Anti-AI charter)', () => {
  const cardSrc = src('components/share/ShareCard.tsx');

  it('uses the AppIcon + IconSize grammar, never raw Ionicons', () => {
    expect(cardSrc).not.toMatch(/from '@expo\/vector-icons'/);
    expect(cardSrc).toMatch(/import \{ AppIcon \}/);
    expect(cardSrc).toMatch(/IconSize\./);
  });

  it('contains no banned glyph metaphors', () => {
    for (const banned of ['sparkles-outline', 'color-wand-outline', 'rocket-outline']) {
      expect(cardSrc).not.toContain(banned);
    }
  });

  it('resolves all colours through the theme — no raw hex', () => {
    expect(cardSrc).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });

  it('uses token radius/stroke/space, not magic numbers', () => {
    expect(cardSrc).toMatch(/Radius\.(md|lg)/);
    expect(cardSrc).toMatch(/Stroke\.hairline/);
    expect(cardSrc).toMatch(/Space\./);
    expect(cardSrc).not.toMatch(/borderRadius:\s*\d/);
    expect(cardSrc).not.toMatch(/borderWidth:\s*\d/);
  });

  it('is localised via useAppTranslation (share namespace)', () => {
    expect(cardSrc).toMatch(/useAppTranslation\('share'\)/);
  });
});

describe('share-surface wiring', () => {
  it('ShareSheet accepts a rendered preview card in place of the raw URL row', () => {
    const sheet = src('components/ShareSheet.tsx');
    expect(sheet).toMatch(/preview\?:\s*React\.ReactNode/);
    expect(sheet).toMatch(/\{preview \?\? \(/);
  });

  it('ItemDetailSheets passes the listing ShareCard and canonical URL', () => {
    const sheets = src('components/itemdetail/ItemDetailSheets.tsx');
    expect(sheets).toMatch(/import \{ ShareCard, buildListingShareUrl \} from '\.\.\/share'/);
    expect(sheets).toMatch(/variant="listing"/);
    expect(sheets).toMatch(/url=\{buildListingShareUrl\(item\.id\)\}/);
    // The share affordance no longer builds the URL inline.
    expect(sheets).not.toContain('`https://thryftverse.com/item/${item.id}`');
  });

  it('SharePassportModal renders the shop ShareCard and canonical shop URL', () => {
    const modal = src('components/profile/SharePassportModal.tsx');
    expect(modal).toMatch(/<ShareCard/);
    expect(modal).toMatch(/variant="shop"/);
    expect(modal).toMatch(/buildShopShareUrl\(username\)/);
  });
});

describe('i18n — share namespace', () => {
  it('en.json defines share.card keys used by ShareCard', () => {
    const en = JSON.parse(src('i18n/locales/en.json'));
    expect(en.share?.card?.soldCount).toBe('{{count}} sold');
    expect(en.share?.card?.shopA11y).toContain('{{username}}');
    expect(en.share?.card?.listingA11y).toContain('{{title}}');
  });
});
