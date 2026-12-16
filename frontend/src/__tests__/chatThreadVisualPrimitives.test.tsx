/**
 * Chat thread visual primitives — receipts, the shared-listing card, the
 * pinned bar.
 *
 * What this file exists because of (the 2026-12-14 thread audit):
 *
 * 1. The receipt grammar was the one claim on a bubble that never went
 *    through the messaging catalogue: "Seen", "Read by N", "Sending…",
 *    "Draft" and the "AI" chip were hardcoded English inside a bubble whose
 *    delivery glyphs (messageSent / messageDelivered / messageRead) already
 *    resolved through the bundle. A receipt is a claim about state — it must
 *    read in the reader's language like every other claim on the bubble.
 * 2. The in-thread listing share carried its price on the image in a scrim
 *    pill. The discovery tile (ProductCard) puts the price BELOW the media in
 *    the info section and reserves on-media overlays for legibility only —
 *    the same listing rendered two object grammars depending on the surface.
 *    The share card now mirrors the tile: media → brand → title → price row
 *    (price + struck original + quiet condition) → seller.
 * 3. The pinned bar announced itself with a brand-circled glyph, an
 *    uppercase brand caption and a brand-filled count badge, and its
 *    screen-reader label was a hardcoded English template. The bar is a
 *    quiet banner: the pin glyph names its state, the count is metadata.
 *
 * Every assertion resolves copy through the shipped English bundle
 * (helpers/englishCopy), so a test that asserts words asserts the words that
 * ship — a key that goes missing fails on the phrase, not on a passthrough.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { Pressable } from 'react-native';
import { describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../constants/colors';
import { appTranslationWithEnglish, englishCopy } from './helpers/englishCopy';
import { MessageBubble } from '../components/chat/MessageBubble';
import { MarketplaceChatCard } from '../components/chat/MarketplaceChatCard';
import { PinnedMessageBar } from '../components/chat/PinnedMessageBar';

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: LIGHT_COLORS, isDark: false }),
}));

vi.mock('../i18n/useAppTranslation', () => appTranslationWithEnglish());

vi.mock('../i18n/i18n', () => ({
  getI18nLocale: () => 'en',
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

// Reanimated double — the bubbles under test never animate (motion disabled),
// but MessageBubble mounts Reanimated.View directly.
vi.mock('react-native-reanimated', () => {
  const React = require('react');
  const createMock = (name: string) =>
    React.forwardRef((props: any, ref: any) =>
      React.createElement(name, { ref, ...props })
    );
  return {
    default: {
      View: createMock('ReanimatedView'),
      Text: createMock('ReanimatedText'),
      createAnimatedComponent: (Comp: any) => Comp,
    },
    useSharedValue: (v: unknown) => ({ value: v }),
    useAnimatedStyle: () => ({}),
    interpolate: () => 0,
    Extrapolation: { CLAMP: 'clamp' },
    withTiming: (v: unknown) => v,
    withSpring: (v: unknown) => v,
    runOnJS: (fn: any) => fn,
    Easing: { out: (f: any) => f, in: (f: any) => f, inOut: (f: any) => f, cubic: (t: any) => t },
  };
});

vi.mock('../hooks/useMotionConfig', () => ({
  useMotionConfig: () => ({
    isEnabled: false,
    spring: { settle: {}, tap: {}, press: {} },
  }),
}));

vi.mock('../hooks/useMessageTranslation', () => ({
  useMessageTranslation: () => ({
    translatedText: undefined,
    isLoading: false,
    isTranslated: false,
    isForeignLanguage: false,
    sourceLanguageName: undefined,
    error: undefined,
    translate: vi.fn(),
    revert: vi.fn(),
    retry: vi.fn(),
  }),
}));

vi.mock('../context/SettingsPreferencesContext', () => ({
  useSettingsPreferences: () => ({ autoTranslateMessages: false }),
}));

vi.mock('../components/chat/VoiceMessageBubble', () => ({ VoiceMessageBubble: () => null }));
vi.mock('../components/chat/VoiceTranscriptionPanel', () => ({ VoiceTranscriptionPanel: () => null }));

/* ── Helpers ── */

