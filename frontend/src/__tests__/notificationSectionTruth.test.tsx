/**
 * The notification section header's honest-count contract (REA-grounded
 * notifications pass, 2026-12-13).
 *
 * Pinterest's notification grammar groups the feed into typed sections whose
 * headers carry counts — but a count the frontend asserts is the same lie as
 * a badge without a backend row (AGENTS §37.5). These tests pin the three
 * properties the header upgrade must hold:
 *
 *   1. The attention hint's number IS the grouped row count — derived from
 *      real payload events through the shipped pipeline
 *      (mapEventToCard → groupNotifications → flattenNotificationSections),
 *      resolved through the catalogue's attentionHint plural pair. Zero rows
 *      draw no section and no count; a zero/absent count draws no hint.
 *   2. An unknown notification type degrades to a neutral system row — it
 *      never crashes and never borrows a registered type's metaphor.
 *   3. The unread indicator is fail-closed — the feed's read truth is the
 *      only source; a row the feed says is read draws no dot, and a row
 *      with no dot evidence draws none.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../constants/colors';
import type { NotificationEvent, NotificationEventType } from '../services/notificationsApi';
import { mapEventToCard, groupNotifications, flattenNotificationSections } from '../components/notifications/notificationViewModels';
import { NotificationSectionHeader } from '../components/notifications/NotificationSectionHeader';
import { SystemNotificationRow, resolveSystemVisual } from '../components/notifications/SystemNotificationRow';
import { namespaceT } from '../i18n/i18n';
import '../i18n/i18n';

vi.mock('../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: LIGHT_COLORS }) }));
// CachedImage reaches react-native's Flow entry through Node's loader (the
// boundary notificationStatusIconChip.test.tsx documents); the rows under
// test render it only for media, which these events do not carry.
vi.mock('../components/CachedImage', () => ({
  CachedImage: (props: Record<string, unknown>) => React.createElement('cached-image', props),
}));
vi.mock('../components/AnimatedPressable', () => ({
  AnimatedPressable: (props: Record<string, unknown>) => React.createElement('test-control', props),
}));

const render = (el: React.ReactElement): TestRenderer.ReactTestRenderer => {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(el);
  });
  return tree;
};

const rootOf = (tree: TestRenderer.ReactTestRenderer) => tree.root as any;

/** Every rendered string anywhere under a Text host — the copy a reader sees. */
function renderedTexts(tree: TestRenderer.ReactTestRenderer): string[] {
  const out: string[] = [];
  const walk = (node: any) => {
    if (!node) return;
    if (typeof node === 'string') {
      out.push(node);
      return;
    }
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (node.children) walk(node.children);
  };
  for (const instance of rootOf(tree).findAll((n: any) => n.type === 'Text')) {
    walk(instance.children);
  }
  return out;
}

const hasTextMatching = (tree: TestRenderer.ReactTestRenderer, pattern: RegExp): boolean =>
  renderedTexts(tree).some((text) => pattern.test(text));

function makeEvent(
  eventType: NotificationEventType,
  overrides: Partial<NotificationEvent> = {},
): NotificationEvent {
  return {
    id: `evt_${Math.random().toString(36).slice(2)}`,
    userId: 'usr_section_truth',
    channel: 'in_app',
    title: 'Order delivered',
    body: 'b',
    payload: { orderId: 'ord_1' },
    status: 'sent',
    providerMessageId: null,
    providerError: null,
    createdAt: new Date().toISOString(),
    sentAt: null,
    eventType,
    actorUserId: null,
    actorUsername: null,
    actorDisplayName: null,
    actorAvatar: null,
    readAt: null,
    imageUrl: null,
    route: null,
    ...overrides,
  };
}

// The app's namespaced translator — the expected copy comes from the same
// catalogue the component reads, so the assertion is about the COUNT the
// component was handed, not a hardcoded English sentence.
const t = namespaceT('notifications');

