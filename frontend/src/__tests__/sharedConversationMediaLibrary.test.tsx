import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FeedLayout } from '../theme/designTokens';
import { formatDaySeparator } from '../utils/dateFormat';
import {
  buildMediaGridEntries,
  groupMediaByDay,
  mergeMediaItems,
  sortMediaNewestFirst,
  type SharedMediaItem,
} from '../utils/conversationMedia';
import type { Message } from '../domain/conversation';

/**
 * A conversation's shared media is a library, and a library is read by date.
 *
 * This surface used to render one flat grid: the locally cached media in the
 * order the chat keeps it (oldest-first, because the thread itself renders
 * inverted), then the server's media index in the order the endpoint returns it
 * (newest-first, because it is keyset-paginated). The two halves met in the
 * middle of the grid, so the library changed direction at the seam and could
 * not be grouped at all. A grid of a hundred thumbnails spanning months answered
 * "the photo from last month" only by scrolling.
 *
 * What this holds:
 *  - one ordering for the merged library, established where both sources are in
 *    scope; media with an unreadable timestamp is kept, never dropped;
 *  - sections labelled by the reader's own calendar day, through the app's date
 *    authority, with no heading invented for media that has no readable date;
 *  - grid geometry from the published grid contract, and a row whose cells
 *    actually add up to the content box instead of overflowing it;
 *  - a type filter offered whenever it would change what you see, with the
 *    count it yields stated in the language and announced to a reader who
 *    cannot see the chip;
 *  - a header sentence whose grammar belongs to the language rendering it, and
 *    a section that states nothing it does not have.
 *
 * Virtualisation, recycling and scroll feel are device properties and are not
 * claimed here.
 */

const h = vi.hoisted(() => ({
  width: 375,
  listProps: [] as any[],
  remote: [] as any[],
  fetches: [] as unknown[][],
  store: {
    conversations: [] as unknown[],
    currentUser: { id: 'me-1' },
    replaceConversationMessages: (_id: string, _messages: unknown[]) => undefined,
  },
}));

const WINDOW_WIDTH = () => h.width;

// ── React Native + list surface ─────────────────────────────────────────────
vi.mock('react-native', async () => ({
  ...await import('./reactNativeTestSurface'),
  useWindowDimensions: () => ({ width: h.width, height: 812, scale: 3, fontScale: 1 }),
}));

vi.mock('@shopify/flash-list', async () => {
  const React = await import('react');
  /** Records what the app asked the recycling list to own, and renders it. */
  const FlashList = (props: any) => {
    h.listProps.push(props);
    const node = (component: any) =>
      typeof component === 'function' ? React.createElement(component) : component ?? null;
    return React.createElement(
      'FlashList',
      props,
      (props.data ?? []).map((item: any, index: number) =>
        React.createElement(
          React.Fragment,
          { key: props.keyExtractor(item, index) },
          props.renderItem({ item, index }),
        ),
      ),
      node(props.ListFooterComponent),
    );
  };
  return { FlashList };
});

vi.mock('../components/AnimatedPressable', () => ({
  AnimatedPressable: (props: any) => React.createElement('press', props, props.children),
}));
vi.mock('../components/CachedImage', () => ({
  CachedImage: (props: Record<string, unknown>) => React.createElement('cached-image', props),
}));
vi.mock('expo-image', () => ({
  Image: (props: Record<string, unknown>) => React.createElement('expo-image', props),
}));
vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('../components/EmptyState', () => ({
  EmptyState: (props: Record<string, unknown>) => React.createElement('empty-state', props),
}));
vi.mock('../components/ConfirmationSheet', () => ({ ConfirmationSheet: () => null }));
vi.mock('../components/flagship', () => ({
  FlagshipScreen: (props: any) =>
    React.createElement('screen', null, props.header ?? null, props.children ?? null),
  FlagshipHeader: (props: any) =>
    React.createElement(
      'header-bar',
      null,
      React.createElement('header-title', { text: props.title }),
      typeof props.subtitle === 'string'
        ? React.createElement('header-subtitle', { text: props.subtitle })
        : null,
    ),
}));

