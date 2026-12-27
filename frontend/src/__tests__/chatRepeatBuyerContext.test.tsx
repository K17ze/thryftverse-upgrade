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
 *    and nothing invented when neither does - which, since the neutral label
 *    was dropped, now means no line rather than a label that names nothing.
 *  - utils/chatActivityLine.ts words what a conversation is doing - typing,
 *    a group's size, a peer's last seen - out of the messaging catalogue in
 *    whichever language the reader is reading, and names a participant only
 *    when a participant was actually resolved.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Conversation, ConversationContext } from '../domain';
import { ChatListingContextBar } from '../components/chat/ChatListingContextBar';
import { ChatTopBar } from '../components/chat/ChatTopBar';
import { useChatHeaderData } from '../hooks/chat/useChatHeaderData';
import { describeChatActivityLine } from '../utils/chatActivityLine';
import enJson from '../i18n/locales/en.json';
import deJson from '../i18n/locales/de.json';
import jaJson from '../i18n/locales/ja.json';
import arJson from '../i18n/locales/ar.json';

// Which language the mocked translator answers in. A guard that only ever reads English
// cannot tell an authored translation from a hardcoded string, and that is the question here.
const copyLanguage = vi.hoisted(() => ({ value: 'en' as 'en' | 'de' | 'ja' | 'ar' }));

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

/**
 * Resolve a key against the shipped namespace JSON of whichever language the case asked for.
 *
 * This is the file's translator, in both directions: it is what the mocked
 * `useAppTranslation` hands the components and hooks below, and it is what the activity-line
 * cases call directly, so an assertion is always against the string a reader would actually be
 * shown - including which plural form their grammar selects.
 */
function resolveCatalogueText(key: string, opts?: Record<string, unknown>): string {
  // A key may name its namespace (`commerce:checkout.sellerRating`) or rely on the one the
  // caller bound. Both resolve against the shipped JSON — the seller-standing copy lives in
  // `commerce`, and asserting it from the wrong namespace would silently assert nothing.
  const catalogues = { en: enJson, de: deJson, ja: jaJson, ar: arJson } as Record<string, object>;
  const doc = catalogues[copyLanguage.value] ?? enJson;
  const [namespace, scoped] = key.includes(':')
    ? [key.split(':')[0], key.split(':')[1]]
    : ['messaging', key];
  let node: unknown = (doc as Record<string, unknown>)[namespace] ?? (doc as Record<string, unknown>).messaging;
  const parts = scoped.split('.');
  let leaf = node as Record<string, unknown> | undefined;
  for (const part of parts.slice(0, -1)) {
    leaf = leaf?.[part] as Record<string, unknown> | undefined;
  }
  const base = parts[parts.length - 1];
  const count = typeof opts?.count === 'number' ? opts.count : undefined;
  // The plural form is chosen the way i18next chooses it - by the reader's grammar, through
  // Intl.PluralRules - so a case that asks for a count asks for the form that grammar has a
  // word for. Picking `_one`/`_other` by hand here would hide a wrong form in a language with
  // more than two.
  const pluralKey =
    count === undefined ? base : `${base}_${new Intl.PluralRules(copyLanguage.value).select(count)}`;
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
}

