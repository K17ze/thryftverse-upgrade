/**
 * offerChainGrammar.test.tsx
 *
 * The offers list's two acceptance facts, from the reference grammar:
 *
 *  - the offer amount is the row's dominant object. Depop 2.415 (rea 6.3.0,
 *    DEX evidence) and eBay 6.280.0.4 both lead their offer surfaces with
 *    the amount — the buyer counter list renders one item binding per round
 *    state over a shared binder, and eBay composes OfferStatusItem cards
 *    around the price. Here: the trailing amount paints at the published
 *    card/row money role (priceList), one clear step above the title.
 *
 *  - the counter chain is scannable. A row on a negotiation draws the
 *    earlier rounds as a rail — amount + actor per round, arrows between
 *    moves — while the trailing amount stays the chain's landing point, so
 *    no number is drawn twice. Chains longer than the rail collapse behind
 *    an honest "N earlier" prefix; the opening round draws no rail.
 *
 * The harness mocks the boundary modules (theme, prices, i18n, icons,
 * image, animated pressable) and keeps OfferRow + offerChains real.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { Pressable, StyleSheet, Text } from 'react-native';
import { describe, expect, it, vi } from 'vitest';

const COLORS = {
  background: '#ffffff',
  surfaceAlt: '#f0f0f0',
  textPrimary: '#111111',
  textSecondary: '#555555',
  textMuted: '#767676',
  textInverse: '#ffffff',
  border: '#e0e0e0',
  borderSubtle: '#eeeeee',
  brand: '#0066cc',
  successText: '#1b7f3a',
  warningText: '#9a6700',
  dangerText: '#b3261e',
};

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: COLORS, isDark: false }),
}));

vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({
    currencySymbol: '£',
    formatFromFiat: (value: number) => `£${value}`,
  }),
}));

// Interpolating t, honouring the i18next defaultValue convention the
// components use for keys not yet in the catalogue: {{param}} placeholders
// resolve, assertions read the same strings the UI would receive. The mini
// catalogue carries the copy the rail's assertions read as words.
const KEY_CATALOGUE: Record<string, string> = {
  'offers:role.you': 'you',
  'offers:row.historyLabel': 'Earlier:',
};
const tMock = (key: string, params?: Record<string, unknown>) => {
  const base = typeof params?.defaultValue === 'string'
    ? params.defaultValue
    : KEY_CATALOGUE[key] ?? key;
  let out = base;
  if (params) {
    for (const [name, value] of Object.entries(params)) {
      out = out.split(`{{${name}}}`).join(String(value));
    }
  }
  return out;
};
vi.mock('../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: tMock }),
}));

vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('../components/CachedImage', () => ({ CachedImage: () => null }));
vi.mock('../components/AnimatedPressable', async () => {
  const ReactModule = await import('react');
  const { Pressable: RNPressable } = await import('react-native');
  return {
    AnimatedPressable: ({ children, ...rest }: Record<string, unknown>) =>
      ReactModule.createElement(RNPressable, rest, children as React.ReactNode),
  };
});

import { OfferRow } from '../components/offers/OfferRow';
import { negotiationRounds } from '../components/offers/offerChains';
import { TypographyV2 } from '../theme/typography.v2';
import type { ListingOffer } from '../services/listingOffersApi';

const NOW = Date.parse('2026-12-14T12:00:00.000Z');
const FUTURE = '2026-12-16T12:00:00.000Z';
const ISO = '2026-12-14T11:00:00.000Z';

let seq = 0;
function makeOffer(overrides: Partial<ListingOffer> = {}): ListingOffer {
  seq += 1;
  return {
    id: `offer_${seq}`,
    listingId: 'listing_1',
    buyerId: 'buyer_1',
    sellerId: 'seller_1',
    offerPriceGbp: 40,
    originalPriceGbp: 50,
    counterRound: 0,
    status: 'pending',
    expiresAt: FUTURE,
    acceptedAt: null,
    declinedAt: null,
    expiredAt: null,
    cancelledAt: null,
    conversationId: null,
    parentOfferId: null,
    offeredByUserId: 'buyer_1',
    orderId: null,
    reservationStatus: null,
    reservationExpiresAt: null,
    reservationExpired: null,
    metadata: {},
    createdAt: ISO,
    updatedAt: ISO,
    ...overrides,
  } as ListingOffer;
}

/** A three-round negotiation: you £40 → Alice £45 → you £50 (current). */
function chainOfThree() {
  const root = makeOffer({ id: 'r0', counterRound: 0, offerPriceGbp: 40, offeredByUserId: 'buyer_1' });
  const counter = makeOffer({
    id: 'r1', counterRound: 1, parentOfferId: 'r0', offerPriceGbp: 45, offeredByUserId: 'seller_1',
  });
  const current = makeOffer({
    id: 'r2', counterRound: 2, parentOfferId: 'r1', offerPriceGbp: 50, offeredByUserId: 'buyer_1',
  });
  return { root, counter, current, all: [root, counter, current] };
}