vi.mock('../theme/ThemeContext', async () => {
  const { LIGHT_COLORS } = await import('../constants/colors');
  return { useAppTheme: () => ({ colors: LIGHT_COLORS, isDark: false }) };
});

// The real translator, so the copy these tests assert is copy the app would
// actually render — including which plural form a count selects. It is
// deliberately handed out afresh on every render: a screen that keys its work
// on a translator's identity, instead of on the strings it resolves, re-fires
// whatever depends on it. That is a loop, and it is not this surface's
// behaviour.
vi.mock('../i18n/useAppTranslation', async () => {
  const { namespaceT } = await import('../i18n/i18n');
  return {
    useAppTranslation: (namespace: Parameters<typeof namespaceT>[0]) => ({ t: namespaceT(namespace) }),
  };
});

vi.mock('../context/ToastContext', () => ({ useToast: () => ({ show: vi.fn() }) }));
vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({
    light: vi.fn(),
    medium: vi.fn(),
    heavy: vi.fn(),
    selection: vi.fn(),
    success: vi.fn(),
  }),
}));

vi.mock('../store/useStore', () => ({
  useStore: (selector: any) => selector(h.store),
}));

vi.mock('../services/chatApi', () => ({
  fetchConversationMediaFromApi: vi.fn(async (...args: unknown[]) => {
    h.fetches.push(args);
    return { items: h.remote, hasMore: false, nextCursor: null };
  }),
  deleteConversationMessageOnApi: vi.fn(async () => ({ ok: true })),
}));

import SharedConversationMediaScreen from '../screens/SharedConversationMediaScreen';

// ── Fixtures ────────────────────────────────────────────────────────────────
/**
 * Instants built from the reader's own wall clock. The grouping has to respect
 * the day a person experiences, so the fixtures are written the way a person
 * would describe them: "today at 11", "yesterday evening", "three days ago".
 */
function localTime(daysAgo: number, hour: number, minute = 0): string {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  date.setHours(hour, minute, 0, 0);
  return date.toISOString();
}

const datedItem = (
  id: string,
  daysAgo: number,
  hour: number,
  minute = 0,
  isVideo = false,
): SharedMediaItem => ({
  id,
  mediaUri: `https://media.example/${id}.jpg`,
  isVideo,
  senderLabel: 'You',
  timestamp: localTime(daysAgo, hour, minute),
});

const undatedItem = (id: string): SharedMediaItem => ({
  id,
  mediaUri: `https://media.example/${id}.jpg`,
  isVideo: false,
  senderLabel: 'You',
});

const mediaIds = (entries: { kind: string; item?: SharedMediaItem }[]) =>
  entries.filter((entry) => entry.kind === 'media').map((entry) => entry.item!.id);

// A grid entry narrowed to the media variant, for the assertions that care what
// a specific position in the list holds.
const itemAt = (entries: unknown[], index: number): SharedMediaItem | undefined =>
  (entries[index] as { item?: SharedMediaItem } | undefined)?.item;

const headings = (entries: { kind: string; label?: string }[]) =>
  entries.filter((entry) => entry.kind === 'heading').map((entry) => entry.label);

describe('the shared-media library has one order', () => {
  it('orders the merged library newest-first instead of local-then-remote', () => {
    // The local store keeps its window oldest-first; the media index answers
    // newest-first. Concatenating them is what produced the direction break.
    const local = [datedItem('local-morning', 0, 9), datedItem('local-later', 0, 11)];
    const remote = [datedItem('remote-yesterday', 1, 20), datedItem('remote-older', 3, 12)];

    expect(mediaIdsOf(mergeMediaItems(local, remote))).toEqual([
      'local-later',
      'local-morning',
      'remote-yesterday',
      'remote-older',
    ]);
  });

  it('keeps local media on an id collision, and does not re-add it behind itself', () => {
    const local = [datedItem('same-id', 0, 11)];
    const remote = [datedItem('same-id', 0, 11), datedItem('earlier', 2, 8)];

    const merged = mergeMediaItems(local, remote);
    expect(merged.map((item) => item.id)).toEqual(['same-id', 'earlier']);
    expect(merged[0]).toBe(local[0]);
  });

  it('keeps media whose timestamp cannot be read, after the dated items, in the order it arrived', () => {
    const items = [
      undatedItem('no-clock-1'),
      datedItem('dated', 0, 10),
      { ...undatedItem('unreadable-clock'), timestamp: 'not a date' },
      undatedItem('no-clock-2'),
    ];

    expect(sortMediaNewestFirst(items).map((item) => item.id)).toEqual([
      'dated',
      'no-clock-1',
      'unreadable-clock',
      'no-clock-2',
    ]);
  });
});

