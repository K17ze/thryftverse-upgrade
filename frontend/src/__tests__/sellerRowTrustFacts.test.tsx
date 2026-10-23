/**
 * What the commerce seller row states, from the facts a caller hands it.
 *
 * `CommerceDetailSellerRow` is the seller-confidence surface on two production screens - the
 * auction detail (`components/auctiondetail/AuctionDetailSellerSection.tsx`) and the Co-Own
 * asset detail (`components/coown/asset-detail/AssetDetailIdentity.tsx`) - and until this
 * change nothing rendered it. Its contract was two pre-worded strings, `ratingLine` and
 * `statsLine`, which each caller composed by hand: "12 sales", "92.4% response", "4.8★" in
 * one file and "124 sales · 4.9★ · 98% response" in the doc comment of the component. That
 * is why the row now takes `facts` and words them itself (§4 one system; the same shape
 * eBay's own seller-row state uses - `discovery.moduledelegates.live.sellerinfo.SeeAllLiveSellerInfoUiState`
 * carries `rating: java.lang.Double` and `transactionScore: java.lang.Integer`, not a
 * sentence, and its presentation config carries no copy at all).
 *
 * This renders the real component against the shipped catalogues. The assertions are about
 * what lands on screen and what a screen reader is given, including the two defects the old
 * contract allowed: the rich variant rendering a stats line *instead of* the tier line, and a
 * pressable whose accessible name replaced the confidence line a sighted user could see.
 *
 * @see docs/flagship-elevation/IMPLEMENTATION-LOG.md
 */

import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import enJson from '../i18n/locales/en.json';
import {
  CommerceDetailSellerRow,
  type CommerceDetailSellerRowFacts,
} from '../components/commerce/detail/CommerceDetailSellerRow';

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({
    colors: {
      textPrimary: '#TEXT', textSecondary: '#TEXT_SECONDARY', textMuted: '#TEXT_MUTED',
      surfaceAlt: '#SURFACE_ALT', borderSubtle: '#BORDER_SUBTLE', brand: '#BRAND',
      successText: '#SUCCESS', warningText: '#WARNING', dangerText: '#DANGER',
    },
  }),
}));
vi.mock('../hooks/useHaptic', () => ({ useHaptic: () => ({ light: vi.fn(), medium: vi.fn() }) }));
vi.mock('../hooks/useReducedMotion', () => ({ useReducedMotion: () => true }));
vi.mock('../components/CachedImage', () => ({ CachedImage: () => null }));
// A glyph is part of the claim, so it is observable here - including the decorative ones,
// which must exist as art and be absent from the announced set.
vi.mock('../components/common/AppIcon', () => ({
  AppIcon: (props: { name?: string; decorative?: boolean; accessible?: boolean }) =>
    React.createElement('Glyph', {
      name: props.name,
      announced: props.decorative !== true && props.accessible !== false,
    }),
}));

/** Resolves `ns:key` and namespace-bound keys, with i18next's plural suffixes, against the
 *  shipped catalogues - the same forms the app resolves at runtime. */
vi.mock('../i18n/useAppTranslation', () => {
  const tFor = (bound: string) => (key: string, opts?: Record<string, unknown>) => {
    const [namespace, scoped] = key.includes(':')
      ? [key.split(':')[0], key.split(':')[1]]
      : [bound, key];
    const parts = scoped.split('.');
    const base = parts.pop() as string;
    let leaf = (enJson as Record<string, unknown>)[namespace] as Record<string, unknown> | undefined;
    for (const part of parts) leaf = leaf?.[part] as Record<string, unknown> | undefined;
    const count = typeof opts?.count === 'number' ? opts.count : undefined;
    const pluralKey = count === 1 ? `${base}_one` : count !== undefined ? `${base}_other` : base;
    let value = (leaf?.[pluralKey] as string | undefined) ?? (leaf?.[base] as string | undefined) ?? key;
    for (const [name, replacement] of Object.entries(opts ?? {})) {
      value = value.replaceAll(`{{${name}}}`, String(replacement));
    }
    return value;
  };
  return { useAppTranslation: (ns: string) => ({ t: tFor(ns), i18n: { language: 'en' } }) };
});