type Renderer = TestRenderer.ReactTestRenderer;

const textNodes = (renderer: Renderer) =>
  renderer.root.findAllByType(Text as never) as Array<TestRenderer.ReactTestInstance>;
const textOf = (node: TestRenderer.ReactTestInstance): string => {
  // Concatenate direct string children (nested Text spans are separate nodes).
  const children = Array.isArray(node.props.children) ? node.props.children : [node.props.children];
  return children.filter((c): c is string => typeof c === 'string').join('');
};
const styleOf = (node: TestRenderer.ReactTestInstance) =>
  StyleSheet.flatten(node.props.style) ?? {};

function renderRow(offer: ListingOffer, chain: Parameters<typeof OfferRow>[0]['chain']) {
  let renderer!: Renderer;
  act(() => {
    renderer = TestRenderer.create(
      <OfferRow
        offer={offer}
        direction="received"
        currentUserId="buyer_1"
        listingTitle="Vintage jacket"
        listingImageUri={null}
        counterpartyLabel="Alice"
        chain={chain}
        nowMs={NOW}
        isActing={false}
        onPress={() => undefined}
        onAction={() => undefined}
      />,
    );
  });
  return renderer;
}

// ── negotiationRounds: the data half of the rail ──────────────────
describe('negotiationRounds', () => {
  it('returns the whole negotiation oldest first, marking the rendered row', () => {
    const { root, counter, current, all } = chainOfThree();
    const rounds = negotiationRounds(current, all);
    expect(rounds.map((r) => r.id)).toEqual(['r0', 'r1', 'r2']);
    expect(rounds.map((r) => r.amountGbp)).toEqual([40, 45, 50]);
    expect(rounds.map((r) => r.isCurrent)).toEqual([false, false, true]);
    expect(rounds.map((r) => r.authorId)).toEqual(['buyer_1', 'seller_1', 'buyer_1']);
    // The rounds exist to be grouped by negotiation — other listings never mix in.
    const other = makeOffer({ id: 'x', listingId: 'listing_2' });
    expect(negotiationRounds(current, [...all, other])).toHaveLength(3);
    expect(root.id).not.toBe(counter.id);
  });

  it('an opening round is its own only-round chain', () => {
    const root = makeOffer({ counterRound: 0 });
    const rounds = negotiationRounds(root, [root]);
    expect(rounds).toHaveLength(1);
    expect(rounds[0].isCurrent).toBe(true);
  });
});

// ── the amount is the dominant object ─────────────────────────────
describe('OfferRow amount dominance', () => {
  it('paints the trailing amount at priceList, a step above the title', () => {
    const offer = makeOffer({ offerPriceGbp: 50 });
    const renderer = renderRow(offer, null);

    const amount = textNodes(renderer).find((n) => textOf(n) === '£50');
    expect(amount, 'trailing amount is missing').toBeTruthy();
    expect(styleOf(amount!).fontSize).toBe(TypographyV2.priceList.size);

    const title = textNodes(renderer).find((n) => textOf(n) === 'Vintage jacket');
    expect(title, 'listing title is missing').toBeTruthy();
    expect(styleOf(title!).fontSize).toBe(TypographyV2.bodyStrong.size);

    // The dominant-object fact: the money role outguns every other role on
    // the row except nothing — no text on the row is larger.
    const sizes = textNodes(renderer)
      .map((n) => styleOf(n).fontSize)
      .filter((s): s is number => typeof s === 'number');
    expect(Math.max(...sizes)).toBe(TypographyV2.priceList.size);
    expect(TypographyV2.priceList.size).toBeGreaterThan(TypographyV2.bodyStrong.size);
    act(() => renderer.unmount());
  });
});