describe('a library is grouped by the day the reader actually experienced', () => {
  it('separates 23:50 last night from 00:10 this morning', () => {
    // One hour and twenty minutes apart, and on two different days for the
    // person who was awake for both. A UTC day boundary would not notice.
    const night = datedItem('late-night', 1, 23, 50);
    const morning = datedItem('early-morning', 0, 0, 10);

    const sections = groupMediaByDay([morning, night]);
    expect(sections).toHaveLength(2);
    expect(sections.map((section) => section.items.map((item) => item.id))).toEqual([
      ['early-morning'],
      ['late-night'],
    ]);
  });

  it('puts everything sent during one local day in one section', () => {
    const first = datedItem('first-coffee', 0, 7, 30);
    const last = datedItem('late-shift', 0, 23, 59);

    const sections = groupMediaByDay([last, first]);
    expect(sections).toHaveLength(1);
    expect(sections[0].items.map((item) => item.id)).toEqual(['late-shift', 'first-coffee']);
  });

  it('writes each section heading the way a day heading is written, and claims nothing it cannot read', () => {
    const sections = groupMediaByDay([
      datedItem('today', 0, 10),
      datedItem('yesterday', 1, 10),
      datedItem('three-days-ago', 3, 10),
      datedItem('long-ago', 40, 10),
      undatedItem('no-clock'),
    ]);

    expect(sections).toHaveLength(5);
    // Every heading is the date authority's for that day — not a label written
    // here — and therefore the same heading the chat thread writes for the same
    // day. A screen that formats its own day headings is how two surfaces of one
    // feature end up naming the same day differently.
    for (const section of sections.slice(0, 4)) {
      expect(section.label).toBe(formatDaySeparator(section.items[0].timestamp!));
    }
    // The tiering a person reads their way through a library: relative wording
    // for today and yesterday, the weekday's own name for the recent window, a
    // date for anything older. A weekday name contains no digits; a date does.
    expect(sections[2].label).not.toMatch(/\d/);
    expect(sections[3].label).toMatch(/\d/);
    expect(sections[3].label).not.toBe(sections[2].label);
    // No readable instant, no claim about when. The media still renders.
    expect(sections[4].label).toBe('');
    expect(sections[4].items.map((item) => item.id)).toEqual(['no-clock']);
  });

  it('emits a heading before each dated section and no heading for the undated tail', () => {
    const entries = buildMediaGridEntries([
      datedItem('today', 0, 10),
      datedItem('yesterday', 1, 10),
      undatedItem('no-clock'),
    ]);

    expect(headings(entries)).toHaveLength(2);
    expect(mediaIds(entries)).toEqual(['today', 'yesterday', 'no-clock']);
    expect(entries[0].kind).toBe('heading');
    expect(itemAt(entries, 1)?.id).toBe('today');
    // The undated item is not dropped, and not given a date it cannot show.
    expect(entries[entries.length - 1]).toMatchObject({ kind: 'media' });
    expect(entries.filter((entry) => entry.kind === 'heading').length).toBe(2);
    // Keys are the media ids the delete path addresses, so selection and
    // pagination keep addressing the same item after a re-render.
    expect(entries.filter((entry) => entry.kind === 'media').map((entry) => entry.key))
      .toEqual(['today', 'yesterday', 'no-clock']);
  });
});

// `mediaIdsOf` for the plain item arrays the merge helpers return.
function mediaIdsOf(items: SharedMediaItem[]): string[] {
  return items.map((item) => item.id);
}

