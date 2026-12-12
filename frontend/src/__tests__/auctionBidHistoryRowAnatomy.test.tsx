/**
 * Bid-history ledger anatomy (eBay `vi_bid_history_card` parity) and what the ledger may claim.
 *
 * The reference row is a two-column layout split on a 40% guideline: the
 * amount owns the left column's first line, the masked bidder handle sits
 * directly beneath it, and the timestamp owns the right column. The old row
 * inverted that — handle first, money last — so these assertions pin the
 * reading order of the rendered tree (amount → handle → time) rather than a
 * screenshot. Retraction evidence stacks under the timestamp; the viewer
 * badge, "Top bid" emphasis and Retract affordance stay.
 *
 * The other half of this file is the ledger's own claims. What the sheet may say about completeness is
 * proven by the read it made — a response shorter than the limit it asked for is the whole book, and
 * only a read that hit its limit may name one — never by the auction's bid count, which counts standing
 * bids while this list also holds the withdrawn ones. And a struck row says who struck it: the bidder's
 * own retraction, the seller's cancellation, or a withdrawal the app cannot attribute.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { StyleSheet } from 'react-native';
import '../i18n/i18n';
import { AuctionBidHistorySheet } from '../components/auction/AuctionBidHistorySheet';
import { formatBidActivityRow } from '../utils/auctionDetailLogic';
import { AUCTION_BID_LEDGER_ROW_BOUND } from '../../../packages/domain/auctionBidLedger';
import type { BidLedgerCoverage } from '../../../packages/domain/auctionBidLedger';
import type { AuctionBidActivity } from '../services/marketApi';
import type { ResolvedAuctionStatus } from '../../../packages/domain/auctionStatus';
import type { AuctionBidLedgerState } from '../hooks/auctiondetail/useAuctionBidLedger';

vi.mock('../theme/ThemeContext', async () => {
  const { LIGHT_COLORS } = await import('../constants/colors');
  return { useAppTheme: () => ({ colors: LIGHT_COLORS }) };
});

vi.mock('../components/BottomSheet', () => ({
  BottomSheet: ({ children }: { children: React.ReactNode }) => children,
}));

// The header is not the anatomy under test; the row body is.
vi.mock('../components/ui/Text', () => ({
  Headline: ({ children }: { children: React.ReactNode }) => children,
  Meta: ({ children }: { children: React.ReactNode }) => children,
}));

// A bottom sheet owns its scroll surface; the list renders in place so row order stays observable.
vi.mock('@shopify/flash-list', () => ({
  FlashList: ({
    data,
    renderItem,
    ListFooterComponent: footer,
  }: {
    data: unknown[];
    renderItem: (args: { item: unknown; index: number }) => React.ReactNode;
    ListFooterComponent?: React.ReactNode;
  }) => (
    <>
      {data.map((item, index) => renderItem({ item, index }))}
      {footer ?? null}
    </>
  ),
}));

const serverNow = '2026-11-01T12:00:00.000Z';
const formatFromFiat = (amount: number) => `£${amount.toFixed(2)}`;

const bids: AuctionBidActivity[] = [
  {
    id: 11,
    bidderId: 'bidder-other',
    // The wire already carries the masked handle; the row renders the formatter's `bidderLabel` untouched.
    bidderUsername: 'j***n',
    amountGbp: 120,
    createdAt: '2026-11-01T11:58:00.000Z',
    isAuto: false,
    isViewer: false,
    retractedAt: null,
    retractedReason: null,
  },
  {
    id: 12,
    bidderId: 'viewer',
    bidderUsername: 'you',
    amountGbp: 110,
    createdAt: '2026-11-01T11:55:00.000Z',
    isAuto: false,
    isViewer: true,
    retractedAt: null,
    retractedReason: null,
  },
  {
    id: 13,
    bidderId: 'viewer',
    bidderUsername: 'you',
    amountGbp: 100,
    createdAt: '2026-11-01T11:50:00.000Z',
    isAuto: false,
    isViewer: true,
    retractedAt: '2026-11-01T11:51:00.000Z',
    retractedReason: 'wrong_amount',
  },
];

type Renderer = TestRenderer.ReactTestRenderer;

type LedgerOverrides = Partial<Omit<AuctionBidLedgerState, 'rows' | 'coverage'>>;

function ledgerState(
  rows: AuctionBidActivity[],
  coverage: BidLedgerCoverage = { state: 'complete', shown: rows.length },
  overrides: LedgerOverrides = {},
): AuctionBidLedgerState {
  return {
    rows,
    isReading: false,
    isError: false,
    coverage,
    retry: vi.fn(),
    // A ledger nobody has continued: no cursor was ever followed, so the surface offers nothing and
    // states no ending.
    canLoadOlder: false,
    isReadingOlder: false,
    olderReadFailed: false,
    reachedEnd: false,
    loadOlder: vi.fn(),
    ...overrides,
  };
}

type RetractSpy = Mock<(bid: AuctionBidActivity) => void>;

function renderSheet(options: {
  onRetractBid?: RetractSpy;
  activity?: AuctionBidActivity[];
  coverage?: BidLedgerCoverage;
  viewerIsSeller?: boolean;
  status?: ResolvedAuctionStatus;
  /** How far this reading can still be taken — the part of the state the continuation controls read. */
  ledger?: LedgerOverrides;
} = {}): { renderer: Renderer; onRetractBid: RetractSpy } {
  const activity = options.activity ?? bids;
  const onRetractBid = options.onRetractBid ?? vi.fn<(bid: AuctionBidActivity) => void>();
  let renderer!: Renderer;
  act(() => {
    renderer = TestRenderer.create(
      <AuctionBidHistorySheet
        visible
        onDismiss={vi.fn()}
        ledger={ledgerState(activity, options.coverage, options.ledger)}
        serverNow={serverNow}
        formatFromFiat={formatFromFiat}
        status={options.status ?? 'live'}
        viewerIsSeller={options.viewerIsSeller ?? false}
        onRetractBid={onRetractBid}
      />,
    );
  });
  return { renderer, onRetractBid };
}

