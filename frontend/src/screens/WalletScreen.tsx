import React, { useRef, useState } from 'react';
import { ScrollView } from 'react-native';
import { AppRefreshControl } from '../components/AppRefreshControl';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useAppTheme } from '../theme/ThemeContext';
import { RootStackParamList } from '../navigation/types';
import { useStore } from '../store/useStore';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { useCurrencyContext } from '../context/CurrencyContext';
import { useA11yAudit } from '../hooks/useA11yAudit';
import { Control, DockConstants, HitSlop, Space } from '../theme/designTokens';
import { AppIcon } from '../components/common/AppIcon';
import { haptics } from '../utils/haptics';
import {
  CoOwnOfflineBanner,
  CoOwnReconciliationBanner } from '../components/coown';
import { FlagshipScreen, FlagshipHeader, FlagshipNavigationRow } from '../components/flagship';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { SyncRetryBanner } from '../components/SyncRetryBanner';
import { useConnectivity } from '../hooks/useConnectivity';
import { useBiometricGate } from '../hooks/useBiometricGate';
import { BiometricGatePrompt } from '../components/security/BiometricGate';
import { AddMoneySheet } from '../components/wallet/AddMoneySheet';
import { WalletBalanceHero } from '../components/wallet/WalletBalanceHero';
import { WalletActionRow } from '../components/wallet/WalletActionRow';
import { WalletSubBalanceSection } from '../components/wallet/WalletSubBalanceSection';
import { WalletCurrencyBalances } from '../components/wallet/WalletCurrencyBalances';
import { WalletActivitySection } from '../components/wallet/WalletActivitySection';
import { WalletDisclosureSection } from '../components/wallet/WalletDisclosureSection';
import {
  WalletLoadingScreen,
  WalletErrorScreen,
  WalletEmptyScreen } from '../components/wallet/WalletStates';
import { walletScreenStyles as styles } from '../components/wallet/walletScreenStyles';
import { getNonZeroWalletPockets, hasWallet1zePosition } from '../components/wallet/walletViewModels';
import { useWalletData, useWalletActions, useWalletDerived } from '../hooks/wallet';
import { useScreenCaptureProtection } from '../platform/screenCapture';
import { t as legacyT } from '../i18n';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { track } from '../analytics';

type Props = NativeStackScreenProps<RootStackParamList, 'Wallet'>;

// WalletScreen — thin orchestrator for the wallet surface.
// Balance hydration + focus refetch live in hooks/wallet/useWalletData,
// navigation handlers in useWalletActions, derived balance values in
// useWalletDerived, and section rendering is delegated to
// components/wallet/*. Mirrors the portfolio/withdraw decomposition.

