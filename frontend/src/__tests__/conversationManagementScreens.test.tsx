/**
 * Archived / Muted conversation screens — rendered truth contract.
 *
 * Asserts the wiring the audit demands:
 *  - the lists render the store's server-derived archived/muted projections;
 *  - restore/unmute go through the store action exactly once (a screen must
 *    not double-fire the endpoint — see the pre-fix double DELETE);
 *  - a failed load shows the error state with a working retry, not an
 *    endless skeleton or a lying empty list.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';
import enJson from '../i18n/locales/en.json';
import ArchivedConversationsScreen from '../screens/ArchivedConversationsScreen';
import MutedConversationsScreen from '../screens/MutedConversationsScreen';
import type { Conversation } from '../domain';

// ── Shared spies ──────────────────────────────────────────────────────────
const api = vi.hoisted(() => ({
  fetchConversationsFromApi: vi.fn(),
  deleteConversationOnApi: vi.fn(),
  unarchiveConversationOnApi: vi.fn(),
  unmuteConversationOnApi: vi.fn(),
}));

/**
 * What the conversation service answers when the list ends at the window it
 * sent: an empty window with the server saying there is nothing past it. The
 * management hooks read `items`/`hasMore`, so a bare array is no longer a
 * faithful stand-in.
 */
function conversationsEndHere() {
  return { items: [], hasMore: false, nextCursor: null };
}

const navigation = vi.hoisted(() => ({
  navigate: vi.fn(),
  goBack: vi.fn(),
}));

const toast = vi.hoisted(() => ({ show: vi.fn() }));

const storeState = vi.hoisted(() => ({
  conversations: [] as Conversation[],
  conversationsLoaded: true,
  archivedConversationIds: [] as string[],
  mutedConversationIds: [] as string[],
  currentUser: { id: 'me' },
  toggleArchivedConversation: vi.fn(),
  toggleMutedConversation: vi.fn(),
  deleteConversation: vi.fn(),
  upsertConversation: vi.fn(),
  markConversationsLoaded: vi.fn(),
}));

vi.mock('../services/chatApi', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...api,
}));

vi.mock('../store/useStore', () => {
  const useStore: any = (selector: (s: typeof storeState) => unknown) => selector(storeState);
  useStore.getState = () => storeState;
  useStore.setState = (patch: Record<string, unknown>) => Object.assign(storeState, patch);
  return { useStore };
});

vi.mock('@react-navigation/native', () => ({
  useNavigation: () => navigation,
  useFocusEffect: (cb: () => void | (() => void)) => {
    // Mounted screen is focused: run the effect once on mount.
    React.useEffect(() => cb(), [cb]);
  },
}));

vi.mock('../context/ToastContext', () => ({
  useToast: () => toast,
}));

vi.mock('../theme/ThemeContext', () => {
  const mockColors = {
    background: '#ffffff',
    surface: '#f5f5f5',
    surfaceElevated: '#ffffff',
    surfaceAlt: '#f0f0f0',
    textPrimary: '#000000',
    textSecondary: '#666666',
    textMuted: '#999999',
    textInverse: '#ffffff',
    border: '#e0e0e0',
    borderSubtle: '#f0f0f0',
    brand: '#0066cc',
    input: '#f5f5f5',
    rowPressed: '#eeeeee',
    successText: '#00aa44',
    warningText: '#aa6600',
    dangerText: '#cc0000',
    danger: '#cc0000',
    overlay: 'rgba(0,0,0,0.4)',
    scrimTextPrimary: '#ffffff',
    scrimTextSecondary: '#dddddd',
    scrimTextTertiary: '#aaaaaa',
  };
  const ctx = {
    themePreference: 'light' as const,
    resolvedTheme: 'light' as const,
    colors: mockColors,
    isDark: false,
    setThemePreference: () => {},
  };
  return {
    ThemeProvider: ({ children }: { children: React.ReactNode }) =>
      React.createElement('ThemeProvider', null, children),
    useAppTheme: () => ctx,
  };
});

// i18n resolves the shipped en.json strings (messaging namespace + common).
vi.mock('../i18n/useAppTranslation', () => {
  const t = (key: string, opts?: Record<string, unknown>) => {
    const scoped = key.includes(':') ? key.split(':')[1] : key;
    const ns = key.includes(':') ? (key.split(':')[0] as 'messaging' | 'common') : 'messaging';
    let node: unknown = enJson[ns];
    const parts = scoped.split('.');
    let leaf = node as Record<string, unknown> | undefined;
    for (const part of parts.slice(0, -1)) {
      leaf = leaf?.[part] as Record<string, unknown> | undefined;
    }
    const base = parts[parts.length - 1];
    const count = typeof opts?.count === 'number' ? opts.count : undefined;
    const pluralKey =
      count === 1 ? `${base}_one` : count !== undefined ? `${base}_other` : base;
    let str =
      (leaf?.[pluralKey] as string | undefined) ??
      (leaf?.[base] as string | undefined) ??
      key;
    if (opts) {
      for (const [k, v] of Object.entries(opts)) {
        str = str.replaceAll(`{{${k}}}`, String(v));
      }
    }
    return str;
  };
  return { useAppTranslation: () => ({ t, i18n: { language: 'en' } }) };
});

