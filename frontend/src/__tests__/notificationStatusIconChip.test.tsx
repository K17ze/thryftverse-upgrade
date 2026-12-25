import React from 'react';
import { Text } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../constants/colors';
import { IconSize } from '../theme/iconTokens';
import { AppGlyph } from '../components/common/AppGlyph';
import { NotificationHeaderActions } from '../components/notifications/NotificationHeaderActions';
import { Radius, Space } from '../theme/designTokens';
import { withAlpha } from '../utils/color';
import { STATUS_ICON_CHIP_ALPHA } from '../components/common/StatusIconChip';
import type { NotificationEventV2 } from '../services/notificationsApi';
import '../i18n/i18n';

vi.mock('../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: LIGHT_COLORS }) }));

// CachedImage pulls expo-linear-gradient, which reaches react-native's Flow
// entry through Node's own loader — the boundary dependencyResolution.test.ts
// documents. The placeholder path the row base composes it for is not what
// this suite reads, so the module is stubbed rather than aliased.
vi.mock('../components/CachedImage', () => ({
  CachedImage: (props: Record<string, unknown>) => React.createElement('cached-image', props),
}));
vi.mock('../components/AnimatedPressable', () => ({
  AnimatedPressable: (props: Record<string, unknown>) => React.createElement('test-control', props),
}));
vi.mock('../hooks/useFormattedPrice', () => ({ useFormattedPrice: () => ({ currencySymbol: '£' }) }));
import { NotificationStatusIcon } from '../components/notifications/NotificationRowBase';
import { SocialNotificationRow } from '../components/notifications/SocialNotificationRow';
import { AuctionNotificationRow } from '../components/notifications/AuctionNotificationRow';
import { CommerceNotificationRow } from '../components/notifications/CommerceNotificationRow';

const render = (el: React.ReactElement): TestRenderer.ReactTestRenderer => {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(el);
  });
  return tree;
};

// Host elements ('Ionicons', 'View') are strings in the test surface, not
// ElementTypes — the suite reads them through an untyped root, same as
// iconographySystem.test.tsx's `findByType('Ionicons')` lookups.
const rootOf = (tree: TestRenderer.ReactTestRenderer) => tree.root as any;

// Same style-array flattening iconographySystem.test.tsx uses — the chip
// declares its geometry statically and its tint inline, so the contract is
// the merged record, not one entry of it.
const flatten = (input: unknown): Record<string, unknown> =>
  Array.isArray(input)
    ? input.reduce((acc, s) => ({ ...acc, ...flatten(s) }), {})
    : input && typeof input === 'object'
      ? (input as Record<string, unknown>)
      : {};

const chipViews = (tree: TestRenderer.ReactTestRenderer) =>
  rootOf(tree)
    .findAllByType('View')
    .map((v: any) => flatten(v.props.style))
    .filter((s: Record<string, unknown>) => s.width === Space.xlXxl && s.borderRadius === Radius.full);

