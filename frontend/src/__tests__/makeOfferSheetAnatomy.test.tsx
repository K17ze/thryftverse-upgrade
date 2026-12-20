/**
 * makeOfferSheetAnatomy.test.tsx
 *
 * The detail make-offer sheet's eBay anatomy (com.ebay.mobile 6.277.0.3,
 * `best_offer_make_offer_experience` / `best_offer_field_*` /
 * `best_offer_item_card` / `best_offer_label_value`):
 *
 *  - the amount field is the dominant type role on the surface, its currency
 *    mark is a separate fixed 24sp glyph, and the field caps at 14 characters
 *    with the `done` IME;
 *  - the review state keeps its footer OUTSIDE the scrolling content: 1dp
 *    borderSubtle rule, primary then secondary stacked at full width (8dp
 *    apart), legal line 8dp below;
 *  - the review → confirm transition calls the existing create-offer submit
 *    exactly once, and compose → review calls it not at all;
 *  - Back returns to compose with the typed amount intact (a state change,
 *    never a reset);
 *  - a failure is a Notice banner (alert + subtle danger surface), not
 *    coloured inline text;
 *  - the review fee rows use the reference's 40/60 label:value split.
 *
 * The harness mocks the boundary modules (theme, prices, currency, network,
 * offers API, sheet shell) and keeps the component under test real.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { StyleSheet } from 'react-native';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setAccountScope } from '../lib/accountScope';
import { appStorage } from '../storage/mmkv';

const COLORS = {
  background: '#ffffff',
  surface: '#ffffff',
  surfaceAlt: '#f0f0f0',
  surfaceElevated: '#ffffff',
  textPrimary: '#111111',
  textSecondary: '#555555',
  textMuted: '#767676',
  textInverse: '#ffffff',
  border: '#e0e0e0',
  borderSubtle: '#eeeeee',
  brand: '#0066cc',
  input: '#fafafa',
  danger: '#c62828',
  dangerSubtle: '#fdecec',
  dangerBorder: '#f3b6b6',
  dangerText: '#b3261e',
};

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: COLORS, isDark: false }),
}));

vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({
    formatFromFiat: (value: number) => `£${Number(value).toFixed(2)}`,
  }),
}));

vi.mock('../context/CurrencyContext', () => ({
  useCurrencyContext: () => ({ currencyCode: 'GBP', fxRates: {} }),
}));

vi.mock('../hooks/useConnectivity', () => ({
  useConnectivity: () => ({ isOffline: false }),
}));

vi.mock('../hooks/useReducedMotion', () => ({
  useReducedMotion: () => false,
}));

vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));

vi.mock('../services/listingOffersApi', () => ({
  createListingOfferOnApi: vi.fn(),
  lookupOfferByIdempotencyKey: vi.fn(),
  offerBelowFloorFromError: vi.fn(() => null),
  sellerAwayFromError: vi.fn(() => null),
}));

vi.mock('../utils/haptics', () => ({
  haptics: { tap: vi.fn(), press: vi.fn(), success: vi.fn(), error: vi.fn() },
  triggerHaptic: vi.fn(),
  hapticForScale: () => 'light',
}));

vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('../components/CachedImage', () => ({ CachedImage: () => null }));

// The sheet shell is the sheet's own concern; this component only has to put
// the review footer into its dedicated slot rather than into the scrolling
// children. The harness exposes those two regions separately so a test can
// prove which one the footer landed in.
vi.mock('../components/BottomSheet', async () => {
  const ReactModule = await import('react');
  const el = ReactModule.createElement;
  return {
    BottomSheet: ({
      children,
      footer,
    }: {
      children?: import('react').ReactNode;
      footer?: import('react').ReactNode;
    }) =>
      el(
        'BottomSheet',
        null,
        el('View', { testID: 'sheet-scroll-body' }, children),
        footer ? el('View', { testID: 'sheet-fixed-footer' }, footer) : null,
      ),
  };
});
import { MakeOfferSheet } from '../components/commerce/detail/MakeOfferSheet';
import { AppButton } from '../components/ui/AppButton';
import { Space, Stroke, Control } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { createListingOfferOnApi, lookupOfferByIdempotencyKey, type ListingOffer } from '../services/listingOffersApi';

const submit = vi.mocked(createListingOfferOnApi);

const LISTING = {
  id: 'lst_1',
  title: 'Vintage jacket',
  price: 100,
  image: undefined,
};

const OFFER = {
  id: 'off_1',
  listingId: 'lst_1',
  offerPriceGbp: 40,
  originalPriceGbp: 100,
  offeredByUserId: 'buyer_1',
  sellerId: 'seller_1',
  parentOfferId: null,
  conversationId: 'conv_1',
  expiresAt: '2026-11-03T12:00:00.000Z',
  counterRound: 0,
} as unknown as ListingOffer;

function renderSheet(overrides: Record<string, unknown> = {}) {
  const onSent = vi.fn();
  const onDismiss = vi.fn();
  let renderer: TestRenderer.ReactTestRenderer | null = null;
  const element = (visible: boolean) => (
    <MakeOfferSheet
      onDismiss={onDismiss}
      listing={LISTING}
      sellerId="seller_1"
      onSent={onSent}
      {...overrides}
      visible={visible}
    />
  );
  act(() => {
    renderer = TestRenderer.create(element(true));
  });
  return {
    renderer: renderer!,
    onSent,
    onDismiss,
    setVisible: (visible: boolean) => act(() => renderer!.update(element(visible))),
  };
}

type Renderer = TestRenderer.ReactTestRenderer;

const textInstances = (renderer: Renderer) => renderer.root.findAllByType('Text' as never);
const inputInstances = (renderer: Renderer) => renderer.root.findAllByType('TextInput' as never);
const appButtons = (renderer: Renderer) => renderer.root.findAllByType(AppButton);
const buttonByTitle = (renderer: Renderer, title: string) =>
  appButtons(renderer).find((button) => button.props.title === title);
const fixedFooterSlot = (renderer: Renderer) =>
  renderer.root.findAllByType('View' as never).find((node) => node.props.testID === 'sheet-fixed-footer');
const scrollBody = (renderer: Renderer) =>
  renderer.root.findAllByType('View' as never).find((node) => node.props.testID === 'sheet-scroll-body');
const styleOf = (node: TestRenderer.ReactTestInstance) => StyleSheet.flatten(node.props.style) ?? {};

const typeAmount = (renderer: Renderer, value: string) => {
  act(() => {
    inputInstances(renderer)[0].props.onChangeText(value);
  });
};

const pressReview = (renderer: Renderer) => {
  const review = buttonByTitle(renderer, 'Review offer');
  expect(review, 'compose CTA is missing').toBeTruthy();
  act(() => review!.props.onPress());
};

beforeEach(() => {
  appStorage.clearAll();
  setAccountScope('buyer_1');
  submit.mockReset();
  submit.mockResolvedValue(OFFER);
});

describe('amount field — the dominant element (52sp stand-in)', () => {
  it('paints the amount at the largest published money role and marks the currency separately', () => {
    const { renderer } = renderSheet();

    const input = inputInstances(renderer)[0];
    const inputStyle = styleOf(input);
    expect(inputStyle.fontSize).toBe(TypographyV2.priceEntry.size);
    expect(inputStyle.fontVariant).toEqual(['tabular-nums']);
    // `priceEntry` is the largest published role in this ladder; the
    // reference's 52sp has no counterpart, so no text outgrows the field.
    const largestRoleSize = Math.max(
      ...Object.values(TypographyV2).map((role) => role.size),
    );
    expect(inputStyle.fontSize).toBe(largestRoleSize);

    const renderedTypeSizes = textInstances(renderer)
      .map((node) => styleOf(node).fontSize)
      .filter((size): size is number => typeof size === 'number');
    expect(Math.max(...renderedTypeSizes, inputStyle.fontSize)).toBe(inputStyle.fontSize);

    // The currency mark is its own Text at the fixed 24sp step — never the
    // amount's 36pt role, so it cannot scale with the typed digits.
    const mark = textInstances(renderer).find((node) => node.props.children === '£');
    expect(mark, 'currency mark is missing').toBeTruthy();
    expect(styleOf(mark!).fontSize).toBe(TypographyV2.screenTitle.size);
    expect(styleOf(mark!).fontSize).not.toBe(inputStyle.fontSize);

    act(() => renderer.unmount());
  });

  it('caps the field at 14 characters and asks for the done IME', () => {
    const { renderer } = renderSheet();
    const input = inputInstances(renderer)[0];
    expect(input.props.maxLength).toBe(14);
    expect(input.props.returnKeyType).toBe('done');
    act(() => renderer.unmount());
  });
});

describe('review footer — fixed, primary + secondary + legal', () => {
  it('uses the sheet footer slot, never the scrolling content', () => {
    const { renderer } = renderSheet();
    expect(fixedFooterSlot(renderer)).toBeUndefined();

    pressReview(renderer);

    const slot = fixedFooterSlot(renderer);
    expect(slot, 'review footer is not in the sheet footer slot').toBeTruthy();
    expect(slot!.findAllByType(AppButton)).toHaveLength(2);
    // The scrolling body above it carries the review content, not the actions.
    expect(scrollBody(renderer)!.findAllByType(AppButton)).toHaveLength(0);
    expect(scrollBody(renderer)!.findAllByType('Text' as never).some(
      (node) => node.props.children === 'Review your offer',
    )).toBe(true);

    act(() => renderer.unmount());
  });

  it('draws the 1dp borderSubtle rule, primary then secondary full width, and the legal line', () => {
    const { renderer } = renderSheet();
    pressReview(renderer);

    const footer = fixedFooterSlot(renderer)!.findAllByType('View' as never).find(
      (node) => node.props.testID === 'make-offer-review-footer',
    );
    expect(footer, 'review footer container is missing').toBeTruthy();
    const footerStyle = styleOf(footer!);
    expect(footerStyle.borderTopWidth).toBe(Stroke.standard);
    expect(footerStyle.borderTopColor).toBe(COLORS.borderSubtle);
    expect(footerStyle.paddingTop).toBe(Space.md);

    const actions = footer!.findAllByType(AppButton);
    expect(actions.map((button) => button.props.variant)).toEqual(['primary', 'secondary']);
    expect(styleOf(actions[0]).width).toBe('100%');
    expect(styleOf(actions[1]).width).toBe('100%');
    // "each full width, 8dp top"
    expect(styleOf(actions[1]).marginTop).toBe(Space.sm);

    // Legal disclaimer 8dp below the secondary.
    const legal = footer!.findAllByType('Text' as never).find(
      (node) => typeof node.props.children === 'string' && node.props.children.includes('isn’t binding'),
    );
    expect(legal, 'legal disclaimer is missing').toBeTruthy();
    expect(styleOf(legal!).marginTop).toBe(Space.sm);
    expect(styleOf(legal!).fontSize).toBe(TypographyV2.disclosure.size);

    act(() => renderer.unmount());
  });
});

describe('review → confirm', () => {
  it('does not submit on the compose step', () => {
    const { renderer } = renderSheet();
    typeAmount(renderer, '40.00');
    pressReview(renderer);
    expect(submit).not.toHaveBeenCalled();
    act(() => renderer.unmount());
  });

  it('calls the existing create-offer submit exactly once from confirm', async () => {
    const { renderer, onSent, onDismiss } = renderSheet();
    typeAmount(renderer, '40.00');
    pressReview(renderer);

    const confirm = buttonByTitle(renderer, 'Confirm and send');
    expect(confirm, 'confirm action is missing from review').toBeTruthy();
    await act(async () => {
      await confirm!.props.onPress();
    });

    expect(submit).toHaveBeenCalledTimes(1);
    expect(submit).toHaveBeenCalledWith(
      expect.objectContaining({
        listingId: 'lst_1',
        offerPriceGbp: 40,
        expiryHours: 48,
        metadata: { originalPriceGbp: 100, source: 'detail_sheet' },
      }),
      expect.objectContaining({ ownerId: 'buyer_1' }),
    );
    expect(onSent).toHaveBeenCalledTimes(1);
    expect(onSent).toHaveBeenCalledWith(
      expect.objectContaining({
        conversationId: 'conv_1',
        partnerUserId: 'seller_1',
        offerPayload: expect.objectContaining({
          offerId: 'off_1',
          price: 40,
          originalPrice: 100,
          counterRound: 0,
        }),
      }),
    );
    expect(onDismiss).toHaveBeenCalledTimes(1);

    act(() => renderer.unmount());
  });

  it('keeps the typed amount across back → compose and never resets it', () => {
    const { renderer } = renderSheet();
    typeAmount(renderer, '33.50');
    pressReview(renderer);

    const back = buttonByTitle(renderer, 'Back');
    expect(back, 'review back action is missing').toBeTruthy();
    act(() => back!.props.onPress());

    // Back is a state change: the amount, the compose CTA and the absence of
    // the review footer all come back, and nothing was submitted.
    expect(inputInstances(renderer)[0].props.value).toBe('33.50');
    expect(buttonByTitle(renderer, 'Review offer')).toBeTruthy();
    expect(fixedFooterSlot(renderer)).toBeUndefined();
    expect(submit).not.toHaveBeenCalled();

    act(() => renderer.unmount());
  });

  it('restores a pending amount on reopen and reuses the exact attempt after a missing result', async () => {
    submit.mockRejectedValueOnce(new Error('response lost'));
    const first = renderSheet();
    typeAmount(first.renderer, '40.00');
    pressReview(first.renderer);
    await act(async () => { await buttonByTitle(first.renderer, 'Confirm and send')!.props.onPress(); });
    expect(first.onSent).not.toHaveBeenCalled();
    act(() => first.renderer.unmount());

    const resumed = renderSheet({ conversationId: 'different-conversation' });
    expect(inputInstances(resumed.renderer)).toHaveLength(0);
    expect(buttonByTitle(resumed.renderer, 'Retry same offer')).toBeUndefined();
    vi.mocked(lookupOfferByIdempotencyKey).mockResolvedValueOnce({ status: 'safe_to_retry' });
    await act(async () => { await buttonByTitle(resumed.renderer, 'Check offer')!.props.onPress(); });
    expect(submit).toHaveBeenCalledTimes(1);
    await act(async () => { await buttonByTitle(resumed.renderer, 'Retry same offer')!.props.onPress(); });
    expect(submit).toHaveBeenCalledTimes(2);
    expect(submit.mock.calls[1][0]).toEqual(submit.mock.calls[0][0]);
    expect(resumed.onSent).toHaveBeenCalledOnce();
    act(() => resumed.renderer.unmount());
  });

  it('lets the buyer check an old offer on a closed listing without showing a resend', async () => {
    submit.mockRejectedValueOnce(new Error('response lost'));
    const first = renderSheet();
    typeAmount(first.renderer, '40');
    pressReview(first.renderer);
    await act(async () => { await buttonByTitle(first.renderer, 'Confirm and send')!.props.onPress(); });
    act(() => first.renderer.unmount());
    const resumed = renderSheet({ canSubmitOffer: false });
    vi.mocked(lookupOfferByIdempotencyKey).mockResolvedValueOnce({ status: 'safe_to_retry' });
    await act(async () => { await buttonByTitle(resumed.renderer, 'Check offer')!.props.onPress(); });
    expect(buttonByTitle(resumed.renderer, 'Retry same offer')).toBeUndefined();
    expect(submit).toHaveBeenCalledOnce();
    act(() => resumed.renderer.unmount());
  });

  it.each(['hidden', 'unmounted'])('recovers a confirmed response when the sheet is %s', async (dismissal) => {
    let finishSubmission!: (offer: ListingOffer) => void;
    submit.mockImplementationOnce(() => new Promise((resolve) => { finishSubmission = resolve; }));
    const first = renderSheet();
    typeAmount(first.renderer, '40');
    pressReview(first.renderer);
    let sending: Promise<void>;
    act(() => { sending = buttonByTitle(first.renderer, 'Confirm and send')!.props.onPress(); });
    if (dismissal === 'hidden') first.setVisible(false);
    else act(() => first.renderer.unmount());

    await act(async () => {
      finishSubmission(OFFER);
      await sending;
    });
    expect(first.onSent).not.toHaveBeenCalled();

    const resumed = dismissal === 'hidden' ? first : renderSheet();
    if (resumed === first) resumed.setVisible(true);
    vi.mocked(lookupOfferByIdempotencyKey).mockResolvedValueOnce({ status: 'acknowledged', value: OFFER });
    await act(async () => { await buttonByTitle(resumed.renderer, 'Check offer')!.props.onPress(); });
    expect(resumed.onSent).toHaveBeenCalledOnce();
    expect(submit).toHaveBeenCalledOnce();
    act(() => resumed.renderer.unmount());
  });
});

describe('state messaging', () => {
  it('renders a failure as a Notice banner (alert + subtle surface), not coloured inline text', () => {
    const { renderer } = renderSheet();
    typeAmount(renderer, '');
    pressReview(renderer);

    expect(submit).not.toHaveBeenCalled();
    expect(fixedFooterSlot(renderer)).toBeUndefined();

    const notice = renderer.root.findAll(
      (node) => node.props?.accessibilityRole === 'alert',
    )[0];
    expect(notice, 'failure is not rendered as a notice').toBeTruthy();
    expect(notice.props.accessibilityLiveRegion).toBe('polite');
    expect(styleOf(notice).backgroundColor).toBe(COLORS.dangerSubtle);
    expect(styleOf(notice).borderColor).toBe(COLORS.dangerBorder);
    expect(
      textInstances(renderer).some((node) => node.props.children === 'Enter a valid offer amount.'),
    ).toBe(true);

    act(() => renderer.unmount());
  });
});

describe('review fee rows — 40/60 label:value split', () => {
  it('gives the label weight 4 and the value weight 6 (Body1 / Body1Secondary)', () => {
    const { renderer } = renderSheet();
    typeAmount(renderer, '40.00');
    pressReview(renderer);

    const label = textInstances(renderer).find(
      (node) => node.props.children === 'Platform charge',
    );
    expect(label, 'fee row is missing from review').toBeTruthy();
    // The mocked Text is a forwardRef wrapper around the host Text, so walk up
    // to the row's host View before reading its two children.
    let row: TestRenderer.ReactTestInstance | null = label!.parent;
    while (row && !(typeof row.type === 'string' && String(row.type) === 'View')) row = row.parent;
    expect(row, 'fee row container is missing').toBeTruthy();
    const rowTexts = row!.findAllByType('Text' as never);
    expect(rowTexts).toHaveLength(2);
    expect(styleOf(rowTexts[0]).flex).toBe(4);
    expect(styleOf(rowTexts[1]).flex).toBe(6);
    expect(styleOf(rowTexts[0]).fontSize).toBe(TypographyV2.body.size);
    expect(styleOf(rowTexts[1]).fontSize).toBe(TypographyV2.body.size);

    act(() => renderer.unmount());
  });
});

describe('explainer row — offer terms before review', () => {
  // The card now renders through FlagshipGuidanceCard (wave 93), so the
  // testID prop lands on an intermediate composite as well as the root View.
  // The locked contract is the root View's geometry — select the host node.
  const explainerNode = (renderer: Renderer) =>
    renderer.root.findAll(
      (node) => typeof node.type === 'string' && node.props.testID === 'offer-explainer-card'
    )[0];
  const hasText = (renderer: Renderer, text: string) =>
    textInstances(renderer).some((node) => node.props.children === text);

  it('shows the fixed offer window between the amount and Review', () => {
    const { renderer } = renderSheet();

    const explainer = explainerNode(renderer);
    expect(explainer, 'compose step is missing the explainer card').toBeTruthy();
    const sheetStyle = StyleSheet.flatten(explainer.props.style) ?? {};
    // DEP-038: the reference explainer is a CardView with android:minHeight="54dp".
    expect(sheetStyle.minHeight).toBe(Control.explainerRow);
    expect(sheetStyle.borderTopWidth).toBe(Stroke.hairline); // the 1dp rule before it (DEP-035)

    // The amount leads compose. The terms are visible before Review.
    const docOrder = renderer.root.findAll(() => true);
    expect(docOrder.indexOf(inputInstances(renderer)[0])).toBeLessThan(docOrder.indexOf(explainer));
    expect(docOrder.indexOf(explainer)).toBeLessThan(docOrder.indexOf(buttonByTitle(renderer, 'Review offer')!));

    // The mechanism line states only what this app implements.
    expect(
      hasText(renderer, 'The seller can accept, decline or counter. Your offer expires after 48 hours.'),
      'mechanism line is missing',
    ).toBe(true);
    // No floor on this listing → no invented floor line (F08).
    expect(hasText(renderer, 'This listing has a minimum offer of')).toBe(false);

    act(() => renderer.unmount());
  });

  it('states the declared floor as an exact fact when the listing carries one', () => {
    const { renderer } = renderSheet({
      listing: { ...LISTING, offerFloorGbp: 80 },
    });

    expect(explainerNode(renderer), 'explainer missing on a floored listing').toBeTruthy();
    expect(hasText(renderer, 'This listing has a minimum offer of £80.00.')).toBe(true);

    act(() => renderer.unmount());
  });

  it('both make-offer compose surfaces mount it — the detail sheet and the full screen', () => {
    const read = (rel: string) =>
      readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
    const priceSection = read('../components/offers/MakeOfferPriceSection.tsx');
    // The full-screen composer threads the author voice through (the
    // seller-authored private offer speaks from the seller's side of the
    // table); the floor fact stays the mount's first prop either way.
    expect(priceSection).toMatch(/<MakeOfferExplainerCard offerFloorGbp=\{offerFloorGbp\}/);
    const detailWiring = read('../components/itemdetail/ItemDetailSheets.tsx');
    expect(detailWiring).toMatch(/offerFloorGbp: item\.offerFloorGbp \?\? null/);
  });
});

// The note the backend and the full composer both carry: `createOfferSchema`
// accepts `message` (backend/api/src/routes/listingOffers.ts), stored as
// metadata.offerMessage and read back by the Offers row. The sheet composes
// it with the full composer's own primitive — one capability set, two
// surfaces — and the review quotes it back before the send.
describe('the optional note — one capability set with the full composer', () => {
  const typeMessage = (renderer: Renderer, value: string) => {
    act(() => {
      inputInstances(renderer)[1].props.onChangeText(value);
    });
  };
  const hasText = (renderer: Renderer, text: string) =>
    textInstances(renderer).some((node) => node.props.children === text);

  it('composes the note with the full composer\'s own primitive', () => {
    const { renderer } = renderSheet();

    // The same MakeOfferMessageSection the full screen mounts: the amount
    // stays the first text input, the note is the second, capped at the
    // server's own 500-character limit.
    const inputs = inputInstances(renderer);
    expect(inputs).toHaveLength(2);
    expect(inputs[1].props.placeholder).toBe('Add a note for the seller (optional)');
    expect(inputs[1].props.maxLength).toBe(500);
    expect(hasText(renderer, 'Add a message')).toBe(true);

    const docOrder = renderer.root.findAll(() => true);
    expect(docOrder.indexOf(inputs[0])).toBeLessThan(docOrder.indexOf(inputs[1]));
    act(() => renderer.unmount());
  });

  it('rides the create payload as the trimmed note the author wrote', async () => {
    const { renderer } = renderSheet();
    typeAmount(renderer, '40.00');
    typeMessage(renderer, '  Could you do £40? Can pay today.  ');
    pressReview(renderer);

    const confirm = buttonByTitle(renderer, 'Confirm and send');
    expect(confirm, 'confirm action is missing from review').toBeTruthy();
    await act(async () => {
      await confirm!.props.onPress();
    });

    expect(submit).toHaveBeenCalledWith(
      expect.objectContaining({
        listingId: 'lst_1',
        offerPriceGbp: 40,
        message: 'Could you do £40? Can pay today.',
      }),
      expect.objectContaining({ ownerId: 'buyer_1' }),
    );
    act(() => renderer.unmount());
  });

  it('sends no note when the field is empty or whitespace', async () => {
    const { renderer } = renderSheet();
    typeAmount(renderer, '40.00');
    typeMessage(renderer, '   ');
    pressReview(renderer);

    const confirm = buttonByTitle(renderer, 'Confirm and send');
    await act(async () => {
      await confirm!.props.onPress();
    });

    // "No note" is a different fact from "an empty note" — the wire input
    // carries no message the server's min(1) rule would reject.
    expect(submit).toHaveBeenCalledOnce();
    expect((submit.mock.calls[0][0] as { message?: unknown }).message).toBeUndefined();
    act(() => renderer.unmount());
  });

  it('keeps the typed note across back → compose, never resetting it', () => {
    const { renderer } = renderSheet();
    typeAmount(renderer, '33.50');
    typeMessage(renderer, 'Happy to pay today.');
    pressReview(renderer);

    const back = buttonByTitle(renderer, 'Back');
    expect(back, 'review back action is missing').toBeTruthy();
    act(() => back!.props.onPress());

    // Back is a state change: the note, like the amount, comes back exactly
    // as the buyer left it, and nothing was submitted.
    expect(inputInstances(renderer)[1].props.value).toBe('Happy to pay today.');
    expect(buttonByTitle(renderer, 'Review offer')).toBeTruthy();
    expect(submit).not.toHaveBeenCalled();
    act(() => renderer.unmount());
  });

  it('quotes the note back at the commitment step, and only when one was written', () => {
    const { renderer } = renderSheet();
    typeAmount(renderer, '40.00');
    typeMessage(renderer, 'Could you do £40? Can pay today.');
    pressReview(renderer);

    // The commitment step states everything the record will carry — the
    // note under a quiet annotation, the full composer's review grammar.
    expect(hasText(renderer, 'Your message')).toBe(true);
    expect(hasText(renderer, 'Could you do £40? Can pay today.')).toBe(true);
    act(() => renderer.unmount());

    const blank = renderSheet();
    typeAmount(blank.renderer, '40.00');
    pressReview(blank.renderer);
    expect(hasText(blank.renderer, 'Your message')).toBe(false);
    act(() => blank.renderer.unmount());
  });
});
