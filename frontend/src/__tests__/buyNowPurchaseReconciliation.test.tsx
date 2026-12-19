/**
 * GAP-BUY-NOW-UNKNOWN-OUTCOME-WAS-NEVER-RECONCILED-01
 *
 * Buy Now is the app's one-click purchase, and its sheet already told buyers to
 * "check the result" of a purchase — on a surface that had no way to check it.
 * On an ambiguous outcome it set stage `error`, showed the recovery wording, and
 * never asked the server anything.
 *
 * The purchase is claimed under `buy_now:<key>` and its 201 body is written in
 * the same transaction that creates the order, and the claim INSERT is inside
 * that transaction, ahead of the auction FOR UPDATE lock a concurrent writer
 * can hold past the client's timeout: a still-running purchase is invisible to
 * any reader AND can still commit. Absence is never proof (the payout lookup's
 * repaired grammar) — the mapper acknowledges only a visible purchase and maps
 * every absence, 404 included, to 'processing'. These tests drive the real
 * sheet through that contract:
 *
 *  - an ambiguous outcome asks the server with the key it already dispatched, and
 *    the buyer sees the app finding out instead of being told to check it;
 *  - an acknowledged purchase produces the identical confirmation a delivered
 *    response would have produced — same stage, same purchase haptic, same detail
 *    refresh — not a softer message;
 *  - an unprovable outcome never clears the key and never says "nothing was
 *    bought" — a fresh-key retry could commit a second purchase beside a
 *    still-committing one;
 *  - a reconciliation is a read: after an unresolved one, the manual retry
 *    replays the same key rather than minting a second purchase.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const COLORS = {
  background: '#ffffff',
  surface: '#ffffff',
  surfaceAlt: '#f2f2f2',
  surfaceElevated: '#ffffff',
  textPrimary: '#111111',
  textSecondary: '#555555',
  textMuted: '#767676',
  textInverse: '#ffffff',
  border: '#e0e0e0',
  borderSubtle: '#eeeeee',
  brand: '#111111',
  input: '#fafafa',
  danger: '#c62828',
  dangerText: '#b3261e',
  dangerSubtle: '#fdecec',
  dangerBorder: '#f3b6b6',
  warning: '#a06a00',
  warningText: '#7a5200',
  warningSubtle: '#fdf3e0',
  success: '#1f7a3d',
  successText: '#166534',
  successSubtle: '#e8f5ec',
  skeleton: '#eaeaea',
  skeletonHighlight: '#f6f6f6',
  iconPrimary: '#333333',
  iconMuted: '#8a8a8a',
  scrim: '#000000',
  overlay: '#000000',
};

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: COLORS, isDark: false }),
}));

// The drawer chrome is not what these tests are about; rendering the real shell
// would test the shell.
vi.mock('../components/BottomSheet', async () => {
  const ReactModule = await import('react');
  return {
    BottomSheet: ({ children }: { children?: React.ReactNode }) =>
      ReactModule.createElement(ReactModule.Fragment, null, children),
  };
});

// The item photograph is another surface's concern and is not under test here.
vi.mock('../components/CachedImage', () => ({ CachedImage: () => null }));

// The loading surface the reconciling stage draws through. Its gradient module
// reaches for a native colour primitive the test surface does not implement.
vi.mock('expo-linear-gradient', () => ({
  LinearGradient: () => null,
  default: () => null,
}));

const lookupMock = vi.hoisted(() => vi.fn());

vi.mock('../services/marketApi', async (importOriginal) => ({
  ...(await importOriginal() as Record<string, unknown>),
  lookupAuctionBuyNowByIdempotencyKey: (...args: unknown[]) => lookupMock(...args),
}));

import { BuyNowSheet, type BuyNowSheetAuctionContext } from '../components/ui/BuyNowSheet';
import { AppButton } from '../components/ui/AppButton';
import { ApiRequestError } from '../lib/apiClient';
import { HapticPatterns } from '../utils/hapticPatterns';

type JsonNode = { type?: string; props?: Record<string, unknown>; children?: Array<string | JsonNode> };

/** Every string the surface actually put on screen. */
function renderedText(node: JsonNode | string | null): string[] {
  if (!node) return [];
  if (typeof node === 'string') return [node];
  const out: string[] = [];
  for (const child of node.children ?? []) out.push(...renderedText(child));
  return out;
}

