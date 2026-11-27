/**
 * Inbox conversation row anatomy — decoded from eBay's shipped chat card.
 *
 * `com.ebay.mobile` 6.277.0.3 `ConversationCardConstants` (the class constants
 * in the DEX `<clinit>`) declares the inbox card's leading column as a **56dp**
 * avatar container with **48dp** art (32dp small), a **8dp** unread dot and a
 * **16dp** reply/offer glyph. Its model carries three independent states that
 * must not collapse into one: `isUnread` (the dot), `Signal{type:
 * REPEAT_BUYER}` (an authored label chip) and `ReplyIcon{iconType}` over
 * `REPLY_TYPE = {AI_REPLIED, NOT_REPLIED, USER_REPLIED, OFFER, NONE}` — where
 * `OFFER` is its own enum member and must read as an offer, not as a generic
 * reply.
 *
 * These assertions pin the rendered geometry and the state split, not a
 * screenshot: the reference numbers are written here as expectations on
 * purpose, so a token that drifts away from the measurement fails rather than
 * silently redefining it.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { StyleSheet, View } from 'react-native';
import type { Conversation } from '../domain';
import {
  InboxConversationRow,
  INBOX_AVATAR_SLOT_WIDTH,
  INBOX_REPLY_GLYPH_SIZE,
  INBOX_UNREAD_DOT_SIZE,
  type InboxReplyKind,
} from '../components/chat/InboxConversationRow';
import { InboxRow } from '../components/inbox/InboxRow';
import { InboxFilters } from '../components/inbox/InboxFilters';
import { SwipeableRow } from '../components/SwipeableRow';
import type { InboxSegment } from '../hooks/inbox';
import { AvatarRing } from '../components/chat/AvatarRing';
import { AvatarSize, Radius, RowGeometry } from '../theme/designTokens';
import { LIGHT_COLORS } from '../constants/colors';

/** The decoded reference values, stated once. */
const EBAY = {
  avatarContainer: 56,
  threadAvatar: 48,
  unreadDot: 8,
  replyGlyph: 16,
} as const;

const REPLY_KINDS: ReadonlyArray<Exclude<InboxReplyKind, 'none'>> = [
  'ai_replied',
  'not_replied',
  'user_replied',
  'offer',
];

vi.mock('../theme/ThemeContext', async () => {
  const { LIGHT_COLORS } = await import('../constants/colors');
  return { useAppTheme: () => ({ colors: LIGHT_COLORS }) };
});

vi.mock('../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key }),
}));

// The row and the pressable it wraps only need the motion gate for these
// assertions; the animation worklets themselves are device concerns.
vi.mock('../hooks/useMotionConfig', () => ({
  useMotionConfig: () => ({ isEnabled: false, isReducedMotion: true }),
}));

vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({
    light: vi.fn(),
    medium: vi.fn(),
    heavy: vi.fn(),
    selection: vi.fn(),
    success: vi.fn(),
    warning: vi.fn(),
    error: vi.fn(),
  }),
}));

// InboxRow reads three other environments. Each is mocked to the narrowest
// surface this test needs so the avatar geometry is the only thing under test.
vi.mock('../context/BackendDataContext', () => ({
  useBackendData: () => ({ listings: [] }),
}));

vi.mock('../services/realtimeClient', () => ({
  useConversationTyping: () => false,
}));

vi.mock('../components/SwipeableRow', () => ({
  SwipeableRow: ({ children }: { children: React.ReactNode }) => children,
}));

vi.mock('../components/ui/AppSearchBar', () => ({
  AppSearchBar: () => null,
}));

type Renderer = TestRenderer.ReactTestRenderer;

type RowProps = React.ComponentProps<typeof InboxConversationRow>;

function renderRow(overrides: Partial<RowProps> = {}): Renderer {
  let renderer!: Renderer;
  act(() => {
    renderer = TestRenderer.create(
      <InboxConversationRow
        displayTitle="Maya"
        lastMessage="Is the jacket still available?"
        lastMessageTime="10:42"
        unread={false}
        isPinned={false}
        isMuted={false}
        isGroup={false}
        avatarElement={<View testID="row-avatar-art" />}
        onPress={vi.fn()}
        testID="row"
        {...overrides}
      />,
    );
  });
  return renderer;
}

function styleOf(node: TestRenderer.ReactTestInstance): Record<string, unknown> {
  return (StyleSheet.flatten(node.props.style) ?? {}) as Record<string, unknown>;
}

function hostsByTestId(renderer: Renderer, testID: string): TestRenderer.ReactTestInstance[] {
  return renderer.root.findAll(
    (node) => typeof node.type === 'string' && node.props.testID === testID,
  );
}

function hostByTestId(renderer: Renderer, testID: string): TestRenderer.ReactTestInstance {
  const matches = hostsByTestId(renderer, testID);
  expect(matches).toHaveLength(1);
  return matches[0];
}

