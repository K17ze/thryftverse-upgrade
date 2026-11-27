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
import { parseApiError } from '../lib/apiClient';
import { haptics } from '../utils/haptics';
import { useScreenCaptureProtection } from '../platform/screenCapture';
import { OfflineBanner } from '../components/OfflineBanner';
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
  const insets = useSafeAreaInsets();
  const currentUser = useStore((state) => state.currentUser);
  const { formatFromFiat } = useFormattedPrice();
  const { show } = useToast();

  const [balances, setBalances] = React.useState<SellerBalances | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [isError, setIsError] = React.useState(false);
  const [refreshing, setRefreshing] = React.useState(false);

  const loadBalances = React.useCallback(() => {
    if (!currentUser?.id) {
      setIsLoading(false);
      return;
    }
    let cancelled = false;
    setIsLoading(true);
    setIsError(false);

    getSellerWalletBalances(currentUser.id)
      .then((sellerWallet) => {
        if (cancelled) return;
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
    loadBalances();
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
      <OfflineBanner onRetry={() => void handleRefresh()} />
      {isLoading ? (
        <CoOwnWalletBreakdownSkeleton />
      ) : isError ? (
        <CoOwnStateCanvas
          variant="error"
          subtitle={t('wallet.error')}
          actionLabel={t('common:buttons.retry')}
          onAction={loadBalances}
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
        </ScrollView>
      )}
    </FlagshipScreen>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: Space.md,
    paddingTop: Space.md },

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
    paddingTop: Space.sm } });

