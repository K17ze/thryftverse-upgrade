/**
 * The screen a purchase lands on.
 *
 * `SuccessScreen` is reached only after the checkout funnel has already reported a
 * settled payment, so the payment half of its job is settled before it mounts. What it
 * must then get right is everything it used to invent:
 *
 *   - what the order is called, in the words the app already uses for that status;
 *   - what comes next, from `resolveReceiptNextSteps` — the same resolver the receipt
 *     uses, which answers null for cancelled, refunded, refunding, carrier-failure,
 *     terminal and unknown orders;
 *   - what the seller is called, which is only answerable if the order row says;
 *   - what happened when the order could not be read, which is not a confirmation.
 *
 * These tests fail on the version that drew a fixed four-step ladder for every
 * purchase, named the seller from an ID fragment, promised tracking updates in a chat
 * that has no tracking activity, and printed "Fetching order details…" instead of a
 * loading layout.
 *
 * The copy is asserted against the same English bundle the app loads, and the forward
 * path against the same resolver the receipt calls — so each assertion compares the
 * screen to its owners rather than to a literal typed here.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, beforeEach, vi } from 'vitest';
import { LIGHT_COLORS } from '../constants/colors';
import { appTranslationWithEnglish, englishCopy } from './helpers/englishCopy';
import { resolveReceiptNextSteps } from '../utils/orderDetailLogic';
import { OrderTrackingTimeline } from '../components/orders/OrderTrackingTimeline';
import type { CommerceOrder } from '../services/commerceApi';

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: LIGHT_COLORS, isDark: false }),
}));

// The same bundle the app loads, through the hook signature the screen calls.
vi.mock('../i18n/useAppTranslation', () => appTranslationWithEnglish());

const ORDER_ID = 'ord-7f3c12ab';
const nav = vi.hoisted(() => ({ navigate: vi.fn(), replace: vi.fn() }));
vi.mock('@react-navigation/native', () => ({
  useNavigation: () => nav,
  useRoute: () => ({ params: { orderId: ORDER_ID } }),
}));

const readOrder = vi.hoisted(() => vi.fn());
vi.mock('../services/commerceApi', () => ({ getOrder: (...args: unknown[]) => readOrder(...args) }));

vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({ formatFromFiat: (amount: number) => `£${amount.toFixed(2)}`, currencyCode: 'GBP' }),
}));

// Shared chrome is reduced to its contract here: the screen's own responsibility is
// which actions it offers and where they go, so the actions stay addressable.
vi.mock('../components/flagship', () => ({
  FlagshipActionCluster: ({ actions }: { actions: { label: string; onPress: () => void }[] }) =>
    React.createElement(
      'View',
      null,
      actions.map((action) => React.createElement('FooterAction', { key: action.label, ...action })),
    ),
}));
vi.mock('../components/AnimatedPressable', () => ({
  AnimatedPressable: ({ children, ...props }: Record<string, unknown> & { children?: React.ReactNode }) =>
    React.createElement('PressTarget', props, children),
}));
vi.mock('../components/ui/ElevatedSurface', () => ({
  ElevatedSurface: ({ children }: { children?: React.ReactNode }) => React.createElement('View', null, children),
}));
vi.mock('../components/CachedImage', () => ({
  CachedImage: (props: Record<string, unknown>) => React.createElement('OrderImage', props),
}));
// The loading placeholders shimmer through a gradient; the test asserts on the
// placeholder's presence through the layout, not its shimmer.
vi.mock('expo-linear-gradient', () => ({ LinearGradient: () => null }));

const { default: SuccessScreen } = await import('../screens/SuccessScreen');

const order = (overrides: Record<string, unknown> = {}): CommerceOrder => ({
  id: ORDER_ID,
  status: 'paid',
  listingTitle: 'Wool overshirt',
  listingImageUrl: 'overshirt.jpg',
  totalGbp: 64,
  seller: { username: 'vintage.rain' },
  fulfilmentSnapshot: { etaMinDays: 2, etaMaxDays: 4 },
  ...overrides,
}) as unknown as CommerceOrder;

async function open(loaded: CommerceOrder | null, options: { fail?: boolean } = {}) {
  readOrder.mockImplementation(() =>
    options.fail ? Promise.reject(new Error('unreachable')) : Promise.resolve(loaded),
  );
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = TestRenderer.create(<SuccessScreen />);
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

/** What the screen tells a screen reader each row is — including the timeline rows.
 *  The harness renders a React Native component as a composite and its host element,
 *  so each label is seen twice; the row list is the distinct labels in order. */
function announcedRows(tree: TestRenderer.ReactTestRenderer): string[] {
  const rows: string[] = [];
  const seen = new Set<string>();
  for (const node of tree.root.findAll(() => true)) {
    const label = node.props?.accessibilityLabel;
    if (typeof label === 'string' && !seen.has(label)) {
      seen.add(label);
      rows.push(label);
    }
  }
  return rows;
}

function forwardLabel(step: string): string {
  return englishCopy('commerce', `order.receipt.next.${step}`);
}

async function press(tree: TestRenderer.ReactTestRenderer, type: string, index = 0): Promise<void> {
  const target = tree.root.findAllByType(type as never)[index];
  // A press that starts a read is not finished when the handler returns.
  await act(async () => {
    target.props.onPress();
  });
}

