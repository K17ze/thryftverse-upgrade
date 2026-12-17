/**
 * The chat offer card's countdown anchor (engineering consistency).
 *
 * What this file exists because of: the card's `useOfferCountdown` used to
 * compute `expiresAt - Date.now()` — the handset's own clock. A phone
 * running fast retired a live offer's actions early; one running slow kept
 * a dead offer's Accept/Counter buttons up, offering a move the server
 * answers 410 — until the next refetch. The Offers screen already refuses
 * this ("A handset clock is not allowed to decide what a row means",
 * locked by offersLifecycleSurface); the card now counts against the
 * server's time through the shared device↔server skew (`useServerClock`
 * publishes it; the chat pipeline carries no `serverNow` of its own).
 *
 * The pinned contract:
 *
 * 1. With a measured skew, the card's state follows the SERVER's clock,
 *    not the handset's — a fast handset does not expire a live offer, a
 *    slow handset does not keep a dead one's actions.
 * 2. The countdown text itself is the server-anchored remaining time.
 * 3. Until any surface has measured a skew, the count is the handset's —
 *    honest degradation, never a fabricated time (zero offset).
 *
 * Grammar, actions and status semantics are untouched: this locks the
 * clock anchor only. The locked families (commerceChatCardStateTruth,
 * chatOfferCardReconciling) render the same card and stay green.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../constants/colors';
import { englishCopy, appTranslationWithEnglish } from './helpers/englishCopy';
import { ChatCommerceCard } from '../components/chat/ChatCommerceCard';
import { setServerClockOffset } from '../lib/serverClockOffset';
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

/** The true instant every skew in this file is measured from. */
const REAL_NOW = Date.parse('2026-12-17T12:00:00.000Z');
const HOUR = 3_600_000;

/** A pending offer card addressed to the viewer (the seller): the
 *  recipient's Accept/Pass/Counter actions are the state under test. */
function offerMessage(expiresAt: string): Message {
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
      expiresAt,
      buyerId: 'u-buyer',
      sellerId: 'me',
      offeredByUserId: 'u-buyer',
      counterRound: 0,
    },
  };
}

function renderCard(message: Message, onOfferExpired = vi.fn()) {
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
        onOfferExpired={onOfferExpired}
      />,
    );
  });
  return { tree, onOfferExpired };
}

function allText(tree: TestRenderer.ReactTestRenderer): string {
  const texts: string[] = [];
  for (const node of tree.root.findAll(() => true)) {
    for (const child of node.children) if (typeof child === 'string') texts.push(child);
  }
  return texts.join('\n');
}

/** Puts the handset clock at `handsetNow` and records the skew a surface
 *  measured against the server (`offsetMs` is server − handset). */
function skewHandset(handsetNow: number, offsetMs: number): void {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(handsetNow));
  setServerClockOffset(offsetMs);
}

afterEach(() => {
  vi.useRealTimers();
  // The skew store is module state; every test in this file sets it
  // explicitly, and the reset keeps the next file's first read honest.
  setServerClockOffset(0);
});

describe('the offer card countdown is anchored to the server clock', () => {
  it('a handset running fast does not expire a live offer when the skew is measured', () => {
    // Handset 2h fast; the last measured skew says the server is 2h behind.
    // Per the server the offer has 90 minutes left — per the handset it
    // died half an hour ago.
    skewHandset(REAL_NOW + 2 * HOUR, -2 * HOUR);
    const expiresAt = new Date(REAL_NOW + 90 * 60_000).toISOString();
    const { tree } = renderCard(offerMessage(expiresAt));

    const text = allText(tree);
    expect(text, 'a live offer lost its actions to the handset clock')
      .toContain(englishCopy('messaging', 'offers.accept'));
    expect(text, 'the handset clock expired a live offer')
      .not.toContain(englishCopy('messaging', 'offers.expired'));
    // The countdown itself is the server-anchored remaining time.
    expect(text).toContain('1h 30m');
    act(() => tree.unmount());
  });

  it('a handset running slow does not keep a dead offer\'s actions when the skew is measured', () => {
    // Handset 3h slow; the last measured skew says the server is 3h ahead.
    // Per the server the offer expired 10 minutes ago.
    skewHandset(REAL_NOW - 3 * HOUR, 3 * HOUR);
    const expiresAt = new Date(REAL_NOW - 10 * 60_000).toISOString();
    const onOfferExpired = vi.fn();
    const { tree } = renderCard(offerMessage(expiresAt), onOfferExpired);

    const text = allText(tree);
    expect(text, 'a dead offer kept its actions for the handset clock')
      .toContain(englishCopy('messaging', 'offers.expired'));
    expect(text).not.toContain(englishCopy('messaging', 'offers.accept'));
    // The countdown reached zero on the server's time: the card reports it.
    expect(onOfferExpired).toHaveBeenCalledWith('msg-1');
    act(() => tree.unmount());
  });

  it('counts on the handset alone until a skew has been measured — honest degradation', () => {
    // Nothing has observed a server stamp yet: offset zero, the count is
    // the handset's own — exactly what the card always did. No fabricated
    // time is invented to look anchored.
    skewHandset(REAL_NOW + 2 * HOUR, 0);
    const expiresAt = new Date(REAL_NOW + 90 * 60_000).toISOString();
    const { tree } = renderCard(offerMessage(expiresAt));

    expect(allText(tree)).toContain(englishCopy('messaging', 'offers.expired'));
    act(() => tree.unmount());
  });
});