vi.mock('../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => resolveCatalogueText(key, opts),
    i18n: { language: copyLanguage.value },
  }),
}));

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

  // The buyer-side mirror (Depop chat_previous_purchases_message parity): the
  // server emits priorPurchasesFromSeller only when the viewer bought from this
  // counterparty before. The bar stated the seller-side repeat line while the
  // buyer-side relationship — the inbox's "bought before" fact — stayed out of
  // the conversation where the reader actually trades.
  it('renders the buyer-side repeat-purchase line from the real server field', () => {
    const renderer = renderBar({
      listing: LISTING,
      counterparty: { priorCompletedOrders: 0, priorPurchasesFromSeller: 2 },
    });
    const texts = getAllText(renderer);
    expect(texts).toContain(enJson.messaging.orders.repeatSeller_other.replace('{{count}}', '2'));
    expect(texts.some((t) => t.includes('bought from this seller'))).toBe(true);
    // The seller-side line stays silent — the viewer did not sell to them.
    expect(texts.some((t) => t.includes('sold to this buyer'))).toBe(false);
  });

  it('renders the buyer-side singular for a first repeat purchase', () => {
    const renderer = renderBar({
      listing: LISTING,
      counterparty: { priorCompletedOrders: 0, priorPurchasesFromSeller: 1 },
    });
    expect(getAllText(renderer)).toContain(enJson.messaging.orders.repeatSeller_one);
  });

  it('stays silent on the buyer side when the field is absent or zero', () => {
    const absent = renderBar({ listing: LISTING });
    expect(getAllText(absent).some((t) => t.includes('bought from this seller'))).toBe(false);

    const zero = renderBar({
      listing: LISTING,
      counterparty: { priorCompletedOrders: 0, priorPurchasesFromSeller: 0 },
    });
    expect(getAllText(zero).some((t) => t.includes('bought from this seller'))).toBe(false);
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
  beforeEach(() => {
    copyLanguage.value = 'en';
    peerState.aggregate = null;
    peerState.presence = null;
  });

  /** A claim the record supports must actually be there; a null here is a failure, not a shape. */
  function requireSignal(header: ReturnType<typeof useChatHeaderData>): NonNullable<ReturnType<typeof useChatHeaderData>['topBarSignal']> {
    if (!header.topBarSignal) {
      throw new Error('the header stated nothing where the record supports a claim');
    }
    return header.topBarSignal;
  }

  it('states the peer’s standing using the catalogue wording', async () => {
    peerAggregate(4.6, 34);

    const signal = requireSignal(await readHeader());
    expect(signal.kind).toBe('standing');
    expect(signal.text).toBe(
      enJson.commerce.checkout.sellerRating_other
        .replace('{{rating}}', '4.6')
        .replace('{{count}}', '34'),
    );
    // The spoken phrase is the one that names what the number is.
    expect(signal.spoken).toBe(
      enJson.commerce.checkout.sellerRatingA11y_other
        .replace('{{rating}}', '4.6')
        .replace('{{count}}', '34'),
    );
  });

  it('invents no standing for a peer whose record states none', async () => {
    peerAggregate(null, 0);

    const header = await readHeader();
    expect(header.topBarSignal).toBeNull();
    // Identity still resolves from the same record: the header is not blank, it is accurate.
    expect(header.topBarTitle).toBe('vintage_leeds');
  });

  it('a live presence fact outranks the standing, in the words the catalogue carries', async () => {
    peerAggregate(4.9, 128);
    peerState.presence = { isOnline: true };

    const signal = requireSignal(await readHeader());
    expect(signal.kind).toBe('presence');
    // Not "Online" as this hook used to write it: the maintained presence line, the one that
    // says "now", is what appears - and it is the same string ChatTopBar is handed.
    expect(signal.text).toBe(enJson.messaging.conversation.onlineNow);
    expect(signal.spoken).toBeUndefined();
    expect((await readHeader()).isPartnerOnline).toBe(true);
  });

  it('the same presence fact in Deutsch is the German sentence, not the English one', async () => {
    peerState.presence = { isOnline: true };
    copyLanguage.value = 'de';

    const signal = requireSignal(await readHeader());
    expect(signal.text).toBe(deJson.messaging.conversation.onlineNow);
    expect(signal.text).not.toBe(enJson.messaging.conversation.onlineNow);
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

    expect(header.topBarSignal).toBeNull();
    // Identity is unaffected: what moved is the trust claim, not who the header names.
    expect(header.topBarTitle).toBe('vintage_leeds');
  });

  it('does not fall back to the peer’s profile when the item card read no standing', async () => {
    peerAggregate(4.6, 34);
    peerState.presence = null;

    // The item's seller and the peer are different records. Filling the header from the peer's
    // profile here would put one person's record beside another person's item.
    const header = await readHeader({ conversation: itemThread() });
    expect(header.topBarSignal).toBeNull();
  });

  it('a profile record that never arrives leaves the header saying nothing rather than guessing', async () => {
    peerState.aggregate = null;
    peerState.presence = null;

    const header = await readHeader();
    expect(header.partnerProfile).toBeNull();
    expect(header.topBarSignal).toBeNull();
  });

  it('a peer the realtime feed says is composing takes the catalogue’s typing line', async () => {
    peerAggregate(4.6, 34);

    const signal = requireSignal(await readHeader({ isTyping: true }));
    expect(signal.kind).toBe('typing');
    expect(signal.text).toBe(enJson.messaging.conversation.typingIndicator);
    // The live claim outranks the standing the same record supports, and it is worded by the
    // catalogue rather than by this hook.
    expect(signal.text).not.toBe(
      enJson.commerce.checkout.sellerRating_other.replace('{{rating}}', '4.6').replace('{{count}}', '34'),
    );
  });

  it('a group states the room’s size through the members screen’s plural family', async () => {
    const group = {
      id: 'conv-g',
      type: 'group',
      title: 'Studio clearance',
      participantIds: ['me', 'u-1', 'u-2', 'u-3'],
      participantProfiles: [],
      messages: [],
      lastMessage: 'hi',
      lastMessageTime: Date.now(),
    } as unknown as Conversation;

    const signal = requireSignal(await readHeader({ isGroup: true, conversation: group }));
    expect(signal.kind).toBe('members');
    expect(signal.text).toBe(enJson.groups.members.totalCount_other.replace('{{count}}', '4'));

    copyLanguage.value = 'ar';
    const arabic = requireSignal(await readHeader({ isGroup: true, conversation: group }));
    // Four is few in Arabic. The number reached the catalogue as a number and the grammar chose
    // the form; a template string could not have produced this.
    expect(arabic.text).toBe(arJson.groups.members.totalCount_few.replace('{{count}}', '4'));
  });

  it('a group whose member list never arrived states no number', async () => {
    const empty = {
      id: 'conv-g',
      type: 'group',
      title: 'Studio clearance',
      participantIds: [],
      participantProfiles: [],
      messages: [],
      lastMessage: 'hi',
      lastMessageTime: Date.now(),
    } as unknown as Conversation;

    const header = await readHeader({ isGroup: true, conversation: empty });
    expect(header.topBarSignal).toBeNull();
  });

  it('a room with no title takes the catalogue’s name for that, in the reader’s language', async () => {
    const untitled = {
      id: 'conv-g',
      type: 'group',
      title: '   ',
      participantIds: ['me', 'u-1'],
      participantProfiles: [],
      messages: [],
      lastMessage: 'hi',
      lastMessageTime: Date.now(),
    } as unknown as Conversation;

    expect((await readHeader({ isGroup: true, conversation: untitled })).topBarTitle)
      .toBe(enJson.messaging.common.untitledGroup);

    copyLanguage.value = 'ja';
    expect((await readHeader({ isGroup: true, conversation: untitled })).topBarTitle)
      .toBe(jaJson.messaging.common.untitledGroup);
  });
});