// The screens' chrome (header/sheet/state) is rendered minimally so the
// assertions are about the screen's own branching, not shared components.
vi.mock('../components/flagship', () => ({
  FlagshipScreen: ({ children, header }: { children: React.ReactNode; header?: React.ReactNode }) =>
    React.createElement(React.Fragment, null, header, children),
  FlagshipHeader: ({ title, subtitle, rightAction }: { title?: string; subtitle?: string; rightAction?: React.ReactNode }) =>
    React.createElement(
      React.Fragment,
      null,
      title ? React.createElement('HeaderTitle', null, title) : null,
      subtitle ? React.createElement('HeaderSubtitle', null, subtitle) : null,
      rightAction ?? null
    ),
  FlagshipState: (props: { variant: string; title?: string; subtitle?: string; actionLabel?: string; onAction?: () => void }) =>
    React.createElement('FlagshipState', props, props.title, props.subtitle, props.actionLabel),
}));

vi.mock('../components/ConfirmationSheet', () => ({
  ConfirmationSheet: (props: { visible: boolean; title: string; confirmLabel?: string; onConfirm: () => void }) =>
    props.visible
      ? React.createElement('ConfirmationSheet', props, props.title, props.confirmLabel)
      : null,
}));

vi.mock('expo-linear-gradient', () => ({ LinearGradient: () => null }));

// Promise-returning haptics — the setup stub returns undefined, which breaks
// the .catch chains inside useHaptic when a button with hapticFeedback fires.
vi.mock('expo-haptics', () => ({
  impactAsync: vi.fn(() => Promise.resolve()),
  notificationAsync: vi.fn(() => Promise.resolve()),
  selectionAsync: vi.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: 'Light', Medium: 'Medium', Heavy: 'Heavy' },
  NotificationFeedbackType: { Success: 'Success', Warning: 'Warning', Error: 'Error' },
}));

// The shimmer's reanimated loop needs more surface than the shared mock
// provides; the gate states under test don't depend on it.
vi.mock('../components/chat/ConversationManagementRowSkeleton', () => ({
  ConversationManagementRowSkeleton: () => React.createElement('ConversationManagementRowSkeleton'),
}));

// AnimatedPressable's cleanup path calls reanimated's cancelAnimation, which
// the shared mock doesn't export. A plain Pressable passthrough preserves the
// props under test (label, role, onPress) without the animation machinery.
vi.mock('../components/AnimatedPressable', () => ({
  AnimatedPressable: (props: Record<string, unknown> & { children?: React.ReactNode }) =>
    React.createElement('Pressable', props, props.children),
}));

vi.mock('../hooks/useReducedMotion', () => ({
  useReducedMotion: () => false,
  useReducedTransparency: () => false,
}));

// ── Fixtures ──────────────────────────────────────────────────────────────

function makeConversation(overrides: Partial<Conversation>): Conversation {
  return {
    id: 'c1',
    type: 'dm',
    title: '',
    participantIds: ['me', 'u1'],
    participantProfiles: [{ id: 'u1', username: 'sam', displayName: 'Sam' }],
    messages: [],
    lastMessage: 'hi',
    lastMessageTime: Date.now(),
    ...overrides,
  } as Conversation;
}

function reset() {
  storeState.conversations = [];
  storeState.conversationsLoaded = true;
  storeState.archivedConversationIds = [];
  storeState.mutedConversationIds = [];
  storeState.toggleArchivedConversation = vi.fn().mockResolvedValue(undefined);
  storeState.toggleMutedConversation = vi.fn().mockResolvedValue(undefined);
  storeState.deleteConversation = vi.fn();
  storeState.upsertConversation = vi.fn();
  // Faithful to the real store action: it flips conversationsLoaded.
  storeState.markConversationsLoaded = vi.fn(() => {
    storeState.conversationsLoaded = true;
  });
  api.fetchConversationsFromApi.mockResolvedValue(conversationsEndHere());
  vi.clearAllMocks();
}

function allText(root: TestRenderer.ReactTestInstance): string {
  return root
    .findAll((n) => typeof n.props.children === 'string')
    .map((n) => n.props.children as string)
    .join(' ');
}

