/**
 * Receiver-side muted words — the client locks (wave 98).
 *
 * The contracts this suite holds:
 *  - The fold: case-insensitive substring, empty/null never matches — the
 *    same rule the server applies at the push fan-out.
 *  - The thread fold: an incoming TEXT message hitting a muted word renders
 *    the tombstone-grammar collapse ("Message hidden" + "Show") instead of
 *    the bubble; the raw text is not on screen; pressing the row reveals the
 *    real bubble. The sender's own messages are never folded — a viewer does
 *    not mute themselves.
 *  - The reply quote: a muted parent's text does not leak through the quote.
 *  - The inbox row: a preview hitting a muted word shows the neutral line
 *    instead of the content, in the conversation row and the request row.
 *  - The management screen: the list renders the store's server-derived
 *    list; add goes through the store action with the trimmed word; remove
 *    goes through it per word; the 100-word limit disables the add with the
 *    honest limit line; a failed save toasts and a failed load offers retry.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';
import { appTranslationWithEnglish } from './helpers/englishCopy';

/* ── Shared hoisted state ── */
const { bubbleProps, inboxRowProps, storeState, toast } = vi.hoisted(() => ({
  bubbleProps: [] as any[],
  inboxRowProps: [] as any[],
  storeState: {
    mutedWords: [] as string[],
    offersInChatEnabled: true,
    orderUpdatesInChatEnabled: true,
    conversations: [] as any[],
    conversationsLoaded: true,
    messageRequests: [] as string[],
    currentUser: { id: 'me-1' },
    profileMediaOverrides: {},
    loadMutedWords: vi.fn(),
    addMutedWord: vi.fn(),
    removeMutedWord: vi.fn(),
  },
  toast: { show: vi.fn() },
}));

vi.mock('../store/useStore', () => {
  const useStore: any = (selector: (s: typeof storeState) => unknown) => selector(storeState);
  useStore.getState = () => storeState;
  return { useStore };
});

vi.mock('../context/ToastContext', () => ({
  useToast: () => toast,
}));

vi.mock('../components/chat/MessageBubble', () => ({
  MessageBubble: (props: any) => {
    bubbleProps.push(props);
    return null;
  },
}));

// Heavy or irrelevant neighbors of the row under test — the barrel pulls the
// chat hook graph, the commerce card pulls the store, the api pulls the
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
vi.mock('../components/chat/PollMessageBubble', () => ({
  PollMessageBubble: () => null,
}));
vi.mock('../components/chat/LinkPreviewCard', () => ({
  LinkPreviewCard: () => null,
  extractFirstUrl: () => null,
}));

// The inbox row's presentational twin — capture the preview the row hands
// down instead of rendering its full anatomy here.
vi.mock('../components/chat/InboxConversationRow', () => ({
  InboxConversationRow: (props: any) => {
    inboxRowProps.push(props);
    return null;
  },
  INBOX_AVATAR_SLOT_WIDTH: 56,
}));

vi.mock('../components/CachedImage', () => ({
  CachedImage: () => null,
}));

vi.mock('../services/realtimeClient', () => ({
  useConversationTyping: () => false,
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
      input: '#F5F5F5',
      rowPressed: '#EEEEEE',
      successText: '#00AA44',
      warningText: '#AA6600',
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
  useReducedTransparency: () => false,
}));

// AnimatedPressable's cleanup path calls reanimated's cancelAnimation, which
// the shared mock doesn't export. A plain Pressable passthrough preserves the
// props under test (label, role, onPress) without the animation machinery.
vi.mock('../components/AnimatedPressable', () => ({
  AnimatedPressable: (props: Record<string, unknown> & { children?: React.ReactNode }) =>
    React.createElement('Pressable', props, props.children),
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
    cancelAnimation: vi.fn(),
    Easing: {
      out: (f: any) => f,
      in: (f: any) => f,
      inOut: (f: any) => f,
      cubic: (t: any) => t,
    },
  };
});

