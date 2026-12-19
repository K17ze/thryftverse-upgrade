/**
 * Wave 66 — the Chat Settings → Marketplace toggles are ENFORCED, not just
 * written. `offersInChatEnabled` ("Show offer cards inside transaction
 * conversations") and `orderUpdatesInChatEnabled` ("Display shipping and
 * delivery status cards") are the viewer's own server-persisted account
 * prefs (users.offers_in_chat_enabled / order_updates_in_chat_enabled,
 * PATCH /users/me/chat-privacy). Before this lock, ChatMessageItem routed
 * every commerce card to ChatCommerceCard unconditionally — the toggles
 * wrote the store and nothing read it (charter §11: a visible control must
 * perform the represented action).
 *
 * Locked contract at the row-render boundary:
 *  - pref ON  → the card branch renders (unchanged behaviour)
 *  - pref OFF → an offer / commerce_state row falls through to the plain
 *    bubble carrying the emitter's deterministic body — the message never
 *    silently vanishes from the thread, and toggling back restores the card
 *  - each toggle gates ONLY its own card kind; listing shares, purchase
 *    status and trusted system rows have no toggle and always render
 *
 * The children are stubbed to capture routing — this suite tests the row's
 * gate, not the card's rendering (the card families own their own locks:
 * commerceChatCardStateTruth, chatOfferCard* suites).
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';
import { appTranslationWithEnglish } from './helpers/englishCopy';
import type { Message } from '../hooks/chat/types';

const { bubbleProps, cardProps } = vi.hoisted(() => ({
  bubbleProps: [] as any[],
  cardProps: [] as any[],
}));

const { storeState } = vi.hoisted(() => ({
  storeState: { offersInChatEnabled: true, orderUpdatesInChatEnabled: true } as Record<string, boolean>,
}));

vi.mock('../store/useStore', () => ({
  useStore: (selector: (s: Record<string, boolean>) => unknown) => selector(storeState),
}));

vi.mock('../components/chat/MessageBubble', () => ({
  MessageBubble: (props: any) => {
    bubbleProps.push(props);
    return null;
  },
}));

vi.mock('../components/chat/ChatCommerceCard', () => ({
  // The real predicate — the gate decides which rows even reach here.
  isChatCommerceCardMessage: (msg: Message) =>
    msg.type === 'offer' || msg.type === 'offer_declined' || msg.type === 'commerce_state' ||
    msg.type === 'listing_share' || msg.type === 'purchase_status',
  ChatCommerceCard: (props: any) => {
    cardProps.push(props);
    return null;
  },
}));

vi.mock('../hooks/chat', () => ({
  formatDateSeparator: () => '',
  formatMessageTime: () => '12:00',
}));
vi.mock('../services/chatApi', () => ({
  voteInPollOnApi: vi.fn(),
  unvoteInPollOnApi: vi.fn(),
}));
vi.mock('../components/chat/PollMessageBubble', () => ({
  PollMessageBubble: () => null,
}));
vi.mock('../components/chat/LinkPreviewCard', () => ({
  LinkPreviewCard: () => null,
  extractFirstUrl: () => null,
}));
vi.mock('../components/chat/ScamWarningCard', () => ({
  ScamWarningCard: () => null,
}));

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({
    colors: {
      brand: '#2D68FF',
      brandSubtle: 'rgba(45,104,255,0.08)',
      surface: '#FFFFFF',
      surfaceAlt: '#F5F5F5',
      surfaceElevated: '#EEEEEE',
      textPrimary: '#111111',
      textSecondary: '#666666',
      textMuted: '#999999',
      textInverse: '#FFFFFF',
      border: '#DDDDDD',
      borderSubtle: '#E5E5E5',
      overlay: 'rgba(0,0,0,0.4)',
      danger: '#D64A4A',
      dangerText: '#D64A4A',
      dangerSubtle: 'rgba(214,74,74,0.08)',
      dangerBorder: 'rgba(214,74,74,0.3)',
      onBrandMuted: 'rgba(255,255,255,0.7)',
      onBrandBorder: 'rgba(255,255,255,0.3)',
    },
    isDark: false,
  }),
}));

vi.mock('../i18n/useAppTranslation', () => appTranslationWithEnglish());

vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({
    light: vi.fn(),
    medium: vi.fn(),
    heavy: vi.fn(),
    selection: vi.fn(),
  }),
}));

vi.mock('../hooks/useReducedMotion', () => ({
  useReducedMotion: () => false,
}));

vi.mock('react-native-gesture-handler', () => ({
  Gesture: {
    Pan: () => {
      const gesture: Record<string, unknown> = {};
      for (const name of [
        'enabled', 'activeOffsetX', 'activeOffsetY', 'failOffsetX', 'failOffsetY',
        'onBegin', 'onStart', 'onUpdate', 'onChange', 'onEnd', 'onFinalize',
        'onTouchesDown', 'onTouchesMove', 'onTouchesUp', 'onTouchesCancelled',
      ]) {
        gesture[name] = (cb: unknown) => {
          gesture[name] = cb;
          return gesture;
        };
      }
      return gesture;
    },
  },
  GestureDetector: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('react-native-reanimated', () => {
  const React = require('react');
  const createMock = (name: string) =>
    React.forwardRef((props: any, ref: any) =>
      React.createElement(name, { ref, ...props }),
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
    Easing: {
      out: (f: any) => f,
      in: (f: any) => f,
      inOut: (f: any) => f,
      cubic: (t: any) => t,
    },
  };
});

import { ChatMessageItem } from '../components/chat/ChatMessageItem';

const ME = 'me-1';
const OTHER = 'other-1';

const offerMessage: Message = {
  id: 'chatmsg_offer_o1',
  senderId: OTHER,
  text: 'Offer: £50',
  timestamp: '2026-01-01T12:00:00.000Z',
  sender: 'other',
  type: 'offer',
  offer: {
    offerId: 'o1',
    price: 50,
    originalPrice: 60,
    status: 'pending',
  },
} as Message;

const commerceMessage: Message = {
  id: 'chatmsg_order_ord1_order_shipped',
  senderId: 'system',
  text: 'Order shipped',
  timestamp: '2026-01-01T12:00:00.000Z',
  sender: 'system',
  isSystem: true,
  type: 'commerce_state',
  commerceState: { stateType: 'order_shipped', orderId: 'ord1' },
} as Message;

const listingShareMessage: Message = {
  id: 'm-share',
  senderId: OTHER,
  text: '',
  timestamp: '2026-01-01T12:00:00.000Z',
  sender: 'other',
  type: 'listing_share',
  listing: { id: 'l1', title: 'Jacket', price: 40 },
} as Message;

function renderItem(message: Message) {
  let renderer: any;
  act(() => {
    renderer = TestRenderer.create(
      <ChatMessageItem
        message={message}
        index={0}
        messages={[message]}
        dateSeparatorIndices={new Set<number>()}
        unreadDividerIndex={-1}
        conversationId="conv-1"
        isGroup={false}
        currentUserId={ME}
        selectionMode={false}
        selectedMessageIds={new Set<string>()}
        dismissedWarningIds={new Set<string>()}
        isSearchActive={false}
        searchQuery=""
        formatFromFiat={(() => '£0') as never}
        navigation={{} as never}
        isNewMessage={() => false}
        onAcceptOffer={vi.fn()}
        onDeclineOffer={vi.fn()}
        onCancelOffer={vi.fn()}
        onCounterOffer={vi.fn()}
        onOfferExpired={vi.fn()}
        onOpenContextMenu={vi.fn()}
        onToggleMessageSelection={vi.fn()}
        onReactionPress={vi.fn()}
        onSwipeReply={vi.fn()}
        onReplyPress={vi.fn()}
        onConfirmAgentDraft={vi.fn()}
        onRetryAgentDraft={vi.fn()}
        onRetryUpload={vi.fn()}
        onRetrySendMessage={vi.fn()}
        onDismissWarning={vi.fn()}
      />,
    );
  });
  return renderer;
}

beforeEach(() => {
  bubbleProps.length = 0;
  cardProps.length = 0;
  storeState.offersInChatEnabled = true;
  storeState.orderUpdatesInChatEnabled = true;
});

describe('chat card preference enforcement (Chat Settings → Marketplace)', () => {
  it('renders the offer card while "Offers in chat" is on', () => {
    renderItem(offerMessage);
    expect(cardProps).toHaveLength(1);
    expect(bubbleProps).toHaveLength(0);
  });

  it('turns the offer card into its plain body row when the pref is off', () => {
    storeState.offersInChatEnabled = false;
    renderItem(offerMessage);
    expect(cardProps).toHaveLength(0);
    expect(bubbleProps).toHaveLength(1);
    // The message stays in the thread carrying the emitter's deterministic
    // body — hiding the card never hides the message.
    expect(bubbleProps[0].text).toBe('Offer: £50');
  });

  it('renders the order status card while "Order updates in chat" is on', () => {
    renderItem(commerceMessage);
    expect(cardProps).toHaveLength(1);
    expect(bubbleProps).toHaveLength(0);
  });

  it('turns the order status card into its plain body row when the pref is off', () => {
    storeState.orderUpdatesInChatEnabled = false;
    renderItem(commerceMessage);
    expect(cardProps).toHaveLength(0);
    expect(bubbleProps).toHaveLength(1);
    expect(bubbleProps[0].text).toBe('Order shipped');
  });

  it('gates only its own card kind — each toggle leaves the other untouched', () => {
    storeState.offersInChatEnabled = false;
    renderItem(commerceMessage);
    expect(cardProps).toHaveLength(1);

    storeState.orderUpdatesInChatEnabled = false;
    renderItem(offerMessage);
    expect(cardProps).toHaveLength(1);
  });

  it('never gates card kinds the toggles do not promise (listing share)', () => {
    storeState.offersInChatEnabled = false;
    storeState.orderUpdatesInChatEnabled = false;
    renderItem(listingShareMessage);
    expect(cardProps).toHaveLength(1);
    expect(bubbleProps).toHaveLength(0);
  });

  it('a gated-off card without body text renders nothing rather than an empty card', () => {
    storeState.offersInChatEnabled = false;
    renderItem({ ...offerMessage, text: '' } as Message);
    expect(cardProps).toHaveLength(0);
    expect(bubbleProps).toHaveLength(0);
  });
});