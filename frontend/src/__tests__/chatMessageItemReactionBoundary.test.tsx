/**
 * ChatMessageItem's reaction boundary — the two contracts the who-reacted
 * work hinges on at the render layer:
 *
 *  - The mapping carries `userIds` through to the bubble. The server, the
 *    hydration pass and the realtime handler all carry the reactor set;
 *    this row used to map it down to `{emoji, count, reactedByMe}` and
 *    discard it — plumbed end-to-end, dropped at the boundary.
 *  - The who-reacted affordance is group-only. A 1:1 thread passes no
 *    details handler, so the bubble's chips keep their plain press-to-react
 *    behavior; a group thread wires the long-press to the sheet host.
 *
 * The bubble itself is stubbed to capture the props it receives — this
 * suite tests the row's contract, not the bubble's rendering.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';
import { appTranslationWithEnglish } from './helpers/englishCopy';
import type { Message } from '../hooks/chat/types';

const { bubbleProps } = vi.hoisted(() => ({ bubbleProps: [] as any[] }));

vi.mock('../components/chat/MessageBubble', () => ({
  MessageBubble: (props: any) => {
    bubbleProps.push(props);
    return null;
  },
}));

// Heavy or irrelevant neighbors of the row under test — the barrel pulls
// the whole chat hook graph, the card pulls the store, the api pulls the
// transport. None of them are what these tests exercise.
vi.mock('../hooks/chat', () => ({
  formatDateSeparator: () => '',
  formatMessageTime: () => '12:00',
}));
vi.mock('../services/chatApi', () => ({
  voteInPollOnApi: vi.fn(),
  unvoteInPollOnApi: vi.fn(),
}));
vi.mock('../components/chat/ChatCommerceCard', () => ({
  ChatCommerceCard: () => null,
  isChatCommerceCardMessage: () => false,
}));
// The row subscribes to the two chat-card display prefs (Chat Settings →
// Marketplace). This suite tests the reaction contract, not the prefs —
// stub the store so the row's graph stays at the row.
vi.mock('../store/useStore', () => ({
  useStore: (selector: (s: Record<string, boolean>) => unknown) =>
    selector({ offersInChatEnabled: true, orderUpdatesInChatEnabled: true }),
}));
vi.mock('../components/chat/PollMessageBubble', () => ({
  PollMessageBubble: () => null,
}));
vi.mock('../components/chat/LinkPreviewCard', () => ({
  LinkPreviewCard: () => null,
  extractFirstUrl: () => null,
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

// SwipeableMessage (the row's real wrapper) needs the gesture/reanimated
// doubles — the same stand-ins messageBubbleA11y.test.tsx uses.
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

const message: Message = {
  id: 'm1',
  senderId: OTHER,
  text: 'Dinner at 7?',
  timestamp: '2026-01-01T12:00:00.000Z',
  sender: 'other',
  reactions: [
    { emoji: '❤️', userIds: [ME, OTHER], count: 2, reactedByMe: true },
    { emoji: '👍', userIds: [OTHER], count: 1, reactedByMe: false },
  ],
} as Message;

function renderItem(
  isGroup: boolean,
  onReactionDetails?: (msg: Message) => void,
) {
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
        isGroup={isGroup}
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
        onReactionDetails={onReactionDetails}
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
});

describe('ChatMessageItem reaction boundary', () => {
  it('carries the reactor set (userIds) through to the bubble', () => {
    renderItem(true, vi.fn());

    expect(bubbleProps).toHaveLength(1);
    const reactions = bubbleProps[0].reactions as Array<{
      emoji: string;
      userIds?: string[];
      count: number;
      reactedByMe: boolean;
    }>;
    expect(reactions).toHaveLength(2);
    expect(reactions[0]).toMatchObject({
      emoji: '❤️',
      userIds: [ME, OTHER],
      count: 2,
      reactedByMe: true,
    });
    expect(reactions[1]).toMatchObject({
      emoji: '👍',
      userIds: [OTHER],
      count: 1,
    });
  });

  it('wires the who-reacted details handler in a group thread', () => {
    const onReactionDetails = vi.fn();
    renderItem(true, onReactionDetails);

    expect(bubbleProps).toHaveLength(1);
    expect(typeof bubbleProps[0].onReactionDetails).toBe('function');

    // The wired handler opens the sheet for THIS message.
    act(() => {
      bubbleProps[0].onReactionDetails();
    });
    expect(onReactionDetails).toHaveBeenCalledTimes(1);
    expect(onReactionDetails.mock.calls[0][0].id).toBe('m1');
  });

  it('passes no details handler in a 1:1 thread — the chips stay press-to-react', () => {
    renderItem(false, vi.fn());

    expect(bubbleProps).toHaveLength(1);
    expect(bubbleProps[0].onReactionDetails).toBeUndefined();
  });
});