const AUCTION: BuyNowSheetAuctionContext = {
  id: 'auc_live_01',
  title: 'Levis 501 jeans',
  imageUrl: null,
  buyNowPriceGbp: 148,
  sellerName: 'Archive Room',
  effectiveState: 'live',
  isSeller: false,
};

const CONFIRM = 'Confirm Buy Now';
const CHECK_RESULT = 'Check result';
const SUCCESS_TITLE = 'Auction won with Buy Now';
const CHECKING_TITLE = 'Checking your purchase...';
const MAY_HAVE_GONE_THROUGH = 'Your payment may have gone through';

const submitMock = vi.fn();
const refreshMock = vi.fn();
const dismissMock = vi.fn();

/** A detail read that satisfies the sheet's stale-state preflight: same price,
 *  lot still live. The preflight is expected once the sheet is older than the
 *  staleness window — a test whose stub returns nothing is asserting against a
 *  sheet that was right to refuse. */
const LIVE_SNAPSHOT = {
  auction: {
    id: 'auc_live_01',
    buyNowPriceGbp: 148,
    lifecycle: 'live',
    cancelledAt: null,
    settledAt: null,
  },
} as never;

function openSheet() {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      <BuyNowSheet
        visible
        onDismiss={dismissMock}
        auction={AUCTION}
        currencyCode="GBP"
        fxRates={{}}
        formatFromFiat={(value: number) => `£${value.toFixed(2)}`}
        onSubmitBuyNow={submitMock as never}
        onRefreshDetail={refreshMock as never}
      />,
    );
  });
  return tree;
}

function press(tree: TestRenderer.ReactTestRenderer, title: string) {
  const target = tree.root
    .findAllByType(AppButton)
    .find((node) => node.props.title === title);
  if (!target) throw new Error(`control not found on screen: ${title}`);
  return act(async () => {
    target.props.onPress?.();
  });
}