function renderRow(input: {
  name?: string;
  facts?: CommerceDetailSellerRowFacts | null;
  tierLine?: string;
  locationLine?: string;
  variant?: 'compact' | 'rich';
  institutional?: boolean;
  verified?: boolean;
}) {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(
      React.createElement(CommerceDetailSellerRow, {
        name: input.name ?? 'atelier_nine',
        facts: input.facts,
        tierLine: input.tierLine,
        locationLine: input.locationLine,
        variant: input.variant,
        institutional: input.institutional,
        verified: input.verified,
        onPress: () => {},
      }),
    );
  });
  return renderer;
}

const textNodes = (renderer: TestRenderer.ReactTestRenderer) =>
  renderer.root.findAll((node) => String(node.type) === 'Text')
    .flatMap((node) => {
      const children = node.props.children;
      if (typeof children === 'string' || typeof children === 'number') return [String(children)];
      if (Array.isArray(children)) {
        const joined = children
          .filter((c): c is string | number => typeof c === 'string' || typeof c === 'number')
          .join('');
        return joined ? [joined] : [];
      }
      return [];
    });

const shownText = (renderer: TestRenderer.ReactTestRenderer) => textNodes(renderer).join('\n');

const glyphs = (renderer: TestRenderer.ReactTestRenderer) =>
  renderer.root.findAll((node) => String(node.type) === 'Glyph').map((node) => ({
    name: String(node.props.name),
    announced: node.props.announced === true,
  }));

const identityLabel = (renderer: TestRenderer.ReactTestRenderer) => {
  const pressable = renderer.root.findAll((node) => node.props?.accessibilityRole === 'button')[0];
  return String(pressable?.props?.accessibilityLabel);
};

/** The shipped string for a catalogue path, with its interpolations filled in. */
function shipped(path: string, interpolations: Record<string, string | number> = {}) {
  const value = path.split('.').reduce<unknown>(
    (node, part) => (node as Record<string, unknown>)[part],
    enJson,
  ) as string;
  return Object.entries(interpolations).reduce(
    (text, [name, replacement]) => text.replaceAll(`{{${name}}}`, String(replacement)),
    value,
  );
}