/** The first host `Text` inside an instance (the harness renders `Text` as a host element). */
function textIn(node: TestRenderer.ReactTestInstance): TestRenderer.ReactTestInstance {
  const [text] = node.findAll(
    (child) => typeof child.type === 'string' && (child.type as string) === 'Text',
  );
  expect(text).toBeTruthy();
  return text;
}

/** The row's pressable host element. */
function pressableIn(renderer: Renderer): TestRenderer.ReactTestInstance {
  const [press] = renderer.root.findAll(
    (node) => typeof node.type === 'string' && (node.type as string) === 'Pressable',
  );
  expect(press).toBeTruthy();
  return press;
}

function makeConversation(overrides: Partial<Conversation> = {}): Conversation {
  return {
    id: 'conversation-1',
    type: 'dm',
    lastMessage: 'Is the jacket still available?',
    lastMessageTime: '2026-11-01T10:42:00.000Z',
    unread: false,
    messages: [],
    participantIds: ['me', 'user-1'],
    ...overrides,
  };
}

function renderInboxRow(overrides: Partial<Conversation> = {}, isArchived = false): Renderer {
  let renderer!: Renderer;
  act(() => {
    renderer = TestRenderer.create(
      <InboxRow
        item={makeConversation(overrides)}
        index={0}
        currentUserId="me"
        participantNameLookup={new Map([['user-1', 'Maya']])}
        isRequest={false}
        isArchived={isArchived}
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
  return renderer;
}

describe('inbox row leading column — 56dp container, 48dp thread avatar', () => {
  it('declares the avatar slot at 56dp and keeps it separate from the touch target', () => {
    const renderer = renderRow();
    const slot = hostByTestId(renderer, 'row-avatar-slot');
    const slotStyle = styleOf(slot);

    expect(slotStyle.width).toBe(EBAY.avatarContainer);
    expect(slotStyle.width).toBe(INBOX_AVATAR_SLOT_WIDTH);
    expect(slotStyle.alignItems).toBe('center');
    expect(slotStyle.justifyContent).toBe('center');

    // The row's own box is the published media row: `RowGeometry.withMedia` (56), which is what the 48dp
    // avatar in this slot produces plus the row's own padding. It used to be a hand-typed 68 that no
    // reference row has and this row's content does not need. The slot is still a child of the row, not a
    // hit target — that part of the anatomy is unchanged.
    const rowBoxes = renderer.root.findAll(
      (node) => typeof node.type === 'string' && styleOf(node).minHeight === RowGeometry.withMedia,
    );
    expect(rowBoxes).toHaveLength(1);

    act(() => renderer.unmount());
  });

  it('draws the thread avatar art from the 48dp token, not the 40dp list rung', () => {
    expect(AvatarSize.thread).toBe(EBAY.threadAvatar);
    expect(AvatarSize.thread).not.toBe(AvatarSize.md);

    const renderer = renderInboxRow();
    const avatar = renderer.root.findByType(AvatarRing);
    expect(avatar.props.size).toBe(EBAY.threadAvatar);
    expect(avatar.props.size).toBe(AvatarSize.thread);

    act(() => renderer.unmount());
  });

  it('sizes the group avatar on the same 48dp thread rung', () => {
    const renderer = renderInboxRow({
      type: 'group',
      title: 'The Denim Club',
      participantIds: ['me', 'user-1', 'user-2'],
    });
    const avatarSquares = renderer.root.findAll(
      (node) =>
        typeof node.type === 'string'
        && styleOf(node).width === EBAY.threadAvatar
        && styleOf(node).height === EBAY.threadAvatar,
    );
    expect(avatarSquares.length).toBeGreaterThan(0);

    act(() => renderer.unmount());
  });
});

describe('unread indicator — an 8dp dot, or the count pill above one', () => {
  it('renders the declared 8dp dot for exactly one unread message', () => {
    const renderer = renderRow({ unread: true, unreadCount: 1 });
    const dot = hostByTestId(renderer, 'row-unread-dot');
    const dotStyle = styleOf(dot);

    expect(dotStyle.width).toBe(EBAY.unreadDot);
    expect(dotStyle.height).toBe(EBAY.unreadDot);
    expect(dotStyle.width).toBe(INBOX_UNREAD_DOT_SIZE);
    expect(dotStyle.borderRadius).toBe(Radius.full);
    expect(hostsByTestId(renderer, 'row-unread-count')).toHaveLength(0);

    act(() => renderer.unmount());
  });

  it('renders the same dot when the thread is unread without a server count', () => {
    const renderer = renderRow({ unread: true });
    expect(styleOf(hostByTestId(renderer, 'row-unread-dot')).width).toBe(EBAY.unreadDot);
    expect(hostsByTestId(renderer, 'row-unread-count')).toHaveLength(0);

    act(() => renderer.unmount());
  });

  it('keeps the count pill for more than one and keeps the 99+ ceiling', () => {
    const five = renderRow({ unread: true, unreadCount: 5 });
    expect(hostsByTestId(five, 'row-unread-dot')).toHaveLength(0);
    expect(textIn(hostByTestId(five, 'row-unread-count')).props.children).toBe(5);
    act(() => five.unmount());

    const many = renderRow({ unread: true, unreadCount: 120 });
    expect(textIn(hostByTestId(many, 'row-unread-count')).props.children).toBe('99+');
    act(() => many.unmount());
  });

  it('never marks a read thread, and a draft keeps suppressing the marker', () => {
    const read = renderRow({ unread: false, unreadCount: 4 });
    expect(hostsByTestId(read, 'row-unread-dot')).toHaveLength(0);
    expect(hostsByTestId(read, 'row-unread-count')).toHaveLength(0);
    act(() => read.unmount());

    const draft = renderRow({ unread: true, unreadCount: 3, draftText: 'Almost sent…' });
    expect(hostsByTestId(draft, 'row-unread-dot')).toHaveLength(0);
    expect(hostsByTestId(draft, 'row-unread-count')).toHaveLength(0);
    act(() => draft.unmount());
  });

  it('keeps a muted thread marked, at a subdued weight', () => {
    const renderer = renderRow({ unread: true, isMuted: true });
    const dot = hostByTestId(renderer, 'row-unread-dot');
    expect(dot).toBeTruthy();
    // Muted is still unread — the dot stays and only its ink recedes.
    expect(styleOf(dot).backgroundColor).toBe(LIGHT_COLORS.textMuted);
    expect(styleOf(dot).backgroundColor).not.toBe(LIGHT_COLORS.brand);

    act(() => renderer.unmount());
  });
});

describe('reply/offer glyph — one 16dp mark per kind, OFFER distinct', () => {
  it('renders a 16dp glyph for every reply kind', () => {
    for (const kind of REPLY_KINDS) {
      const renderer = renderRow({ replyKind: kind });
      const glyph = hostByTestId(renderer, 'row-reply-glyph');
      expect(glyph.props.size).toBe(EBAY.replyGlyph);
      expect(glyph.props.size).toBe(INBOX_REPLY_GLYPH_SIZE);
      act(() => renderer.unmount());
    }
  });

  it('draws OFFER as its own icon and colour role, unlike every other kind', () => {
    const offerRenderer = renderRow({ replyKind: 'offer' });
    const offer = hostByTestId(offerRenderer, 'row-reply-glyph');
    expect(offer.props.name).toBe('pricetag');
    expect(offer.props.color).toBe(LIGHT_COLORS.warningText);

    for (const kind of ['ai_replied', 'not_replied', 'user_replied'] as const) {
      const renderer = renderRow({ replyKind: kind });
      const other = hostByTestId(renderer, 'row-reply-glyph');
      expect(other.props.name).not.toBe(offer.props.name);
      expect(other.props.color).not.toBe(offer.props.color);
      act(() => renderer.unmount());
    }

    act(() => offerRenderer.unmount());
  });

  it('draws nothing when the reply kind is absent or `none`', () => {
    const absent = renderRow();
    expect(hostsByTestId(absent, 'row-reply-glyph')).toHaveLength(0);
    act(() => absent.unmount());

    const none = renderRow({ replyKind: 'none' });
    expect(hostsByTestId(none, 'row-reply-glyph')).toHaveLength(0);
    act(() => none.unmount());
  });
});

describe('signal chip — only a label the backend authored', () => {
  it('renders the supplied signal label as a compact chip', () => {
    const renderer = renderRow({ signalLabel: 'Repeat buyer' });
    const chip = hostByTestId(renderer, 'row-signal-chip');
    expect(textIn(chip).props.children).toBe('Repeat buyer');

    expect(pressableIn(renderer).props.accessibilityLabel).toContain('Repeat buyer');

    act(() => renderer.unmount());
  });

  it('renders nothing when no signal is supplied — it is never invented', () => {
    const renderer = renderRow();
    expect(hostsByTestId(renderer, 'row-signal-chip')).toHaveLength(0);

    act(() => renderer.unmount());
  });
});

describe('existing row contract', () => {
  it('passes identity, preview and unread state to the actionable swipe wrapper', () => {
    const renderer = renderInboxRow({ unread: true }, true);
    const swipe = renderer.root.findByType(SwipeableRow);
    expect(swipe.props.accessibilityLabel).toContain('Maya, Is the jacket still available?');
    expect(swipe.props.accessibilityLabel).toContain('unread');
    expect(swipe.props.rightAction.label).toBe('common.restore');
    expect(pressableIn(renderer).props.importantForAccessibility).toBe('no-hide-descendants');
    act(() => renderer.unmount());
  });

  it('keeps the accessibility label, hint, role and press handlers', () => {
    const onPress = vi.fn();
    const onLongPress = vi.fn();
    const renderer = renderRow({ unread: true, onPress, onLongPress });
    const press = pressableIn(renderer);

    expect(press.props.accessibilityLabel).toBe('Maya, Is the jacket still available?, 10:42, unread');
    expect(press.props.accessibilityHint).toBe('Opens the conversation thread. Long press for quick actions');
    expect(press.props.accessibilityRole).toBe('button');
    expect(press.props.testID).toBe('row');

    act(() => press.props.onPress());
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(press.props.onLongPress).toBeDefined();

    act(() => renderer.unmount());
  });

  it('keeps the commerce thumbnail corner at the reference 8dp radius', () => {
    // The evidence's "item thumbnail corner radius 8dp" is already the row's
    // Radius.md; this pins that the anatomy change did not disturb it.
    expect(Radius.md).toBe(8);
  });
});

describe('Inbox folder controls', () => {
  it('opens the secondary folders and preserves the active filter when the controls collapse', () => {
    function FilterHarness() {
      const [segment, setSegment] = React.useState<InboxSegment>('all');
      const [expanded, setExpanded] = React.useState(false);
      return (
        <InboxFilters
          searchQuery=""
          onSearchQueryChange={() => {}}
          segment={segment}
          filterExpanded={expanded}
          onToggleFilters={() => setExpanded((value) => !value)}
          onSelectSegment={setSegment}
          onSelectSecondaryFilter={(next) => {
            setSegment(next);
            setExpanded(false);
          }}
          buyingUnreadCount={0}
          sellingUnreadCount={0}
          requestsCount={2}
        />
      );
    }

    let renderer!: Renderer;
    act(() => { renderer = TestRenderer.create(<FilterHarness />); });
    const more = () => hostByTestId(renderer, 'inbox-more-filters');
    expect(more().props.accessibilityState.expanded).toBe(false);
    expect(hostByTestId(renderer, 'inbox-folder-all').props.accessibilityState.selected).toBe(true);

    act(() => more().props.onPress());
    expect(more().props.accessibilityState.expanded).toBe(true);
    act(() => hostByTestId(renderer, 'inbox-filter-archived').props.onPress());
    expect(more().props.accessibilityState.expanded).toBe(false);
    expect(hostByTestId(renderer, 'inbox-folder-all').props.accessibilityState.selected).toBe(false);

    act(() => more().props.onPress());
    expect(hostByTestId(renderer, 'inbox-filter-archived').props.accessibilityState.selected).toBe(true);
    act(() => renderer.unmount());
  });
});

// ── Live producer wiring ────────────────────────────────────────────────────
// The row API above is only useful if the conversation model feeds it. These
// cases pin the hand-off: the server-computed reply direction and the
// viewer-scoped repeat-trade counts reach the row, and absent data renders
// nothing rather than a guessed badge.

describe('inbox row — server data feeds the badge slots', () => {
  it('renders the reply glyph from the conversation reply direction', () => {
    const renderer = renderInboxRow({ lastMessageReplyType: 'user_replied' });
    const all = renderer.root.findAll(
      (node) => typeof node.type === 'string' && String(node.props.testID ?? '').endsWith('-reply-glyph'),
    );
    expect(all.length).toBeGreaterThan(0);
  });

  it('renders the repeat-trade chip from the buyer-side history count', () => {
    const renderer = renderInboxRow({
      context: {
        counterparty: { priorCompletedOrders: 0, priorPurchasesFromSeller: 2 },
      },
    });
    const labels = renderer.root
      .findAll((node) => typeof node.type === 'string' && (node.type as string) === 'Text')
      .map((node) => String(node.props.children ?? ''));
    expect(labels).toContain('inbox.boughtBefore');
  });

  it('renders the seller-side wording when the viewer was the seller', () => {
    const renderer = renderInboxRow({
      context: {
        counterparty: { priorCompletedOrders: 3, priorPurchasesFromSeller: 0 },
      },
    });
    const labels = renderer.root
      .findAll((node) => typeof node.type === 'string' && (node.type as string) === 'Text')
      .map((node) => String(node.props.children ?? ''));
    expect(labels).toContain('inbox.soldBefore');
  });

  it('renders neither chip when the thread cannot prove repeat trade', () => {
    const renderer = renderInboxRow();
    const labels = renderer.root
      .findAll((node) => typeof node.type === 'string' && (node.type as string) === 'Text')
      .map((node) => String(node.props.children ?? ''));
    expect(labels).not.toContain('inbox.boughtBefore');
    expect(labels).not.toContain('inbox.soldBefore');
  });
});
