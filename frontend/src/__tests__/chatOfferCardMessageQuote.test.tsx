/**
 * The chat offer card's author note (wave 0889de42 residual).
 *
 * The composer (PDP sheet + full composer) captures an optional note with
 * the offer, the server stores it as `metadata.offerMessage`, and the
 * chat-card payload now carries it (`offerChatCards.buildOfferPayload`).
 * This pins the render side:
 *
 * 1. The note renders as a quiet quote under the price — the author's
 *    words, at the Offers row's secondary strength, never a badge or chip.
 * 2. A note that is only whitespace, or absent, states no note — the card
 *    renders exactly what a no-note offer renders, never an empty quote.
 * 3. The note rides every status: it is part of the offer record, so an
 *    accepted/declined/expired card still shows the author's words.
 *
 * The locked card families stay untouched: the reconciling marker, the
 * countdown anchor and the action grammar are asserted by their own suites
 * (chatOfferCardReconciling, chatOfferCardClockAnchor) against fixtures
 * with no note — this suite adds data, not chrome.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../constants/colors';
import { appTranslationWithEnglish } from './helpers/englishCopy';
import { ChatCommerceCard } from '../components/chat/ChatCommerceCard';
import type { Message } from '../hooks/chat';

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: LIGHT_COLORS, isDark: false }),
}));

vi.mock('../i18n/useAppTranslation', () => appTranslationWithEnglish());
vi.mock('../i18n/i18n', () => ({
  namespaceT: (ns: string) => (key: string) => key,
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({
    formatFromFiat: (amount: number) => `£${(amount / 100).toFixed(2)}`,
    currencyCode: 'GBP',
  }),
}));

vi.mock('../components/AnimatedPressable', () => ({
  AnimatedPressable: (props: Record<string, unknown>) => React.createElement('CardPress', props),
}));
vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('../components/CachedImage', () => ({
  CachedImage: (props: Record<string, unknown>) => React.createElement('CardImage', props),
}));
vi.mock('../store/useStore', () => ({
  useStore: (selector: (state: unknown) => unknown) => selector({ currentUser: { id: 'me' } }),
}));

const NOTE = 'Could you do £40? Can pay today.';

function offerMessage(overrides: Partial<Message> = {}): Message {
  return {
    id: 'msg-1',
    type: 'offer',
    sender: 'other',
    senderId: 'u-buyer',
    timestamp: '2026-12-01T10:00:00.000Z',
    status: 'sent',
    offer: {
      offerId: 'offer-1',
      price: 80,
      offerPrice: 80,
      amount: 80,
      originalPrice: 100,
      status: 'pending',
      buyerId: 'u-buyer',
      sellerId: 'me',
      offeredByUserId: 'u-buyer',
      counterRound: 0,
    },
    ...overrides,
  };
}

function withNote(message: string | undefined): Message {
  return offerMessage({
    offer: { ...offerMessage().offer, ...(message !== undefined ? { message } : {}) },
  });
}

function renderCard(message: Message): TestRenderer.ReactTestRenderer {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      <ChatCommerceCard
        message={message}
        spacingTop={8}
        marginBottom={8}
        isGroup={false}
        formatFromFiat={(amount: number) => `£${(amount / 100).toFixed(2)}`}
        navigation={{} as never}
        onAcceptOffer={vi.fn()}
        onDeclineOffer={vi.fn()}
        onCancelOffer={vi.fn()}
        onCounterOffer={vi.fn()}
        onOfferExpired={vi.fn()}
      />,
    );
  });
  return tree;
}

/** Every string a render prints, one entry per text node, in order. */
function textStrings(tree: TestRenderer.ReactTestRenderer): string[] {
  const texts: string[] = [];
  for (const node of tree.root.findAll(() => true)) {
    for (const child of node.children) if (typeof child === 'string') texts.push(child);
  }
  return texts;
}

function allText(tree: TestRenderer.ReactTestRenderer): string {
  return textStrings(tree).join('\n');
}

describe('the offer card quotes the author\'s attached note', () => {
  it('renders the note the round\'s author wrote, as their words', () => {
    const tree = renderCard(withNote(NOTE));
    const text = allText(tree);
    expect(text).toContain(NOTE);
    // Once — the note is not restated anywhere else on the card.
    expect(textStrings(tree).filter((line) => line === NOTE)).toHaveLength(1);
  });

  it('renders exactly what a no-note offer renders when the note is blank', () => {
    // Whitespace-only states no note (the Offers row's rule) — the card
    // must not grow an empty quote for it.
    const blank = allText(renderCard(withNote('   ')));
    const absent = allText(renderCard(withNote(undefined)));
    const baseline = allText(renderCard(offerMessage()));
    expect(blank).toEqual(baseline);
    expect(absent).toEqual(baseline);
  });

  it('rides every status — the note is part of the offer record', () => {
    for (const status of ['accepted', 'declined', 'expired', 'cancelled'] as const) {
      const tree = renderCard(
        offerMessage({
          offer: { ...offerMessage().offer, status, message: NOTE },
        }),
      );
      expect(allText(tree)).toContain(NOTE);
    }
  });
});