// ── The surface ─────────────────────────────────────────────────────────────
const LOCAL_MESSAGES = (): Message[] => [
  {
    id: 'local-morning',
    senderId: 'me-1',
    sender: 'me',
    timestamp: localTime(0, 9),
    mediaUri: 'https://media.example/local-morning.jpg',
    mediaType: 'image',
  },
  {
    id: 'local-later',
    senderId: 'grace-1',
    sender: 'grace',
    timestamp: localTime(0, 11),
    mediaUri: 'https://media.example/local-later.jpg',
    mediaType: 'image',
  },
] as unknown as Message[];

const REMOTE_ITEMS = () => [
  {
    id: 'remote-yesterday',
    mediaUri: 'https://media.example/remote-yesterday.mp4',
    mediaType: 'video',
    posterUri: 'https://media.example/remote-yesterday.jpg',
    senderUserId: 'grace-1',
    createdAt: localTime(1, 20),
  },
  {
    id: 'remote-older',
    mediaUri: 'https://media.example/remote-older.jpg',
    mediaType: 'image',
    senderUserId: 'grace-1',
    createdAt: localTime(3, 12),
  },
  {
    id: 'remote-no-clock',
    mediaUri: 'https://media.example/remote-no-clock.jpg',
    mediaType: 'image',
    senderUserId: 'grace-1',
    createdAt: '',
  },
];

async function renderScreen(
  overrides: { messages?: Message[]; remote?: unknown[]; width?: number } = {},
) {
  h.width = overrides.width ?? 375;
  h.listProps.length = 0;
  h.remote = overrides.remote ?? REMOTE_ITEMS();

  const navigation = {
    addListener: vi.fn(() => () => undefined),
    goBack: vi.fn(),
    navigate: vi.fn(),
  };
  const replaceConversationMessages = vi.fn();
  h.store = {
    conversations: [
      {
        id: 'conv-1',
        messages: overrides.messages ?? LOCAL_MESSAGES(),
        participantProfiles: [{ id: 'grace-1', displayName: 'Grace' }],
      },
    ],
    currentUser: { id: 'me-1' },
    replaceConversationMessages,
  };

  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      React.createElement(SharedConversationMediaScreen as any, {
        navigation,
        route: { params: { conversationId: 'conv-1' } },
      }),
    );
  });
  // The media index is fetched on mount; let it resolve before asserting.
  await act(async () => {
    await Promise.resolve();
  });
  return { tree, navigation, replaceConversationMessages };
}

const listProps = () => h.listProps[h.listProps.length - 1];

const flattenedStyle = (node: any): Record<string, unknown> => {
  const style = node?.props?.style;
  if (!style) return {};
  const list = Array.isArray(style) ? style : [style];
  return Object.assign({}, ...list.filter(Boolean));
};

const textOf = (node: any): string[] =>
  node.findAllByType('Text' as never).map((text: any) => String(text.props.children));

const chipNodes = (tree: TestRenderer.ReactTestRenderer) =>
  tree.root.findAll(
    (node) => node.type === ('press' as never) && node.props.accessibilityRole === 'tab',
  );

const tileNodes = (tree: TestRenderer.ReactTestRenderer) =>
  tree.root.findAll(
    (node) => node.type === ('press' as never) && node.props.accessibilityRole === 'button',
  );

const sectionHeadingTexts = (tree: TestRenderer.ReactTestRenderer) =>
  tree.root
    // The test surface's View is a forwardRef that renders a host element of
    // the same name with the same props, so only the host instance is counted.
    .findAll((node) => node.type === ('View' as never) && node.props?.accessibilityRole === 'header')
    .map((node) => textOf(node).join(''));