vi.mock('../components/flagship', () => ({
  FlagshipScreen: ({ children, header }: { children?: React.ReactNode; header?: React.ReactNode }) =>
    React.createElement(React.Fragment, null, header, children),
  FlagshipHeader: ({ title, subtitle }: { title?: string; subtitle?: string }) =>
    React.createElement(
      React.Fragment,
      null,
      title ? React.createElement('HeaderTitle', null, title) : null,
      subtitle ? React.createElement('HeaderSubtitle', null, subtitle) : null,
    ),
  FlagshipState: (props: { variant: string; title?: string; subtitle?: string; actionLabel?: string; onAction?: () => void }) =>
    React.createElement('FlagshipState', props, props.title, props.subtitle, props.actionLabel),
}));

vi.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: vi.fn(), goBack: vi.fn() }),
  useFocusEffect: (cb: () => void | (() => void)) => {
    React.useEffect(() => cb(), [cb]);
  },
}));

import { ChatMessageItem } from '../components/chat/ChatMessageItem';
import { InboxRow } from '../components/inbox/InboxRow';
import MutedWordsScreen from '../screens/MutedWordsScreen';
import { messageHitsMutedWords } from '../utils/mutedWords';
import type { Message } from '../hooks/chat/types';
import type { Conversation } from '../domain';

const ME = 'me-1';
const OTHER = 'other-1';

function makeMessage(overrides: Partial<Message>): Message {
  return {
    id: 'm1',
    senderId: OTHER,
    text: 'Dinner at 7?',
    timestamp: '2026-01-01T12:00:00.000Z',
    sender: 'other',
    ...overrides,
  } as Message;
}

