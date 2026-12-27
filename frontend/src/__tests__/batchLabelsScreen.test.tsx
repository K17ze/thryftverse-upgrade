/**
 * BatchLabelsScreen — the batch-label orchestration contract (Depop
 * multi_shipping_label_* grammar, OBSERVED via REA).
 *
 * Pinned here:
 *  - the queue offers only paid orders with NO label yet — an order that
 *    already carries a tracking number is shipped/labelled and is excluded;
 *  - generation rides the existing idempotent per-order endpoint, once per
 *    selected order, and a failure on one order does not stop the rest
 *    (partial-failure tolerance — Depop's contract);
 *  - the scan sheet lists the tracking numbers that actually generated —
 *    never a failed order's, never a fabricated one;
 *  - copy-all puts those numbers on the clipboard.
 *
 * i18n is key-passthrough here, so controls are located by their AppButton
 * `title` prop / the select-all row's role+label rather than interpolated
 * copy — the copy itself is pinned by the catalogue tests, not here.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

const commerce = vi.hoisted(() => ({
  listUserOrders: vi.fn(),
  generateShippingLabel: vi.fn(),
}));
vi.mock('../services/commerceApi', () => commerce);

const store = vi.hoisted(() => ({ currentUser: { id: 'seller-1' } as { id: string } | null }));
vi.mock('../store/useStore', () => ({
  useStore: (selector: (s: typeof store) => unknown) => selector(store),
}));

const clipboard = vi.hoisted(() => ({ setStringAsync: vi.fn(async () => {}) }));
vi.mock('expo-clipboard', () => clipboard);

const toastShow = vi.hoisted(() => vi.fn());
vi.mock('../context/ToastContext', () => ({ useToast: () => ({ show: toastShow }) }));

const mockColors: Record<string, string> = new Proxy({}, { get: () => '#222' }) as never;
vi.mock('../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: mockColors, isDark: false }) }));
vi.mock('../i18n/useAppTranslation', () => {
  const t = (key: string) => key;
  return { useAppTranslation: () => ({ t }) };
});
const nav = vi.hoisted(() => ({ navigate: vi.fn(), goBack: vi.fn() }));
vi.mock('@react-navigation/native', () => ({ useNavigation: () => nav }));
vi.mock('react-native-safe-area-context', async () => {
  const React = await import('react');
  return {
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    SafeAreaView: ({ children }: { children?: React.ReactNode }) =>
      React.createElement(React.Fragment, null, children),
  };
});
vi.mock('../hooks/useHaptic', () => ({ useHaptic: () => ({ light: vi.fn(), medium: vi.fn(), selection: vi.fn() }) }));
vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({ formatFromFiat: (v: number) => `£${v.toFixed(2)}` }),
}));
vi.mock('expo-status-bar', () => ({ StatusBar: () => null, setStatusBarStyle: vi.fn() }));
vi.mock('expo-linear-gradient', () => ({ LinearGradient: () => null }));

import BatchLabelsScreen from '../screens/BatchLabelsScreen';

const order = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  buyerId: 'buyer-1',
  sellerId: 'seller-1',
  listingId: 'lst-' + id,
  listingTitle: 'Order ' + id,
  listingImageUrl: null,
  status: 'paid',
  subtotalGbp: 20,
  bundleDiscountGbp: 0,
  bundleDiscountPct: 0,
  listSubtotalGbp: 20,
  postageFeeGbp: 3,
  postageModel: 'per_item',
  postage: null,
  sellerPolicySnapshot: null,
  returnPolicy: null,
  bundleListingIds: null,
  totalGbp: 23,
  checkoutExpiresAt: null,
  reservationId: null,
  reservationStatus: null,
  reservationExpired: false,
  trackingNumber: null,
  shippingProvider: null,
  shippedAt: null,
  deliveredAt: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  buyerUsername: 'ana',
  sellerUsername: 'seller-1',
  hasReview: false,
  autoFeedbackAt: null,
  hasOpenResolution: false,
  returnCase: null,
  shipByDate: '2026-12-28T00:00:00.000Z',
  fulfilmentSnapshot: null,
  ...over,
});

function texts(node: unknown, acc: string[] = []): string[] {
  if (typeof node === 'string') { acc.push(node); return acc; }
  if (Array.isArray(node)) { node.forEach((n) => texts(n, acc)); return acc; }
  if (node && typeof node === 'object') {
    const children = (node as { children?: unknown }).children;
    if (children) texts(children, acc);
  }
  return acc;
}

async function settle() {
  for (let i = 0; i < 16; i += 1) { await act(async () => { await Promise.resolve(); }); }
}

const findButtonByTitle = (renderer: TestRenderer.ReactTestRenderer, title: string) =>
  renderer.root.findAll((n) => n.props?.title === title)[0];

const findSelectAll = (renderer: TestRenderer.ReactTestRenderer) =>
  renderer.root.findAll(
    (n) => n.props?.accessibilityRole === 'button' && n.props?.accessibilityLabel === 'batchLabels.selectAll',
  )[0];

beforeEach(() => {
  commerce.listUserOrders.mockReset();
  commerce.generateShippingLabel.mockReset();
  clipboard.setStringAsync.mockClear();
  toastShow.mockClear();
  nav.navigate.mockClear();
});

describe('BatchLabelsScreen — the queue and the batch contract', () => {
  it('offers only paid orders with no label yet', async () => {
    commerce.listUserOrders.mockResolvedValue({
      items: [
        order('ord_a'),
        order('ord_b', { trackingNumber: 'TRK-EXISTING', shippedAt: '2026-12-02T00:00:00.000Z' }),
      ],
      nextCursor: null,
      needsActionCount: null,
    });
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(<BatchLabelsScreen />); });
    await settle();
    const all = texts(renderer.toJSON()).join('\n');
    expect(all).toContain('Order ord_a');
    // The labelled order is shipped — it must not be offered for a label.
    expect(all).not.toContain('Order ord_b');
    // The dispatch queue is the seller's paid work-ordered list.
    expect(commerce.listUserOrders).toHaveBeenCalledWith('seller-1',
      expect.objectContaining({ role: 'seller', status: 'paid', sort: 'work' }));
    act(() => renderer.unmount());
  });

  it('generates once per selected order and tolerates a partial failure', async () => {
    commerce.listUserOrders.mockResolvedValue({
      items: [order('ord_a'), order('ord_c')],
      nextCursor: null,
      needsActionCount: null,
    });
    commerce.generateShippingLabel.mockImplementation(async (id: string) => {
      if (id === 'ord_c') throw new Error('provider unavailable');
      return { shippingLabelUrl: 'https://labels.example/' + id + '.pdf', trackingNumber: 'TRK-' + id };
    });
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(<BatchLabelsScreen />); });
    await settle();

    // Select all, then generate.
    const selectAll = findSelectAll(renderer);
    await act(async () => { selectAll.props.onPress(); });
    const genBtn = findButtonByTitle(renderer, 'batchLabels.generate');
    await act(async () => { genBtn.props.onPress(); });
    await settle();

    // One call per selected order — the existing idempotent endpoint, per order.
    expect(commerce.generateShippingLabel).toHaveBeenCalledWith('ord_a');
    expect(commerce.generateShippingLabel).toHaveBeenCalledWith('ord_c');
    // The scan sheet shows the tracking number that generated — not the failed one.
    const all = texts(renderer.toJSON()).join('\n');
    expect(all).toContain('TRK-ord_a');
    expect(all).not.toContain('TRK-ord_c');
    // The partial outcome is stated honestly, not as a clean success.
    expect(toastShow).toHaveBeenCalledWith('batchLabels.generatedPartial', 'info');
    // The failed order is identified on the done screen — the header's
    // "reported against that order" contract — not merely counted in the
    // toast. Its title shows; its (null) tracking number still never does.
    expect(all).toContain('Order ord_c');
    expect(all).toContain('batchLabels.failedHeading');
    expect(all).toContain('batchLabels.failedNote');
    act(() => renderer.unmount());
  });

  it('copies the generated tracking numbers to the clipboard', async () => {
    commerce.listUserOrders.mockResolvedValue({
      items: [order('ord_a'), order('ord_d')],
      nextCursor: null,
      needsActionCount: null,
    });
    commerce.generateShippingLabel.mockImplementation(async (id: string) =>
      ({ shippingLabelUrl: 'https://labels.example/' + id + '.pdf', trackingNumber: 'TRK-' + id }));
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(<BatchLabelsScreen />); });
    await settle();
    const selectAll = findSelectAll(renderer);
    await act(async () => { selectAll.props.onPress(); });
    const genBtn = findButtonByTitle(renderer, 'batchLabels.generate');
    await act(async () => { genBtn.props.onPress(); });
    await settle();
    const copyBtn = findButtonByTitle(renderer, 'batchLabels.copyAll');
    await act(async () => { copyBtn.props.onPress(); });
    await settle();
    expect(clipboard.setStringAsync).toHaveBeenCalledWith('TRK-ord_a\nTRK-ord_d');
    act(() => renderer.unmount());
  });

  it('opens a generated row label for QR drop-off', async () => {
    commerce.listUserOrders.mockResolvedValue({
      items: [order('ord_a')],
      nextCursor: null,
      needsActionCount: null,
    });
    commerce.generateShippingLabel.mockResolvedValue({
      shippingLabelUrl: 'https://labels.example/ord_a.pdf',
      trackingNumber: 'TRK-ord_a',
    });
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(<BatchLabelsScreen />); });
    await settle();
    const selectAll = findSelectAll(renderer);
    await act(async () => { selectAll.props.onPress(); });
    const genBtn = findButtonByTitle(renderer, 'batchLabels.generate');
    await act(async () => { genBtn.props.onPress(); });
    await settle();
    // The scan row is a button (key-passthrough a11y label) — pressing it opens
    // the GENERATED label image, the same ChatMediaPreview grammar the
    // single-order flow uses.
    const row = renderer.root.findAll(
      (n) => n.props?.accessibilityRole === 'button'
        && n.props?.accessibilityLabel === 'batchLabels.openLabelA11y',
    )[0];
    expect(row, 'scan row is not openable').toBeTruthy();
    await act(async () => { row.props.onPress(); });
    expect(nav.navigate).toHaveBeenCalledWith('ChatMediaPreview', {
      mediaUri: 'https://labels.example/ord_a.pdf',
      mediaType: 'image',
      senderLabel: 'Shipping label / QR code',
    });
    act(() => renderer.unmount());
  });
});