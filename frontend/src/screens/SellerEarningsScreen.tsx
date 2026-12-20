/**
 * SellerEarningsScreen — dedicated seller earnings surface.
 *
 * Shows the seller wallet summary (available / pending / in-reserve) and the
 * per-order release schedule for pending sale proceeds. Reached from the
 * Wallet home earnings summary row (`Seller earnings · £X available · £Y pending`).
 *
 * Financial truth is preserved verbatim from the previous inline wallet card:
 * `getSellerWalletBalances` remains the single source of seller money.
 *
 * What each held amount says about itself also comes from that read. The
 * balances statement now projects `holdReason` and `releaseWindowClosed` beside
 * the money it lists, judged against its own clock — the clock the escrow release
 * sweep judges with — and `resolveSellerEarningsHoldLine` renders those two facts
 * as one line. This surface no longer decides from an order status, no longer
 * subtracts a server deadline from the phone's own clock, and no longer has a
 * sentence for a state the order schema cannot produce. Money held by a failed
 * delivery is shown as its own figure, because it is neither withdrawable nor
 * part of the pending release schedule; the two totals are never added together
 * here.
 */
import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable } from 'react-native';
import { AppRefreshControl } from '../components/AppRefreshControl';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { AppIcon } from '../components/common/AppIcon';
import { useAppTheme } from '../theme/ThemeContext';
import { RootStackParamList } from '../navigation/types';
import { useStore } from '../store/useStore';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { useToast } from '../context/ToastContext';
import { Control, Space, Radius, DockConstants } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { CoOwnStateCanvas, CoOwnWalletBreakdownSkeleton } from '../components/coown';
import { getSellerWalletBalances, type SellerWalletBalanceItem } from '../services/walletApi';
import {
  getSellerEarningsExceptionHeldLabel,
  getSellerEarningsTruncationNotice,
  resolveSellerEarningsHoldLine } from '../components/wallet/walletViewModels';
import { PayoutScheduleSection } from '../components/wallet/PayoutScheduleSection';
import { parseApiError } from '../lib/apiClient';
import { haptics } from '../utils/haptics';
import { useScreenCaptureProtection } from '../platform/screenCapture';
import { OfflineBanner } from '../components/OfflineBanner';
import { SyncRetryBanner } from '../components/SyncRetryBanner';
import { useConnectivity } from '../hooks/useConnectivity';
import { useAppTranslation } from '../i18n/useAppTranslation';


type Props = NativeStackScreenProps<RootStackParamList, 'SellerEarnings'>;

interface SellerBalances {
  availableGbp: number;
  pendingGbp: number;
  heldInReserveGbp: number;
  /** Money held by a failed delivery. Stated as its own figure by the read;
   *  this surface never folds it into pendingGbp. */
  exceptionHeldGbp: number;
  exceptionHeldCount: number;
  /** True count behind the capped breakdown. */
  pendingOrderCount: number;
  pendingBreakdown: SellerWalletBalanceItem[];
}

