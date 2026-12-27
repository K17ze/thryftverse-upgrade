/**
 * offerReviewRestraint.test.tsx
 *
 * The commitment step states everything the record will carry — once.
 *
 *  - the counter's previous round is one quiet fact line under the dominant
 *    amount. The old two-column compare restated the new amount the box was
 *    already painting at display size; the reference review steps (Depop's
 *    counter drawer — FragmentMakeACounterOfferBinding over a single amount
 *    + send; eBay's ReviewOfferExperienceActivity) never draw the number
 *    being committed to twice. Here: £30 appears exactly once, £24 exactly
 *    once.
 *  - the attached note is quoted back as the author's, under a quiet
 *    annotation — the sheet spends its one uppercase eyebrow on the amount.
 *  - the failure state renders the recovery block with its action, never a
 *    silent dead end (§11 — no failure without a recovery).
 *
 * Harness mirrors makeOfferReviewModal.test: boundary modules mocked, the
 * sheet under test real.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { Pressable, StyleSheet, Text } from 'react-native';
import { describe, expect, it, vi } from 'vitest';

const COLORS = {
  background: '#ffffff',
  overlay: '#00000088',
  surfaceAlt: '#f0f0f0',
  textPrimary: '#111111',
  textSecondary: '#555555',
  textMuted: '#767676',
  textInverse: '#ffffff',
  border: '#e0e0e0',
  borderSubtle: '#eeeeee',
  brand: '#0066cc',
  danger: '#c62828',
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
vi.mock('../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('../components/CachedImage', () => ({ CachedImage: () => null }));
// The commit button's own geometry is its component's contract (covered by
// makeOfferSheetAnatomy); this sheet test only reads the sheet's content.
vi.mock('../components/ui/AppButton', () => ({ AppButton: () => null }));

import { MakeOfferReviewSheet } from '../components/offers/MakeOfferReviewSheet';
import { offerShippingNote } from '../utils/checkoutFlow';
import { TypographyV2 } from '../theme/typography.v2';

type Renderer = TestRenderer.ReactTestRenderer;

const textNodes = (renderer: Renderer) =>
  renderer.root.findAllByType(Text as never) as Array<TestRenderer.ReactTestInstance>;
const textOf = (node: TestRenderer.ReactTestInstance): string => {
  const children = Array.isArray(node.props.children) ? node.props.children : [node.props.children];
  return children.filter((c): c is string => typeof c === 'string').join('');
};
const styleOf = (node: TestRenderer.ReactTestInstance) =>
  StyleSheet.flatten(node.props.style) ?? {};

function renderSheet(overrides: Partial<React.ComponentProps<typeof MakeOfferReviewSheet>> = {}) {
  const props: React.ComponentProps<typeof MakeOfferReviewSheet> = {
    isCounterOffer: false,
    previousOffer: undefined,
    itemImageUri: undefined,
    title: 'Vintage jacket',
    price: 100,
    numericOfferGbp: 30,
    platformChargeGbp: 4,
    total: 34,
    expiryHours: 48,
    message: '',
    errorMsg: '',
    isSubmitting: false,
    counterpartyHandle: null,
    counterpartyStanding: null,
    counterpartyPauseLine: null,
    onMessageSeller: vi.fn(),
    onDismiss: vi.fn(),
    onRetry: vi.fn(),
    onConfirm: vi.fn(),
    ...overrides,
  };
  let renderer!: Renderer;
  act(() => {
    renderer = TestRenderer.create(<MakeOfferReviewSheet {...props} />);
  });
  return renderer;
}

describe('review sheet — the counter states its movement once', () => {
  it('draws the dominant amount once and the previous round once', () => {
    const renderer = renderSheet({ isCounterOffer: true, previousOffer: 24 });
    const texts = textNodes(renderer).map(textOf);
    // The committed amount: once, dominant. The movement it came from: once.
    expect(texts.filter((s) => s === '£30')).toHaveLength(1);
    expect(texts.filter((s) => s === '£24')).toHaveLength(1);
    act(() => renderer.unmount());
  });

  it('keeps the committed amount the dominant object of the sheet', () => {
    const renderer = renderSheet({ isCounterOffer: true, previousOffer: 24 });
    const amount = textNodes(renderer).find((n) => textOf(n) === '£30');
    expect(amount, 'dominant amount is missing').toBeTruthy();
    expect(styleOf(amount!).fontSize).toBe(TypographyV2.display.size);
    // The previous-round line recedes: no role on the sheet outguns the amount.
    const sizes = textNodes(renderer)
      .map((n) => styleOf(n).fontSize)
      .filter((s): s is number => typeof s === 'number');
    expect(Math.max(...sizes)).toBe(TypographyV2.display.size);
    act(() => renderer.unmount());
  });

  it('a plain offer states no previous-round line', () => {
    const renderer = renderSheet({ isCounterOffer: false, previousOffer: 24 });
    const texts = textNodes(renderer).map(textOf);
    expect(texts).not.toContain('£24');
    act(() => renderer.unmount());
  });
});

// The confirmation step re-states the shipping fact the compose phase showed
// beside the price (Depop make_offer_price_includes_fees_and_shipping grammar).
// The total excludes postage when the buyer pays, so the commitment step is
// where that would otherwise go unstated. Asserted against offerShippingNote's
// own output — the one owner of the wording — so the test tracks the copy
// rather than a re-typed variant of it.
describe('review sheet — the shipping fact at commitment', () => {
  it('re-states a seller-covered postage fact', () => {
    const renderer = renderSheet({ shippingPayer: 'seller', shippingMethod: null });
    const texts = textNodes(renderer).map(textOf);
    const expected = offerShippingNote('seller', null);
    expect(expected, 'the shipping note owner returned nothing').toBeTruthy();
    expect(texts).toContain(expected);
    act(() => renderer.unmount());
  });

  it('re-states a buyer-paid postage fact as calculated at checkout', () => {
    const renderer = renderSheet({ shippingPayer: 'buyer', shippingMethod: null });
    const texts = textNodes(renderer).map(textOf);
    expect(texts).toContain(offerShippingNote('buyer', null));
    act(() => renderer.unmount());
  });

  it('stays silent when the listing states no shipping fact', () => {
    const renderer = renderSheet({ shippingPayer: null, shippingMethod: null });
    const texts = textNodes(renderer).map(textOf);
    expect(texts).not.toContain(offerShippingNote('seller', null));
    expect(texts).not.toContain(offerShippingNote('buyer', null));
    act(() => renderer.unmount());
  });
});

describe('review sheet — the attached note is quoted, not shouted', () => {
  it('renders the note under a quiet annotation, never an uppercase eyebrow', () => {
    const renderer = renderSheet({ message: 'Could you do £30? Happy to pay today.' });
    const label = textNodes(renderer).find(
      (n) => textOf(n) === 'offers:make.review.messageLabel',
    );
    expect(label, 'message annotation is missing').toBeTruthy();
    expect(styleOf(label!).textTransform).toBeUndefined();
    const note = textNodes(renderer).find(
      (n) => textOf(n) === 'Could you do £30? Happy to pay today.',
    );
    expect(note, 'the note itself is missing').toBeTruthy();
    act(() => renderer.unmount());
  });

  it('an empty note renders no block at all', () => {
    const renderer = renderSheet({ message: '   ' });
    const texts = textNodes(renderer).map(textOf);
    expect(texts).not.toContain('offers:make.review.messageLabel');
    act(() => renderer.unmount());
  });
});

describe('review sheet — failure carries its recovery', () => {
  it('renders the error text and a retry action when the send failed', () => {
    const renderer = renderSheet({ errorMsg: 'The seller stopped accepting offers.' });
    const texts = textNodes(renderer).map(textOf);
    expect(texts).toContain('The seller stopped accepting offers.');
    const retry = renderer.root
      .findAllByType(Pressable as never)
      .find((n) => n.props.accessibilityLabel === 'offers:make.a11y.retrySubmitting');
    expect(retry, 'retry action is missing from the failure state').toBeTruthy();
    act(() => renderer.unmount());
  });
});