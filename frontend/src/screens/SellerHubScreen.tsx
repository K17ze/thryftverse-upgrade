import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { ScrollView } from 'react-native';
import { AppRefreshControl } from '../components/AppRefreshControl';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useAppTheme } from '../theme/ThemeContext';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { RootStackParamList } from '../navigation/types';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { OfflineBanner } from '../components/OfflineBanner';
import { SyncRetryBanner } from '../components/SyncRetryBanner';
import { createSellerHubScreenStyles } from '../components/seller/sellerHubScreenStyles';
import { useStore } from '../store/useStore';
import { useBackendData } from '../context/BackendDataContext';
import { useSellerHubResources } from '../hooks/useSellerHubResources';
import { track } from '../analytics';

// Domain modules, one per pillar.
import { SellerPillarTiles } from '../components/seller/SellerPillarTiles';
import { SellerExecutiveHero } from '../components/seller/SellerExecutiveHero';
import { SellerOrdersModule } from '../components/seller/SellerOrdersModule';
import { SellerReturnCasesModule } from '../components/seller/SellerReturnCasesModule';
import { SellerAnalyticsModule, type SellerSparklinePoint } from '../components/seller/SellerAnalyticsModule';
import { SellerClosetModule } from '../components/seller/SellerClosetModule';
import { SellerListingsModule } from '../components/seller/SellerListingsModule';
import { SellerOpportunitiesModule } from '../components/seller/SellerOpportunitiesModule';
import { SellerStandardsModule } from '../components/seller/SellerStandardsModule';
import { SellerHubDock } from '../components/seller/SellerHubDock';
import { SellerHubGate } from '../components/seller/SellerHubGate';
import { SellerHubNotices } from '../components/seller/SellerHubNotices';
import { useSellerHubTaskNavigation } from '../components/seller/useSellerHubTaskNavigation';
import { getReturnCaseById } from '../services/returnsApi';
import type { SellerHubOpenReturnCase } from '../services/sellerHubApi';
import { ReturnCaseActionSheet } from '../components/returns/ReturnCaseActionSheet';
import { useReturnCaseActionSheet } from '../hooks/useReturnCaseActionSheet';
import {
  formatLedgerMoney,
  toOrderPreviews,
  splitTasks,
  summarizeTriage,
  toSavedRailItems,
  toOwnListingRailItems,
} from '../components/seller/hubViewModels';

type NavT = NativeStackNavigationProp<RootStackParamList>;