export default function SellerEarningsScreen({ navigation }: Props) {
  useScreenCaptureProtection();
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('stateCopy');
  // The tax-statement entry is the one sentence of its own namespace this
  // screen names; the statement surface itself owns the rest.
  const { t: tTaxStatement } = useAppTranslation('taxStatement');
  const insets = useSafeAreaInsets();
  const currentUser = useStore((state) => state.currentUser);
  const { formatFromFiat } = useFormattedPrice();
  const { show } = useToast();
  const { isOffline } = useConnectivity();

  const [balances, setBalances] = React.useState<SellerBalances | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  // Error-channel split (useWalletData's refreshError pattern, 4cb4ad5b).
  // `isError` is the LOAD channel: the balances read has never succeeded, so
  // nothing is on screen and the full-screen canvas is the honest surface.
  // `refreshError` is the REFRESH channel: last-good balances are on screen
  // and a later read failed — they stay, and the failure rides the inline
  // SyncRetryBanner instead of swapping a populated money screen for
  // "your earnings are gone" over one network blip.
  const [isError, setIsError] = React.useState(false);
  const [refreshError, setRefreshError] = React.useState<string | null>(null);
  const [refreshing, setRefreshing] = React.useState(false);
  // Whether the balances read has ever succeeded for the current identity.
  // The balances state cannot answer this — zeros are a legitimate balance —
  // so the ledger lives here. Reset on every non-silent load: a fresh
  // identity's first read is not "last-good data" for the previous identity's
  // balances, so a failed first read for the new identity is a load failure,
  // never a refresh failure over someone else's money.
  const hasLoadedRef = React.useRef(false);

  // `silent` skips the full-screen skeleton — pull-to-refresh calls it so an
  // already-rendered breakdown never flashes loading chrome (the
  // RefreshControl spinner is the loading affordance during a pull).
  const loadBalances = React.useCallback((silent: boolean = false) => {
    if (!currentUser?.id) {
      setIsLoading(false);
      return;
    }
    let cancelled = false;
    if (!silent) {
      setIsLoading(true);
      // Non-silent = this identity's first read (mount / identity change) or
      // an explicit retry from the error canvas. The balances in state are
      // the previous attempt's — the "has ever loaded" ledger resets so a
      // failed read here surfaces as the load channel, never as a refresh
      // failure qualifying another identity's money.
      hasLoadedRef.current = false;
    }
    // A new attempt supersedes the previous failure: the inline notice
    // describes the last attempt, and this one is in flight.
    setRefreshError(null);

    getSellerWalletBalances(currentUser.id)
      .then((sellerWallet) => {
        if (cancelled) return;
        // The read succeeded: these balances are now last-good data, so a
        // later failed refetch is a refresh failure over them, not a load
        // failure.
        hasLoadedRef.current = true;
        setBalances({
          availableGbp: sellerWallet.balances.availableGbp,
          pendingGbp: sellerWallet.balances.pendingGbp,
          heldInReserveGbp: sellerWallet.balances.heldInReserveGbp,
          exceptionHeldGbp: sellerWallet.balances.exceptionHeldGbp,
          exceptionHeldCount: sellerWallet.exceptionHeldCount,
          pendingOrderCount: sellerWallet.pendingOrderCount,
          pendingBreakdown: sellerWallet.pendingBreakdown });
      })
      .catch((err) => {
        if (cancelled) return;
        const parsed = parseApiError(err, 'Unable to load seller earnings');
        // With last-good balances on screen a failed refetch is a REFRESH
        // failure: the retained figures stay and the failure rides the inline
        // notice. The toast and the full-screen canvas are reserved for the
        // load channel — a background refetch must not alarm over a balance
        // the user can still read, and a network blip on a money surface
        // must never read as "my earnings are gone".
        if (hasLoadedRef.current) {
          setIsError(false);
          setRefreshError(parsed.message);
          return;
        }
        show(parsed.message, 'error');
        setIsError(true);
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false);
          setRefreshing(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [currentUser?.id, show]);

  React.useEffect(() => {
    const cleanup = loadBalances();
    return cleanup;
  }, [loadBalances]);

  const handleRefresh = React.useCallback(() => {
    setRefreshing(true);
    // Silent: a non-silent load would flip isLoading and unmount the
    // ScrollView mid-pull, flashing the full skeleton over an
    // already-rendered earnings breakdown (useWalletData's handleRefresh).
    loadBalances(true);
  }, [loadBalances]);

  const handleBack = React.useCallback(() => {
    if (navigation.canGoBack()) {
      navigation.goBack();
      return;
    }
    navigation.navigate('Wallet');
  }, [navigation]);

  const handleWithdraw = React.useCallback(() => {
    haptics.tap();
    navigation.navigate('Withdraw');
  }, [navigation]);

  const handleTaxStatement = React.useCallback(() => {
    haptics.tap();
    navigation.navigate('SellerTaxStatement');
  }, [navigation]);

  const scrollBottomPadding = Math.max(insets.bottom, Space.md) + DockConstants.dualActionHeight;
  const hasEarnings =
    balances !== null &&
    (balances.pendingGbp > 0 || balances.availableGbp > 0 || balances.heldInReserveGbp > 0 ||
      balances.exceptionHeldGbp > 0);

  // The breakdown is a capped page (LIMIT 50) and the read states the true
  // counts beside it, which is why a seller with 60 held amounts is not shown
  // 50 of them as if that were the whole story. The total is the sum of the two
  // figures the backend states — never a count of what this page happens to hold.
  const shownRows = balances?.pendingBreakdown.length ?? 0;
  const totalHeldRows = (balances?.pendingOrderCount ?? 0) + (balances?.exceptionHeldCount ?? 0);
  const truncationNotice = shownRows > 0 && totalHeldRows > shownRows
    ? getSellerEarningsTruncationNotice(shownRows, totalHeldRows)
    : null;

  return (
    <FlagshipScreen
      header={
        <FlagshipHeader
          title={t('commerce:wallet.sellerEarnings')}
          onBack={handleBack}
        />
      }
      scrollEnabled={false}
    >
      {/* ── Status band — one notice at a time ──
          A failed background refresh never replaces the populated breakdown:
          the retained balances stay and the inline notice names the failure
          (loadBalances' refreshError channel — the useWalletData split). When
          the device is offline the notice says offline in the wallet family's
          copy — the cause — and while the failure stands it owns this band,
          so the passive offline banner is not stacked beneath it (WalletScreen's
          status band: offline wins, never both). */}
      {refreshError !== null ? (
        <SyncRetryBanner
          message={isOffline ? t('wallet.offline') : refreshError}
          onRetry={() => void handleRefresh()}
          retryLabel={t('common:buttons.retry')}
          telemetryContext="seller_earnings_balances"
          containerStyle={styles.refreshNotice}
        />
      ) : (
        <OfflineBanner onRetry={() => void handleRefresh()} />
      )}
      {isLoading ? (
        <CoOwnWalletBreakdownSkeleton />
      ) : isError ? (
        // Load channel only: isError is set when the balances read has never
        // succeeded for this identity, so nothing is on screen and the
        // full-screen canvas is the honest surface. A failed refresh keeps
        // the breakdown below and rides the inline notice instead.
        <CoOwnStateCanvas
          variant="error"
          subtitle={t('wallet.error')}
          actionLabel={t('common:buttons.retry')}
          // Explicit zero-arg call: AnimatedPressable invokes onPress with the
          // gesture event, which would land in `silent` as a truthy value.
          onAction={() => void loadBalances()}
        />
      ) : (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={[styles.content, { paddingBottom: scrollBottomPadding }]}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <AppRefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={colors.textSecondary} />
          }
        >
          {/* ── Hero: available balance — flat, no card ──
              One dominant object. The number IS the object.
              No card border, no chip, no decorative chrome. */}
          <View style={styles.heroBlock}>
            <Text style={[styles.heroEyebrow, { color: colors.textMuted }]}>
              {t('translation:sellerEarnings.available')}
            </Text>
            <Text style={[styles.heroValue, { color: colors.textPrimary }]}>
              {formatFromFiat(balances?.availableGbp ?? 0, 'GBP', { displayMode: 'fiat' })}
            </Text>
            {(balances?.availableGbp ?? 0) > 0 && (
              <Pressable
                style={({ pressed }) => [styles.withdrawRow, pressed && { opacity: 0.6 }]}
                onPress={handleWithdraw}
                accessibilityRole="button"
                accessibilityLabel={t('translation:sellerEarnings.a11y.withdrawAvailable')}
                accessibilityHint={t('translation:sellerEarnings.a11y.opensWithdrawFlow')}
              >
                <Text style={[styles.withdrawRowText, { color: colors.brand }]}>
                  {t('commerce:wallet.withdraw')}
                </Text>
                <AppIcon concept="chevron-right" size="sm" color="brand" decorative />
              </Pressable>
            )}
          </View>

          {/* ── Secondary balances — flat hairline rows, not a grid ──
              Per anti-AI design: no 3-column equal grid. Each balance is
              a flat row with a hairline divider. Only shown when non-zero. */}
          <View style={styles.secondaryBalances}>
            {(balances?.pendingGbp ?? 0) > 0 && (
              <View style={[styles.balanceRow, { borderBottomColor: colors.border }]}>
                <Text style={[styles.balanceLabel, { color: colors.textSecondary }]}>
                  {t('translation:sellerEarnings.pending')}
                </Text>
                <Text style={[styles.balanceValue, { color: colors.textPrimary }]}>
                  {formatFromFiat(balances!.pendingGbp, 'GBP', { displayMode: 'fiat' })}
                </Text>
              </View>
            )}
            {(balances?.heldInReserveGbp ?? 0) > 0 && (
              <View style={[styles.balanceRow, { borderBottomColor: colors.border }]}>
                <Text style={[styles.balanceLabel, { color: colors.textSecondary }]}>
                  {t('translation:sellerEarnings.inReserve')}
                </Text>
                <Text style={[styles.balanceValue, { color: colors.textPrimary }]}>
                  {formatFromFiat(balances!.heldInReserveGbp, 'GBP', { displayMode: 'fiat' })}
                </Text>
              </View>
            )}
            {/* Held by a delivery exception: neither available (no ledger credit
                exists yet) nor part of the pending release schedule (the order is
                not at paid/shipped/delivered). It was invisible here before — the
                read that lists held amounts dropped exactly those orders. */}
            {(balances?.exceptionHeldGbp ?? 0) > 0 && (
              <View style={[styles.balanceRow, { borderBottomColor: colors.warningBorder }]}>
                <Text style={[styles.balanceLabel, { color: colors.warningText }]}>
                  {getSellerEarningsExceptionHeldLabel()}
                </Text>
                <Text style={[styles.balanceValue, { color: colors.textPrimary }]}>
                  {formatFromFiat(balances!.exceptionHeldGbp, 'GBP', { displayMode: 'fiat' })}
                </Text>
              </View>
            )}
          </View>

          {/* ── Per-order release schedule ── */}
          <View style={styles.scheduleSection}>
            <Text style={[styles.scheduleTitle, { color: colors.textPrimary }]}>
              {t('translation:sellerEarnings.pendingReleaseSchedule')}
            </Text>

            {!hasEarnings || (balances?.pendingBreakdown.length ?? 0) === 0 ? (
              <View style={styles.emptyScheduleWrap}>
                <Text style={[styles.emptyScheduleText, { color: colors.textMuted }]}>
                  {t('translation:sellerEarnings.noPendingProceeds')}
                </Text>
              </View>
            ) : (
              <View style={styles.scheduleList}>
                {balances!.pendingBreakdown.map((item) => {
                  /* One line per held amount, and it says what the read stated:
                     holdReason and releaseWindowClosed, both produced inside the
                     same statement that listed the money and judged against that
                     statement's clock — the clock the escrow release sweep judges
                     with too. Nothing here compares a date to the phone's clock,
                     and nothing here infers a reason from an order status. */
                  const hold = resolveSellerEarningsHoldLine(item);
                  const title = item.listingTitle ?? t('translation:sellerEarnings.order');
                  const amount = formatFromFiat(item.amountGbp, 'GBP', { displayMode: 'fiat' });
                  const tone = hold.tone === 'alarm'
                    ? { border: colors.dangerBorder, meta: colors.dangerText, amount: colors.dangerText }
                    : hold.tone === 'warning'
                      ? { border: colors.warningBorder, meta: colors.warningText, amount: colors.textPrimary }
                      : { border: colors.border, meta: colors.textMuted, amount: colors.textPrimary };
                  return (
                    <View
                      key={item.orderId}
                      accessible
                      accessibilityLabel={`${title}, ${amount}, ${hold.text}`}
                      style={[styles.scheduleItem, { borderTopColor: tone.border }]}
                    >
                      <View style={styles.scheduleItemInfo}>
                        <Text
                          style={[styles.scheduleItemTitle, { color: colors.textPrimary }]}
                        >
                          {title}
                        </Text>
                        <Text style={[styles.scheduleItemMeta, { color: tone.meta }]}>
                          {hold.text}
                        </Text>
                      </View>
                      <Text style={[styles.scheduleItemAmount, { color: tone.amount }]}>
                        {amount}
                      </Text>
                    </View>
                  );
                })}
                {truncationNotice ? (
                  <Text style={[styles.scheduleTruncationNotice, { color: colors.textMuted }]}>
                    {truncationNotice}
                  </Text>
                ) : null}
              </View>
            )}
          </View>

          {/* ── Payout schedule — the other half of "when do I get paid" ──
              The release schedule above says when proceeds BECOME available;
              this says when available proceeds MOVE to the bank — the payout
              account's own schedule, the backend-computed next payout and the
              minimum the sweep enforces. Fail-closed: it renders nothing
              until the account read states a schedule. */}
          <PayoutScheduleSection userId={currentUser?.id} />

          {/* ── Annual tax statement — the year's money tape, stated once ──
              The commerce counterpart of the co-own statements surface:
              figures from the seller's own ledger over the UK tax year,
              CSV export, no advice and no thresholds. One flat row — the
              statement is a destination, not a dashboard widget. */}
          <View style={styles.taxStatementWrap}>
            <Pressable
              style={({ pressed }) => [
                styles.taxStatementRow,
                { borderTopColor: colors.border },
                pressed && { opacity: 0.6 },
              ]}
              onPress={handleTaxStatement}
              accessibilityRole="button"
              accessibilityLabel={tTaxStatement('entry')}
            >
              <Text style={[styles.taxStatementText, { color: colors.textPrimary }]}>
                {tTaxStatement('entry')}
              </Text>
              <AppIcon concept="chevron-right" size="sm" color="brand" decorative />
            </Pressable>
          </View>
        </ScrollView>
      )}
    </FlagshipScreen>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: Space.md,
    paddingTop: Space.md },

  // Inline refresh notice (WalletScreen's status-band geometry): inset to
  // the content's horizontal padding so it aligns with the balances below.
  refreshNotice: {
    marginHorizontal: Space.md,
    marginTop: Space.sm },

  // ── Hero — flat, no card ──
  heroBlock: {
    paddingVertical: Space.md },
  heroEyebrow: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    marginBottom: Space.xxs },
  heroValue: {
    fontSize: TypographyV2.priceHero.size,
    lineHeight: TypographyV2.priceHero.lineHeight,
    fontFamily: TypographyV2.priceHero.fontFamily,
    fontVariant: ['tabular-nums'] },
  withdrawRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxs,
    minHeight: Control.row,
    alignSelf: 'flex-start',
    paddingVertical: Space.sm,
    marginTop: Space.xs },
  withdrawRowText: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing },

  // ── Secondary balances — flat hairline rows ──
  secondaryBalances: {
    marginTop: Space.sm },
  balanceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Space.smPlus,
    borderBottomWidth: StyleSheet.hairlineWidth },
  balanceLabel: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily },
  balanceValue: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    fontVariant: ['tabular-nums'] },

  // ── Release schedule ──
  scheduleSection: {
    marginTop: Space.lg },
  scheduleTitle: {
    fontSize: TypographyV2.sectionTitle.size,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing,
    marginBottom: Space.sm },
  emptyScheduleWrap: {
    paddingVertical: Space.md },
  emptyScheduleText: {
    fontSize: TypographyV2.metaCopy.size,
    lineHeight: TypographyV2.metaCopy.lineHeight,
    fontFamily: TypographyV2.metaCopy.fontFamily,
    letterSpacing: TypographyV2.metaCopy.letterSpacing },
  scheduleList: {
    gap: 0 },
  scheduleItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingVertical: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth },
  scheduleItemInfo: {
    flex: 1,
    minWidth: 0,
    marginRight: Space.sm },
  scheduleItemTitle: {
    flexShrink: 1,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing },
  scheduleItemMeta: {
    flexShrink: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    marginTop: Space.xxs },
  scheduleItemAmount: {
    flexShrink: 1,
    maxWidth: '38%',
    fontSize: TypographyV2.priceList.size,
    lineHeight: TypographyV2.priceList.lineHeight,
    fontFamily: TypographyV2.priceList.fontFamily,
    letterSpacing: TypographyV2.priceList.letterSpacing,
    fontVariant: ['tabular-nums'] },
  // Sits below the list it describes. It is a count of what is not on screen, so
  // it is typeset as metadata, not as another row the reader might add up.
  scheduleTruncationNotice: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    paddingTop: Space.sm },

  // ── Tax statement entry — flat row, hairline top, 44pt target ──
  taxStatementWrap: {
    marginTop: Space.lg },
  taxStatementRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.sm,
    minHeight: Control.row,
    paddingVertical: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth },
  taxStatementText: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing } });

