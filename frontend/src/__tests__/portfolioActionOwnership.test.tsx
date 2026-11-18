import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';

const harness = vi.hoisted(() => ({
  viewerId: 'viewer-a',
  navigation: { canGoBack: vi.fn(() => true), goBack: vi.fn(), navigate: vi.fn() },
}));

vi.mock('@react-navigation/native', () => ({ useNavigation: () => harness.navigation }));
vi.mock('../store/useStore', () => {
  const state = () => ({ currentUser: harness.viewerId ? { id: harness.viewerId } : null });
  return { useStore: Object.assign((selector: (value: ReturnType<typeof state>) => unknown) => selector(state()), { getState: state }) };
});
vi.mock('../utils/haptics', () => ({ haptics: { tap: vi.fn() } }));

import { usePortfolioActions } from '../hooks/portfolio/usePortfolioActions';
import type { CoOwnPositionVM } from '../services/coOwnPortfolio';
import { setAccountScope } from '../lib/accountScope';

const position: CoOwnPositionVM = {
  assetId: 'asset-a', listingId: '', issuerId: '', title: 'Vintage camera', imageUrl: null,
  unitsOwned: 2, totalUnits: 0, ownershipPct: 0, unitPriceGbp: 12, unitPriceStable: 12,
  settlementMode: 'ONEZE', currentValueGbp: 24, markedValueGbp: 24,
  estimatedSaleProceedsGbp: null, saleDepthUnits: 0, avgEntryPriceGbp: 10,
  realizedPnlGbp: null, unrealizedPnlGbp: 4, availableUnits: 2, sellableUnits: 2,
  isOpen: true, status: 'open', createdAt: '',
};

it('hides a previously selected position and its actions immediately after viewer change', () => {
  setAccountScope('viewer-a');
  let current!: ReturnType<typeof usePortfolioActions>;
  let positions = [position];
  function Reader() { current = usePortfolioActions(positions); return null; }
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => { tree = TestRenderer.create(<Reader />); });
  act(() => current.handleOpenActions(position));
  expect(current.actionSheetAsset?.assetId).toBe('asset-a');
  expect(current.actionSheetActions.some(action => action.label === 'Sell units')).toBe(true);
  const sameSessionCallback = current.actionSheetActions.find(action => action.label === 'View item details')!;

  // Reauthentication can advance scope generation without changing the user
  // ID. Subscription must close the sheet without a parent/store rerender.
  act(() => setAccountScope('viewer-a'));
  expect(current.actionSheetAsset).toBeNull();
  expect(current.actionSheetActions).toEqual([]);
  const callsBeforeSameOwnerCallback = harness.navigation.navigate.mock.calls.length;
  act(() => sameSessionCallback.onPress());
  expect(harness.navigation.navigate).toHaveBeenCalledTimes(callsBeforeSameOwnerCallback);

  act(() => current.handleOpenActions(position));
  const retainedAction = current.actionSheetActions.find(action => action.label === 'View item details')!;

  harness.viewerId = 'viewer-b';
  setAccountScope('viewer-b');
  act(() => { tree.update(<Reader />); });
  expect(current.actionSheetAsset).toBeNull();
  expect(current.actionSheetActions).toEqual([]);

  // Returning to the same user ID is still a new account session. An old
  // sheet must stay closed, and its retained callback must not navigate.
  harness.viewerId = 'viewer-a';
  setAccountScope('viewer-a');
  act(() => { tree.update(<Reader />); });
  expect(current.actionSheetAsset).toBeNull();
  expect(current.actionSheetActions).toEqual([]);
  const navigationCallsBefore = harness.navigation.navigate.mock.calls.length;
  act(() => retainedAction.onPress());
  expect(harness.navigation.navigate).toHaveBeenCalledTimes(navigationCallsBefore);

  act(() => tree.unmount());
  setAccountScope(null);
});

it('offers trade actions only when the position is open and sellable units are available', () => {
  setAccountScope('viewer-a');
  let current!: ReturnType<typeof usePortfolioActions>;
  let positions = [position];
  function Reader() { current = usePortfolioActions(positions); return null; }
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => { tree = TestRenderer.create(<Reader />); });

  const select = (next: CoOwnPositionVM) => act(() => {
    positions = [next];
    tree.update(<Reader />);
    current.handleOpenActions(next);
  });

  select({ ...position, status: 'paused', sellableUnits: 2 });
  expect(current.actionSheetActions.map(action => action.label)).not.toContain('Buy more units');
  expect(current.actionSheetActions.map(action => action.label)).not.toContain('Sell units');
  expect(current.actionSheetActions.map(action => action.label)).toContain('Request buyout');

  select({ ...position, isOpen: false, status: 'closed', sellableUnits: 2 });
  expect(current.actionSheetActions.map(action => action.label)).not.toContain('Buy more units');
  expect(current.actionSheetActions.map(action => action.label)).not.toContain('Sell units');
  expect(current.actionSheetActions.map(action => action.label)).not.toContain('Request buyout');

  select({ ...position, status: 'open', sellableUnits: 0 });
  expect(current.actionSheetActions.map(action => action.label)).toContain('Buy more units');
  expect(current.actionSheetActions.map(action => action.label)).not.toContain('Sell units');
  expect(current.actionSheetActions.map(action => action.label)).toContain('Request buyout');

  select({ ...position, status: 'open', sellableUnits: 2 });
  expect(current.actionSheetActions.map(action => action.label)).toContain('Buy more units');
  expect(current.actionSheetActions.map(action => action.label)).toContain('Sell units');

  act(() => tree.unmount());
  setAccountScope(null);
});

it('tracks the selected position through refresh and closes when it is no longer held', () => {
  setAccountScope('viewer-a');
  let current!: ReturnType<typeof usePortfolioActions>;
  let positions = [position];
  function Reader() { current = usePortfolioActions(positions); return null; }
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => { tree = TestRenderer.create(<Reader />); });
  act(() => current.handleOpenActions(position));
  expect(current.actionSheetAsset?.sellableUnits).toBe(2);
  expect(current.actionSheetActions.map(action => action.label)).toContain('Sell units');

  // A same-account refresh retains the existing rows until this replacement.
  act(() => {
    positions = [{ ...position, status: 'paused', sellableUnits: 0 }];
    tree.update(<Reader />);
  });
  expect(current.actionSheetAsset?.status).toBe('paused');
  expect(current.actionSheetAsset?.sellableUnits).toBe(0);
  expect(current.actionSheetActions.map(action => action.label)).not.toContain('Sell units');
  const staleBuyoutAction = current.actionSheetActions.find(action => action.label === 'Request buyout')!;

  act(() => {
    positions = [];
    tree.update(<Reader />);
  });
  expect(current.actionSheetAsset).toBeNull();
  expect(current.actionSheetActions).toEqual([]);
  const callsBeforeStaleCallback = harness.navigation.navigate.mock.calls.length;
  act(() => staleBuyoutAction.onPress());
  expect(harness.navigation.navigate).toHaveBeenCalledTimes(callsBeforeStaleCallback);

  act(() => tree.unmount());
  setAccountScope(null);
});
