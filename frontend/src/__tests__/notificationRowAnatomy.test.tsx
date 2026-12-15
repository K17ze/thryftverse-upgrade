/**
 * The notification row family's anatomy contract (2026-12-15 visual pass).
 *
 * The user's diagnosis was that the surface was a visual-design primitive
 * against the references. REA grounding (rea CLI 6.3.0 + JADX, degraded —
 * see the grounding note in NotificationRowBase.tsx): Instagram's activity
 * feed is a dedicated view-model-driven list and Pinterest runs its unread
 * state through one indicator primitive; both keep ONE leading-visual box
 * per row and one quiet unread channel. What this suite pins, observable
 * from the rendered tree:
 *
 *   1. Uniform row anatomy — every leading visual (actor avatar, status
 *      disc, object thumbnail) draws the single 40pt leading rung
 *      (`NotificationLeadingSize`); the 48pt media tile the commerce and
 *      auction rows used to draw beside a 40pt disc is gone, and the five
 *      role presenters share ONE text grammar record instead of five
 *      private copies that could drift.
 *   2. Unread state stays quiet — exactly one dot per unread row across
 *      the family (fail-closed behaviour is pinned by
 *      notificationSectionTruth.test.tsx).
 *   3. The loading skeleton mirrors the real row's box contract — inset,
 *      padding, gap, separator ink, height floor and leading column — so
 *      the list does not reshape when real rows land.
 */
import React from 'react';
import { Text } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../constants/colors';
import { Control, Radius, Space } from '../theme/designTokens';
import { FontFamily } from '../theme/fontFamily';
import { TypographyV2 } from '../theme/typography.v2';
import type { NotificationEventV2 } from '../services/notificationsApi';
import '../i18n/i18n';

vi.mock('../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: LIGHT_COLORS }) }));
// CachedImage reaches expo-linear-gradient through react-native's Flow entry
// (the boundary notificationStatusIconChip.test.tsx documents); the rows
// render it only for the media variants this suite supplies.
vi.mock('../components/CachedImage', () => ({
  CachedImage: (props: Record<string, unknown>) => React.createElement('cached-image', props),
}));
vi.mock('../components/AnimatedPressable', () => ({
  AnimatedPressable: (props: Record<string, unknown>) => React.createElement('test-control', props),
}));
vi.mock('../hooks/useFormattedPrice', () => ({ useFormattedPrice: () => ({ currencySymbol: '£' }) }));
// SkeletonLoader draws Reanimated/LinearGradient internals this contract does
// not exercise; a host element keeps the reserved width/height readable in
// the tree (the convention discoveryFeedGeometry.test.tsx documents).
vi.mock('../components/SkeletonLoader', () => ({
  SkeletonLoader: (props: Record<string, unknown>) => React.createElement('skeleton-loader', props),
}));

import {
  NotificationLeadingSize,
  createRowTextStyles } from '../components/notifications/NotificationRowBase';
import { SocialNotificationRow } from '../components/notifications/SocialNotificationRow';
import { CommerceNotificationRow } from '../components/notifications/CommerceNotificationRow';
import { AuctionNotificationRow } from '../components/notifications/AuctionNotificationRow';
import { FinancialNotificationRow } from '../components/notifications/FinancialNotificationRow';
import { SystemNotificationRow } from '../components/notifications/SystemNotificationRow';
import { NotificationListLoading } from '../components/notifications/NotificationListStates';

const render = (el: React.ReactElement): TestRenderer.ReactTestRenderer => {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(el);
  });
  return tree;
};

const rootOf = (tree: TestRenderer.ReactTestRenderer) => tree.root as any;

// Same style-array flattening notificationStatusIconChip.test.tsx uses —
// the contract is the merged record a style array produces.
const flatten = (input: unknown): Record<string, unknown> =>
  Array.isArray(input)
    ? input.reduce((acc, s) => ({ ...acc, ...flatten(s) }), {})
    : input && typeof input === 'object'
      ? (input as Record<string, unknown>)
      : {};

type StyleRecord = Record<string, unknown>;

const views = (tree: TestRenderer.ReactTestRenderer): StyleRecord[] =>
  rootOf(tree).findAllByType('View').map((v: any) => flatten(v.props.style) as StyleRecord);

/** A minimal wire event with the fields each presenter reads. */
const event = (eventType: string, overrides: Record<string, unknown> = {}) =>
  ({
    eventType,
    title: 'Title line',
    body: 'Body detail line',
    readAt: null,
    payload: {},
    ...overrides,
  }) as unknown as NotificationEventV2;

const IMAGE = 'https://example.com/object.jpg';