// ── the chain rail ────────────────────────────────────────────────
describe('OfferRow chain rail', () => {
  it('draws the earlier rounds as amount + actor, current round not repeated', () => {
    const { current, all } = chainOfThree();
    const renderer = renderRow(current, negotiationRounds(current, all));

    const railTexts = textNodes(renderer).map(textOf);
    expect(railTexts).toContain('£40 you');
    expect(railTexts).toContain('£45 Alice');
    // The current amount belongs to the trailing anchor only — the rail
    // states the movement, not the value twice.
    expect(railTexts.filter((s) => s === '£50')).toHaveLength(1);
    act(() => renderer.unmount());
  });

  it('announces the rail: history label plus every round it shows', () => {
    const { current, all } = chainOfThree();
    const renderer = renderRow(current, negotiationRounds(current, all));
    // The row's main pressable leads the action row's buttons in tree order.
    const pressable = renderer.root.findAllByType(Pressable as never)[0];
    const label = String(pressable.props.accessibilityLabel);
    expect(label).toContain('Earlier:');
    expect(label).toContain('£40 you');
    expect(label).toContain('£45 Alice');
    act(() => renderer.unmount());
  });

  it('collapses rounds beyond the rail behind an honest earlier-count prefix', () => {
    const r0 = makeOffer({ id: 'c0', counterRound: 0, offerPriceGbp: 30, offeredByUserId: 'buyer_1' });
    const r1 = makeOffer({ id: 'c1', counterRound: 1, parentOfferId: 'c0', offerPriceGbp: 35, offeredByUserId: 'seller_1' });
    const r2 = makeOffer({ id: 'c2', counterRound: 2, parentOfferId: 'c1', offerPriceGbp: 42, offeredByUserId: 'buyer_1' });
    const current = makeOffer({ id: 'c3', counterRound: 3, parentOfferId: 'c2', offerPriceGbp: 48, offeredByUserId: 'seller_1' });
    const all = [r0, r1, r2, current];
    const renderer = renderRow(current, negotiationRounds(current, all));

    const railTexts = textNodes(renderer).map(textOf);
    // Three earlier rounds, rail shows the two most recent + the collapsed count.
    expect(railTexts).toContain('1 earlier');
    expect(railTexts).toContain('£42 you');
    expect(railTexts).toContain('£35 Alice');
    // The collapsed oldest round is not drawn.
    expect(railTexts).not.toContain('£30 you');
    act(() => renderer.unmount());
  });

  it('an opening round draws no rail at all', () => {
    const root = makeOffer({ counterRound: 0 });
    const renderer = renderRow(root, negotiationRounds(root, [root]));
    const railTexts = textNodes(renderer).map(textOf);
    expect(railTexts.some((s) => s.includes('offers:row.historyLabel'))).toBe(false);
    const pressable = renderer.root.findAllByType(Pressable as never)[0];
    expect(String(pressable.props.accessibilityLabel)).not.toContain('Earlier:');
    act(() => renderer.unmount());
  });

  it('names the actor honestly — the viewer as "you", everyone else by the resolved label', () => {
    // Seller viewing their own received offers: the buyer authored the
    // opening, the seller countered. Both labels come from data the row is
    // given — never a fabricated name.
    const root = makeOffer({ id: 's0', counterRound: 0, offerPriceGbp: 40, offeredByUserId: 'buyer_1' });
    const current = makeOffer({ id: 's1', counterRound: 1, parentOfferId: 's0', offerPriceGbp: 46, offeredByUserId: 'seller_1' });
    let renderer!: Renderer;
    act(() => {
      renderer = TestRenderer.create(
        <OfferRow
          offer={current}
          direction="received"
          currentUserId="seller_1"
          listingTitle="Vintage jacket"
          listingImageUri={null}
          counterpartyLabel="Buyer"
          chain={negotiationRounds(current, [root, current])}
          nowMs={NOW}
          isActing={false}
          onPress={() => undefined}
          onAction={() => undefined}
        />,
      );
    });
    const railTexts = textNodes(renderer).map(textOf);
    expect(railTexts).toContain('£40 Buyer');
    act(() => renderer.unmount());
  });
});

// ── the author's note ─────────────────────────────────────────────
// The read side of the note both composers write: the server stores it as
// metadata.offerMessage on the offer row (listingOffers.ts create/counter),
// and the row quotes it back as the author's words. Locking it here keeps
// the composer→record→row contract honest on the surface that renders it.
describe('OfferRow — the author\'s attached note', () => {
  it('renders the note the round\'s author wrote, as their words', () => {
    const offer = makeOffer({ metadata: { offerMessage: 'Could you do £40? Can pay today.' } });
    const renderer = renderRow(offer, null);

    const texts = textNodes(renderer).map(textOf);
    expect(texts).toContain('Could you do £40? Can pay today.');
    // The note is announced to screen readers as the author's message, not
    // folded silently into the meta line.
    const pressable = renderer.root.findAllByType(Pressable as never)[0];
    expect(String(pressable.props.accessibilityLabel)).toContain('Message: Could you do £40? Can pay today.');
    act(() => renderer.unmount());
  });

  it('renders no note when none was attached', () => {
    const renderer = renderRow(makeOffer(), null);
    const pressable = renderer.root.findAllByType(Pressable as never)[0];
    expect(String(pressable.props.accessibilityLabel)).not.toContain('Message:');
    act(() => renderer.unmount());
  });

  it('states no note for a value that is not a string, or only whitespace', () => {
    // readOfferMessage is the only reader: a non-string or blank note is
    // "no note" — the row renders nothing rather than an empty quote.
    const blank = makeOffer({ metadata: { offerMessage: '   ' } });
    const blankRenderer = renderRow(blank, null);
    expect(textNodes(blankRenderer).map(textOf)).not.toContain('   ');
    act(() => blankRenderer.unmount());

    const wrongType = makeOffer({ metadata: { offerMessage: 42 } });
    const wrongTypeRenderer = renderRow(wrongType, null);
    expect(textNodes(wrongTypeRenderer).map(textOf).some((s) => s.includes('42'))).toBe(false);
    act(() => wrongTypeRenderer.unmount());
  });
});