describe('section header honest counts', () => {
  it('renders the attention hint with the count of rows actually grouped under the header', () => {
    // Three real payload events, all requiring action — the shipped pipeline
    // groups them into one attention section whose itemCount is 3.
    const cards = [
      mapEventToCard(makeEvent('order_dispatch_sla_breach', { title: 'Dispatch overdue' })),
      mapEventToCard(makeEvent('offer_created', { title: 'New offer' })),
      mapEventToCard(makeEvent('live_outbid', { title: 'Outbid' })),
    ].map((card) => ({ ...card, requiresAction: true }));

    const sections = groupNotifications(cards);
    expect(sections).toHaveLength(1);
    const headers = flattenNotificationSections(sections).filter((i) => i.type === 'header');
    expect(headers).toHaveLength(1);
    const header = headers[0] as Extract<ReturnType<typeof flattenNotificationSections>[number], { type: 'header' }>;
    expect(header.itemCount).toBe(3);

    const tree = render(
      <NotificationSectionHeader
        sectionTitle={header.sectionTitle}
        itemCount={header.itemCount}
        isAttention={header.isAttention}
      />,
    );
    const expected = String(t('sections.attentionHint', { count: 3 }));
    expect(renderedTexts(tree)).toContain(expected);
  });

  it('resolves the singular form for exactly one row', () => {
    const tree = render(<NotificationSectionHeader sectionTitle="Needs attention" itemCount={1} isAttention />);
    expect(renderedTexts(tree)).toContain(String(t('sections.attentionHint', { count: 1 })));
  });

  it('draws no count for zero rows — no fabricated "0 items"', () => {
    const tree = render(<NotificationSectionHeader sectionTitle="Needs attention" itemCount={0} isAttention />);
    expect(hasTextMatching(tree, /item[s]? need/i)).toBe(false);
  });

  it('draws no count when the count was never computed (undefined)', () => {
    const tree = render(<NotificationSectionHeader sectionTitle="Today" />);
    expect(hasTextMatching(tree, /item[s]? need/i)).toBe(false);
  });

  it('draws no count on a non-attention header — the hint copy belongs to action-required rows only', () => {
    // A time section legitimately holds many rows; without a catalogue count
    // string for time sections the honest rendering is silence, not a number.
    const tree = render(<NotificationSectionHeader sectionTitle="Today" itemCount={12} />);
    expect(hasTextMatching(tree, /item[s]? need/i)).toBe(false);
  });

  it('an empty feed draws no sections and no counts anywhere', () => {
    const flattened = flattenNotificationSections(groupNotifications([]));
    expect(flattened).toHaveLength(0);
  });
});

describe('unknown notification type degradation', () => {
  const UNKNOWN = 'mystery_event_from_a_newer_app' as NotificationEventType;

  it('maps an unregistered event type to a generic card without throwing', () => {
    const card = mapEventToCard(makeEvent(UNKNOWN));
    expect(card.type).toBe('generic');
    expect(card.v2Event.semanticRole).toBe('system');
  });

  it('resolves the neutral information mark for an unregistered type, not a registered metaphor', () => {
    const visual = resolveSystemVisual(UNKNOWN, t as never);
    expect(visual.icon).toBe('information-circle-outline');
  });

  it('renders an unregistered event as a neutral row', () => {
    const event = mapEventToCard(makeEvent(UNKNOWN, { title: 'Something new', body: 'Details here' })).v2Event;
    let tree!: TestRenderer.ReactTestRenderer;
    expect(() => {
      tree = render(
        <SystemNotificationRow event={event} time="2m" onPress={() => undefined} />,
      );
    }).not.toThrow();
    // The row states itself in its own title — no crash, no dropped row.
    expect(renderedTexts(tree!)).toContain('Something new');
  });
});

describe('unread indicator fail-closed', () => {
  const indicatorTestID = 'notification-unread-indicator';
  const hasIndicator = (tree: TestRenderer.ReactTestRenderer) =>
    rootOf(tree).findAll((n: any) => n.props?.testID === indicatorTestID).length > 0;

  const row = (event: NotificationEvent, props: Record<string, unknown> = {}) => {
    const v2 = mapEventToCard(event).v2Event;
    return <SystemNotificationRow event={v2} time="1h" onPress={() => undefined} {...props} />;
  };

  it('draws the dot for an unread row (no read receipt)', () => {
    const tree = render(row(makeEvent('ops_alert')));
    expect(hasIndicator(tree)).toBe(true);
  });

  it('draws no dot for a read row', () => {
    const tree = render(row(makeEvent('ops_alert', { readAt: new Date().toISOString() })));
    expect(hasIndicator(tree)).toBe(false);
  });

  it('the feed truth wins: an explicit read state overrides the wire event', () => {
    // The aggregated-card path: members were read after the wire snapshot,
    // so the feed passes isUnread=false and the row must not claim unread.
    const tree = render(row(makeEvent('ops_alert'), { isUnread: false }));
    expect(hasIndicator(tree)).toBe(false);

    const unreadTree = render(row(makeEvent('ops_alert', { readAt: new Date().toISOString() }), { isUnread: true }));
    expect(hasIndicator(unreadTree)).toBe(true);
  });
});