describe('uniform row anatomy — one leading rung', () => {
  it('draws the object thumbnail on the 40pt leading rung, never the old 48pt tile', () => {
    const mediaRows = [
      <CommerceNotificationRow
        key="commerce"
        event={event('order_created', { objectRef: { type: 'listing', id: 'l1', label: 'Coat', imageUrl: IMAGE } })}
        time="1h"
        onPress={() => undefined}
      />,
      <AuctionNotificationRow
        key="auction"
        event={event('auction_bid', { objectRef: { type: 'auction', id: 'a1', label: 'Jacket', imageUrl: IMAGE } })}
        time="1h"
        onPress={() => undefined}
      />,
      <SystemNotificationRow
        key="system"
        event={event('ops_alert', { objectRef: { type: 'listing', id: 'l2', label: 'Poster', imageUrl: IMAGE } })}
        time="1h"
        onPress={() => undefined}
      />,
    ];
    for (const row of mediaRows) {
      const tree = render(row);
      // The thumbnail wrap: the 40pt rounded-square media box.
      const tiles = views(tree).filter(
        (s) => s.width === NotificationLeadingSize && s.height === NotificationLeadingSize && s.borderRadius === Radius.md,
      );
      expect(tiles, 'media row must draw the 40pt leading tile').toHaveLength(1);
      // The regression this pins: no 48pt media tile anywhere in the row.
      const bigTiles = views(tree).filter(
        (s) => s.width === Control.row && s.height === Control.row && s.borderRadius === Radius.md,
      );
      expect(bigTiles).toHaveLength(0);
    }
  });

  it('draws the actor avatar and the status disc on the same 40pt rung', () => {
    const social = render(
      <SocialNotificationRow
        event={event('new_follower', { actorRef: { displayName: 'Alex', avatarUrl: IMAGE } })}
        time="2h"
        onPress={() => undefined}
      />,
    );
    const avatar = rootOf(social).findAllByType('cached-image' as never)[0];
    expect(avatar).toBeDefined();
    expect(flatten((avatar as any).props.style)).toMatchObject({
      width: NotificationLeadingSize,
      height: NotificationLeadingSize,
      borderRadius: Radius.full,
    });

    // The entity-less fallback: the shared status disc draws the same box.
    const fallback = render(
      <SystemNotificationRow event={event('ops_alert')} time="2h" onPress={() => undefined} />,
    );
    const discs = views(fallback).filter(
      (s) => s.width === NotificationLeadingSize && s.height === NotificationLeadingSize && s.borderRadius === Radius.full,
    );
    expect(discs.length).toBeGreaterThanOrEqual(1);
  });

  it('keeps the five presenters on ONE text grammar record', () => {
    // Five private copies of the title/body styles let one row drift into a
    // second type treatment. The family now owns one record
    // (`createRowTextStyles`) and every presenter spreads it — the rendered
    // title/body style records must be identical across all five.
    const rows: [string, React.ReactElement][] = [
      ['social', <SocialNotificationRow event={event('new_follower', { actorRef: { displayName: 'Alex' } })} time="1h" onPress={() => undefined} />],
      ['commerce', <CommerceNotificationRow event={event('order_created')} time="1h" onPress={() => undefined} />],
      ['auction', <AuctionNotificationRow event={event('auction_bid')} time="1h" onPress={() => undefined} />],
      // Financial renders its payload status through the body role — without
      // one it has no body Text to compare.
      ['financial', <FinancialNotificationRow event={event('payout_processed', { payload: { status: 'Processed' } })} time="1h" onPress={() => undefined} />],
      ['system', <SystemNotificationRow event={event('ops_alert')} time="1h" onPress={() => undefined} />],
    ];

    const titleByRole: Record<string, Record<string, unknown>> = {};
    const bodyByRole: Record<string, Record<string, unknown>> = {};
    for (const [role, row] of rows) {
      const tree = render(row);
      const texts: StyleRecord[] = rootOf(tree)
        .findAllByType(Text)
        .map((node: any) => flatten(node.props.style) as StyleRecord);
      const title = texts.find((s) => s.fontSize === TypographyV2.bodyStrong.size);
      const body = texts.find((s) => s.fontSize === TypographyV2.body.size);
      expect(title, `${role} renders its title on the bodyStrong rung`).toBeDefined();
      expect(body, `${role} renders its body on the body rung`).toBeDefined();
      titleByRole[role] = title!;
      bodyByRole[role] = body!;
    }

    const titleRecords = Object.values(titleByRole);
    const bodyRecords = Object.values(bodyByRole);
    for (const record of titleRecords) expect(record).toEqual(titleRecords[0]);
    for (const record of bodyRecords) expect(record).toEqual(bodyRecords[0]);

    // The shared grammar itself: unread is the family's one emphasis channel
    // (heavier face, primary ink) and the body stays quiet — these events are
    // all unread (readAt null).
    expect(titleRecords[0]).toMatchObject({
      fontFamily: FontFamily.semibold,
      color: LIGHT_COLORS.textPrimary,
    });
    expect(bodyRecords[0]).toMatchObject({
      fontFamily: FontFamily.regular,
      color: LIGHT_COLORS.textSecondary,
    });

    // The factory is the single owner: the base's own export equals what the
    // presenters render.
    const owned = createRowTextStyles(LIGHT_COLORS) as Record<string, Record<string, unknown>>;
    expect(titleRecords[0]).toMatchObject(owned.titleUnread);
    expect(bodyRecords[0]).toMatchObject(owned.body);
  });
});

