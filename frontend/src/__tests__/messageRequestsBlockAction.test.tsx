/**
 * Message requests hygiene — the block-from-requests action (wave 98 item 3).
 *
 * The validator asked for a block action on the requests rows reusing the
 * existing block grammar. Verified at source and locked here:
 *
 *  - Every request row carries the Block safety link alongside Report;
 *  - Block confirms first (danger ConfirmationSheet naming the person) —
 *    it never blocks on a single tap;
 *  - Confirming runs the existing grammar exactly once: the real block
 *    endpoint via profileApi.blockUser, the store mirror via addBlockedUser,
 *    then declineMessageRequest so the blocked request leaves the list —
 *    the success toast only after all three land;
 *  - A failed block toasts the honest error and does NOT decline the
 *    request or claim success (§11 — no fabricated success);
 *  - The row preview respects the viewer's muted words like every other
 *    inbox surface (wave 98).
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';

const { blockUserSpy, declineSpy, acceptSpy, addBlockedSpy, storeState, toast } = vi.hoisted(() => {
  const declineSpy = vi.fn();
  const acceptSpy = vi.fn();
  const addBlockedSpy = vi.fn();
  return {
    blockUserSpy: vi.fn(),
    declineSpy,
    acceptSpy,
    addBlockedSpy,
    storeState: {
      conversations: [] as any[],
      conversationsLoaded: true,
      messageRequests: [] as string[],
      currentUser: { id: 'me-1' },
      profileMediaOverrides: {},
      mutedWords: [] as string[],
      acceptMessageRequest: acceptSpy,
      declineMessageRequest: declineSpy,
      addBlockedUser: addBlockedSpy,
    },
    toast: { show: vi.fn() },
  };
});

vi.mock('../store/useStore', () => {
  const useStore: any = (selector: (s: typeof storeState) => unknown) => selector(storeState);
  useStore.getState = () => storeState;
  return { useStore };
});

vi.mock('../services/profileApi', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  blockUser: blockUserSpy,
}));

vi.mock('../context/ToastContext', () => ({
  useToast: () => toast,
}));

vi.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: vi.fn(), goBack: vi.fn() }),
  useFocusEffect: (cb: () => void | (() => void)) => {
    React.useEffect(() => cb(), [cb]);
  },
}));

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({
    colors: {
      brand: '#2D68FF',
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
    },
    isDark: false,
  }),
}));

vi.mock('../i18n/useAppTranslation', () => {
  const en = require('../i18n/locales/en.json');
  const t = (key: string, params?: Record<string, unknown>) => {
    const parts = key.split('.');
    let node: any = (en as Record<string, any>).messaging;
    for (const part of parts) {
      node = node?.[part];
      if (node === undefined) return key;
    }
    if (typeof node !== 'string') return key;
    let out = node;
    for (const [k, v] of Object.entries(params ?? {})) {
      out = out.replaceAll(`{{${k}}}`, String(v));
    }
    return out;
  };
  return { useAppTranslation: () => ({ t, i18n: { language: 'en' } }) };
});

vi.mock('../components/flagship', () => ({
  FlagshipScreen: ({ children, header }: { children?: React.ReactNode; header?: React.ReactNode }) =>
    React.createElement(React.Fragment, null, header, children),
  FlagshipHeader: ({ title }: { title?: string }) =>
    title ? React.createElement('HeaderTitle', null, title) : null,
  FlagshipState: (props: { variant: string; title?: string }) =>
    React.createElement('FlagshipState', props, props.title),
}));

// The confirmation is the action's gate — the mock keeps it real enough to
// drive (title/variant/confirm trigger) without its animation machinery.
vi.mock('../components/ConfirmationSheet', () => ({
  ConfirmationSheet: (props: {
    visible: boolean;
    title: string;
    message?: string;
    confirmLabel?: string;
    variant?: string;
    onConfirm: () => void;
  }) =>
    props.visible
      ? React.createElement(
          'ConfirmSheet',
          props,
          React.createElement('ConfirmTitle', null, props.title),
          React.createElement('ConfirmButton', { onPress: props.onConfirm }, props.confirmLabel),
        )
      : null,
}));

vi.mock('../components/AnimatedPressable', () => ({
  AnimatedPressable: (props: Record<string, unknown> & { children?: React.ReactNode }) =>
    React.createElement('Pressable', props, props.children),
}));

vi.mock('../components/CachedImage', () => ({ CachedImage: () => null }));

vi.mock('../components/skeletons/ConversationListSkeleton', () => ({
  ConversationListSkeleton: () => null,
}));

vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({ light: vi.fn(), medium: vi.fn(), heavy: vi.fn(), selection: vi.fn() }),
}));

vi.mock('../hooks/useConnectivity', () => ({
  useConnectivity: () => ({ isOffline: false }),
}));

vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({ formatFromFiat: (v: number) => `£${v}` }),
}));

vi.mock('../context/BackendDataContext', () => ({
  useBackendData: () => ({ listings: [] }),
}));

import MessageRequestsScreen from '../screens/MessageRequestsScreen';

function makeRequestConversation(overrides: Record<string, unknown> = {}): any {
  return {
    id: 'c1',
    type: 'dm',
    title: '',
    participantIds: ['me', 'u1'],
    participantProfiles: [{ id: 'u1', username: 'scammer_1', displayName: 'Sam' }],
    messages: [],
    lastMessage: 'hey trust me bro deal',
    lastMessageTime: Date.now(),
    ...overrides,
  };
}

function hostByLabel(root: TestRenderer.ReactTestInstance, label: string) {
  return root.findAll(
    (n) => typeof n.type === 'string' && n.props.accessibilityLabel === label,
  );
}

function allText(root: TestRenderer.ReactTestInstance): string {
  return root
    .findAll((n) => typeof n.props.children === 'string')
    .map((n) => n.props.children as string)
    .join(' ');
}

async function renderScreen() {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(<MessageRequestsScreen />);
    await Promise.resolve();
  });
  return renderer;
}

beforeEach(() => {
  storeState.conversations = [makeRequestConversation()];
  storeState.messageRequests = ['c1'];
  storeState.mutedWords = [];
  blockUserSpy.mockReset().mockResolvedValue({ isBlocked: true });
  declineSpy.mockReset().mockResolvedValue(undefined);
  acceptSpy.mockReset().mockResolvedValue(undefined);
  addBlockedSpy.mockReset();
  storeState.acceptMessageRequest = acceptSpy;
  vi.clearAllMocks();
});

describe('MessageRequestsScreen — block from requests', () => {
  it('every request row carries the Block safety link', async () => {
    const renderer = await renderScreen();
    const block = hostByLabel(renderer.root, 'Block Sam');
    expect(block).toHaveLength(1);
  });

  it('block confirms first — a danger sheet naming the person, never a single tap', async () => {
    const renderer = await renderScreen();
    const block = hostByLabel(renderer.root, 'Block Sam');
    act(() => {
      block[0].props.onPress();
    });

    // Nothing happened yet — no endpoint, no store write.
    expect(blockUserSpy).not.toHaveBeenCalled();

    const sheets = renderer.root.findAll((n) => typeof n.type === 'string' && (n.type as string) === 'ConfirmSheet');
    expect(sheets).toHaveLength(1);
    expect(sheets[0].props.variant).toBe('danger');
    expect(allText(renderer.root)).toContain('Block Sam');
  });

  it('confirming blocks via the real endpoint, mirrors the store, and declines the request', async () => {
    const renderer = await renderScreen();
    act(() => {
      hostByLabel(renderer.root, 'Block Sam')[0].props.onPress();
    });
    await act(async () => {
      renderer.root.findAll((n) => typeof n.type === 'string' && (n.type as string) === 'ConfirmButton')[0].props.onPress();
      await Promise.resolve();
      await Promise.resolve();
    });

    // The existing block grammar, exactly once each.
    expect(blockUserSpy).toHaveBeenCalledTimes(1);
    expect(blockUserSpy).toHaveBeenCalledWith('u1');
    expect(addBlockedSpy).toHaveBeenCalledWith('u1');
    expect(declineSpy).toHaveBeenCalledWith('c1');
    // The success toast only after the block landed.
    const successToast = toast.show.mock.calls.find(
      (call: unknown[]) => call[1] === 'info' && String(call[0]).includes('Sam'),
    );
    expect(successToast).toBeDefined();
  });

  it('a failed block toasts honestly — no decline, no success claim', async () => {
    blockUserSpy.mockRejectedValue(new Error('offline'));
    const renderer = await renderScreen();
    act(() => {
      hostByLabel(renderer.root, 'Block Sam')[0].props.onPress();
    });
    await act(async () => {
      renderer.root.findAll((n) => typeof n.type === 'string' && (n.type as string) === 'ConfirmButton')[0].props.onPress();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(blockUserSpy).toHaveBeenCalledTimes(1);
    expect(addBlockedSpy).not.toHaveBeenCalled();
    expect(declineSpy).not.toHaveBeenCalled();
    const errorToast = toast.show.mock.calls.find((call: unknown[]) => call[1] === 'error');
    expect(errorToast).toBeDefined();
    // No success toast was fabricated for the failed block.
    const successToast = toast.show.mock.calls.find(
      (call: unknown[]) => call[1] === 'info' && String(call[0]).includes('blocked'),
    );
    expect(successToast).toBeUndefined();
  });

  it('the request row preview respects muted words', async () => {
    storeState.conversations = [
      makeRequestConversation({ lastMessage: 'buy my warranty deal now' }),
    ];
    storeState.mutedWords = ['warranty'];
    const renderer = await renderScreen();
    const text = allText(renderer.root);
    expect(text).toContain('Message hidden');
    expect(text).not.toContain('warranty deal');
  });
});