function hostTestIds(renderer: Renderer): string[] {
  return renderer.root
    .findAll((node) => typeof node.type === 'string' && typeof node.props.testID === 'string')
    .map((node) => node.props.testID as string);
}

function rowHost(renderer: Renderer, bidId: number) {
  const [row] = renderer.root.findAll(
    (node) => typeof node.type === 'string' && node.props.testID === `bid-history-row-${bidId}`,
  );
  return row;
}

function rowChild(renderer: Renderer, bidId: number, part: string) {
  const [node] = rowHost(renderer, bidId).findAll(
    (child) => typeof child.type === 'string' && child.props.testID === `bid-history-row-${bidId}-${part}`,
  );
  return node;
}

function textOf(node: { props: { children?: unknown } }): string {
  const children = node.props.children;
  return Array.isArray(children) ? children.join('') : String(children ?? '');
}

function allText(renderer: Renderer): string {
  return renderer.root
    .findAll((node) => typeof node.type === 'string' && node.props.children != null)
    .map((node) => textOf(node))
    .join('\n');
}

describe('bid history row anatomy', () => {
  it('distinguishes retract actions for multiple bids by their amounts', () => {
    const activity = [bids[1], { ...bids[1], id: 14, amountGbp: 105 }];
    const { renderer, onRetractBid } = renderSheet({ activity });
    const actions = renderer.root.findAll((node) =>
      typeof node.type === 'string' && String(node.props.accessibilityLabel).startsWith('Retract your bid of '),
    );
    expect(actions.map((node) => node.props.accessibilityLabel)).toEqual([
      'Retract your bid of £110.00',
      'Retract your bid of £105.00',
    ]);
    act(() => actions[1].props.onPress());
    expect(onRetractBid.mock.calls[0][0].id).toBe(14);
    act(() => renderer.unmount());
  });

  it('reads amount, then masked handle, then timestamp in every row', () => {
    const { renderer } = renderSheet();
    const order = hostTestIds(renderer);

    for (const bidId of [11, 12, 13]) {
      const amountAt = order.indexOf(`bid-history-row-${bidId}-amount`);
      const handleAt = order.indexOf(`bid-history-row-${bidId}-handle`);
      const timeAt = order.indexOf(`bid-history-row-${bidId}-time`);

      expect(amountAt).toBeGreaterThanOrEqual(0);
      expect(handleAt).toBeGreaterThan(amountAt);
      expect(timeAt).toBeGreaterThan(handleAt);
    }

    // The masked handle is the formatter's label, not a re-derivation here.
    const expected = formatBidActivityRow(bids[0], 0, formatFromFiat, serverNow);
    expect(rowChild(renderer, 11, 'handle').props.children).toBe(expected.bidderLabel);

    act(() => renderer.unmount());
  });

  it('keeps the strike-through on a retracted amount and stacks the withdrawal under the timestamp', () => {
    const { renderer } = renderSheet();

    const liveAmountStyle = StyleSheet.flatten(rowChild(renderer, 12, 'amount').props.style) as {
      textDecorationLine?: string;
    };
    const retractedAmountStyle = StyleSheet.flatten(rowChild(renderer, 13, 'amount').props.style) as {
      textDecorationLine?: string;
    };
    expect(liveAmountStyle.textDecorationLine).toBeUndefined();
    expect(retractedAmountStyle.textDecorationLine).toBe('line-through');

    const order = hostTestIds(renderer);
    const timeAt = order.indexOf('bid-history-row-13-time');
    const retractionAt = order.indexOf('bid-history-row-13-retraction');
    expect(retractionAt).toBeGreaterThan(timeAt);

    const retraction = rowChild(renderer, 13, 'retraction');
    const retractionText = textOf(retraction);
    expect(retractionText).toContain('Retracted');
    expect(retractionText).toContain('wrong amount');

    act(() => renderer.unmount());
  });

  it('keeps the viewer badge, Top bid emphasis and the Retract action wired to the right row', () => {
    const { renderer, onRetractBid } = renderSheet();

    const texts = (bidId: number, text: string) =>
      rowHost(renderer, bidId).findAll(
        (node) => typeof node.type === 'string' && node.props.children === text,
      );

    expect(texts(12, 'YOU')).toHaveLength(1);
    expect(texts(11, 'Top bid')).toHaveLength(1);
    expect(texts(12, 'Top bid')).toHaveLength(0);

    const retractActions = renderer.root.findAll(
      (node) => typeof node.type === 'string' && node.props.accessibilityLabel === 'Retract your bid of £110.00',
    );
    // Only the live, non-retracted viewer row may retract.
    expect(retractActions).toHaveLength(1);
    act(() => retractActions[0].props.onPress());
    expect(onRetractBid).toHaveBeenCalledTimes(1);
    expect(onRetractBid.mock.calls[0][0].id).toBe(12);

    act(() => renderer.unmount());
  });

  it('marks the standing leader as the top bid, not whichever row arrived first', () => {
    // A read whose rows are not in the order the bids were placed — a cache refreshed out of sequence,
    // a retraction in between. The engine's answer is the highest un-withdrawn row, and the record
    // section above this sheet names that same row as the leader; two surfaces cannot disagree about who
    // holds a lot.
    const outOfOrder = [
      { ...bids[1], id: 30, amountGbp: 110 },
      { ...bids[0], id: 31, bidderId: 'bidder-top', bidderUsername: 's***e', amountGbp: 120 },
      { ...bids[2], id: 32, amountGbp: 140, retractedAt: '2026-11-01T11:56:00.000Z' },
    ];
    const { renderer } = renderSheet({ activity: outOfOrder, coverage: { state: 'complete', shown: outOfOrder.length } });

    const texts = (bidId: number, text: string) =>
      rowHost(renderer, bidId).findAll(
        (node) => typeof node.type === 'string' && node.props.children === text,
      );

    expect(texts(31, 'Top bid')).toHaveLength(1);
    expect(texts(30, 'Top bid')).toHaveLength(0);
    // A withdrawn row that outscores every standing one is still not the leader.
    expect(texts(32, 'Top bid')).toHaveLength(0);
    act(() => renderer.unmount());
  });

  it('offers no retract action once the lot is closed', () => {
    const { renderer } = renderSheet({ status: 'ended' });
    const actions = renderer.root.findAll(
      (node) => typeof node.type === 'string' && String(node.props.accessibilityLabel ?? '').startsWith('Retract your bid of '),
    );
    expect(actions).toHaveLength(0);
    // The record itself stays readable — a closed lot still shows its book.
    expect(hostTestIds(renderer)).toContain('bid-history-row-12-amount');
    act(() => renderer.unmount());
  });
});

describe('what a struck row is allowed to say', () => {
  it('says the seller removed a bid the seller removed, not that the bidder retracted it', () => {
    const sellerCancelled = { ...bids[2], id: 21, retractedReason: 'seller_cancelled' };
    const { renderer } = renderSheet({ activity: [sellerCancelled] });

    const text = textOf(rowChild(renderer, 21, 'retraction'));
    expect(text).toContain('Bid removed by the seller');
    // "Retracted" is the bidder's own act. Attributing it to the bidder on a money row is a false
    // statement about who moved the book, and the phrase the surface used to invent for this case is
    // the same lie in a different form.
    expect(text).not.toContain('Retracted');
    expect(text).not.toContain('bid withdrawn');
    // There is no reason to state: the actor is the whole explanation.
    expect(text).not.toContain('(');

    act(() => renderer.unmount());
  });

  it('calls an unattributable withdrawal a withdrawal instead of inventing an explanation', () => {
    const unknown = { ...bids[2], id: 22, retractedReason: 'retracted_by_staff' };
    const { renderer } = renderSheet({ activity: [unknown] });

    const text = textOf(rowChild(renderer, 22, 'retraction'));
    expect(text).toContain('Withdrawn');
    expect(text).not.toContain('Retracted');
    expect(text).not.toContain('bid withdrawn');
    expect(text).not.toContain('(');

    act(() => renderer.unmount());
  });

  it('states the bidder their own reason for, and not one belonging to someone else', () => {
    const foreignRetraction = {
      ...bids[0],
      id: 23,
      isViewer: false,
      retractedAt: '2026-11-01T11:57:00.000Z',
      retractedReason: 'description_changed',
    };

    const asBidder = renderSheet({ activity: [foreignRetraction] });
    const bidderView = textOf(rowChild(asBidder.renderer, 23, 'retraction'));
    expect(bidderView).toContain('Retracted');
    // The reason is private to the bid's owner and the auction's seller. Reading as another bidder,
    // this row is a struck amount and nothing more.
    expect(bidderView).not.toContain('description changed');
    act(() => asBidder.renderer.unmount());

    const asSeller = renderSheet({ activity: [foreignRetraction], viewerIsSeller: true });
    const sellerView = textOf(rowChild(asSeller.renderer, 23, 'retraction'));
    expect(sellerView).toContain('Retracted');
    // The bid rows carry the reason to the seller precisely so the seller can read why.
    expect(sellerView).toContain('description changed');
    act(() => asSeller.renderer.unmount());
  });
});