export default function WalletScreen({ navigation }: Props) {
  const { t } = useAppTranslation('commerce');
  const a11yRef = useRef<any>(null);
  useA11yAudit(a11yRef, 'WalletScreen');
  useScreenCaptureProtection();
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const currentUser = useStore((state) => state.currentUser);
  const { currencyCode } = useCurrencyContext();
  const { formatFromFiat } = useFormattedPrice();
  const { isOffline } = useConnectivity();

  // ── Biometric gate (OWASP M5) ──
  // Wallet balances are sensitive. Require biometric re-authentication before
  // revealing any wallet content. Falls through when biometric is unavailable.
  const biometricGate = useBiometricGate();

  const {
    balance,
    availableFiatBalance,
    fiatPocketCurrency,
    currencyBalances,
    currencyBalancesError,
    sellerBalances,
    sellerBalancesError,
    isLoading,
    isError,
    refreshError,
    refreshing,
    loadBalance,
    handleRefresh,
  } = useWalletData();

  const {
    handleBack,
    handleConvert,
    handleViewActivity,
    handleViewEarnings,
    handleWithdraw,
  } = useWalletActions();

  // ── Derived values ──
  const {
    isWalletOperational,
    withdrawable,
    usdLabel,
  } = useWalletDerived(balance, isOffline);

  // ── Withdraw gating — sale proceeds only ──
  // The withdraw rail moves completed sale proceeds (seller_payable →
  // payout account); the 1ZE position has no bank-withdrawal rail, so the
  // entry is offered only when the ledger-backed seller read states
  // withdrawable proceeds. A failed or absent read gates the entry too —
  // fail-closed: an unverifiable balance is not a withdrawable one, and
  // the seller row's retry affordance is the recovery. The 1ZE position's
  // own exit is the Convert row in the sub-balances, which names the
  // actual path instead of implying a withdrawal that does not exist.
  const canWithdraw = sellerBalances !== null && sellerBalances.availableGbp > 0;

  // ── Inline flow state ──
  // Add money is handled by the extracted AddMoneySheet (spec 17).
  // Convert is handled by the dedicated WalletConvertScreen (Phase 3.1).
  const [addMoneyVisible, setAddMoneyVisible] = useState(false);
  // ── Privacy eye (spec 17 viewport 1) ──
  const [balanceHidden, setBalanceHidden] = useState(false);

  React.useEffect(() => { track('wallet_viewed'); }, []);

  // ── Add money (extracted AddMoneySheet — spec 17 dedicated flow) ──
  const handleAddMoney = React.useCallback(() => {
    haptics.tap();
    setAddMoneyVisible(true);
  }, []);

  const reloadBalancesSilently = React.useCallback(() => {
    loadBalance(true);
  }, [loadBalance]);

  // ── Privacy eye toggle (spec 17 viewport 1) ──
  const handleTogglePrivacy = React.useCallback(() => {
    setBalanceHidden((prev) => !prev);
  }, []);

  const scrollBottomPadding = Math.max(insets.bottom, Space.md) + DockConstants.dualActionHeight;

  // Auto-prompt biometric once availability is confirmed.
  React.useEffect(() => {
    if (biometricGate.status === 'locked' && !biometricGate.isAuthenticating) {
      void biometricGate.authenticate(t('commerce:wallet.authenticateToView'));
    }
  }, [biometricGate.status, biometricGate.isAuthenticating, biometricGate.authenticate, t]);

  // ── Add money (extracted AddMoneySheet — spec 17 dedicated flow) ──
  const addMoneySheet = (
    <AddMoneySheet
      visible={addMoneyVisible}
      onDismiss={() => setAddMoneyVisible(false)}
      availableFiatBalance={availableFiatBalance}
      fiatPocketCurrency={fiatPocketCurrency}
      isWalletOperational={isWalletOperational}
      // Silent reload — the sheet already confirmed success; a non-silent
      // load would unmount the ScrollView and flash the skeleton.
      onCompleted={reloadBalancesSilently}
      userId={currentUser?.id}
    />
  );

  // ── Biometric gate: block sensitive content until authenticated ──
  if (biometricGate.status === 'pending' || biometricGate.status === 'locked') {
    return (
      <FlagshipScreen
        header={
          <FlagshipHeader
            title={t('commerce:wallet.title')}
            onBack={handleBack}
          />
        }
        scrollEnabled={false}
      >
        <BiometricGatePrompt
          gate={biometricGate}
          reason={t('commerce:wallet.authenticateToView')}
          onBack={handleBack}
        />
      </FlagshipScreen>
    );
  }

  // ── Loading state — skeleton matching final layout ──
  if (isLoading) {
    return <WalletLoadingScreen onBack={handleBack} />;
  }

  // ── Error state — load channel only ──
  // useWalletData sets isError only when the canonical position read has
  // never succeeded for this identity, so this full-screen error is the
  // honest surface for "nothing loaded". A failed background refetch rides
  // `refreshError` instead and keeps the populated wallet on screen below.
  if (isError) {
    return (
      <WalletErrorScreen
        onBack={handleBack}
        // Explicit zero-arg call: AnimatedPressable invokes onPress with the
        // gesture event, which would land in `silent` as a truthy value and
        // turn the retry into a silent, skeleton-free load.
        onRetry={() => void loadBalance()}
      />
    );
  }

  const activityAction = (
    <AnimatedPressable
      onPress={handleViewActivity}
      style={styles.activityHeaderButton}
      hitSlop={HitSlop.around(Control.hit, HitSlop.floor)}
      accessibilityRole="button"
      accessibilityLabel={t('commerce:wallet.activity')}
      accessibilityHint={t('commerce:wallet.a11y.viewAllWalletActivity')}
    >
      <AppIcon concept="receipt" size="standard" color="textPrimary" decorative />
    </AnimatedPressable>
  );

  // ── Seller-earnings row copy ──
  // One segment per non-zero bucket so reserve and delivery-exception money
  // are never silently dropped — each state keeps its own amount and label.
  const sellerSegmentParts = sellerBalances && !balanceHidden
    ? ([
        sellerBalances.availableGbp > 0
          ? t('wallet.sellerSegments.available', { amount: formatFromFiat(sellerBalances.availableGbp, 'GBP', { displayMode: 'fiat' }) })
          : null,
        sellerBalances.pendingGbp > 0
          ? t('wallet.sellerSegments.pending', { amount: formatFromFiat(sellerBalances.pendingGbp, 'GBP', { displayMode: 'fiat' }) })
          : null,
        sellerBalances.heldInReserveGbp > 0
          ? t('wallet.sellerSegments.inReserve', { amount: formatFromFiat(sellerBalances.heldInReserveGbp, 'GBP', { displayMode: 'fiat' }) })
          : null,
        sellerBalances.exceptionHeldGbp > 0
          ? t('wallet.sellerSegments.exceptionHeld', { amount: formatFromFiat(sellerBalances.exceptionHeldGbp, 'GBP', { displayMode: 'fiat' }) })
          : null,
      ] as (string | null)[]).filter((s): s is string => s !== null)
    : [];
  const sellerTitle = t('commerce:wallet.sellerEarnings');
  const sellerSubtitle = balanceHidden ? t('commerce:wallet.balanceHidden') : sellerSegmentParts.join(' · ');
  const sellerA11yLabel = `${sellerTitle}: ${balanceHidden ? sellerSubtitle : sellerSegmentParts.join(', ')}`;
  const hasSellerFunds =
    sellerBalances !== null &&
    (sellerBalances.availableGbp > 0 ||
      sellerBalances.pendingGbp > 0 ||
      sellerBalances.heldInReserveGbp > 0 ||
      sellerBalances.exceptionHeldGbp > 0);
  const pockets = getNonZeroWalletPockets(currencyBalances);
  const balancesKnown = currencyBalances !== null && !currencyBalancesError &&
    sellerBalances !== null && !sellerBalancesError;
  if (isWalletOperational && balancesKnown && !hasWallet1zePosition(balance) && !hasSellerFunds && pockets.length === 0) {
    return (
      <WalletEmptyScreen onBack={handleBack} onAddMoney={handleAddMoney} activityAction={activityAction}>
        {addMoneySheet}
      </WalletEmptyScreen>
    );
  }

  return (
    <FlagshipScreen
      ref={a11yRef}
      header={
        <FlagshipHeader
          title={t('commerce:wallet.title')}
          onBack={handleBack}
          rightAction={activityAction}
        />
      }
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
    >
      {/* ── Status band — one notice at a time ──
          A failed background refetch never replaces the populated wallet:
          the retained balances stay and the inline notice names the failure
          (useWalletData's refreshError channel — the PortfolioScreen
          guard's money-surface equivalent). When the device is offline the
          notice says offline in the wallet's own copy — the cause — and
          while the failure stands it owns this band, so the passive offline
          banner is not stacked beneath it (HomeFeedHeader: offline wins,
          never both). */}
      {refreshError !== null ? (
        <SyncRetryBanner
          message={isOffline ? t('stateCopy:wallet.offline') : refreshError}
          onRetry={reloadBalancesSilently}
          telemetryContext="wallet_balances"
          containerStyle={styles.refreshNotice}
        />
      ) : (
        <CoOwnOfflineBanner isOffline={isOffline} />
      )}
      <CoOwnReconciliationBanner
        isActive={balance.reconciliationState === 'reconciling' || balance.reconciliationState === 'break'}
        lastReliableTimestamp={balance.serverTimestamp}
      />

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[styles.content, { paddingBottom: scrollBottomPadding }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <AppRefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={colors.textSecondary}
          />
        }
      >
        {/* ── Balance hero — flat, largest text on screen (spec 17 viewport 1) ── */}
        <WalletBalanceHero
          balance={balance}
          balanceHidden={balanceHidden}
          usdLabel={usdLabel}
          onTogglePrivacy={handleTogglePrivacy}
        />

        {/* ── Primary actions — 3 equal-width buttons in a row (spec 17 viewport 1) ── */}
        <WalletActionRow
          isWalletOperational={isWalletOperational}
          available={balance.available}
          canWithdraw={canWithdraw}
          onAddMoney={handleAddMoney}
          onWithdraw={handleWithdraw}
          onConvert={handleConvert}
        />

        <WalletSubBalanceSection balance={balance} withdrawable={withdrawable} balanceHidden={balanceHidden} />
        <WalletCurrencyBalances
          pockets={pockets}
          hasError={currencyBalancesError}
          onRetry={reloadBalancesSilently}
          balanceHidden={balanceHidden}
        />

        {hasSellerFunds && (
          <FlagshipNavigationRow
            icon="cash-outline"
            iconColor={colors.brand}
            title={sellerTitle}
            subtitle={sellerSubtitle}
            style={styles.walletNavigationRow}
            onPress={handleViewEarnings}
            accessibilityLabel={sellerA11yLabel}
            accessibilityHint={t('commerce:wallet.a11y.viewSellerEarnings')}
          />
        )}

        {sellerBalancesError && (
          <FlagshipNavigationRow
            icon="refresh-outline"
            iconColor={colors.warningText}
            title={legacyT('sellerEarnings.error.unableToLoad')}
            subtitle={legacyT('sellerEarnings.action.tryAgain')}
            style={styles.walletNavigationRow}
            onPress={reloadBalancesSilently}
            showChevron={false}
            accessibilityLabel={legacyT('sellerEarnings.error.unableToLoad')}
            accessibilityHint={legacyT('sellerEarnings.action.tryAgain')}
          />
        )}

        <FlagshipNavigationRow
          icon="send-outline"
          title={t('wallet.sendMoney')}
          subtitle={t('wallet.sendMoneySubtitle')}
          style={styles.walletNavigationRow}
          onPress={() => navigation.navigate('WalletSend')}
          accessibilityLabel={t('wallet.sendMoneyA11y')}
        />

        {/* ── Transaction history (spec 17 viewport 2: latest activity) ── */}
        <WalletActivitySection onViewActivity={handleViewActivity} />

        {/* ── Safeguarding & 1ZE disclosure — flat canvas, hairline divider (spec 17) ── */}
        <WalletDisclosureSection balance={balance} currencyCode={currencyCode} />

      </ScrollView>

      {/* ── Add money (extracted AddMoneySheet — spec 17 dedicated flow) ── */}
      {addMoneySheet}
    </FlagshipScreen>
  );
}