// ── The resolver those surfaces now share ──
//
// hooks/chat/useChatHeaderData.ts (which the conversation surface renders
// through) and components/chat/InboxConversationRow.tsx hand facts to
// utils/chatActivityLine.ts and render what comes back. These cases drive that
// resolver with the same translator those surfaces are given, so what is asserted
// is the string a reader would see, in their language, in the form their grammar
// asks for.

describe('chatActivityLine — the sentence is the catalogue’s', () => {
  beforeEach(() => {
    copyLanguage.value = 'en';
  });

  const speak = () => resolveCatalogueText;

  it('names one participant the caller resolved, in the reader’s language', () => {
    const english = describeChatActivityLine(speak(), { kind: 'typing', names: ['Ada Quinn'] });
    expect(english?.kind).toBe('typing');
    expect(english?.text).toBe(enJson.messaging.conversation.typing.replace('{{name}}', 'Ada Quinn'));

    copyLanguage.value = 'ja';
    const japanese = describeChatActivityLine(speak(), { kind: 'typing', names: ['Ada Quinn'] });
    expect(japanese?.text).toBe(jaJson.messaging.conversation.typing.replace('{{name}}', 'Ada Quinn'));
    expect(japanese?.text).not.toBe(english?.text);
  });

  it('says “typing” rather than invent someone when the name is not there', () => {
    const none = describeChatActivityLine(speak(), { kind: 'typing', names: [] });
    expect(none?.text).toBe(enJson.messaging.conversation.typingIndicator);
    expect(none?.text).not.toMatch(/someone|unknown|a user/i);

    const blank = describeChatActivityLine(speak(), { kind: 'typing', names: ['   ', ''] });
    expect(blank?.text).toBe(enJson.messaging.conversation.typingIndicator);

    const notPassed = describeChatActivityLine(speak(), { kind: 'typing' });
    expect(notPassed?.text).toBe(enJson.messaging.conversation.typingIndicator);
  });

  it('does not name one person out of two, because the two-name sentence is another sentence', () => {
    const two = describeChatActivityLine(speak(), { kind: 'typing', names: ['Ada Quinn', 'Reza H.'] });
    expect(two?.text).toBe(enJson.messaging.conversation.typingIndicator);
    expect(two?.text).not.toMatch(/Ada|Reza| and /);
  });

  it('hands a count to the plural family, so the grammar picks the form', () => {
    const one = describeChatActivityLine(speak(), { kind: 'members', count: 1 });
    expect(one?.kind).toBe('members');
    expect(one?.text).toBe(enJson.groups.members.totalCount_one.replace('{{count}}', '1'));
    // The single string this surface used to read said exactly that.
    expect(one?.text).not.toBe(enJson.messaging.conversation.memberCount.replace('{{count}}', '1'));

    copyLanguage.value = 'ar';
    const speakArabic = speak();
    expect(describeChatActivityLine(speakArabic, { kind: 'members', count: 2 })?.text)
      .toBe(arJson.groups.members.totalCount_two);
    expect(describeChatActivityLine(speakArabic, { kind: 'members', count: 7 })?.text)
      .toBe(arJson.groups.members.totalCount_few.replace('{{count}}', '7'));
    expect(describeChatActivityLine(speakArabic, { kind: 'members', count: 30 })?.text)
      .toBe(arJson.groups.members.totalCount_many.replace('{{count}}', '30'));

    copyLanguage.value = 'ja';
    expect(describeChatActivityLine(speak(), { kind: 'members', count: 4 })?.text)
      .toBe(jaJson.groups.members.totalCount_other.replace('{{count}}', '4'));
  });

  it('states no member count for a room it has not counted', () => {
    const speakEnglish = speak();
    expect(describeChatActivityLine(speakEnglish, { kind: 'members', count: 0 })).toBeNull();
    expect(describeChatActivityLine(speakEnglish, { kind: 'members', count: undefined })).toBeNull();
    expect(describeChatActivityLine(speakEnglish, { kind: 'members', count: null })).toBeNull();
  });

  it('presence is the online line, a last-seen time is the last-active line, and neither is no line', () => {
    const speakEnglish = speak();
    const online = describeChatActivityLine(speakEnglish, { kind: 'presence', isOnline: true });
    expect(online?.kind).toBe('presence');
    expect(online?.text).toBe(enJson.messaging.conversation.onlineNow);

    const lastSeenAt = new Date(Date.now() - 12 * 60 * 1000).toISOString();
    const label = enJson.messaging.conversation.lastActive.split('{{time}}')[0];
    const seen = describeChatActivityLine(speakEnglish, { kind: 'presence', isOnline: false, lastSeenAt });
    expect(seen?.kind).toBe('presence');
    expect(seen?.text.startsWith(label)).toBe(true);
    // Something was substituted for {{time}} - the reader's own relative phrasing - and no raw
    // timestamp reached the header.
    expect((seen?.text.length ?? 0)).toBeGreaterThan(label.length);
    expect(seen?.text).not.toMatch(/\d{4}-\d{2}-\d{2}|T\d{2}:\d{2}/);

    copyLanguage.value = 'de';
    const german = describeChatActivityLine(speak(), { kind: 'presence', isOnline: false, lastSeenAt });
    expect(german?.text.startsWith(deJson.messaging.conversation.lastActive.split('{{time}}')[0])).toBe(true);
    expect(german?.text.startsWith(label)).toBe(false);

    expect(describeChatActivityLine(speakEnglish, { kind: 'presence', isOnline: false })).toBeNull();
    expect(describeChatActivityLine(speakEnglish, { kind: 'presence', isOnline: null, lastSeenAt: null })).toBeNull();
    expect(describeChatActivityLine(speakEnglish, null)).toBeNull();
  });
});
