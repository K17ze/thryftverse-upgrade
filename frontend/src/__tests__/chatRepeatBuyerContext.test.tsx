/**
 * Chat surfaces state only what the backend evidenced.
 *
 * Covers:
 *  - ChatListingContextBar renders strictly from
 *    context.counterparty.priorCompletedOrders (server-scoped to
 *    seller_id = viewer, emitted only when > 0); plural copy resolves
 *    through the real en.json messaging namespace; nothing renders without
 *    the field — buyers, groups and first-time dyads stay silent.
 *  - ChatTopBar renders the typed header signal it is given: a peer's
 *    standing with the phrase that names it for a screen reader, a presence
 *    fact as plain text, and no line at all when the caller has nothing to
 *    state (domain/chatHeaderSignal.ts).
 *  - useChatHeaderData composes that signal from server records only: the
 *    peer's published profile, a backend presence signal when one exists,
 *    and nothing invented when neither does.
 */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Conversation, ConversationContext } from '../domain';
import { ChatListingContextBar } from '../components/chat/ChatListingContextBar';
import { ChatTopBar } from '../components/chat/ChatTopBar';
import { useChatHeaderData } from '../hooks/chat/useChatHeaderData';
import enJson from '../i18n/locales/en.json';

// ── Theme mock (same token shape as awayModeOwnerSurface.test.tsx) ──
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
    overlay: 'rgba(0,0,0,0.4)',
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

// ── i18n mock resolving the real en.json messaging namespace — asserts
//    rendered copy equals shipped strings (incl. _one/_other plurals). ──
vi.mock('../i18n/useAppTranslation', () => {
  const t = (key: string, opts?: Record<string, unknown>) => {
    // A key may name its namespace (`commerce:checkout.sellerRating`) or rely on the one the
    // caller bound. Both resolve against the shipped JSON — the seller-standing copy lives in
    // `commerce`, and asserting it from the wrong namespace would silently assert nothing.
    const [namespace, scoped] = key.includes(':')
      ? [key.split(':')[0], key.split(':')[1]]
      : ['messaging', key];
    let node: unknown =
      (enJson as Record<string, unknown>)[namespace] ?? enJson.messaging;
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

vi.mock('../components/common/AppIcon', () => ({
  AppIcon: () => null,
}));

vi.mock('../components/CachedImage', () => ({
  CachedImage: () => null,
}));

vi.mock('../components/AnimatedPressable', () => ({
  AnimatedPressable: ({ children, ...props }: { children?: React.ReactNode }) =>
    React.createElement('AnimatedPressable', props, children),
}));

// ── The two server records the chat header is allowed to read: the peer's profile
//    aggregate (identity + published review facts) and the presence snapshot. Held in one
//    object so each case says what the backend said, and nothing else is available to invent. ──
const peerState = vi.hoisted(() => ({
  aggregate: null as Record<string, unknown> | null,
  presence: null as { isOnline: boolean; lastSeenAt?: string } | null,
}));

vi.mock('../services/profileApi', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  fetchPublicProfileAggregate: async () => {
    if (!peerState.aggregate) throw new Error('profile unavailable');
    return peerState.aggregate;
  },
  unblockUser: async () => undefined,
}));

vi.mock('../services/realtimeClient', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  usePeerPresence: () => peerState.presence,
}));

vi.mock('../context/ToastContext', () => ({
  useToast: () => ({ show: () => {} }),
}));

function renderTree(el: React.ReactElement): TestRenderer.ReactTestRenderer {
  let renderer: TestRenderer.ReactTestRenderer | null = null;
  act(() => {
    renderer = TestRenderer.create(el);
  });
  return renderer!;
}

function findTextInstances(node: TestRenderer.ReactTestInstance | string | null): string[] {
  if (typeof node === 'string') return [node];
  if (!node) return [];
  const instances: string[] = [];
  const children = (node as TestRenderer.ReactTestInstance).children;
  if (Array.isArray(children)) {
    for (const child of children) {
      if (typeof child === 'string') {
        instances.push(child);
      } else if (child && typeof child === 'object') {
        instances.push(...findTextInstances(child as TestRenderer.ReactTestInstance));
      }
    }
  }
  return instances;
}

function getAllText(renderer: TestRenderer.ReactTestRenderer): string[] {
  return findTextInstances(renderer.root);
}