describe('NotificationStatusIcon row mark', () => {
  it('renders the event glyph on the tinted state disc by default', () => {
    // The glyph leads only when the row carries no object media; on that
    // fallback it sits on the family's 40pt state disc — the same silhouette
    // the social avatar draws — tinted by the accent the registry assigns.
    // Colour carries STATE, never category (statusAccents contract).
    const accent = LIGHT_COLORS.successText;
    const tree = render(<NotificationStatusIcon icon="cash-outline" accentColor={accent} />);

    expect(tree.root.findByType(AppGlyph).props.name).toBe('cash-notes');
    expect(rootOf(tree).findByType('MaterialCommunityIcons').props).toMatchObject({ name: 'cash', color: accent, size: IconSize.lg });

    const chips = chipViews(tree);
    expect(chips).toHaveLength(1);
    expect(chips[0].backgroundColor).toBe(withAlpha(accent, STATUS_ICON_CHIP_ALPHA));
  });

  it('declares the glyph decorative — the row owns the label', () => {
    const tree = render(
      <NotificationStatusIcon icon="trophy-outline" accentColor={LIGHT_COLORS.warningText} />,
    );
    // `trophy-outline` routes through UTILITY_GLYPHS to the house `trophy`
    // mark — the chip renders AppGlyph's MaterialCommunityIcons leaf, never a
    // borrowed Ionicons node. The leaf carries the decorative a11y pair;
    // the row's own label carries the meaning.
    const glyph = rootOf(tree).findByType('MaterialCommunityIcons');
    expect(glyph.props.accessibilityElementsHidden).toBe(true);
    expect(glyph.props.importantForAccessibility).toBe('no-hide-descendants');
  });

  it('keeps the bare-glyph escape: chip={false} renders no disc', () => {
    const accent = LIGHT_COLORS.dangerText;
    const tree = render(
      <NotificationStatusIcon icon="alert-circle-outline" accentColor={accent} chip={false} />,
    );
    expect(chipViews(tree)).toHaveLength(0);
    expect(tree.root.findByType(AppGlyph).props.name).toBe('warning-circle');
    expect(rootOf(tree).findByType('MaterialCommunityIcons').props).toMatchObject({ name: 'alert-circle-outline', color: accent, accessibilityElementsHidden: true });
  });

  it('falls back to a neutral disc when the accent is not #rrggbb', () => {
    // A disc in the glyph's own colour would swallow the glyph; a named
    // colour that withAlpha cannot tint takes the neutral surface instead.
    const tree = render(<NotificationStatusIcon icon="wallet-outline" accentColor="tomato" chip />);
    const chips = chipViews(tree);
    expect(chips).toHaveLength(1);
    expect(chips[0].backgroundColor).toBe(LIGHT_COLORS.surfaceAlt);
    expect(tree.root.findByType(AppGlyph).props.name).toBe('plain-wallet');
    expect(rootOf(tree).findByType('MaterialCommunityIcons').props).toMatchObject({ name: 'wallet-outline', color: 'tomato' });
  });
});

describe('notification row interaction ownership', () => {
  it('uses the new header glyphs while keeping the preference route and read action separate', () => {
    const openPreferences = vi.fn();
    const markAllRead = vi.fn();
    const header = (busy: boolean) => <NotificationHeaderActions unreadCount={3} isMarkingAllRead={busy}
      onOpenPreferences={openPreferences} onMarkAllRead={markAllRead} />;
    const tree = render(header(false));
    expect(tree.root.findAllByType(AppGlyph).map((icon) => icon.props.name)).toEqual(['read-all', 'preferences-gear']);
    const controls = () => rootOf(tree).findAllByType('test-control');
    act(() => controls()[1].props.onPress());
    expect(openPreferences).toHaveBeenCalledOnce();
    expect(markAllRead).not.toHaveBeenCalled();
    act(() => tree.update(header(true)));
    expect(controls()[0].props.accessibilityState).toMatchObject({ disabled: true, busy: true });
    act(() => tree.unmount());
  });
  it('updates the visual and spoken unread state from the feed and exposes separate actions', () => {
    const event = {
      eventType: 'new_follower',
      title: 'New follower',
      body: 'New follower: Alex joined your closet',
      readAt: null,
      actorRef: { displayName: 'Alex', avatarUrl: 'https://example.com/avatar.png' },
    } as NotificationEventV2;
    const open = vi.fn();
    const profile = vi.fn();
    const action = vi.fn();
    const row = (isUnread: boolean) => (
      <SocialNotificationRow
        event={event}
        time="2h"
        isUnread={isUnread}
        onPress={open}
        onActorPress={profile}
        inlineActions={[{ id: 'review', label: 'Review', onPress: action }]}
      />
    );
    const tree = render(row(true));
    const getControls = () => tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'button');
    const controls = getControls();
    expect(controls).toHaveLength(3);
    expect(controls[1].props.accessibilityLabel).toMatch(/unread/i);
    const visibleCopy = tree.root.findAllByType(Text).map((node) => node.props.children).flat().join(' ');
    expect(visibleCopy.match(/New follower/g)).toHaveLength(1);
    expect(visibleCopy).toContain('Alex joined your closet');
    expect(controls[1].findAll((node) => node.props.accessibilityRole === 'button' && node !== controls[1])).toHaveLength(0);
    const unreadMarkers = () => tree.root.findAll((node) =>
      typeof node.type === 'string' && node.props.testID === 'notification-unread-indicator');
    expect(unreadMarkers()).toHaveLength(1);
    act(() => controls[2].props.onPress());
    act(() => controls[0].props.onPress());
    expect(open).not.toHaveBeenCalled();
    expect(profile).toHaveBeenCalledOnce();
    expect(action).toHaveBeenCalledOnce();
    act(() => tree.update(row(false)));
    expect(getControls()[1].props.accessibilityLabel).not.toMatch(/unread/i);
    expect(unreadMarkers()).toHaveLength(0);
    act(() => tree.unmount());
  });

  it('keeps backend detail and structured actor when the copy omits the actor', () => {
    const tree = render(
      <SocialNotificationRow
        event={{
          eventType: 'chat_message',
          title: 'Message received',
          body: 'Saw your listing',
          readAt: null,
          actorRef: { displayName: 'Mara', avatarUrl: null },
          objectRef: { type: 'listing', id: 'listing-1', label: 'Vintage coat' },
        } as unknown as NotificationEventV2}
        time="4m"
        onPress={vi.fn()}
      />,
    );
    const visibleCopy = tree.root.findAllByType(Text).map((node) => node.props.children).flat().join(' ');
    expect(visibleCopy).toContain('Message received');
    expect(visibleCopy).toContain('Mara');
    expect(visibleCopy).toContain('Saw your listing');
  });
});