async function settle(times = 4) {
  for (let index = 0; index < times; index += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

function texts(tree: TestRenderer.ReactTestRenderer) {
  return renderedText(tree.toJSON() as JsonNode);
}

describe('A Buy Now whose response never arrived', () => {
  beforeEach(() => {
    submitMock.mockReset();
    refreshMock.mockReset();
    dismissMock.mockReset();
    lookupMock.mockReset();
    refreshMock.mockResolvedValue(LIVE_SNAPSHOT);
    // The dispatch is accepted by the server; only the response is lost.
    submitMock.mockRejectedValue(new ApiRequestError('Bad gateway', 502));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('asks the server with the key it already dispatched, and says so', async () => {
    let resolveLookup: (value: unknown) => void = () => {};
    lookupMock.mockImplementation(() => new Promise((resolve) => { resolveLookup = resolve; }));

    const tree = openSheet();
    await press(tree, CONFIRM);
    await settle();

    const [, dispatchKey] = submitMock.mock.calls[0];
    // A reconciliation asks about the attempt that was made, not a new one.
    expect(lookupMock).toHaveBeenCalledWith(dispatchKey);
    expect(lookupMock).toHaveBeenCalledTimes(1);

    // The buyer is told the app is finding out, rather than being told to check.
    expect(texts(tree)).toContain(CHECKING_TITLE);
    expect(texts(tree)).not.toContain(SUCCESS_TITLE);
    // No second purchase has been attempted while looking.
    expect(submitMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveLookup({
        status: 'acknowledged',
        value: {
          auctionId: 'auc_live_01',
          orderId: 'auc-auc_live_01-7f3c9a21b0d4',
          orderStatus: 'created',
          amountGbp: 148,
          committedAt: '2026-11-26T17:58:04.000Z',
        },
      });
    });
    await settle();

    // The reconciliation produced the confirmation a delivered response would
    // have produced — same stage, same purchase haptic, same refresh.
    expect(texts(tree)).toContain(SUCCESS_TITLE);
    expect(texts(tree)).not.toContain(CHECKING_TITLE);
    expect(refreshMock).toHaveBeenCalledTimes(1);

    await act(async () => { tree.unmount(); });
  });

  it('refuses to treat a safe-to-retry answer as proof — the key survives and the retry replays it', async () => {
    // The old contract cleared the key on this answer and returned the buyer
    // to review — a fresh-key retry could commit a second purchase beside a
    // still-committing one, because the purchase claim is written inside the
    // transaction (invisible until commit) ahead of a lock that can outlive
    // the client's timeout. The repaired sheet keeps the key and states the
    // ambiguous outcome; its retry replays the same key.
    lookupMock.mockResolvedValue({ status: 'safe_to_retry' });

    const tree = openSheet();
    await press(tree, CONFIRM);
    await settle();

    const seen = texts(tree);
    // No fabricated success — and the sheet states the honest unknown
    // ("your payment may have gone through"), never "nothing was bought":
    // a missing claim row is not proof the purchase did not commit.
    expect(seen.some((line) => line.startsWith(MAY_HAVE_GONE_THROUGH))).toBe(true);
    expect(seen).not.toContain(SUCCESS_TITLE);
    // The ambiguous error state offers the same-key recovery.
    expect(
      tree.root.findAllByType(AppButton).some((node) => node.props.title === CHECK_RESULT),
    ).toBe(true);

    await press(tree, CHECK_RESULT);
    await settle();
    await press(tree, CONFIRM);
    await settle();

    const keys = submitMock.mock.calls.map((call) => call[1]);
    expect(keys.length).toBe(2);
    // The safe-to-retry answer did not spend the attempt it was reading
    // about — the retry carries the original key and replays it.
    expect(keys[1]).toBe(keys[0]);

    await act(async () => { tree.unmount(); });
  });

  it('keeps the same key after an unresolved search, so the retry replays it', async () => {
    vi.useFakeTimers();
    lookupMock.mockResolvedValue({ status: 'processing' });

    const tree = openSheet();
    await press(tree, CONFIRM);
    // The grace period is a bounded ladder of lookups, not an open-ended wait.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });

    const seen = texts(tree);
    expect(seen).not.toContain(SUCCESS_TITLE);
    expect(seen.some((line) => line.startsWith(MAY_HAVE_GONE_THROUGH))).toBe(true);

    await press(tree, CHECK_RESULT);
    await press(tree, CONFIRM);
    await settle();

    const keys = submitMock.mock.calls.map((call) => call[1]);
    expect(keys).toHaveLength(2);
    // A lookup is a read: it does not spend the attempt it was reading about.
    expect(keys[1]).toBe(keys[0]);

    await act(async () => { tree.unmount(); });
  });

  it('still refuses a definitive rejection without reconciling it', async () => {
    submitMock.mockRejectedValue(new ApiRequestError('Conflict', 409, { error: 'AUCTION_ENDED' }));
    lookupMock.mockResolvedValue({ status: 'acknowledged', value: {} });

    const tree = openSheet();
    await press(tree, CONFIRM);
    await settle();

    // A refusal is a known outcome. Searching the ledger for one would offer a
    // purchase the server already said cannot happen.
    expect(lookupMock).not.toHaveBeenCalled();
    expect(texts(tree)).not.toContain(CHECKING_TITLE);

    await act(async () => { tree.unmount(); });
  });

  it('honours the purchase haptic only for the outcome that actually bought the lot', async () => {
    const purchaseHaptic = vi.spyOn(HapticPatterns, 'purchaseComplete');
    lookupMock.mockResolvedValue({ status: 'safe_to_retry' });

    const tree = openSheet();
    await press(tree, CONFIRM);
    await settle();

    // An unprovable answer fires no purchase haptic — and the sheet now
    // sits in the ambiguous error state (the key kept), so the next
    // attempt goes through its same-key recovery.
    expect(purchaseHaptic).not.toHaveBeenCalled();

    lookupMock.mockResolvedValue({
      status: 'acknowledged',
      value: {
        auctionId: 'auc_live_01',
        orderId: 'ord_2',
        orderStatus: 'created',
        amountGbp: 148,
        committedAt: '2026-11-26T17:58:04.000Z',
      },
    });
    await press(tree, CHECK_RESULT);
    await settle();
    await press(tree, CONFIRM);
    await settle();

    expect(purchaseHaptic).toHaveBeenCalledTimes(1);
    expect(texts(tree)).toContain(SUCCESS_TITLE);

    purchaseHaptic.mockRestore();
    await act(async () => { tree.unmount(); });
  });
});
