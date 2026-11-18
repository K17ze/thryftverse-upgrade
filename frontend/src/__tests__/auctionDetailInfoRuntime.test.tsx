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

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: { textPrimary: '#111111', textSecondary: '#666666', textMuted: '#767676', borderSubtle: '#eeeeee' } }),
}));
vi.mock('../hooks/useHaptic', () => ({ useHaptic: () => ({ light: vi.fn() }) }));
vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({ formatFromFiat: (value: number) => `£${value.toFixed(2)}` }),
}));

describe('auction detail information actions', () => {
  it('keeps retracted bids accessible without presenting one as the leader', () => {
    const onViewAllBids = vi.fn();
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(<AccessibilityPreferencesProvider>
        <AuctionDetailInfoSections
          auction={{ id: 'test-auction', description: null, category: null, brand: null, conditionLabel: null, bidCount: 0, buyerProtection: false }}
          bidActivity={[{ id: 1, bidderId: 'bidder', bidderUsername: 'a***e', amountGbp: 25, createdAt: '2026-11-01T12:00:00Z', isAuto: false, isViewer: false, retractedAt: '2026-11-01T12:01:00Z', retractedReason: null }]}
          bidActivityError={false}
          isLive
          serverNow={null}
          onViewAllBids={onViewAllBids}
          onShowRules={vi.fn()}
        />
      </AccessibilityPreferencesProvider>);
    });
    expect(JSON.stringify(renderer.toJSON())).not.toContain('Leading bid');
    const history = renderer.root.findAll((node) =>
      node.props.accessibilityLabel === 'View bid history' && typeof node.props.onPress === 'function'
    )[0];
    expect(history).toBeDefined();
    act(() => history.props.onPress());
    expect(onViewAllBids).toHaveBeenCalledTimes(1);
    act(() => renderer.unmount());
  });

  it.each([false, true])('opens bid history once when preview failure is %s', (bidActivityError) => {
    const onViewAllBids = vi.fn();
    const onShowRules = vi.fn();
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(<AccessibilityPreferencesProvider>
        <AuctionDetailInfoSections
          auction={{ id: 'test-auction', description: null, category: null, brand: null, conditionLabel: 'Good', bidCount: 1, buyerProtection: false }}
          bidActivity={[]}
          bidActivityError={bidActivityError}
          isLive
          serverNow={null}
          onViewAllBids={onViewAllBids}
          onShowRules={onShowRules}
        />
      </AccessibilityPreferencesProvider>);
    });
    const actions = renderer.root.findAll((node) =>
      node.props.accessibilityLabel === 'View all 1 bid' && typeof node.props.onPress === 'function'
    );
    // Select the public component boundary, not its host-renderer wrappers.
    const history = renderer.root.findAllByType(AuctionDetailInfoSections)[0];
    expect(actions.length).toBeGreaterThan(0);
    act(() => actions[0].props.onPress());
    expect(onViewAllBids).toHaveBeenCalledTimes(1);
    const rules = history.findAll((node) => node.props.accessibilityLabel === 'View bidding rules' && typeof node.props.onPress === 'function')[0];
    act(() => rules.props.onPress());
    expect(onShowRules).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(renderer.toJSON()).match(/"Good"/g)).toHaveLength(1);
    act(() => renderer.unmount());
  });
});