export default function SellerHubScreen() {
  const { colors } = useAppTheme();
  const { t: tHub } = useAppTranslation('myProfile');
  const styles = useMemo(() => createSellerHubScreenStyles(colors), [colors]);
  const navigation = useNavigation<NavT>();
  const currentUser = useStore((s) => s.currentUser);
  const savedProducts = useStore((s) => s.savedProducts);
  const wishlist = useStore((s) => s.wishlist);
  const savedItemsCount = (savedProducts?.length ?? 0) + (wishlist?.length ?? 0);
  const { listings } = useBackendData();

  // Every resource load is epoch/sequence-guarded per account identity in
  // useSellerHubResources: overlapping mount/focus/refresh/retry loads can
  // never commit out of order, account-A responses never land in account-B
  // state, and a failed refresh keeps its last-good data behind an inline
  // retry instead of blanking the rail.
  const {
    overview,
    importBatches,
    importError,
    loadError,
    sellingOrders,
    sellingOrdersStatus,
    ownListings,
    ownListingsStatus,
    dailyPoints,
    dailyPointsStatus,
    standards,
    standardsStatus,
    loadAll,
    loadOrders,
    loadOwnListings,
    loadDailyPoints,
    loadStandards,
    submitAppeal: handleSubmitAppeal,
  } = useSellerHubResources();

  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  useEffect(() => {
    let mounted = true;
    setIsLoading(true);
    loadAll().finally(() => {
      if (mounted) setIsLoading(false);
    });
    return () => {
      mounted = false;
    };
  }, [loadAll]);

  // Refetch on focus so hub state mutated elsewhere (new orders, shipped
  // parcels, listing status changes, import progress) is fresh on return.
  // The initial focus is skipped — the mount effect above already loaded —
  // and loadAll() itself never toggles `isLoading`, so refocus is silent.
  const loadRef = useRef(loadAll);
  loadRef.current = loadAll;
  const didInitialFocusRef = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (!didInitialFocusRef.current) {
        didInitialFocusRef.current = true;
        return;
      }
      void loadRef.current();
    }, [])
  );

  useEffect(() => {
    track('seller_dashboard_viewed');
  }, []);

  const onRefresh = async () => {
    setIsRefreshing(true);
    await loadAll();
    setIsRefreshing(false);
  };

  const retryInitialLoad = () => {
    setIsLoading(true);
    void loadAll().finally(() => setIsLoading(false));
  };

  // Task-route dispatch lives in its own hook — it only needs the batch
  // list to resolve CatalogImportProgress' required batchId.
  const handleNavigateToTask = useSellerHubTaskNavigation(importBatches);

  // S0 haptic grammar: pure navigation pushes are silent — the pushed screen
  // is the confirmation. Haptics live on the pressables that need them
  // (Transfer light, List-new-piece medium), not in these handlers.
  const handleOpenWallet = () => { navigation.navigate('Wallet'); };
  const handleViewAllOrders = () => { navigation.navigate('MyOrders'); };
  const handleOpenOrder = useCallback((orderId: string) => {
    navigation.navigate('OrderDetail', { orderId });
  }, [navigation]);
  const handleOpenItem = useCallback((itemId: string) => {
    navigation.navigate('ItemDetail', { itemId });
  }, [navigation]);
  const handleNavigateToCloset = () => { navigation.navigate('Closet'); };
  const handleNavigateToAnalytics = () => { navigation.navigate('SellerAnalytics'); };
  const handleManageInventory = () => { navigation.navigate('InventoryManagement'); };
  // Seller auction operations — the hub is the canonical entry; the
  // auction market itself (everyone's lots) lives on AuctionHome.
  const handleOpenAuctions = () => { navigation.navigate('SellerAuctionCentre'); };

  // ── Answering a return from the queue ──────────────────────────────────────
  // A row in the return module names the move this case legally permits the seller
  // and opens it here, instead of sending the seller to each order to find the
  // control. The state of that sheet — which case was chosen, what the case's own
  // read says about it, what the server said back — belongs to
  // useReturnCaseActionSheet, which the buyer's returns ledger drives for the same
  // surface. This screen supplies only where a case comes from and what to re-read
  // when the server accepts a move.
  const loadAllRef = useRef(loadAll);
  loadAllRef.current = loadAll;

  const caseSheet = useReturnCaseActionSheet<SellerHubOpenReturnCase>({
    caseIdOf: (item) => item.returnCaseId,
    // The case is read by its own id, not taken from the row: the queue is a
    // projection built for triage, and the action surface needs the case itself —
    // the basis, the evidence on it, the remedy already offered, the history. It is
    // also the read that says whether this case is still here. The read goes to the
    // sheet unchanged, because the history named above is in it and was, until now,
    // being thrown away by this line.
    loadCase: getReturnCaseById,
    caseGoneMessage: tHub('stateCopy:sellerHub.caseGone'),
    // An accepted transition changes the queue this screen is showing: the task
    // count, the order the windows close in, whether this row is still open.
    // loadAll is epoch-guarded and silent, so the hub re-derives without a flash.
    onAccepted: () => {
      void loadAllRef.current();
    },
  });

  // Full-surface fallback before the overview exists: skeleton → error →
  // empty. Once data is in, failures degrade per-rail, never the screen.
  if (isLoading || (loadError && !overview) || !overview) {
    return (
      <SellerHubGate
        phase={isLoading ? 'loading' : loadError && !overview ? 'error' : 'empty'}
        onBack={() => navigation.goBack()}
        onRetry={retryInitialLoad}
        onListItem={() => navigation.navigate('Sell')}
      />
    );
  }

  const { tasks, money, inventory, businessPulse, freshness, opportunities, away, returnCases } =
    overview;
  const { pendingOrdersCount, atStakeGbp } = summarizeTriage(tasks);
  // A source that could not be read leaves the task list incomplete, and the
  // clear state says so. return_cases belongs in that list for the same reason
  // the others do: an unreadable obligation source is not an absent one.
  const tasksStale = ['orders', 'offers', 'payout_holds', 'catalog_imports', 'verification_demands', 'return_cases'].some(
    (source) => freshness[source]?.state !== 'fresh'
  );

  const orderPreviews = sellingOrders ? toOrderPreviews(sellingOrders) : [];
  const { tasks: pillarTasks, topTask: pillarTopTask } = splitTasks(overview, orderPreviews.length > 0);

  const savedRailItems = toSavedRailItems(savedProducts ?? [], wishlist ?? [], listings, formatLedgerMoney);
  const listingRailItems = ownListings ? toOwnListingRailItems(ownListings, formatLedgerMoney) : [];

  const sparkline: SellerSparklinePoint[] | null =
    dailyPoints?.map((d) => ({ date: d.date, value: d.views })) ?? null;

  return (
    <FlagshipScreen
      testID="seller-hub-screen"
      header={<FlagshipHeader title={tHub('sellerHub.title')} onBack={() => navigation.goBack()} />}
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
    >
      <OfflineBanner onRetry={() => void onRefresh()} />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        refreshControl={<AppRefreshControl refreshing={isRefreshing} onRefresh={onRefresh} tintColor={colors.brand} />}
      >
        {/* Ambient notices — import partial-state banner + away row. */}
        <SellerHubNotices
          importError={importError}
          away={away}
          pendingOrdersCount={pendingOrdersCount}
        />

        {/* A failed refresh with a retained overview degrades to an inline
            retry — the last-good hub stays on screen, never a blank. */}
        {loadError && (
          <SyncRetryBanner
            message={tHub('sellerHub.refreshFailed')}
            onRetry={() => void loadAll()}
            telemetryContext="seller_hub_overview"
            containerStyle={styles.resourceErrorBanner}
          />
        )}

        {/* The work leads: orders to dispatch with readable deadlines, then the flat task
            queue (offers, listing issues, payout holds, imports). The
            first viewport answers "what needs me today". Failed fetch →
            inline retry. */}
        {sellingOrdersStatus === 'failed' && (
          <SyncRetryBanner message={tHub('sellerHub.ordersFailed')} onRetry={() => void loadOrders()}
            telemetryContext="seller_hub_orders" containerStyle={styles.resourceErrorBanner} />
        )}
        <SellerOrdersModule
          orders={orderPreviews}
          isOrdersLoading={sellingOrdersStatus === 'loading' && sellingOrders === null}
          ordersFailed={sellingOrdersStatus === 'failed' && sellingOrders === null}
          tasks={pillarTasks}
          topTask={pillarTopTask}
          pendingOrdersCount={pendingOrdersCount}
          atStakeGbp={atStakeGbp}
          orders30dCount={businessPulse?.orders ?? 0}
          tasksStale={tasksStale}
          formatMoney={formatLedgerMoney}
          onOpenOrder={handleOpenOrder}
          onNavigateToTask={handleNavigateToTask}
          onViewAllOrders={handleViewAllOrders}
          onBatchLabels={() => navigation.navigate('BatchLabels')}
        />

        {/* The cases behind a return obligation. The task row above says how
            many requests are waiting; this is the list of them, in the order
            their response windows close, so the seller can see which to answer
            first and open the one they are answering. Sourced from the same
            overview read - no second request, no second authority. Renders
            nothing when the source could not be read. */}
        <SellerReturnCasesModule
          cases={returnCases}
          windowsClosedWhileAway={away?.returnWindowsClosedWhileAway ?? null}
          formatMoney={formatLedgerMoney}
          onOpenOrder={handleOpenOrder}
          onActOnCase={caseSheet.open}
        />

        {/* Financial summary follows the immediate work: payout figure, a
            hairline row of sub-metrics (escrow / next payout / listed
            value), then the net-sales + traffic sparkline beat. One
            financial block, flat canvas, no card chrome. */}
        <SellerExecutiveHero
          money={money}
          listedValueGbp={inventory.listedValueGbp}
          formatMoney={formatLedgerMoney}
          onOpenWallet={handleOpenWallet}
        />

        {/* Sales summary + traffic — the "how business is moving" beat
            sits under the work, as on eBay's hub. */}
        {dailyPointsStatus === 'failed' && (
          <SyncRetryBanner message={tHub('sellerHub.viewsFailed')} onRetry={() => void loadDailyPoints()}
            telemetryContext="seller_hub_views" containerStyle={styles.resourceErrorBanner} />
        )}
        <SellerAnalyticsModule
          netSalesGbp={businessPulse?.netSalesGbp ?? null}
          trendPct={businessPulse?.netSalesPrevPeriodPct ?? null}
          orders30d={businessPulse?.orders ?? null}
          completeness={businessPulse?.completeness ?? null}
          sparkline={sparkline}
          isSparklineLoading={dailyPointsStatus === 'loading' && dailyPoints === null}
          isSparklineFailed={dailyPointsStatus === 'failed' && dailyPoints === null}
          formatMoney={formatLedgerMoney}
          onPress={handleNavigateToAnalytics}
        />

        {/* Standards — the seller's program tier and real defects, with an
            appeal entry point. One status line; never re-expanded. */}
        {standardsStatus === 'failed' && (
          <SyncRetryBanner message={tHub('sellerHub.standardsFailed')} onRetry={() => void loadStandards()}
            telemetryContext="seller_hub_standards" containerStyle={styles.resourceErrorBanner} />
        )}
        <SellerStandardsModule
          standards={standards}
          isLoading={standardsStatus === 'loading' && standards === null}
          isFailed={standardsStatus === 'failed' && standards === null}
          formatMoney={formatLedgerMoney}
          onSubmitAppeal={handleSubmitAppeal}
        />

        {/* Catalog: live listings rail + the non-active lifecycle row
            (drafts / paused / sold) into inventory management. */}
        {ownListingsStatus === 'failed' && (
          <SyncRetryBanner message={tHub('sellerHub.listingsFailed')} onRetry={() => void loadOwnListings()}
            telemetryContext="seller_hub_listings" containerStyle={styles.resourceErrorBanner} />
        )}
        <SellerListingsModule
          activeCount={inventory.active}
          draftsCount={inventory.drafts}
          pausedCount={inventory.paused}
          soldCount={inventory.sold}
          items={listingRailItems}
          onViewAll={handleManageInventory}
          onManage={handleManageInventory}
          onItemPress={handleOpenItem}
          isLoading={ownListingsStatus === 'loading' && ownListings === null}
          isFailed={ownListingsStatus === 'failed' && ownListings === null}
        />

        {/* Manage — the hub's true exits. Orders/Analytics/Closet are live
            modules on this surface; only Wallet and Auctions have no module
            here, so only they are listed (fold 2026-12-05). */}
        <SellerPillarTiles
          walletBalanceLabel={money ? formatLedgerMoney(money.availableGbp, money.currency) : undefined}
          onOpenWallet={handleOpenWallet}
          onOpenAuctions={handleOpenAuctions}
        />

        {/* Closet: saved pieces rail — the least operational destination.
            (The old `isLoading={false}` was prop noise: saved items come
            from the persisted store, so there is no fetch status to wire.) */}
        <SellerClosetModule
          savedCount={savedItemsCount}
          items={savedRailItems}
          onViewAll={handleNavigateToCloset}
          onItemPress={handleOpenItem}
        />

        {/* Growth — near-winners (views without sales); null
            or empty renders nothing. */}
        <SellerOpportunitiesModule
          opportunities={opportunities ?? null}
          formatMoney={formatLedgerMoney}
          onItemPress={handleOpenItem}
        />

      </ScrollView>

        {/* Listing action occupies its own layout space below the scroll. */}
      <SellerHubDock onListNewPiece={() => navigation.navigate('Sell')} />

      {/* The case the queue named, answered where it was named. The same sheet the
          buyer's returns ledger opens from the same kind of row: the case named in
          the words the seller just pressed, its state as the case read states it,
          then the order page's own controls, dispatched by the same hook. This
          screen adds no action wording of its own and no state the server did not
          return. */}
      {caseSheet.item ? (
        <ReturnCaseActionSheet
          onDismiss={caseSheet.close}
          title={caseSheet.item.title}
          role="seller"
          state={caseSheet}
          formatPrice={(amountGbp) => formatLedgerMoney(amountGbp)}
        />
      ) : null}
    </FlagshipScreen>
  );
}