function renderItem(message: Message, messages?: Message[]) {
  const all = messages ?? [message];
  let renderer: any;
  act(() => {
    renderer = TestRenderer.create(
      <ChatMessageItem
        message={message}
        index={0}
        messages={all}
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

function allText(root: TestRenderer.ReactTestInstance): string {
  return root
    .findAll((n) => typeof n.props.children === 'string')
    .map((n) => n.props.children as string)
    .join(' ');
}

function hostByLabel(root: TestRenderer.ReactTestInstance, label: string) {
  return root.findAll(
    (n) => typeof n.type === 'string' && n.props.accessibilityLabel === label,
  );
}

async function renderScreen(element: React.ReactElement) {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(element);
    await Promise.resolve();
  });
  return renderer;
}

beforeEach(() => {
  bubbleProps.length = 0;
  inboxRowProps.length = 0;
  storeState.mutedWords = [];
  storeState.conversations = [];
  storeState.messageRequests = [];
  storeState.loadMutedWords = vi.fn().mockResolvedValue(undefined);
  storeState.addMutedWord = vi.fn().mockResolvedValue(undefined);
  storeState.removeMutedWord = vi.fn().mockResolvedValue(undefined);
  vi.clearAllMocks();
});

// ── The fold itself ──

describe('messageHitsMutedWords', () => {
  it('folds case and matches substrings', () => {
    expect(messageHitsMutedWords('This comes with a WARRANTY card', ['warranty'])).toBe(true);
    expect(messageHitsMutedWords('fine, no issues', ['warranty'])).toBe(false);
    expect(messageHitsMutedWords('wholesale prices', ['sale'])).toBe(true);
  });

  it('never matches empty inputs', () => {
    expect(messageHitsMutedWords('anything', [])).toBe(false);
    expect(messageHitsMutedWords('', ['warranty'])).toBe(false);
    expect(messageHitsMutedWords(null, ['warranty'])).toBe(false);
    expect(messageHitsMutedWords(undefined, undefined)).toBe(false);
  });
});

// ── The thread fold ──

describe('ChatMessageItem muted-word fold', () => {
  it('collapses an incoming text message that hits a muted word — content hidden behind an honest reveal', () => {
    storeState.mutedWords = ['warranty'];
    const renderer = renderItem(makeMessage({ text: 'Your item includes the WARRANTY card' }));

    const text = allText(renderer.root);
    expect(text).toContain('Message hidden');
    expect(text).toContain('Show');
    // The content itself is not on screen, and the bubble was never built.
    expect(text).not.toContain('WARRANTY');
    expect(bubbleProps).toHaveLength(0);
  });

  it('pressing the collapse row reveals the real bubble', () => {
    storeState.mutedWords = ['warranty'];
    const message = makeMessage({ text: 'Your item includes the WARRANTY card' });
    const renderer = renderItem(message);

    const collapse = hostByLabel(renderer.root, 'Message hidden by your muted words. Activate to show it.');
    expect(collapse).toHaveLength(1);

    act(() => {
      collapse[0].props.onPress();
    });

    // The bubble now carries the real text — the reveal shows the message,
    // it does not fabricate a new one.
    expect(bubbleProps).toHaveLength(1);
    expect(bubbleProps[0].text).toBe('Your item includes the WARRANTY card');
  });

  it('leaves a non-matching message on the normal bubble path', () => {
    storeState.mutedWords = ['warranty'];
    renderItem(makeMessage({ text: 'Is this still available?' }));
    expect(bubbleProps).toHaveLength(1);
    expect(bubbleProps[0].text).toBe('Is this still available?');
  });

  it('never folds the viewer’s own messages', () => {
    storeState.mutedWords = ['warranty'];
    renderItem(makeMessage({ text: 'I sold it with the WARRANTY card', sender: 'me', senderId: ME }));
    expect(bubbleProps).toHaveLength(1);
    expect(bubbleProps[0].text).toBe('I sold it with the WARRANTY card');
  });

  it('a muted parent’s text does not leak through a reply quote', () => {
    storeState.mutedWords = ['warranty'];
    const parent = makeMessage({ id: 'm0', text: 'the WARRANTY terms' });
    const child = makeMessage({ id: 'm1', text: 'ok', replyToMessageId: 'm0' });
    renderItem(child, [parent, child]);

    expect(bubbleProps).toHaveLength(1);
    expect(bubbleProps[0].replyTo).toMatchObject({ text: 'Message hidden' });
  });
});

// ── The inbox row ──

describe('InboxRow preview suppression', () => {
  const conversation = (lastMessage: string): Conversation =>
    ({
      id: 'c1',
      type: 'dm',
      title: '',
      participantIds: ['me', 'u1'],
      participantProfiles: [{ id: 'u1', username: 'sam', displayName: 'Sam' }],
      messages: [],
      lastMessage,
      lastMessageTime: Date.now(),
    }) as unknown as Conversation;

  it('replaces a hitting preview with the neutral line', () => {
    storeState.mutedWords = ['warranty'];
    let renderer: any;
    act(() => {
      renderer = TestRenderer.create(
        <InboxRow
          item={conversation('my warranty is void')}
          index={0}
          currentUserId={ME}
          participantNameLookup={new Map([['u1', 'Sam']])}
          isRequest={false}
          isMuted={false}
          profileMediaOverrides={{}}
          onOpenConversation={vi.fn()}
          onQuickActions={vi.fn()}
          onToggleRead={vi.fn()}
          onArchive={vi.fn()}
          onAcceptRequest={vi.fn()}
          onDeclineRequest={vi.fn()}
        />,
      );
    });

    expect(inboxRowProps).toHaveLength(1);
    expect(inboxRowProps[0].lastMessage).toBe('Message hidden');
    expect(inboxRowProps[0].lastMessage).not.toContain('warranty');
  });

  it('leaves a non-matching preview untouched', () => {
    storeState.mutedWords = ['warranty'];
    act(() => {
      TestRenderer.create(
        <InboxRow
          item={conversation('see you at 7')}
          index={0}
          currentUserId={ME}
          participantNameLookup={new Map([['u1', 'Sam']])}
          isRequest={false}
          isMuted={false}
          profileMediaOverrides={{}}
          onOpenConversation={vi.fn()}
          onQuickActions={vi.fn()}
          onToggleRead={vi.fn()}
          onArchive={vi.fn()}
          onAcceptRequest={vi.fn()}
          onDeclineRequest={vi.fn()}
        />,
      );
    });
    expect(inboxRowProps[0].lastMessage).toBe('see you at 7');
  });
});

// ── The management screen ──

describe('MutedWordsScreen', () => {
  it('renders the store list and removes a word through the store action', async () => {
    storeState.mutedWords = ['warranty', 'guarantee'];
    const renderer = await renderScreen(<MutedWordsScreen />);

    const text = allText(renderer.root);
    expect(text).toContain('Muted words');
    expect(text).toContain('warranty');
    expect(text).toContain('guarantee');

    const remove = hostByLabel(renderer.root, 'Unmute warranty');
    expect(remove).toHaveLength(1);
    act(() => {
      remove[0].props.onPress();
    });
    expect(storeState.removeMutedWord).toHaveBeenCalledWith('warranty');
  });

  it('adds the trimmed draft through the store action', async () => {
    const renderer = await renderScreen(<MutedWordsScreen />);

    const input = renderer.root.findAll(
      (n) => typeof n.type === 'string' && n.props.placeholder === 'Add a word or phrase',
    );
    expect(input).toHaveLength(1);
    act(() => {
      input[0].props.onChangeText('  counterfeit  ');
    });

    const add = hostByLabel(renderer.root, 'Add');
    act(() => {
      add[0].props.onPress();
    });
    expect(storeState.addMutedWord).toHaveBeenCalledWith('counterfeit');
  });

  it('a failed add toasts — the optimistic word already rolled back in the store', async () => {
    storeState.addMutedWord = vi.fn().mockRejectedValue(new Error('offline'));
    const renderer = await renderScreen(<MutedWordsScreen />);

    const input = renderer.root.findAll(
      (n) => typeof n.type === 'string' && n.props.placeholder === 'Add a word or phrase',
    );
    act(() => {
      input[0].props.onChangeText('counterfeit');
    });
    const add = hostByLabel(renderer.root, 'Add');
    await act(async () => {
      add[0].props.onPress();
      await Promise.resolve();
    });

    expect(toast.show).toHaveBeenCalledWith(
      "Couldn't update your muted words. Check your connection and try again.",
      'error',
    );
  });

  it('the 100-word limit disables the add with the honest limit line', async () => {
    storeState.mutedWords = Array.from({ length: 100 }, (_, i) => `word${i}`);
    const renderer = await renderScreen(<MutedWordsScreen />);

    expect(allText(renderer.root)).toContain('You can mute up to 100 words.');
    const add = hostByLabel(renderer.root, 'Add');
    expect(add[0].props.accessibilityState?.disabled).toBe(true);
  });

  it('a failed load offers retry, not an endless skeleton', async () => {
    storeState.loadMutedWords = vi.fn().mockRejectedValue(new Error('offline'));
    const renderer = await renderScreen(<MutedWordsScreen />);
    await act(async () => {
      await Promise.resolve();
    });

    const states = renderer.root.findAll((n) => typeof n.type === 'string' && (n.type as string) === 'FlagshipState');
    expect(states.length).toBeGreaterThan(0);
    expect(states[0].props.variant).toBe('error');
    expect(states[0].props.title).toBe("Couldn't load your muted words");
    // The recovery action is wired — retry re-runs the load.
    expect(typeof states[0].props.onAction).toBe('function');
    expect(states[0].props.actionLabel).toBe('Retry');
  });

  it('the empty list is a quiet two-liner, not a fabricated list', async () => {
    const renderer = await renderScreen(<MutedWordsScreen />);
    await act(async () => {
      await Promise.resolve();
    });
    const states = renderer.root.findAll((n) => typeof n.type === 'string' && (n.type as string) === 'FlagshipState');
    expect(states.length).toBeGreaterThan(0);
    expect(states[0].props.variant).toBe('empty');
    expect(states[0].props.title).toBe('No muted words');
    expect(String(states[0].props.subtitle)).toContain('Senders are never told.');
  });
});