const LISTING = {
  id: 'l-1',
  title: 'Vintage denim jacket',
  price: 42,
  currency: 'GBP',
  status: 'active' as const,
};

const renderBar = (context: ConversationContext) =>
  renderTree(
    <ChatListingContextBar
      context={context}
      priceDisplay="£42"
      onPress={() => {}}
    />,
  );

describe('ChatListingContextBar — repeat-buyer counterparty row', () => {
  it('renders the plural line from the real server field', () => {
    const renderer = renderBar({
      listing: LISTING,
      counterparty: { priorCompletedOrders: 3 },
    });
    const texts = getAllText(renderer);
    expect(texts).toContain(enJson.messaging.orders.repeatBuyer_other.replace('{{count}}', '3'));
    expect(texts.some((t) => t.includes('sold to this buyer'))).toBe(true);
  });

  it('renders the singular line for a first repeat sale', () => {
    const renderer = renderBar({
      listing: LISTING,
      counterparty: { priorCompletedOrders: 1 },
    });
    const texts = getAllText(renderer);
    expect(texts).toContain(enJson.messaging.orders.repeatBuyer_one);
  });

  it('stays silent when the counterparty field is absent or zero', () => {
    const absent = renderBar({ listing: LISTING });
    expect(getAllText(absent).some((t) => t.includes('sold to this buyer'))).toBe(false);

    const zero = renderBar({
      listing: LISTING,
      counterparty: { priorCompletedOrders: 0 },
    });
    expect(getAllText(zero).some((t) => t.includes('sold to this buyer'))).toBe(false);
  });

  it('never fabricates — no counterparty context still renders the listing row', () => {
    const renderer = renderBar({ listing: LISTING });
    const texts = getAllText(renderer);
    expect(texts).toContain('Vintage denim jacket');
    expect(texts).toContain('£42');
  });

  // The item this thread is about has an owner, and a buyer deciding whether to trade with them
  // has to be able to see what that record says. The bar stated the item and nothing about the
  // person, while the header — a surface with no room for the claim and no certainty about which
  // seat the peer occupies — carried it. eBay's conversation payload is shaped the other way:
  // `MemberConversation` carries `itemCard` (ev_60cb0403e2ce020480185d43621b3c9994690aaf6e35109820f7e37a86836125)
  // and `TitleBar` has no reputation field at all
  // (ev_8358d1922512131f88124d28d8bc5470c6637385bc16264f811d729f8332ea79).
  it('states the listing owner’s published standing on the item card', () => {
    const renderer = renderBar({
      listing: { ...LISTING, sellerId: 'u-seller', sellerRating: 4.8, sellerReviewCount: 34 },
    });
    const texts = getAllText(renderer);
    expect(texts).toContain(
      enJson.commerce.checkout.sellerRating_other
        .replace('{{rating}}', '4.8')
        .replace('{{count}}', '34'),
    );
    // The count is the half that makes a score mean anything (§36.3): a line that shows only
    // the number is the same truncation the shared-listing card used to make.
    expect(texts.some((value) => /4\.8/.test(value) && !/34/.test(value))).toBe(false);
  });

  it('names a one-review seller in the singular, as the catalogue does everywhere else', () => {
    const renderer = renderBar({
      listing: { ...LISTING, sellerRating: 5, sellerReviewCount: 1 },
    });
    expect(getAllText(renderer)).toContain(
      enJson.commerce.checkout.sellerRating_one
        .replace('{{rating}}', '5.0')
        .replace('{{count}}', '1'),
    );
  });

  it('carries the spoken form of the standing in the row’s accessible name', () => {
    const renderer = renderBar({
      listing: { ...LISTING, sellerRating: 4.8, sellerReviewCount: 34 },
    });
    // The row is one labelled button: its children are not read separately, so a standing that
    // is not in the label is silent for the readers the visible line is not for (§18).
    const [pressable] = renderer.root.findAll(
      (node) => node.props?.accessibilityRole === 'button',
    );
    expect(String(pressable?.props?.accessibilityLabel)).toContain(
      enJson.commerce.checkout.sellerRatingA11y_other
        .replace('{{rating}}', '4.8')
        .replace('{{count}}', '34'),
    );
  });

  it('states no standing for a seller with no published review, and still states the item', () => {
    const renderer = renderBar({
      listing: { ...LISTING, sellerId: 'u-seller', sellerRating: null, sellerReviewCount: 0 },
    });
    const texts = getAllText(renderer);
    expect(texts).toContain('Vintage denim jacket');
    expect(texts).toContain('£42');
    expect(texts.some((value) => /review|rating|out of 5|0\.0/.test(value))).toBe(false);
  });

  it('renders nothing without a listing context (existing early return)', () => {
    const renderer = renderBar({ counterparty: { priorCompletedOrders: 5 } });
    expect(getAllText(renderer)).toHaveLength(0);
  });
});