describe('the shared-media library renders as a library', () => {
  beforeEach(() => {
    h.width = 375;
    h.listProps.length = 0;
  });

  it('pages the real media index instead of only what is cached locally', async () => {
    await renderScreen();

    expect(h.fetches.length).toBeGreaterThan(0);
    const data = listProps().data;
    expect(mediaIds(data)).toEqual([
      'local-later',
      'local-morning',
      'remote-yesterday',
      'remote-older',
      'remote-no-clock',
    ]);
  });

  it('breaks the grid into day sections, and never invents a date for media without one', async () => {
    const { tree } = await renderScreen();
    const data = listProps().data;
    const labels = headings(data);

    // Today, yesterday, three days ago — three sections for three days. The
    // media with no readable timestamp joins the grid without a heading.
    expect(labels.length).toBe(3);
    expect(labels[0]).toBe(formatDaySeparator(localTime(0, 11)));
    expect(labels[1]).toBe(formatDaySeparator(localTime(1, 20)));
    expect(sectionHeadingTexts(tree)).toEqual(labels);

    const undatedIndex = data.findIndex(
      (entry: any) => entry.kind === 'media' && entry.item.id === 'remote-no-clock',
    );
    expect(undatedIndex).toBeGreaterThan(-1);
    expect(data.slice(0, undatedIndex).filter((entry: any) => entry.kind === 'heading').length)
      .toBe(3);
    expect(data.slice(undatedIndex).some((entry: any) => entry.kind === 'heading')).toBe(false);
  });

  it('sizes every tile from the published grid contract, on a phone and on a tablet', async () => {
    for (const width of [375, 900]) {
      const { tree } = await renderScreen({ width });
      const props = listProps();
      const expectedTile = FeedLayout.tileWidth(width, 3);
      const images = [
        ...tree.root.findAllByType('cached-image' as never),
        ...tree.root.findAllByType('expo-image' as never),
      ];

      expect(images.length).toBeGreaterThan(0);
      // A personal media library is a three-up library grid on every width.
      // It is deliberately not the browse-feed column ladder, which exists for
      // product cards with title and price chrome.
      expect(props.numColumns).toBe(3);

      for (const image of images) {
        const style = flattenedStyle(image);
        expect(style.width).toBe(expectedTile);
        // The library's tiles are square; a media grid crops to a square, it
        // does not stretch thumbnails to fill a column.
        expect(style.height).toBe(expectedTile);
      }

      const cells = tree.root.findAll((node) => {
        if (node.type !== ('View' as never)) return false;
        const style = flattenedStyle(node);
        // A cell carries the gutter horizontally and below it only — the space
        // above a row is the row above's bottom gutter. A heading carries space
        // above itself, which is what separates sections.
        return (
          style.paddingHorizontal === FeedLayout.gridGap / 2 &&
          style.paddingBottom === FeedLayout.gridGap &&
          style.paddingTop === undefined
        );
      });
      // One cell per media entry, no more: the grid is not double-wrapping
      // tiles in padded containers.
      expect(cells).toHaveLength(mediaIds(props.data).length);

      // Every entry, cell or heading, is inset by the same half gutter — which
      // is what makes a section label start on the keyline of the tiles under
      // it rather than inside the gutter.
      const insetEntries = tree.root.findAll(
        (node) =>
          node.type === ('View' as never) &&
          flattenedStyle(node).paddingHorizontal === FeedLayout.gridGap / 2,
      );
      expect(insetEntries).toHaveLength(props.data.length);

      // The row arithmetic has to close, because a row that measures wider than
      // the content box is a grid whose last column is squeezed. Cells carry
      // half the gutter each, the list carries the published inset, and the
      // result is exactly the content box — which is what puts a tile's visible
      // edge on `FeedLayout.gridEdgeMargin`.
      expect(listProps().contentContainerStyle.paddingHorizontal).toBe(FeedLayout.gridContentInset);
      const cellWidth = expectedTile + 2 * (FeedLayout.gridGap / 2);
      expect(3 * cellWidth).toBe(width - 2 * FeedLayout.gridContentInset);
      expect(FeedLayout.gridContentInset + FeedLayout.gridGap / 2).toBe(FeedLayout.gridEdgeMargin);
    }
  });

  it('gives a day heading the whole row and keeps a media cell in its column', async () => {
    const { tree } = await renderScreen();
    const props = listProps();
    const data = props.data;
    const maxColumns = props.numColumns;

    for (const [index, entry] of data.entries()) {
      const layout: { span?: number } = {};
      props.overrideItemLayout(layout, entry, index, maxColumns);
      if (entry.kind === 'heading') {
        expect(layout.span).toBe(maxColumns);
      } else {
        // A media entry keeps the default single-column span: only the heading
        // is a full-width row.
        expect(layout.span).toBeUndefined();
      }
    }

    // Headings and tiles are different recyclable types, so a heading cell is
    // never handed a tile's layout.
    const types = new Set(data.map((entry: any) => props.getItemType(entry, 0)));
    expect(types).toEqual(new Set(['heading', 'media']));
  });

  it('states what the library holds in the language doing the stating', async () => {
    const { tree } = await renderScreen();
    const subtitle = tree.root.findByType('header-subtitle' as never).props.text;

    // Four photos and one video, each half of the sentence produced by the
    // catalogue's own plural forms. This used to be assembled in JavaScript as
    // `photoPlural: length === 1 ? '' : 's'` and poured into a slot every one
    // of the thirteen translations carried, so Russian readers saw "2 фотоs".
    expect(subtitle).toBe('4 photos · 1 video');
  });

  it('does not report a category the conversation does not have', async () => {
    const { tree } = await renderScreen({
      remote: [
        {
          id: 'remote-photo',
          mediaUri: 'https://media.example/remote-photo.jpg',
          mediaType: 'image',
          senderUserId: 'grace-1',
          createdAt: localTime(2, 9),
        },
      ],
    });
    const subtitle = tree.root.findByType('header-subtitle' as never).props.text;

    // Photos only. The sentence it replaces always printed both halves, so a
    // photo-only conversation read "2 photos · 0 videos".
    expect(subtitle).toBe('3 photos');
    expect(subtitle).not.toContain('0 video');
  });

  it('offers the type filter whenever it would change what you see', async () => {
    const { tree } = await renderScreen();
    const chips = chipNodes(tree);

    // Four photos and one video. The rule here used to require six or more of
    // both types, so a conversation with thirty photos and one video had no way
    // to see the photos on their own — while finding that one video is exactly
    // why someone opens a media library.
    expect(chips.length).toBe(3);
    expect(chips.map((chip) => textOf(chip))).toEqual([
      ['All', '5'],
      ['Photos', '4'],
      ['Videos', '1'],
    ]);
    // A count a sighted reader can see has to be available to a reader who
    // cannot see the chip.
    expect(chips.map((chip) => chip.props.accessibilityValue?.text)).toEqual(['5', '4', '1']);
    expect(chips.map((chip) => chip.props.accessibilityLabel)).toEqual([
      'All filter',
      'Photos filter',
      'Videos filter',
    ]);
  });

  it('does not offer a filter that would show the same grid again', async () => {
    const { tree } = await renderScreen({
      remote: [
        {
          id: 'remote-photo',
          mediaUri: 'https://media.example/remote-photo.jpg',
          mediaType: 'image',
          senderUserId: 'grace-1',
          createdAt: localTime(2, 9),
        },
      ],
    });

    // Photos only: a "Photos" chip is "All" wearing a different label.
    expect(chipNodes(tree)).toHaveLength(0);
  });

  it('still opens the media that was pressed, attributed to the person who sent it', async () => {
    const { tree, navigation } = await renderScreen();
    const tiles = tileNodes(tree);

    // The first tile is the newest item in the library — the one a person sees
    // first — and it was sent by the other participant, named through their
    // profile rather than a placeholder.
    act(() => {
      tiles[0].props.onPress();
    });

    expect(navigation.navigate).toHaveBeenCalledWith('ChatMediaPreview', {
      mediaUri: 'https://media.example/local-later.jpg',
      mediaType: 'image',
      senderLabel: 'Grace',
      timestamp: localTime(0, 11),
    });
  });

  it('still enters selection from a held tile, and counts what is selected', async () => {
    const { tree } = await renderScreen();
    const tiles = tileNodes(tree);

    act(() => {
      tiles[0].props.onLongPress();
    });

    expect(tree.root.findByType('header-title' as never).props.text).toBe('1 selected');
    const selectedTiles = tileNodes(tree);
    expect(selectedTiles[0].props.accessibilityState).toEqual({ selected: true });
    expect(selectedTiles[1].props.accessibilityState).toEqual({ selected: false });
  });
});