describe('the commerce seller row states the record, not the caller\'s phrasing', () => {
  it('gives the standing in the words every other trading surface already uses', () => {
    const renderer = renderRow({ facts: { rating: 4.6, reviewCount: 3400, completedSales: 12 } });
    const shown = shownText(renderer);
    expect(shown).toContain(shipped('commerce.checkout.sellerRating_other', { rating: '4.6', count: 3400 }));
    expect(shown).toContain(shipped('listing.detail.soldCount', { count: '12' }));
    // None of the grammars callers used to write by hand.
    expect(shown).not.toContain('4.6 (3400)');
    expect(shown).not.toContain('4.6 · 3400 reviews · 12 sales');
    expect(shown).not.toContain('★');
    act(() => renderer.unmount());
  });

  it('draws the star only for a rating the record states, and never announces it twice', () => {
    const rated = renderRow({ facts: { rating: 4.8, reviewCount: 12 } });
    const star = glyphs(rated).find((glyph) => glyph.name === 'star');
    expect(star).toBeTruthy();
    expect(star?.announced).toBe(false);
    act(() => rated.unmount());

    // A count with no score stays a count: no score is invented beside it, so no star is drawn.
    const countOnly = renderRow({ facts: { reviewCount: 12 } });
    expect(glyphs(countOnly).some((glyph) => glyph.name === 'star')).toBe(false);
    expect(shownText(countOnly)).toContain(shipped('commerce.checkout.sellerReviewCount_other', { count: 12 }));
    expect(shownText(countOnly)).not.toMatch(/\b\d\.\d\b/);
    act(() => countOnly.unmount());
  });

  it('renders no confidence line when the record states neither fact', () => {
    const renderer = renderRow({ facts: { rating: 0, reviewCount: 0, completedSales: 0 } });
    // The row keeps the avatar initial and the handle, and says nothing else about the seller:
    // no score, no "0.0", no review count, no sales count.
    expect(textNodes(renderer)).toEqual(['A', 'atelier_nine']);
    expect(identityLabel(renderer)).toBe('Seller atelier_nine');
    act(() => renderer.unmount());

    const none = renderRow({ facts: null, locationLine: 'Lisbon' });
    // With no reputation fact the row falls back to location, the rule SellerInfoCard keeps.
    expect(shownText(none)).toContain('Lisbon');
    act(() => none.unmount());
  });

  it('names the row for a screen reader with the standing, not just the handle', () => {
    const many = renderRow({ facts: { rating: 4.6, reviewCount: 34 } });
    const label = identityLabel(many);
    expect(label).toContain(shipped('commerce.checkout.sellerRatingA11y_other', { rating: '4.6', count: 34 }));
    expect(label).not.toBe('Seller atelier_nine');
    act(() => many.unmount());

    // The boundary the plural tables exist for: one review reads as one review.
    const one = renderRow({ facts: { rating: 5, reviewCount: 1 } });
    expect(shownText(one)).toContain(shipped('commerce.checkout.sellerRating_one', { rating: '5.0', count: 1 }));
    expect(identityLabel(one)).toContain(shipped('commerce.checkout.sellerRatingA11y_one', { rating: '5.0', count: 1 }));
    act(() => one.unmount());
  });

  it('states an earned tier and the numbers together, in the rich variant too', () => {
    const renderer = renderRow({
      variant: 'rich',
      verified: true,
      tierLine: shipped('settings.verification.trustedSeller'),
      locationLine: 'Lisbon',
      facts: { rating: 4.9, reviewCount: 208, completedSales: 124 },
    });
    const shown = shownText(renderer);
    expect(shown).toContain(shipped('commerce.checkout.sellerRating_other', { rating: '4.9', count: 208 }));
    expect(shown).toContain(shipped('settings.verification.trustedSeller'));
    expect(shown).toContain(shipped('listing.detail.soldCount', { count: '124' }));
    // The defect this contract used to allow: a hand-built stats line replaced the tier line,
    // and the location line was gone with it.
    expect(shown).not.toMatch(/4\.9★|124 sales/);
    act(() => renderer.unmount());
  });

  it('words the offer-response rate as offers, and at the precision the measure has', () => {
    const renderer = renderRow({ variant: 'rich', facts: { responseRatePct: 92.4, completedSales: 30 } });
    const shown = shownText(renderer);
    expect(shown).toContain(shipped('listing.detail.offerResponseRate', { percent: 92 }));
    expect(shown).not.toContain('92.4');
    expect(shown.toLowerCase()).toContain('offers');
    expect(shown.toLowerCase()).not.toContain('messages');
    act(() => renderer.unmount());

    const silent = renderRow({ facts: { responseRatePct: 0 } });
    expect(shownText(silent)).not.toContain('%');
    act(() => silent.unmount());
  });

  it('shows a large sales count compactly and reads it out exactly', () => {
    const renderer = renderRow({ facts: { completedSales: 1234 } });
    const shown = shownText(renderer);
    const label = identityLabel(renderer);
    expect(shown).toContain('1.2K');
    expect(shown).not.toContain('1234');
    expect(label).toContain('1,234');
    expect(label).not.toContain('1.2K');
    act(() => renderer.unmount());
  });

  it('names an institutional issuer from the catalogue, not from a literal in the component', () => {
    const renderer = renderRow({
      name: 'vault_issuer',
      institutional: true,
      verified: true,
      tierLine: shipped('settings.verification.idVerified'),
      facts: null,
    });
    expect(identityLabel(renderer).startsWith(`${shipped('coOwn.detail.issuerTrust')} vault_issuer`)).toBe(true);
    expect(shownText(renderer)).toContain(shipped('settings.verification.idVerified'));
    act(() => renderer.unmount());

    // A record that names no one says so, in words the catalogues can translate.
    const unnamed = renderRow({ name: 'issuer', institutional: true, facts: null });
    expect(shownText(unnamed)).toContain(shipped('listing.detail.unnamedIssuerProfile'));
    expect(identityLabel(unnamed)).toContain(shipped('coOwn.detail.issuerTrust'));
    act(() => unnamed.unmount());
  });
});