// ── The chat header's one line: typed, server-evidenced, and silent when neither ──
//
// domain/chatHeaderSignal.ts. The header used to take a free-form `subtitle: string`, and when
// nothing was known it was filled with a generic label. It now takes a typed signal, and a
// `standing` signal is the peer's published seller record - the same reading, in the same
// wording and the same type as the standing row on the listing card inside the conversation.

function renderHeader(props: Partial<Parameters<typeof ChatTopBar>[0]>) {
  return renderTree(
    <ChatTopBar title="vintage_leeds" onBack={() => {}} variant="dm" {...(props as object)} />,
  );
}

describe('ChatTopBar header signal', () => {
  it('renders a standing signal and reads it out as the phrase that names it', () => {
    const renderer = renderHeader({
      signal: {
        kind: 'standing',
        text: '4.6 from 34 reviews',
        spoken: 'Rated 4.6 out of 5 from 34 reviews',
      },
    });
    const nodes = renderer.root.findAll(
      (node) => node.props?.accessibilityLabel === 'Rated 4.6 out of 5 from 34 reviews',
    );
    expect(nodes.length).toBeGreaterThan(0);
    expect(getAllText(renderer)).toContain('4.6 from 34 reviews');
  });

  it('renders a presence signal as plain text with no invented trust mark', () => {
    const renderer = renderHeader({ signal: { kind: 'presence', text: 'Active 12 minutes ago' } });
    const texts = getAllText(renderer);
    expect(texts).toContain('Active 12 minutes ago');
    expect(texts.some((value) => /reviews|out of 5/.test(value))).toBe(false);
  });

  it('draws no line at all when the caller has no signal to state', () => {
    const withoutSignal = renderHeader({});
    expect(getAllText(withoutSignal)).not.toContain('Marketplace message');

    const nullSignal = renderHeader({ signal: null });
    expect(getAllText(nullSignal)).not.toContain('Marketplace message');
  });
});

// ── What the header is allowed to say, decided from the server records alone ──

let headerState: ReturnType<typeof useChatHeaderData> | undefined;

function HeaderHost(props: Parameters<typeof useChatHeaderData>[0]) {
  headerState = useChatHeaderData(props);
  return null;
}

/** The profile aggregate exactly as the backend shapes it: identity, stats, viewer. */
function peerAggregate(ratingAverage: number | null, reviewCount: number) {
  peerState.aggregate = {
    user: { id: 'u-1', username: 'vintage_leeds', displayName: null, avatar: null },
    stats: {
      activeListingCount: 0,
      soldListingCount: 0,
      publishedLookCount: 0,
      followerCount: 0,
      followingCount: 0,
      reviewCount,
      ratingAverage,
    },
    viewer: {
      isSelf: false,
      isFollowing: false,
      isBlocked: false,
      isBlockedByTarget: false,
      canMessage: true,
    },
  };
}

async function readHeader(overrides: Partial<Parameters<typeof useChatHeaderData>[0]> = {}) {
  headerState = undefined;
  const conversation = {
    id: 'conv-1',
    type: 'dm',
    participantIds: ['me', 'u-1'],
    participantProfiles: [{ id: 'u-1', username: 'vintage_leeds' }],
    messages: [],
    lastMessage: 'hi',
    lastMessageTime: Date.now(),
  } as unknown as Conversation;

  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  let mounted: { unmount(): void } | undefined;

  await act(async () => {
    mounted = TestRenderer.create(
      <QueryClientProvider client={client}>
        <HeaderHost
          conversation={conversation}
          isGroup={false}
          currentUser={{ id: 'me', username: 'me' } as never}
          userLookup={new Map<string, string>()}
          isTyping={false}
          {...overrides}
        />
      </QueryClientProvider>,
    );
  });
  // The aggregate request resolves asynchronously and lands in state on a later task.
  // Read the header only after that settles, and tear the tree down so the next
  // case starts from a clean cache and an unmounted host.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 25));
  });
  const result = headerState!;
  await act(async () => {
    mounted?.unmount();
  });
  client.clear();
  return result;
}

