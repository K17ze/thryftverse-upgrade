import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { AuctionDetailInfoSections } from '../components/auctiondetail/AuctionDetailInfoSections';
// The information sections render the shared disclosure row, which is an AnimatedPressable
// control, and that control reads the in-app reduced-motion preference. Production always
// renders this subtree under the preferences provider, so the test reproduces it rather than
// stubbing the hook — the same posture itemDetailIdentityBehavior.test.tsx and
// InstantCutSheet.test.tsx take.
import { AccessibilityPreferencesProvider } from '../context/AccessibilityPreferencesContext';
// The terms row's accessible name is resolved copy, so the test resolves it the same way the component
// does instead of pinning a string that the component no longer owns.
import { resolveAuctionTermsSurfaceCopy } from '../utils/auctionCopyResolution';

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: { textPrimary: '#111111', textSecondary: '#666666', textMuted: '#767676', borderSubtle: '#eeeeee' } }),
}));
vi.mock('../hooks/useHaptic', () => ({ useHaptic: () => ({ light: vi.fn() }) }));
vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({ formatFromFiat: (value: number) => `£${value.toFixed(2)}` }),
}));

const bid = (id: number, bidderUsername: string, amountGbp: number, retractedAt: string | null) => ({
  id,
  bidderId: `bidder-${bidderUsername}`,
  bidderUsername,
  amountGbp,
  createdAt: `2026-11-01T12:0${id}:00Z`,
  isAuto: false,
  isViewer: false,
  retractedAt,
  retractedReason: null,
});

describe('auction detail information actions', () => {
  it('keeps retracted bids accessible without presenting one as the leader', () => {
    const onViewAllBids = vi.fn();
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(<AccessibilityPreferencesProvider>
        <AuctionDetailInfoSections
          auction={{ id: 'test-auction', description: null, category: null, brand: null, conditionLabel: null, bidCount: 0, currentBidGbp: 0, buyerProtection: false }}
          bidActivity={[bid(1, 'a***e', 25, '2026-11-01T12:01:00Z')]}
          serverNow={null}
          onViewAllBids={onViewAllBids}
          onShowRules={vi.fn()}
        />
      </AccessibilityPreferencesProvider>);
    });
    // The lot states no standing bid and every row on screen is withdrawn. The history is still worth
    // opening, and stating no leader is the honest reading of both facts.
    expect(JSON.stringify(renderer.toJSON())).not.toContain('Leading bid');
    const history = renderer.root.findAll((node) =>
      node.props.accessibilityLabel === 'View bid history' && typeof node.props.onPress === 'function'
    )[0];
    expect(history).toBeDefined();
    act(() => history.props.onPress());
    expect(onViewAllBids).toHaveBeenCalledTimes(1);
    act(() => renderer.unmount());
  });

  it('names the standing bid the lot’s price points at, not the newest row it is holding', () => {
    // A window in recency order, with a higher bid withdrawn above a lower one still standing. Taking
    // the first un-withdrawn row would name b…lo, who does not lead; the lot’s own current_bid_gbp
    // points at s…ve, and that is the row the engine calls the leader.
    const onViewAllBids = vi.fn();
    const onShowRules = vi.fn();
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(<AccessibilityPreferencesProvider>
        <AuctionDetailInfoSections
          auction={{ id: 'test-auction', description: null, category: null, brand: null, conditionLabel: 'Good', bidCount: 2, currentBidGbp: 30, buyerProtection: false }}
          bidActivity={[bid(9, 'b…lo', 25, null), bid(8, 'k…dy', 40, '2026-11-01T12:08:00Z'), bid(7, 's…ve', 30, null)]}
          serverNow={null}
          onViewAllBids={onViewAllBids}
          onShowRules={onShowRules}
        />
      </AccessibilityPreferencesProvider>);
    });
    const rendered = JSON.stringify(renderer.toJSON());
    expect(rendered).toContain('Leading bid');
    expect(rendered).toContain('£30.00');
    // The withdrawn £40 row never renders. The un-withdrawn £25 row is no
    // longer absent from the section — it rides beneath the standing bid as
    // a recent ledger row — so the "names the engine's leader, not the
    // newest row" contract is now pinned at the standing row itself: the
    // innermost row that carries "Leading bid" states s…ve at £30.00 and no
    // other bidder.
    expect(rendered).not.toContain('£40.00');
    const textOf = (node: { children?: unknown }): string => {
      const kids = Array.isArray(node.children) ? node.children : [node.children];
      return kids
        .map((kid) => (typeof kid === 'string' || typeof kid === 'number' ? String(kid) : textOf(kid as { children?: unknown })))
        .join(' ');
    };
    const standingCandidates = renderer.root.findAll((node) => {
      const text = textOf(node as { children?: unknown });
      return text.includes('Leading bid') && text.includes('£30.00');
    });
    expect(standingCandidates.length).toBeGreaterThan(0);
    const standingRowText = standingCandidates
      .map((node) => textOf(node as { children?: unknown }))
      .reduce((a, b) => (a.length <= b.length ? a : b));
    // anonymizeBidder renders the wire handles as s…••• / b…••• — the
    // leading character is what tells the two rows apart.
    expect(standingRowText).toContain('s…•••');
    expect(standingRowText).not.toContain('b…•••');

    const actions = renderer.root.findAll((node) =>
      node.props.accessibilityLabel === 'View bid history' && typeof node.props.onPress === 'function'
    );
    const history = renderer.root.findAllByType(AuctionDetailInfoSections)[0];
    expect(actions.length).toBeGreaterThan(0);
    act(() => actions[0].props.onPress());
    expect(onViewAllBids).toHaveBeenCalledTimes(1);
    const rulesLabel = resolveAuctionTermsSurfaceCopy().rulesLabel;
    const rules = history.findAll((node) => node.props.accessibilityLabel === rulesLabel && typeof node.props.onPress === 'function')[0];
    act(() => rules.props.onPress());
    expect(onShowRules).toHaveBeenCalledTimes(1);
    expect(rendered.match(/"Good"/g)).toHaveLength(1);
    act(() => renderer.unmount());
  });

  it('states no leader when the window cannot back the lot’s own price', () => {
    // The lot says one bid stands and this window holds a lower one: the read is stale or truncated, and
    // the leader it is missing is not a row it may substitute. The record section still offers the
    // history, because the history is the surface that reads the whole book.
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(<AccessibilityPreferencesProvider>
        <AuctionDetailInfoSections
          auction={{ id: 'test-auction', description: null, category: null, brand: null, conditionLabel: null, bidCount: 1, currentBidGbp: 35, buyerProtection: false }}
          bidActivity={[bid(4, 's…ve', 25, null)]}
          serverNow={null}
          onViewAllBids={vi.fn()}
          onShowRules={vi.fn()}
        />
      </AccessibilityPreferencesProvider>);
    });
    const rendered = JSON.stringify(renderer.toJSON());
    expect(rendered).not.toContain('Leading bid');
    expect(rendered).not.toContain('£25.00');
    const history = renderer.root.findAll((node) =>
      node.props.accessibilityLabel === 'View bid history' && typeof node.props.onPress === 'function'
    )[0];
    expect(history).toBeDefined();
    act(() => renderer.unmount());
  });
});
