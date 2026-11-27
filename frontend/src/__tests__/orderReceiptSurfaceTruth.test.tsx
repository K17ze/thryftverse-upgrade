/**
 * The receipt as the surface it is: a document a person reaches from an order.
 *
 * Two things were wrong here that these tests now hold shut.
 *
 * 1. The forward path was drawn locally — a card with its own dots and its own text
 *    styles — while OrderDetail and the purchase confirmation rendered the same
 *    resolver's steps through `OrderTrackingTimeline`. Three order surfaces, two
 *    step grammars, and the one that a person reads right after buying was the
 *    divergent one.
 * 2. The receipt had no way back to browsing. Its exits were Back to the item page
 *    and "View order details", so a purchase ended the session wherever it happened
 *    to start, and the app kept a second confirmation screen alive beside it.
 *
 * The copy is asserted against the English bundle the app loads, and the steps
 * against `resolveReceiptNextSteps` itself, so every assertion compares this screen
 * to its owners rather than to a literal typed here.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../constants/colors';
import { appTranslationWithEnglish, englishCopy } from './helpers/englishCopy';
import { resolveReceiptNextSteps } from '../utils/orderDetailLogic';
import { OrderTrackingTimeline } from '../components/orders/OrderTrackingTimeline';
import type { CommerceOrder } from '../services/commerceApi';

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: LIGHT_COLORS, isDark: false }),
}));

vi.mock('../i18n/useAppTranslation', () => appTranslationWithEnglish());

const ORDER_ID = 'ord-9b41d0ce';
const BUYER_ID = 'usr-buyer';
const nav = vi.hoisted(() => ({ navigate: vi.fn(), replace: vi.fn(), goBack: vi.fn() }));
vi.mock('@react-navigation/native', () => ({
  useNavigation: () => nav,
  useRoute: () => ({ params: { orderId: ORDER_ID } }),
}));

const readOrder = vi.hoisted(() => vi.fn());
vi.mock('../services/commerceApi', () => ({ getOrder: (...args: unknown[]) => readOrder(...args) }));

// The receipt is the buyer's or the seller's document; whose it is comes from the
// signed-in row, so the fixture has to say who is signed in.
vi.mock('../store/useStore', () => ({
  useStore: (selector: (state: { currentUser: { id: string } }) => unknown) =>
    selector({ currentUser: { id: BUYER_ID } }),
}));
vi.mock('../context/ToastContext', () => ({ useToast: () => ({ show: vi.fn() }) }));
vi.mock('../hooks/useConnectivity', () => ({ useConnectivity: () => ({ isOffline: false }) }));
vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({ formatFromFiat: (amount: number) => `£${amount.toFixed(2)}`, currencyCode: 'GBP' }),
}));

// Screen chrome is reduced to its contract so the assertions reach the screen's own
// decisions: which actions it offers, where they go, and what it prints.
vi.mock('../components/ui/ScreenHeader', () => ({
  ScreenHeader: (props: Record<string, unknown>) => React.createElement('ScreenHeader', props),
}));
vi.mock('../components/AppRefreshControl', () => ({ AppRefreshControl: () => null }));
vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('../components/CachedImage', () => ({
  CachedImage: (props: Record<string, unknown>) => React.createElement('OrderImage', props),
}));
vi.mock('expo-linear-gradient', () => ({ LinearGradient: () => null }));

const { default: OrderReceiptScreen } = await import('../screens/OrderReceiptScreen');

function order(overrides: Record<string, unknown> = {}): CommerceOrder {
  return {
    id: ORDER_ID,
    buyerId: BUYER_ID,
    sellerId: 'usr-seller',
    status: 'paid',
    listingTitle: 'Wool overshirt',
    listingImageUrl: 'overshirt.jpg',
    subtotalGbp: 60,
    platformChargeGbp: 4,
    postageFeeGbp: 0,
    totalGbp: 64,
    createdAt: '2026-09-02T10:00:00.000Z',
    paidAt: '2026-09-02T10:01:00.000Z',
    buyer: { username: 'quiet.buyer' },
    seller: { username: 'vintage.rain' },
    fulfilmentSnapshot: { etaMinDays: 2, etaMaxDays: 4 },
    ...overrides,
  } as unknown as CommerceOrder;
}

async function open(loaded: CommerceOrder) {
  readOrder.mockImplementation(() => Promise.resolve(loaded));
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = TestRenderer.create(<OrderReceiptScreen />);
  });
  return tree;
}

function allText(tree: TestRenderer.ReactTestRenderer): string {
  const texts: string[] = [];
  for (const node of tree.root.findAll(() => true)) {
    for (const child of node.children) if (typeof child === 'string') texts.push(child);
  }
  return texts.join('\n');
}

function stepLabel(step: string): string {
  return englishCopy('commerce', `order.receipt.next.${step}`);
}

async function press(tree: TestRenderer.ReactTestRenderer, label: string) {
  const target = tree.root.findAll(
    (node) => node.props.accessibilityLabel === label,
  )[0];
  expect(target).toBeTruthy();
  await act(async () => {
    await target.props.onPress();
  });
}

beforeEach(() => {
  readOrder.mockReset();
  nav.navigate.mockReset();
  nav.replace.mockReset();
  nav.goBack.mockReset();
});

describe('the receipt states the forward path with the app’s one step grammar', () => {
  it('renders the resolver’s steps through the shared timeline, not a local one', async () => {
    const tree = await open(order());
    const plan = resolveReceiptNextSteps('paid')!;

    const timelines = tree.root.findAllByType(OrderTrackingTimeline as never);
    expect(timelines).toHaveLength(1);
    const entries = timelines[0].props.entries as { label: string; state: string }[];
    expect(entries.map((entry) => entry.label)).toEqual(plan.steps.map(stepLabel));
    expect(entries.map((entry) => entry.state)).toEqual(
      plan.steps.map((_step, index) => (index === plan.activeIndex ? 'active' : 'pending')),
    );

    // The divergent grammar is gone: no local dot-and-text rows alongside it.
    const text = allText(tree);
    for (const step of plan.steps) expect(text).toContain(stepLabel(step));
  });

  it('promises no pipeline to an order that has left one, and says what it is instead', async () => {
    const tree = await open(order({ status: 'cancelled' }));
    const text = allText(tree);

    expect(tree.root.findAllByType(OrderTrackingTimeline as never)).toHaveLength(0);
    for (const step of ['pay', 'dispatch', 'deliver', 'confirm_review']) {
      expect(text).not.toContain(stepLabel(step));
    }
    expect(text).toContain(englishCopy('orders', 'status.cancelled.label'));
  });
});

describe('the receipt is not the end of the journey', () => {
  it('offers the way back to browsing, by name, to the tabs', async () => {
    const tree = await open(order());
    const label = englishCopy('orders', 'confirmation.continueShopping');
    expect(allText(tree)).toContain(label);

    await press(tree, label);
    expect(nav.navigate).toHaveBeenCalledWith('MainTabs');
  });

  it('keeps the route into the order itself', async () => {
    const tree = await open(order());
    await press(tree, englishCopy('commerce', 'order.receipt.viewDetails'));
    expect(nav.replace).toHaveBeenCalledWith('OrderDetail', { orderId: ORDER_ID });
  });
});