describe('useChatHeaderData — the header speaks from the record it was given', () => {
  it('states the peer’s standing using the catalogue wording', async () => {
    peerAggregate(4.6, 34);
    peerState.presence = null;

    const header = await readHeader();
    expect(header.topBarSignal.kind).toBe('standing');
    expect(header.topBarSignal.text).toBe(
      enJson.commerce.checkout.sellerRating_other
        .replace('{{rating}}', '4.6')
        .replace('{{count}}', '34'),
    );
    // The spoken phrase is the one that names what the number is.
    expect(header.topBarSignal.spoken).toBe(
      enJson.commerce.checkout.sellerRatingA11y_other
        .replace('{{rating}}', '4.6')
        .replace('{{count}}', '34'),
    );
  });

  it('invents no standing for a peer whose record states none', async () => {
    peerAggregate(null, 0);
    peerState.presence = null;

    const header = await readHeader();
    expect(header.topBarSignal.kind).toBe('none');
    expect(header.topBarSignal.text).not.toMatch(/\d/);
    expect(header.topBarSignal.spoken).toBeUndefined();
    // Identity still resolves from the same record: the header is not blank, it is accurate.
    expect(header.topBarTitle).toBe('vintage_leeds');
  });

  it('a live presence fact outranks the standing', async () => {
    peerAggregate(4.9, 128);
    peerState.presence = { isOnline: true };

    const header = await readHeader();
    expect(header.topBarSignal.kind).toBe('presence');
    expect(header.isPartnerOnline).toBe(true);
  });

  /** A DM bound to a listing — the shape ChatScreen renders an item context bar for. */
  function itemThread(sellerFacts: Record<string, unknown> = {}) {
    return {
      id: 'conv-1',
      type: 'dm',
      participantIds: ['me', 'u-1'],
      participantProfiles: [{ id: 'u-1', username: 'vintage_leeds' }],
      messages: [],
      lastMessage: 'hi',
      lastMessageTime: Date.now(),
      context: {
        listing: {
          id: 'l-1',
          title: 'Barbour Bedale Waxed Cotton Jacket',
          price: 120,
          currency: 'GBP',
          status: 'active',
          sellerId: 'u-1',
          ...sellerFacts,
        },
      },
    } as unknown as Conversation;
  }

  // The claim belongs to the item, and this thread has a card for the item that now makes it.
  // Two surfaces saying the same thing in one viewport is the duplicate §4 names — and a profile
  // aggregate is a *seller's* record, so in a thread about a listing, where the peer is just as
  // likely to be the buyer, saying it in the header attributes that record to the wrong person.
  it('leaves the standing to the thread’s item card when there is one', async () => {
    peerAggregate(4.6, 34);
    peerState.presence = null;

    const header = await readHeader({
      conversation: itemThread({ sellerRating: 4.6, sellerReviewCount: 34 }),
    });

    expect(header.topBarSignal.kind).toBe('none');
    expect(header.topBarSignal.text).not.toMatch(/4\.6|review/i);
    expect(header.topBarSignal.spoken).toBeUndefined();
    // Identity is unaffected: what moved is the trust claim, not who the header names.
    expect(header.topBarTitle).toBe('vintage_leeds');
  });

  it('does not fall back to the peer’s profile when the item card read no standing', async () => {
    peerAggregate(4.6, 34);
    peerState.presence = null;

    // The item's seller and the peer are different records. Filling the header from the peer's
    // profile here would put one person's record beside another person's item.
    const header = await readHeader({ conversation: itemThread() });
    expect(header.topBarSignal.kind).toBe('none');
    expect(header.topBarSignal.text).not.toMatch(/\d/);
  });

  it('a profile record that never arrives leaves the header saying nothing rather than guessing', async () => {
    peerState.aggregate = null;
    peerState.presence = null;

    const header = await readHeader();
    expect(header.partnerProfile).toBeNull();
    expect(header.topBarSignal.kind).toBe('none');
    expect(header.topBarSignal.text).not.toMatch(/\d/);
  });
});
