import React from 'react';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { haptics } from '../../utils/haptics';
import { type CoOwnPositionAction } from '../../components/coown';
import type { CoOwnPositionVM } from '../../services/coOwnPortfolio';
import { useStore } from '../../store/useStore';
import { getAccountScope, isAccountScopeCurrent, subscribeAccountScope } from '../../lib/accountScope';

type NavT = NativeStackNavigationProp<RootStackParamList>;

function isCurrentViewerScope(scope: ReturnType<typeof getAccountScope>): boolean {
  return isAccountScopeCurrent(scope) && useStore.getState().currentUser?.id === scope.ownerId;
}

/**
 * Owns the portfolio navigation handlers (back, order history, position
 * row press/buy/sell) plus the position action-sheet state and the action
 * list the sheet renders.
 */
export function usePortfolioActions(positions: CoOwnPositionVM[]) {
  const navigation = useNavigation<NavT>();
  const viewerId = useStore((state) => state.currentUser?.id ?? null);
  // The authenticated owner can remain the same while a new login/session
  // generation invalidates account-scoped state. Subscribe so the sheet is
  // removed on that synchronous transition, without waiting for another store
  // update or unrelated render.
  const accountScope = React.useSyncExternalStore(subscribeAccountScope, getAccountScope, getAccountScope);
  const [actionSheetSelection, setActionSheetSelection] = React.useState<{
    scope: ReturnType<typeof getAccountScope>;
    assetId: string;
  } | null>(null);
  const currentPositionsRef = React.useRef(positions);
  React.useLayoutEffect(() => {
    currentPositionsRef.current = positions;
  }, [positions]);
  // A portfolio screen can remain mounted across account changes. Never let
  // a position selected by the prior viewer remain visible or actionable for
  // even the render before an effect clears transient state.
  const actionSheetScopeCurrent = actionSheetSelection != null
    && actionSheetSelection.scope.generation === accountScope.generation
    && actionSheetSelection.scope.ownerId === viewerId
    && isCurrentViewerScope(actionSheetSelection.scope);
  const actionSheetAsset = actionSheetScopeCurrent
    ? positions.find((position) => position.assetId === actionSheetSelection.assetId) ?? null
    : null;

  // A same-account refresh keeps the old rows visible while loading and then
  // replaces them atomically. If the selected asset disappears from that
  // completed result, hide the sheet immediately and discard its selection.
  React.useEffect(() => {
    if (actionSheetSelection && actionSheetScopeCurrent && !actionSheetAsset) {
      setActionSheetSelection(null);
    }
  }, [actionSheetSelection, actionSheetScopeCurrent, actionSheetAsset]);

  const isCurrentPosition = React.useCallback((
    scope: ReturnType<typeof getAccountScope>,
    assetId: string,
    predicate: (position: CoOwnPositionVM) => boolean = () => true,
  ) => {
    if (!isCurrentViewerScope(scope)) return false;
    const currentPosition = currentPositionsRef.current.find((position) => position.assetId === assetId);
    return currentPosition != null && predicate(currentPosition);
  }, []);

  const handleBack = React.useCallback(() => {
    if (navigation.canGoBack()) { navigation.goBack(); return; }
    navigation.navigate('CoOwnHub');
  }, [navigation]);

  const handleOpenActivity = React.useCallback(() => {
    navigation.navigate('CoOwnOrderHistory');
  }, [navigation]);

  const handleBrowseItems = React.useCallback(() => {
    navigation.navigate('CoOwnHub');
  }, [navigation]);

  const handleViewDistributions = React.useCallback(() => {
    navigation.navigate('DistributionHistory', {});
  }, [navigation]);

  const handleOpenMarketOverview = React.useCallback(() => {
    navigation.navigate('AssetLeaderboard');
  }, [navigation]);

  const handleOpenWatchlist = React.useCallback(() => {
    navigation.navigate('CoOwnHub', { initialSegment: 'watchlist' });
  }, [navigation]);

  const handlePositionPress = React.useCallback((p: CoOwnPositionVM) => {
    navigation.navigate('AssetDetail', { assetId: p.assetId });
  }, [navigation]);

  const handleBuyMore = React.useCallback((p: CoOwnPositionVM) => {
    haptics.tap();
    navigation.navigate('Trade', { assetId: p.assetId, side: 'buy' });
  }, [navigation]);

  const handleSell = React.useCallback((p: CoOwnPositionVM) => {
    haptics.tap();
    navigation.navigate('Trade', { assetId: p.assetId, side: 'sell' });
  }, [navigation]);

  const handleOpenActions = React.useCallback((p: CoOwnPositionVM) => {
    if (!viewerId) return;
    haptics.tap();
    const scope = getAccountScope();
    if (scope.ownerId !== viewerId || !isCurrentViewerScope(scope)) return;
    setActionSheetSelection({ scope, assetId: p.assetId });
  }, [viewerId]);

  const closeActionSheet = React.useCallback(() => {
    setActionSheetSelection(null);
  }, []);

  const actionSheetActions: CoOwnPositionAction[] = React.useMemo(() => {
    if (!actionSheetAsset) return [];
    const p = actionSheetAsset;
    const scope = actionSheetSelection!.scope;
    const actions: CoOwnPositionAction[] = [
      {
        label: 'View item details',
        icon: 'document-text-outline',
        onPress: () => { if (isCurrentPosition(scope, p.assetId)) navigation.navigate('AssetDetail', { assetId: p.assetId }); },
        variant: 'primary',
      },
    ];
    // Keep the action sheet in lockstep with the position row: trade actions
    // are only offered while the asset is open, and sell additionally requires
    // backend-reported available units.
    if (p.status === 'open') {
      actions.push({
        label: 'Buy more units',
        icon: 'add-circle-outline',
        onPress: () => { if (isCurrentPosition(scope, p.assetId, (current) => current.status === 'open')) navigation.navigate('Trade', { assetId: p.assetId, side: 'buy' }); },
      });
    }
    if (p.status === 'open' && p.sellableUnits > 0) {
      actions.push({
        label: 'Sell units',
        icon: 'trade',
        onPress: () => { if (isCurrentPosition(scope, p.assetId, (current) => current.status === 'open' && current.sellableUnits > 0)) navigation.navigate('Trade', { assetId: p.assetId, side: 'sell' }); },
        variant: 'secondary',
      });
    }
    // Buyout is a buyer offer for remaining holders' units. The API requires
    // an open Co-Own asset, but does not require this viewer to have sellable
    // inventory; keep it independent from the sell capability above.
    if (p.isOpen) {
      actions.push({
        label: 'Request buyout',
        icon: 'exit-outline',
        onPress: () => { if (isCurrentPosition(scope, p.assetId, (current) => current.isOpen)) navigation.navigate('Buyout', { assetId: p.assetId }); },
      });
    }
    actions.push({
      label: 'View order history',
      icon: 'receipt-outline',
      onPress: () => { if (isCurrentPosition(scope, p.assetId)) navigation.navigate('CoOwnOrderHistory'); },
    });
    actions.push({
      label: 'Distribution history',
      icon: 'cash-outline',
      onPress: () => { if (isCurrentPosition(scope, p.assetId)) navigation.navigate('DistributionHistory', { assetId: p.assetId }); },
    });
    return actions;
  }, [actionSheetAsset, actionSheetSelection, isCurrentPosition, navigation]);

  return {
    handleBack,
    handleOpenActivity,
    handleBrowseItems,
    handleViewDistributions,
    handleOpenMarketOverview,
    handleOpenWatchlist,
    handlePositionPress,
    handleBuyMore,
    handleSell,
    handleOpenActions,
    actionSheetAsset,
    closeActionSheet,
    actionSheetActions,
  };
}