describe('what the ledger is allowed to claim about itself', () => {
  it('names the bound when the read reached it', () => {
    // The real production case, not a short fixture: a read for the server's maximum that came back
    // with exactly that many rows. Anything past the bound is not held here, and the sheet says so.
    const rows = Array.from({ length: AUCTION_BID_LEDGER_ROW_BOUND }, (_, i) => ({
      ...bids[1],
      id: 1000 + i,
      bidderId: `bidder-${i}`,
      bidderUsername: `b***${i}`,
      amountGbp: 100 + i,
      createdAt: `2026-11-01T11:${String(59 - (i % 50)).padStart(2, '0')}:00.000Z`,
      isViewer: false,
    }));
    const { renderer } = renderSheet({
      activity: rows,
      coverage: { state: 'bounded', shown: AUCTION_BID_LEDGER_ROW_BOUND },
    });

    const text = allText(renderer);
    expect(text).toContain(`Showing the most recent ${AUCTION_BID_LEDGER_ROW_BOUND} bids`);
    act(() => renderer.unmount());
  });

  it('claims nothing while a seed stands in for a read that has not landed', () => {
    const { renderer } = renderSheet({
      activity: bids,
      coverage: { state: 'unknown', shown: 20 },
    });

    const text = allText(renderer);
    // A seed has asked the server for nothing, so it is not a view bounded by a limit it never reached.
    expect(text).not.toContain('Showing the most recent');
    // The rows are still shown — an incomplete reading is still disclosure.
    expect(hostTestIds(renderer)).toContain('bid-history-row-12-amount');
    act(() => renderer.unmount());
  });

  it('adds no coverage line when the read came back shorter than the limit it asked for', () => {
    // Fewer rows than were requested is the server running out of rows: this is the whole book, and a
    // line about the most recent N would describe a ceiling this lot's history never reached.
    const { renderer } = renderSheet({ activity: bids, coverage: { state: 'complete', shown: bids.length } });
    expect(allText(renderer)).not.toContain('Showing the most recent');
    act(() => renderer.unmount());
  });

  it('offers the rest of the ledger when the page says more exists', () => {
    // A bounded read with no way onward is the defect this surface had: it told the reader where the
    // list stopped and left them there. The claim and the control are one statement.
    const loadOlder = vi.fn();
    const { renderer } = renderSheet({
      activity: bids,
      coverage: { state: 'bounded', shown: AUCTION_BID_LEDGER_ROW_BOUND },
      ledger: { canLoadOlder: true, loadOlder },
    });
    const text = allText(renderer);
    expect(text).toContain(`Showing the most recent ${AUCTION_BID_LEDGER_ROW_BOUND} bids`);

    const [control] = renderer.root.findAll(
      (node) => typeof node.type === 'string' && node.props.testID === 'bid-history-load-older',
    );
    expect(control, 'a bounded ledger with a cursor offers no way onward').toBeDefined();
    expect(control.props.accessibilityLabel).toBe('Load earlier bids');
    expect(control.props.accessibilityHint).toBe('Adds the older bids on this lot to this list');
    expect(text).not.toContain('every bid on this lot');

    act(() => control.props.onPress());
    expect(loadOlder).toHaveBeenCalledOnce();
    act(() => renderer.unmount());
  });

  it('explains why the control will not answer while the reading is in flight', () => {
    // A disabled control is a claim the surface has to state, not just a control that is quiet.
    const loadOlder = vi.fn();
    const { renderer } = renderSheet({
      activity: bids,
      coverage: { state: 'bounded', shown: AUCTION_BID_LEDGER_ROW_BOUND },
      ledger: { canLoadOlder: true, isReadingOlder: true, loadOlder },
    });
    const [control] = renderer.root.findAll(
      (node) => typeof node.type === 'string' && node.props.testID === 'bid-history-load-older',
    );
    expect(control.props.disabled).toBe(true);
    expect(allText(renderer)).toContain('Loading earlier bids');
    act(() => renderer.unmount());
  });

  it('closes the sequence only after the reader walked it to the end', () => {
    const { renderer } = renderSheet({
      activity: bids,
      coverage: { state: 'complete', shown: bids.length },
      ledger: { canLoadOlder: false, reachedEnd: true },
    });
    expect(allText(renderer)).toContain('That’s every bid on this lot.');
    // Nothing is offered onward, because the walk already reached the end it was heading for.
    expect(
      renderer.root.findAll(
        (node) => typeof node.type === 'string' && node.props.testID === 'bid-history-load-older',
      ),
    ).toHaveLength(0);
    act(() => renderer.unmount());
  });

  it('states no ending a reader never asked about', () => {
    // A first page that turned out to be the whole ledger has no control to close, so an ending here
    // would be a sentence about a question nobody raised.
    const { renderer } = renderSheet({ activity: bids, coverage: { state: 'complete', shown: bids.length } });
    const text = allText(renderer);
    expect(text).not.toContain('every bid on this lot');
    expect(text).not.toContain('Load earlier bids');
    // Nothing to say means nothing rendered: the footer is a statement, not a permanent panel.
    expect(
      renderer.root.findAll(
        (node) => typeof node.type === 'string' && node.props.testID === 'bid-history-load-older',
      ),
    ).toHaveLength(0);
    act(() => renderer.unmount());
  });

  it('says a failed continuation is the rest that did not arrive, not a ledger that failed', () => {
    // The rows above are still a real reading; only the next page is missing. The recovery is the same
    // walk the reader was already on.
    const loadOlder = vi.fn();
    const { renderer } = renderSheet({
      activity: bids,
      coverage: { state: 'bounded', shown: AUCTION_BID_LEDGER_ROW_BOUND },
      ledger: { canLoadOlder: true, olderReadFailed: true, loadOlder },
    });
    const text = allText(renderer);
    // The fragment is asserted without its apostrophe: the catalogue is inconsistent about curly and
    // straight forms across locales, and which one a sentence carries is not what this test is about.
    expect(text).toContain('The rest of the bid history');
    expect(text).not.toContain('bid history unavailable');
    // The rows the reader already has are not withdrawn because a later page failed.
    expect(hostTestIds(renderer)).toContain('bid-history-row-12-amount');

    const [retry] = renderer.root.findAll(
      (node) => typeof node.type === 'string' && node.props.accessibilityLabel === 'Retry loading the rest',
    );
    expect(retry, 'a failed continuation offers no recovery').toBeDefined();
    act(() => retry.props.onPress());
    expect(loadOlder).toHaveBeenCalledOnce();
    act(() => renderer.unmount());
  });

  it('heads the ledger with no total, because the count above it is not the count below it', () => {
    // A lot with standing bids and a withdrawn one holds more records than its standing count. Heading
    // this list with the standing number would promise fewer rows than the list holds, so the sheet
    // states no total and lets the rows be the answer.
    const { renderer } = renderSheet({ activity: bids, coverage: { state: 'complete', shown: bids.length } });
    const text = allText(renderer);
    expect(text).not.toMatch(/\d+ bids\b/);
    // The rows are the answer this surface gives instead.
    expect(hostTestIds(renderer)).toContain('bid-history-row-12-amount');
    act(() => renderer.unmount());
  });

  it('shows the rows it has beside a failed read instead of replacing them', () => {
    let renderer!: Renderer;
    const retry = vi.fn();
    act(() => {
      renderer = TestRenderer.create(
        <AuctionBidHistorySheet
          visible
          onDismiss={vi.fn()}
          ledger={ledgerState(bids, { state: 'unknown', shown: 3 }, { isError: true, retry })}
          serverNow={serverNow}
          formatFromFiat={formatFromFiat}
          status="live"
          viewerIsSeller={false}
          onRetractBid={vi.fn()}
        />,
      );
    });

    const text = allText(renderer);
    expect(text).toContain("Couldn't load bid history");
    // The failure is stated and recoverable at the point the reader is looking at an incomplete list.
    const retryControl = renderer.root.findAll(
      (node) => typeof node.type === 'string' && node.props.accessibilityLabel === 'Retry loading bid history',
    );
    expect(retryControl).toHaveLength(1);
    act(() => retryControl[0].props.onPress());
    expect(retry).toHaveBeenCalledTimes(1);
    expect(hostTestIds(renderer)).toContain('bid-history-row-12-amount');

    act(() => renderer.unmount());
  });

  it('says a lot with no bids has none, rather than counting zero of them', () => {
    let renderer!: Renderer;
    act(() => {
      renderer = TestRenderer.create(
        <AuctionBidHistorySheet
          visible
          onDismiss={vi.fn()}
          ledger={ledgerState([])}
          serverNow={serverNow}
          formatFromFiat={formatFromFiat}
          status="live"
          viewerIsSeller={false}
          onRetractBid={vi.fn()}
        />,
      );
    });

    const text = allText(renderer);
    expect(text).toContain('No bids placed yet.');
    expect(text).not.toContain('0 bids');
    expect(text).not.toContain('Loading');
    act(() => renderer.unmount());
  });
});