describe('media-first row anatomy (2026-12-07 pass)', () => {
  const auctionEvent = (overrides: Record<string, unknown> = {}) =>
    ({
      eventType: 'auction_ending_soon',
      title: 'Auction ending soon',
      body: 'Vintage leather jacket closes in 8 minutes',
      readAt: null,
      payload: {},
      objectRef: { type: 'auction', id: 'auction-1', label: 'Vintage leather jacket' },
      requiresAction: true,
      ...overrides,
    }) as unknown as NotificationEventV2;

  it('leads with the object thumbnail when the event carries a real image', () => {
    const tree = render(
      <AuctionNotificationRow
        event={auctionEvent({
          objectRef: {
            type: 'auction',
            id: 'auction-1',
            label: 'Vintage leather jacket',
            imageUrl: 'https://example.com/jacket.jpg',
          },
        })}
        time="5m"
        onPress={vi.fn()}
        onAction={vi.fn()}
      />,
    );
    const images = tree.root.findAllByType('cached-image' as never);
    expect(images).toHaveLength(1);
    expect(images[0].props.uri).toBe('https://example.com/jacket.jpg');
    // The glyph is the fallback only — with media leading, no glyph may
    // repeat down the list beside the photo (the "bot feed" defect).
    expect(tree.root.findAllByType('Ionicons' as never)).toHaveLength(0);
    expect(tree.root.findAllByType(AppGlyph)).toHaveLength(0);
  });

  it('falls back to the status glyph when the event carries no media', () => {
    const tree = render(
      <AuctionNotificationRow event={auctionEvent()} time="5m" onPress={vi.fn()} onAction={vi.fn()} />,
    );
    expect(tree.root.findAllByType('cached-image' as never)).toHaveLength(0);
    expect(tree.root.findByType(AppGlyph).props.name).toBe('history-clock');
  });

  it('renders the single verb as a row sibling, never nested in the open target', () => {
    const tree = render(
      <AuctionNotificationRow event={auctionEvent()} time="5m" onPress={vi.fn()} onAction={vi.fn()} />,
    );
    const controls = tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'button');
    const openTarget = controls.find((node) => /Auction ending soon/.test(String(node.props.accessibilityLabel)));
    const actionControl = controls.find((node) => node.props.accessibilityLabel === 'Place bid');
    expect(openTarget).toBeDefined();
    expect(actionControl).toBeDefined();
    // The verb belongs to the row: it is a sibling of the open target, so
    // the row target carries no nested button and the verb is not a
    // detached stacked line under the body. The toBeDefined above fails
    // first when the target is missing, so the assertion below only runs
    // on a found node.
    expect(openTarget!.findAll((node) => node !== openTarget && node.props.accessibilityRole === 'button')).toHaveLength(0);
  });
});