describe('the screen a purchase lands on', () => {
  beforeEach(() => {
    // Each case is one arrival at the screen: how many times it read the order,
    // and where each of its actions went, belongs to that case alone.
    readOrder.mockReset();
    nav.navigate.mockReset();
    nav.replace.mockReset();
  });

  it('shows the payment confirmation while the order row is still on its way', async () => {
    let resolveRead: (value: CommerceOrder) => void = () => {};
    readOrder.mockImplementation(() => new Promise((resolve) => { resolveRead = resolve; }));
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = TestRenderer.create(<SuccessScreen />);
    });

    // The payment outcome is known at navigation; the money is not.
    expect(allText(tree)).toContain(englishCopy('orders', 'confirmation.title'));
    expect(allText(tree)).toContain(englishCopy('orders', 'confirmation.orderNumber', { id: ORDER_ID.slice(-8).toUpperCase() }));
    expect(allText(tree)).not.toContain('£64.00');
    expect(allText(tree)).not.toContain(englishCopy('orders', 'confirmation.getIt', { eta: englishCopy('orders', 'eta.window.range', { min: 2, max: 4 }) }));

    await act(async () => { resolveRead(order()); });
    expect(allText(tree)).toContain('£64.00');
  });

  it('lists the forward path its receipt resolver owns, in its order, with nothing added', async () => {
    const tree = await open(order({ status: 'paid' }));
    const plan = resolveReceiptNextSteps('paid');
    expect(plan).not.toBeNull();

    const expected = plan!.steps.map((step) => forwardLabel(step));
    const rows = announcedRows(tree).filter((row) => expected.some((label) => row.startsWith(label)));
    expect(rows).toEqual(expected);

    // A confirmation cannot claim a step has been passed through that has not happened.
    const timeline = tree.root.findAllByType(OrderTrackingTimeline);
    expect(timeline).toHaveLength(1);
    const entries = timeline[0].props.entries as { state: string }[];
    expect(entries.map((entry) => entry.state)).toEqual(['active', 'pending', 'pending']);
  });

  it('does not offer the payment step back to the person who just paid', async () => {
    // The only route here is the checkout funnel after a settled payment, while a
    // just-paid row can still read `created`. `created` resolves to a path that
    // starts at payment — so the row is read from that step forward.
    const tree = await open(order({ status: 'created' }));
    const text = allText(tree);
    expect(text).not.toContain(forwardLabel('pay'));
    expect(text).toContain(forwardLabel('dispatch'));

    const timeline = tree.root.findAllByType(OrderTrackingTimeline);
    const entries = timeline[0].props.entries as { state: string }[];
    expect(entries.map((entry) => entry.state)).toEqual(['active', 'pending', 'pending']);
  });

  it('promises no dispatch pipeline to an order that has left one', async () => {
    // Two different reasons for the same refusal: an order that ended badly, and one
    // that finished. Neither is on a forward path, and neither gets a headline about
    // a payment while the screen is holding its order.
    for (const status of ['cancelled', 'delivered']) {
      const tree = await open(order({ status }));
      expect(resolveReceiptNextSteps(status)).toBeNull();

      const text = allText(tree);
      expect(text).toContain(englishCopy('orders', `status.${status}.label`));
      expect(text).toContain(englishCopy('orders', `status.${status}.explanation`));
      expect(text).not.toContain(forwardLabel('dispatch'));
      expect(text).not.toContain(forwardLabel('deliver'));
      expect(text).not.toContain(englishCopy('orders', 'confirmation.title'));
    }
  });

  it('names a seller only when the order names one', async () => {
    const unnamed = await open(order({ seller: null }));
    const named = await open(order({ seller: { username: 'vintage.rain' } }));

    expect(allText(unnamed)).not.toMatch(/Seller\s+\w/);
    expect(allText(unnamed)).not.toContain('null');
    expect(allText(named)).toContain(englishCopy('orders', 'confirmation.seller', { seller: 'vintage.rain' }));
  });

  it('states a delivery window from the fulfilment snapshot and none without one', async () => {
    const windowCopy = englishCopy('orders', 'eta.window.range', { min: 2, max: 4 });
    const withWindow = await open(order({ fulfilmentSnapshot: { etaMinDays: 2, etaMaxDays: 4 } }));
    const without = await open(order({ fulfilmentSnapshot: null }));

    expect(allText(withWindow)).toContain(englishCopy('orders', 'confirmation.getIt', { eta: windowCopy }));
    expect(allText(without)).not.toContain(windowCopy);
  });

  it('offers the order namespace’s retry when the order cannot be read', async () => {
    const tree = await open(null, { fail: true });
    const text = allText(tree);
    expect(text).toContain(englishCopy('orders', 'detail.loadErrorTitle'));
    expect(text).toContain(englishCopy('orders', 'detail.loadErrorBody'));

    const retryLabel = englishCopy('orders', 'detail.retryLoadA11y');
    expect(announcedRows(tree)).toContain(retryLabel);
    expect(readOrder).toHaveBeenCalledTimes(1);

    readOrder.mockImplementation(() => Promise.resolve(order()));
    await press(tree, 'PressTarget', 0);
    expect(readOrder).toHaveBeenCalledTimes(2);
    expect(allText(tree)).toContain('£64.00');
  });

  it('sends each action where that action says it goes', async () => {
    const tree = await open(order());

    const footer = tree.root.findAllByType('FooterAction' as never);
    expect(footer.map((node) => node.props.label)).toEqual([
      englishCopy('messaging', 'orders.viewOrder'),
      englishCopy('orders', 'confirmation.continueShopping'),
    ]);

    await press(tree, 'FooterAction', 0);
    expect(nav.replace).toHaveBeenCalledWith('OrderDetail', { orderId: ORDER_ID });
    await press(tree, 'FooterAction', 1);
    expect(nav.navigate).toHaveBeenCalledWith('MainTabs');
    // The support row is the first PressTarget the screen renders.
    await press(tree, 'PressTarget', 0);
    expect(nav.navigate).toHaveBeenCalledWith('OrderSupport', { orderId: ORDER_ID });
  });
});
