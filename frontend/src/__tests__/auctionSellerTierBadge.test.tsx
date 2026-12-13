/**
 * The auction seller row states the seller's earned verification tier — the same
 * badge the product detail page states — from the same backend evidence.
 *
 * `AuctionDetailSellerSection` used to pass the coarse `verified` boolean to
 * `CommerceDetailSellerRow`, so a seller whose record carries only the 'id' tier
 * (identity document checked, not in the seller-standards programme) showed NO badge on
 * the auction surface while the PDP showed "ID Verified" for the identical GET
 * /sellers/:id row. Same evidence, two surfaces, one of them lying by omission.
 *
 * The section now resolves the tier with `resolveVerificationTier` (the PDP's own
 * resolution: earned `verificationTier` first, legacy `verified` mapped to 'seller')
 * and hands the row the tier, which renders the `VerificationBadge` primitive.
 * Fail-closed throughout: no tier and no legacy flag → no badge; a tier string the
 * backend did not emit as a known value → no badge.
 *
 * @see components/ui/VerificationBadge.tsx (resolveVerificationTier)
 * @see components/commerce/detail/SellerInfoCard.tsx (the PDP reading being aligned to)
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import enJson from '../i18n/locales/en.json';
import { VERIFICATION_TIERS } from '../platform/product/listingDetailContract';
import { AuctionDetailSellerSection } from '../components/auctiondetail/AuctionDetailSellerSection';
import type { SellerTrustSummary } from '../platform/product';
import type { AuctionDetail } from '../services/marketApi';

let sellerTrustFixture: SellerTrustSummary | null = null;

vi.mock('../platform/product', () => ({
  useSellerTrust: () => ({ data: sellerTrustFixture }),
  useSellerFollow: () => ({ isPending: false, mutate: vi.fn() }),
}));

vi.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: vi.fn(), goBack: vi.fn() }),
}));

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
// The verification badge is a claim made of a glyph plus a label; both are observable here.
vi.mock('../components/common/AppIcon', () => ({
  AppIcon: (props: { name?: string; decorative?: boolean; accessible?: boolean }) =>
    React.createElement('Glyph', {
      name: props.name,
      announced: props.decorative !== true && props.accessible !== false,
    }),
}));
vi.mock('../context/ToastContext', () => ({ useToast: () => ({ show: vi.fn() }) }));
vi.mock('../hooks/useSignupWall', () => ({ useSignupWall: () => ({ requireAuth: vi.fn(() => true) }) }));
vi.mock('../store/useStore', () => ({
  useStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({ currentUser: null, upsertConversation: vi.fn() }),
}));
vi.mock('../services/chatApi', () => ({ createDmConversationOnApi: vi.fn() }));
vi.mock('../navigation/openProfile', () => ({ openProfile: vi.fn() }));

// The shipped catalogues, resolved exactly as sellerRowTrustFacts.test.tsx resolves them.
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

const AUCTION = {
  seller: {
    id: 'seller-1',
    username: 'atelier_nine',
    displayName: 'Atelier Nine',
    avatarUrl: null,
  },
  listingId: 'listing-1',
} as unknown as AuctionDetail;

function renderSection(trust: SellerTrustSummary | null) {
  sellerTrustFixture = trust;
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(
      React.createElement(AuctionDetailSellerSection, { auction: AUCTION, isSeller: false }),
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
        return children
          .filter((c): c is string | number => typeof c === 'string' || typeof c === 'number')
          .map((c) => String(c));
      }
      return [];
    });

const glyphs = (renderer: TestRenderer.ReactTestRenderer) =>
  renderer.root.findAll((node) => String(node.type) === 'Glyph').map((node) => String(node.props.name));

const identityLabel = (renderer: TestRenderer.ReactTestRenderer) => {
  const pressable = renderer.root.findAll((node) => node.props?.accessibilityRole === 'button')[0];
  return String(pressable?.props?.accessibilityLabel);
};

describe('the auction seller row states the tier the backend record carries', () => {
  it('shows the identity badge for a seller whose record carries only the id tier', () => {
    const renderer = renderSection({
      id: 'seller-1',
      username: 'atelier_nine',
      verificationTier: 'id',
    });
    const shown = textNodes(renderer);
    expect(shown).toContain(VERIFICATION_TIERS.id.label);
    // The PDP's primitive, not the row's coarse glyph: one claim, tiered.
    expect(glyphs(renderer)).toContain(VERIFICATION_TIERS.id.icon);
    expect(glyphs(renderer)).not.toContain('protection');
    expect(shown).not.toContain(VERIFICATION_TIERS.seller.label);
    // The badge is a visible claim inside a labelled pressable — the a11y name carries it.
    expect(identityLabel(renderer)).toContain(VERIFICATION_TIERS.id.label);
    act(() => renderer.unmount());
  });

  it('shows the trusted-seller tier for a seller who earned it', () => {
    const renderer = renderSection({
      id: 'seller-1',
      username: 'atelier_nine',
      verificationTier: 'seller',
      rating: 4.9,
      reviewCount: 208,
    });
    expect(textNodes(renderer)).toContain(VERIFICATION_TIERS.seller.label);
    expect(glyphs(renderer)).toContain(VERIFICATION_TIERS.seller.icon);
    // The tier replaces the coarse glyph — never two verification claims at once.
    expect(glyphs(renderer)).not.toContain('protection');
    act(() => renderer.unmount());
  });

  it('maps the legacy verified flag to the seller tier, the way the PDP resolves it', () => {
    const renderer = renderSection({
      id: 'seller-1',
      username: 'atelier_nine',
      verified: true,
    });
    // resolveVerificationTier(true) === 'seller' — the documented backward-compat mapping.
    expect(textNodes(renderer)).toContain(VERIFICATION_TIERS.seller.label);
    act(() => renderer.unmount());
  });

  it('renders no badge when the record states no tier and no legacy flag', () => {
    const renderer = renderSection({
      id: 'seller-1',
      username: 'atelier_nine',
      verified: false,
    });
    const shown = textNodes(renderer);
    // Fail-closed: the row keeps the avatar initial and the name, and claims nothing.
    expect(shown).not.toContain(VERIFICATION_TIERS.id.label);
    expect(shown).not.toContain(VERIFICATION_TIERS.seller.label);
    expect(shown).not.toContain(VERIFICATION_TIERS.email.label);
    expect(glyphs(renderer).some((name) => ['protection', 'verified', 'checkmark-circle', 'card-outline'].includes(name))).toBe(false);
    expect(identityLabel(renderer)).toBe('Seller Atelier Nine');
    act(() => renderer.unmount());
  });

  it('renders no badge for a tier string the backend does not define (fail-closed)', () => {
    const renderer = renderSection({
      id: 'seller-1',
      username: 'atelier_nine',
      verificationTier: 'gold' as unknown as SellerTrustSummary['verificationTier'],
    });
    expect(textNodes(renderer)).not.toContain(VERIFICATION_TIERS.id.label);
    expect(textNodes(renderer)).not.toContain(VERIFICATION_TIERS.seller.label);
    expect(glyphs(renderer).some((name) => ['protection', 'checkmark-circle', 'card-outline'].includes(name))).toBe(false);
    act(() => renderer.unmount());
  });
});