describe('auction notification copy', () => {
  it.each([
    ['auction_ending_soon', 'Auction ending soon', 'Auction ending soon: Vintage leather jacket closes in 8 minutes', 'Vintage leather jacket closes in 8 minutes'],
    ['auction_won', 'Auction won', 'Auction won — Vintage leather jacket needs payment', 'Vintage leather jacket needs payment'],
  ] as const)('removes a repeated %s headline while retaining detail and action', (eventType, title, body, detail) => {
    const onAction = vi.fn();
    const tree = render(
      <AuctionNotificationRow
        event={{
          eventType,
          title,
          body,
          readAt: null,
          payload: eventType === 'auction_ending_soon' ? { currentBidGbp: 75 } : {},
          objectRef: { type: 'auction', id: 'auction-1', label: 'Vintage leather jacket' },
          requiresAction: true,
        } as unknown as NotificationEventV2}
        time="5m"
        onPress={vi.fn()}
        onAction={onAction}
      />,
    );
    const visibleCopy = tree.root.findAllByType(Text).map((node) => node.props.children).flat().join(' ');
    expect(visibleCopy.split(title).length - 1).toBe(1);
    expect(visibleCopy).toContain(detail);
    if (eventType === 'auction_ending_soon') expect(visibleCopy).toContain('£75.00');

    const action = tree.root.findAllByType('test-control' as never).at(-1);
    act(() => action?.props.onPress());
    expect(onAction).toHaveBeenCalledOnce();
  });
});

describe('commerce notification copy', () => {
  it('renders the relist detail from the backend body instead of restating the headline', () => {
    // The interest_relisted emitter (backend listingInterest.ts) sends title
    // 'Back in stock' with the item title and price in the body. The row must
    // not restate the headline over itself and must not call a wishlist relist
    // "your order" — the backend body is the detail line.
    const tree = render(
      <CommerceNotificationRow
        event={{
          eventType: 'interest_relisted',
          title: 'Back in stock',
          body: 'Vintage coat — £45.00',
          readAt: null,
          payload: { listingId: 'listing-9' },
          objectRef: { type: 'listing', id: 'listing-9' },
          imageUrl: 'https://example.com/coat.jpg',
        } as unknown as NotificationEventV2}
        time="2h"
        onPress={vi.fn()}
      />,
    );
    const visibleCopy = tree.root.findAllByType(Text).map((node) => node.props.children).flat().join(' ');
    expect(visibleCopy.split('Back in stock').length - 1).toBe(1);
    expect(visibleCopy).toContain('Vintage coat — £45.00');
    expect(visibleCopy).not.toContain('your order');
    // Media-first: the listing's cover leads the row, not a repeated glyph.
    expect(tree.root.findAllByType('cached-image' as never)).toHaveLength(1);
  });

  it('names a listing-role object as an item, never as the user\'s order', () => {
    const tree = render(
      <CommerceNotificationRow
        event={{
          eventType: 'price_drop',
          title: 'Price drop',
          body: 'Price drop',
          readAt: null,
          payload: { listingId: 'listing-9', previousPriceGbp: 80, newPriceGbp: 60 },
          objectRef: { type: 'listing', id: 'listing-9' },
        } as unknown as NotificationEventV2}
        time="1h"
        onPress={vi.fn()}
      />,
    );
    const visibleCopy = tree.root.findAllByType(Text).map((node) => node.props.children).flat().join(' ');
    expect(visibleCopy).toContain('£80.00 → £60.00');
    expect(visibleCopy).toContain('this item');
    expect(visibleCopy).not.toContain('your order');
  });
});