describe('unread state stays quiet', () => {
  it('draws exactly one indicator per unread row across the family', () => {
    const rows = [
      <CommerceNotificationRow event={event('order_created')} time="1h" onPress={() => undefined} />,
      <SocialNotificationRow event={event('new_follower', { actorRef: { displayName: 'Alex' } })} time="1h" onPress={() => undefined} />,
      <FinancialNotificationRow event={event('payout_processed')} time="1h" onPress={() => undefined} />,
    ];
    for (const row of rows) {
      const tree = render(row);
      const dots = rootOf(tree).findAll(
        (node: any) => typeof node.type === 'string' && node.props?.testID === 'notification-unread-indicator',
      );
      expect(dots).toHaveLength(1);
    }
  });
});

describe('skeleton mirrors the row box contract', () => {
  const realRow = render(
    <SystemNotificationRow event={event('ops_alert')} time="1h" onPress={() => undefined} />,
  );
  // The real row's three boxes: the shell (inset + hairline), the row line
  // (gap + alignment) and the open target (height floor + padding). The
  // open target is the mocked AnimatedPressable.
  const rowShell = views(realRow).find(
    (s) => s.paddingHorizontal === Space.md && s.borderBottomColor === LIGHT_COLORS.borderSubtle,
  );
  const openTarget = rootOf(realRow)
    .findAllByType('test-control' as never)
    .map((n: any) => flatten(n.props.style) as StyleRecord)
    .find((s: StyleRecord) => s.minHeight === 64);
  const leadingColumn = views(realRow).find(
    (s) => s.width === Control.row && s.height === Control.row,
  );

  it('the fixtures find the real row boxes the skeleton must mirror', () => {
    expect(rowShell).toBeDefined();
    expect(openTarget).toBeDefined();
    expect(leadingColumn).toBeDefined();
  });

  it('the loading skeleton declares the same inset, gap, floor and separator as the row', () => {
    const skeleton = render(<NotificationListLoading />);
    const skelRows = views(skeleton).filter(
      (s) => s.paddingHorizontal === Space.md && s.borderBottomColor === LIGHT_COLORS.borderSubtle && s.minHeight === 64,
    );
    // Five skeleton rows — the same count the loading state ships.
    expect(skelRows).toHaveLength(5);
    for (const row of skelRows) {
      expect(row.paddingHorizontal).toBe(rowShell!.paddingHorizontal);
      expect(row.borderBottomColor).toBe(rowShell!.borderBottomColor);
      expect(row.borderBottomWidth).toBe(rowShell!.borderBottomWidth);
      expect(row.minHeight).toBe(openTarget!.minHeight);
      expect(row.paddingVertical).toBe(openTarget!.paddingVertical);
      expect(row.gap).toBe(openTarget!.gap);
      expect(row.alignItems).toBe(openTarget!.alignItems);
    }
  });

  it('the skeleton reserves the same leading column and disc rung as the row', () => {
    const skeleton = render(<NotificationListLoading />);
    // The leading slot: the same 48pt column the real row reserves around
    // its 40pt visual, so the copy column starts at the same x.
    const slots = views(skeleton).filter((s) => s.width === Control.row);
    expect(slots.length).toBeGreaterThanOrEqual(5);
    expect((slots[0] as Record<string, unknown>).width).toBe(leadingColumn!.width);
    // The disc inside the slot draws the family's leading rung.
    const discs = rootOf(skeleton)
      .findAll((node: any) => node.props?.width === NotificationLeadingSize && node.props?.height === NotificationLeadingSize);
    expect(discs.length).toBeGreaterThanOrEqual(5);
  });
});