function open(element: React.ReactElement): TestRenderer.ReactTestRenderer {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(element);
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

const bubbleBase = {
  id: 'm1',
  conversationId: 'c1',
  isMe: true,
  text: 'On it — shipping tomorrow.',
};

/* ── 1. The receipt grammar reads through the messaging catalogue ── */

describe('MessageBubble receipt grammar', () => {
  it('renders the DM read receipt from the bundle, not a hardcoded "Seen"', () => {
    const tree = open(
      <MessageBubble
        {...bubbleBase}
        timestamp="14:02"
        readStatus="read"
        readBy={['u2']}
        currentUserId="me1"
        isLastInCluster
      />,
    );
    const seen = englishCopy('messaging', 'conversation.seen');
    expect(textStrings(tree)).toContain(seen);
  });

  it('renders the group read receipt with the real reader count', () => {
    const tree = open(
      <MessageBubble
        {...bubbleBase}
        timestamp="14:02"
        readStatus="read"
        readBy={['u2', 'u3']}
        currentUserId="me1"
        isGroup
        isLastInCluster
      />,
    );
    expect(textStrings(tree)).toContain(
      englishCopy('messaging', 'conversation.readByCount', { count: 2 }),
    );
  });

  it('labels an in-flight media upload with the catalogue sending line', () => {
    const tree = open(
      <MessageBubble
        {...bubbleBase}
        text={undefined}
        mediaUri="file:///photo.jpg"
        mediaType="image"
        uploadStatus="uploading"
      />,
    );
    expect(textStrings(tree)).toContain(englishCopy('messaging', 'conversation.sending'));
  });

  it('labels an unconfirmed agent draft with the catalogue draft line', () => {
    const tree = open(
      <MessageBubble {...bubbleBase} isAgent isDraft />,
    );
    expect(textStrings(tree)).toContain(englishCopy('messaging', 'conversation.draft'));
  });
});

/* ── 1b. The pending and failed send states name their truth ──
 *
 * An offline send and a genuinely ambiguous send used to be the same
 * glyph: both entered 'reconciling' and were announced "confirming
 * delivery" — a claim about a server that never received an offline
 * message. And a send whose retries ran out kept that pending glyph
 * forever with no retry affordance, because the retry badge requires a
 * visible 'failed' state. Both states now say what happened.
 */

describe('MessageBubble pending and failed send states', () => {
  /** The bubble's own accessible node — the composed announcement. The
   *  bubble-level label is the established hardcoded-English fragment
   *  grammar (same as 'confirming delivery' / 'failed to send'); the
   *  catalogue keys carry the glyph's own announcement. */
  const bubbleLabel = (tree: TestRenderer.ReactTestRenderer) =>
    tree.root
      .findAllByType(Pressable)
      .map((n: any) => String(n.props?.accessibilityLabel ?? ''))
      .find((label) => label.startsWith('Your message'));

  it('announces an offline-queued send as waiting for connection — never confirming delivery', () => {
    const tree = open(
      <MessageBubble {...bubbleBase} status="queued" />,
    );
    const label = bubbleLabel(tree);
    expect(label).toBeTruthy();
    expect(label).toContain('waiting for connection');
    // The offline user must not be told a server is confirming a message
    // it never received — the two pending states never share a claim.
    expect(label).not.toContain('confirming delivery');
  });

  it('keeps the reconciling announcement for a genuinely unknown outcome', () => {
    const tree = open(
      <MessageBubble {...bubbleBase} status="reconciling" />,
    );
    const label = bubbleLabel(tree);
    expect(label).toContain('confirming delivery');
    expect(label).not.toContain('waiting for connection');
  });

  it('names a failed send and offers the retry that re-sends it', () => {
    const onRetry = vi.fn();
    const tree = open(
      <MessageBubble {...bubbleBase} status="failed" onRetry={onRetry} />,
    );
    const texts = textStrings(tree);
    // The failure is named in words, not implied by a glyph alone...
    expect(texts).toContain(
      englishCopy('messaging', 'conversation.couldntDeliver'),
    );
    // ...and the recovery affordance sits beside it.
    expect(texts).toContain(
      englishCopy('messaging', 'conversation.tapToRetry'),
    );
    const retry = tree.root
      .findAllByType(Pressable)
      .find(
        (n: any) =>
          String(n.props?.accessibilityLabel ?? '') ===
          englishCopy('messaging', 'conversation.retrySending'),
      );
    expect(retry).toBeTruthy();
    act(() => {
      retry!.props.onPress();
    });
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('shows no delivery claim and no failure copy for an upload-only failure', () => {
    // Upload failures keep their own recovery grammar (the media-upload
    // contract's copy) — the send-outcome line belongs to status 'failed'.
    const tree = open(
      <MessageBubble
        {...bubbleBase}
        text={undefined}
        mediaUri="file:///photo.jpg"
        mediaType="image"
        uploadStatus="failed"
      />,
    );
    expect(textStrings(tree)).not.toContain(
      englishCopy('messaging', 'conversation.couldntDeliver'),
    );
  });
});

/* ── 2. The in-thread listing share follows the feed's card grammar ── */

describe('MarketplaceChatCard listing share', () => {
  const listing = {
    id: 'l1',
    title: 'Barbour Waxed Jacket',
    price: 8500,
    originalPrice: 12000,
    image: 'file:///jacket.jpg',
    brand: 'Barbour',
    condition: 'Excellent',
    sellerUsername: 'thriftking',
  };

  it('prints the price and the struck original in the info row, not on the media', () => {
    const tree = open(
      <MarketplaceChatCard type="listing_share" listing={listing} />,
    );
    const texts = textStrings(tree);
    // The tile's price row: hero price + struck original, both present.
    expect(texts).toContain('£85.00');
    expect(texts).toContain('£120.00');
    // The price renders once — no duplicate floating-pill copy over the image.
    expect(texts.filter((t) => t === '£85.00')).toHaveLength(1);
  });

  it('omits the struck original when the share carries no drop', () => {
    const tree = open(
      <MarketplaceChatCard
        type="listing_share"
        listing={{ ...listing, originalPrice: undefined }}
      />,
    );
    const texts = textStrings(tree);
    expect(texts).toContain('£85.00');
    expect(texts).not.toContain('£120.00');
  });

  it('renders the brand as the record holds it — no forced uppercasing', () => {
    const tree = open(
      <MarketplaceChatCard type="listing_share" listing={listing} />,
    );
    const texts = textStrings(tree);
    expect(texts).toContain('Barbour');
    expect(texts).not.toContain('BARBOUR');
  });

  it('keeps the condition on the card as quiet meta', () => {
    const tree = open(
      <MarketplaceChatCard type="listing_share" listing={listing} />,
    );
    expect(textStrings(tree)).toContain('Excellent');
  });
});

/* ── 3. The pinned bar is a quiet banner with catalogued copy ── */

describe('PinnedMessageBar', () => {
  it('announces itself through the catalogue, not an English template', () => {
    const tree = open(
      <PinnedMessageBar senderLabel="Alice" text="Meet at the platform by 5" />,
    );
    const pressable = tree.root.findByType(Pressable);
    expect(pressable.props.accessibilityLabel).toBe(
      englishCopy('messaging', 'conversation.pinnedMessageA11y', { name: 'Alice' }),
    );
  });

  it('renders the sender and the pinned text without a second heading', () => {
    const tree = open(
      <PinnedMessageBar senderLabel="Alice" text="Meet at the platform by 5" />,
    );
    const texts = textStrings(tree);
    expect(texts).toContain('Alice');
    expect(texts).toContain('Meet at the platform by 5');
    // The bar carries no eyebrow/caption duplicating the sender name.
    expect(texts.filter((t) => t === 'Alice')).toHaveLength(1);
  });
});