// AnimatedPressable forwards props through composite + host layers, so a
// findAllByProps on accessibilityLabel triple-counts every control. Queries
// must target host elements (string types) to count real controls.
function hostByLabel(root: TestRenderer.ReactTestInstance, label: string) {
  return root.findAll(
    (n) => typeof n.type === 'string' && n.props.accessibilityLabel === label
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

// ── Archived ──────────────────────────────────────────────────────────────

describe('ArchivedConversationsScreen', () => {
  beforeEach(reset);

  it('renders only archived conversations', async () => {
    storeState.conversations = [
      makeConversation({ id: 'a1', isArchived: true }),
      makeConversation({ id: 'a2' }),
    ];
    storeState.archivedConversationIds = ['a1'];

    const renderer = await renderScreen(React.createElement(ArchivedConversationsScreen));
    const text = allText(renderer.root);

    expect(text).toContain('Sam');
    expect(text).toContain('Archived conversations');
    // a2 is not archived and must not leak into the list.
    expect(hostByLabel(renderer.root, 'Open Sam')).toHaveLength(1);
  });

  it('restore goes through the store toggle exactly once — no direct API call', async () => {
    storeState.conversations = [makeConversation({ id: 'a1', isArchived: true })];
    storeState.archivedConversationIds = ['a1'];

    const renderer = await renderScreen(React.createElement(ArchivedConversationsScreen));
    const restoreBtn = hostByLabel(renderer.root, 'Restore Sam')[0];

    await act(async () => {
      restoreBtn.props.onPress();
      await Promise.resolve();
    });

    expect(storeState.toggleArchivedConversation).toHaveBeenCalledTimes(1);
    expect(storeState.toggleArchivedConversation).toHaveBeenCalledWith('a1');
    // The screen must not fire the endpoint itself — the store action owns
    // the optimistic flip + rollback.
    expect(api.unarchiveConversationOnApi).not.toHaveBeenCalled();
  });

  it('delete asks for confirmation, then hits the endpoint and drops the row', async () => {
    api.deleteConversationOnApi.mockResolvedValue(undefined);
    storeState.conversations = [makeConversation({ id: 'a1', isArchived: true })];
    storeState.archivedConversationIds = ['a1'];

    const renderer = await renderScreen(React.createElement(ArchivedConversationsScreen));
    const deleteBtn = hostByLabel(renderer.root, 'Delete Sam')[0];
    act(() => deleteBtn.props.onPress());

    const confirm = renderer.root.findAllByType('ConfirmationSheet' as never)[0];

    await act(async () => {
      confirm.props.onConfirm();
      await Promise.resolve();
    });

    expect(api.deleteConversationOnApi).toHaveBeenCalledWith('a1', 'me');
    expect(storeState.deleteConversation).toHaveBeenCalledWith('a1');
  });

  it('shows the empty state when nothing is archived', async () => {
    const renderer = await renderScreen(React.createElement(ArchivedConversationsScreen));
    expect(allText(renderer.root)).toContain('No archived conversations');
  });

  it('shows a retryable error state when the fetch fails and there is nothing to show', async () => {
    api.fetchConversationsFromApi.mockRejectedValue(new Error('offline'));
    storeState.conversations = [];
    storeState.conversationsLoaded = false;

    const renderer = await renderScreen(React.createElement(ArchivedConversationsScreen));
    const states = renderer.root.findAllByType('FlagshipState' as never);
    expect(states).toHaveLength(1);
    expect(states[0].props.variant).toBe('error');
    expect(states[0].props.title).toBe("Couldn't load archived conversations");

    // Retry re-fires the fetch.
    api.fetchConversationsFromApi.mockResolvedValue(conversationsEndHere());
    await act(async () => {
      states[0].props.onAction();
      await Promise.resolve();
    });
    expect(api.fetchConversationsFromApi).toHaveBeenCalledTimes(2);
  });
});

// ── Muted ─────────────────────────────────────────────────────────────────

describe('MutedConversationsScreen', () => {
  beforeEach(reset);

  it('renders only muted conversations', async () => {
    storeState.conversations = [
      makeConversation({ id: 'm1', isMuted: true }),
      makeConversation({ id: 'm2' }),
    ];
    storeState.mutedConversationIds = ['m1'];

    const renderer = await renderScreen(React.createElement(MutedConversationsScreen));
    expect(hostByLabel(renderer.root, 'Open Sam')).toHaveLength(1);
    expect(allText(renderer.root)).toContain('Muted conversations');
  });

  it('unmute goes through the store toggle once', async () => {
    storeState.conversations = [makeConversation({ id: 'm1', isMuted: true })];
    storeState.mutedConversationIds = ['m1'];

    const renderer = await renderScreen(React.createElement(MutedConversationsScreen));
    const unmuteBtn = hostByLabel(renderer.root, 'Unmute Sam')[0];

    await act(async () => {
      unmuteBtn.props.onPress();
      await Promise.resolve();
    });

    expect(storeState.toggleMutedConversation).toHaveBeenCalledTimes(1);
    expect(storeState.toggleMutedConversation).toHaveBeenCalledWith('m1');
    expect(api.unmuteConversationOnApi).not.toHaveBeenCalled();
  });

  it('shows the empty state when nothing is muted', async () => {
    const renderer = await renderScreen(React.createElement(MutedConversationsScreen));
    expect(allText(renderer.root)).toContain('No muted conversations');
  });
});
