/**
 * The chat offer card's reconciling window (§37.7, wave-9 R2).
 *
 * ChatCommerceCard bypasses MessageBubble's status glyph, so during the
 * unknown-outcome window — the lifecycle tap's response was dropped and the
 * outcome is being checked against the server's record — the card used to
 * look identical to a pending offer with live buttons. The reconciling
 * state was invisible: nothing distinguished "nothing happened" from "the
 * server has not answered yet".
 *
 * This pins the visible treatment:
 *
 * 1. While the message carries the reconciling marker AND the offer is
 *    still pending, the card renders ONE warning-toned checking line — the
 *    existing meta/type grammar, not a new chrome family, no motion.
 * 2. The action buttons stay (retap-safe): the line annotates the state,
 *    it does not replace the controls.
 * 3. Clearance on convergence: when the offer status syncs to a terminal
 *    state (syncOfferChatCardStatus) or the marker clears (thread sync /
 *    replay resolution), the line is gone — a converged card never keeps
 *    checking.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../constants/colors';
import { englishCopy, appTranslationWithEnglish } from './helpers/englishCopy';
import { ChatCommerceCard } from '../components/chat/ChatCommerceCard';
import type { Message } from '../hooks/chat';

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: LIGHT_COLORS, isDark: false }),
}));

vi.mock('../i18n/useAppTranslation', () => appTranslationWithEnglish());
vi.mock('../i18n/i18n', () => ({
  namespaceT: (ns: string) => (key: string) => englishCopy(ns, key),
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

/** The checking line's copy — resolved through the same bundle the app loads. */
const CHECKING = englishCopy('offers', 'make.recovery.checking');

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

/** Every text colour any rendered node carries. */
function textInks(tree: TestRenderer.ReactTestRenderer): string[] {
  const inks: string[] = [];
  for (const node of tree.root.findAll(() => true)) {
    const style = node.props?.style;
    const entries = Array.isArray(style) ? style : [style];
    for (const entry of entries) {
      if (entry && typeof entry === 'object' && 'color' in entry) {
        inks.push(String((entry as { color?: unknown }).color));
      }
    }
  }
  return inks;
}

describe('the offer card states the reconciling window while it is open', () => {
  it('renders exactly one warning-toned checking line', () => {
    const tree = renderCard(offerMessage({ status: 'reconciling' }));
    const text = allText(tree);
    expect(text).toContain(CHECKING);
    // One line — not a banner family, not a restated heading.
    expect(textStrings(tree).filter((line) => line === CHECKING)).toHaveLength(1);
    // Warning tone on the existing token grammar — the card has no other
    // warningText source in this fixture, so the ink belongs to the line.
    expect(textInks(tree)).toContain(LIGHT_COLORS.warningText);
  });

  it('keeps the action buttons — the line annotates, it does not replace', () => {
    const tree = renderCard(offerMessage({ status: 'reconciling' }));
    const text = allText(tree);
    // The recipient's actions are still on the card (retap-safe replay).
    expect(text).toContain(englishCopy('messaging', 'offers.accept'));
    expect(text).toContain(englishCopy('messaging', 'offers.pass'));
  });

  it('shows nothing extra on a plain pending offer — the marker is what opens the window', () => {
    const tree = renderCard(offerMessage({ status: 'sent' }));
    expect(allText(tree)).not.toContain(CHECKING);
  });
});

describe('the checking line clears when the row converges', () => {
  it('clears when the offer status syncs (syncOfferChatCardStatus) even while the marker lingers', () => {
    // The edited-event merge flips the offer status but preserves the
    // message's reconciling marker — the converged status must still win.
    const tree = renderCard(
      offerMessage({
        status: 'reconciling',
        offer: { ...offerMessage().offer, status: 'accepted' },
      }),
    );
    const text = allText(tree);
    expect(text).not.toContain(CHECKING);
    expect(text).toContain(englishCopy('messaging', 'offers.accepted'));
  });

  it('clears when the marker clears (thread sync / replay resolution)', () => {
    const tree = renderCard(offerMessage({ status: 'sent' }));
    expect(allText(tree)).not.toContain(CHECKING);
  });

  it('never renders on a terminal offer even if the marker lingers', () => {
    const tree = renderCard(
      offerMessage({
        status: 'reconciling',
        offer: { ...offerMessage().offer, status: 'declined' },
      }),
    );
    expect(allText(tree)).not.toContain(CHECKING);
  });
});