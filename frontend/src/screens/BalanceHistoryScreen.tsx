import React, { useMemo, useState, useCallback, useEffect } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { useStore } from '../store/useStore';
import { useConnectivity } from '../hooks/useConnectivity';
import { listUserTransactions, UserTransaction } from '../services/commerceApi';
import { FlagshipScreen, FlagshipHeader, FlagshipState, SkeletonBlock, SkeletonTextLine } from '../components/flagship';
import { Control, Radius, Space } from '../theme/designTokens';
import { AppIcon } from '../components/common/AppIcon';
import { MAX_FONT_SCALE, TypographyV2 } from '../theme/typography.v2';
import { useScreenCaptureProtection } from '../platform/screenCapture';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { readerLocale } from '../utils/readerLocale';

const PAGE_SIZE = 50;

type Props = NativeStackScreenProps<RootStackParamList, 'BalanceHistory'>;

function formatDateLabel(createdAt: string): string {
  const d = new Date(createdAt);
  return d.toLocaleDateString(readerLocale(), { day: 'numeric', month: 'short' });
}

function iconForType(type: string, lineType: string): React.ComponentProps<typeof Ionicons>['name'] {
  if (lineType.includes('refund') || type === 'refund') return 'refresh-outline';
  if (lineType.includes('withdrawal') || type === 'withdrawal') return 'arrow-up-circle-outline';
  if (lineType.includes('seller_payable') || type === 'sale') return 'trending-up';
  if (lineType.includes('buyer_spend') || type === 'purchase') return 'bag-handle-outline';
  if (lineType.includes('payout') || type === 'payout') return 'cash-outline';
  return 'receipt-outline';
}

function colorForType(type: string, lineType: string, colors: ThemeColors) {
  if (lineType.includes('refund') || type === 'refund') return colors.textSecondary;
  if (lineType.includes('withdrawal') || type === 'withdrawal') return colors.dangerText;
  if (lineType.includes('seller_payable') || type === 'sale') return colors.successText;
  if (lineType.includes('buyer_spend') || type === 'purchase') return colors.textSecondary;
  if (lineType.includes('payout') || type === 'payout') return colors.brand;
  return colors.textMuted;
}

function labelForType(type: string, lineType: string): string {
  if (lineType.includes('refund') || type === 'refund') return 'Refund';
  if (lineType.includes('withdrawal') || type === 'withdrawal') return 'Withdrawal';
  if (lineType.includes('seller_payable') || type === 'sale') return 'Sale proceeds';
  if (lineType.includes('buyer_spend') || type === 'purchase') return 'Purchase';
  if (lineType.includes('payout') || type === 'payout') return 'Payout';
  return lineType.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function BalanceHistoryScreen({ navigation }: Props) {
  useScreenCaptureProtection();
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('stateCopy');
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { formatFromFiat } = useFormattedPrice();
  const currentUser = useStore((state) => state.currentUser);
  const { isOffline } = useConnectivity();
  const [transactions, setTransactions] = useState<UserTransaction[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isError, setIsError] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  // A failed page keeps `hasMore` and surfaces its own inline retry — the
  // same recovery grammar as WalletTransactionHistory. Clearing `hasMore`
  // here used to strand older pages behind a "Pull to retry" toast on a
  // screen that has no pull-to-refresh: a failure with no recovery.
  const [pageError, setPageError] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [offset, setOffset] = useState(0);

  const hydrate = useCallback(async () => {
    if (!currentUser?.id) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setIsError(false);
    setPageError(false);
    setOffset(0);
    setHasMore(true);
    try {
      const result = await listUserTransactions(currentUser.id, PAGE_SIZE, 0);
      setTransactions(result.items);
      setHasMore(result.items.length >= PAGE_SIZE);
    } catch {
      setIsError(true);
      setTransactions([]);
    } finally {
      setIsLoading(false);
    }
  }, [currentUser?.id]);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      if (!currentUser?.id) {
        setIsLoading(false);
        return;
      }
      setIsLoading(true);
      setIsError(false);
      setPageError(false);
      try {
        const result = await listUserTransactions(currentUser.id, PAGE_SIZE, 0);
        if (!cancelled) {
          setTransactions(result.items);
          setHasMore(result.items.length >= PAGE_SIZE);
        }
      } catch {
        if (!cancelled) {
          setIsError(true);
          setTransactions([]);
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    void run();
    return () => { cancelled = true; };
  }, [currentUser?.id]);

  const handleLoadMore = useCallback(async () => {
    if (isLoadingMore || !hasMore || !currentUser?.id) return;
    setIsLoadingMore(true);
    const nextOffset = offset + PAGE_SIZE;
    try {
      const result = await listUserTransactions(currentUser.id, PAGE_SIZE, nextOffset);
      setTransactions((prev) => [...prev, ...result.items]);
      setOffset(nextOffset);
      setHasMore(result.items.length >= PAGE_SIZE);
    } catch {
      // Keep `hasMore` and the loaded pages intact; surface an inline retry
      // footer instead of stranding older activity behind a toast that tells
      // the user to pull-to-refresh a screen that has no pull-to-refresh.
      setPageError(true);
    } finally {
      setIsLoadingMore(false);
    }
  }, [isLoadingMore, hasMore, offset, currentUser?.id]);

  // ── Net flow: total in minus total out across the loaded pages only.
  // The hero must not read as a lifetime aggregate — older transactions
  // may still be unpaginated (hasMore). ──
  const netFlow = useMemo(() => {
    return transactions.reduce((sum, tx) => {
      return sum + (tx.direction === 'credit' ? Math.abs(tx.amount) : -Math.abs(tx.amount));
    }, 0);
  }, [transactions]);

  return (
    <FlagshipScreen
      header={
        <FlagshipHeader
          title="Payout history"
          subtitle="Order ledger"
          onBack={() => navigation.goBack()}
        />
      }
    >
      {isLoading ? (
        // EBAY-011: the loading state is a same-slot skeleton matching the
        // ledger's final geometry (hero + ORDER LEDGER rows), not a spinner.
        <LedgerSkeleton />
      ) : isError ? (
        // The headline is the app-wide wording for a failed load or a lost connection, in the
        // user's language. Only the sentence under it is specific to this object - a balance
        // ledger - and that is in the catalogues too. This screen used to author its own English
        // for both, and its empty state described an order history while the header above it
        // names payouts.
        <FlagshipState
          variant={isOffline ? 'offline' : 'error'}
          subtitle={isOffline ? undefined : t('wallet.error')}
          actionLabel={t('common:buttons.retry')}
          onAction={hydrate}
        />
      ) : transactions.length === 0 ? (
        <FlagshipState
          variant="empty"
          icon="receipt-outline"
          subtitle={t('wallet.empty')}
        />
      ) : (
        <>
          {/* ── Net flow hero — flat, no card (replaces redundant count) ── */}
          <View style={styles.heroSection}>
            <Text style={[styles.heroLabel, { color: colors.textMuted }]}>Net — loaded activity</Text>
            <Text
              style={[
                styles.heroValue,
                { color: netFlow >= 0 ? colors.successText : colors.dangerText },
              ]}
              accessibilityLabel={`Net of loaded activity ${formatFromFiat(Math.abs(netFlow), 'GBP', { displayMode: 'fiat' })}`}
            >
              {netFlow >= 0 ? '+' : '-'}{formatFromFiat(Math.abs(netFlow), 'GBP', { displayMode: 'fiat' })}
            </Text>
            <Text style={[styles.heroSubtitle, { color: colors.textMuted }]}>
              {transactions.length} transaction{transactions.length === 1 ? '' : 's'}
            </Text>
          </View>

          {/* ── Flat transaction list — hairline separators, no card ── */}
          <View>
            <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>ORDER LEDGER</Text>
            {transactions.map((tx, idx) => (
              <View key={tx.id}>
                <View style={styles.txRow}>
                  <View style={styles.txIcon}>
                    <AppIcon name={iconForType(tx.type, tx.lineType)} size="sm" color={colorForType(tx.type, tx.lineType, colors)} decorative />
                  </View>
                  <View style={styles.txInfo}>
                    <Text style={styles.txLabel}>{labelForType(tx.type, tx.lineType)}</Text>
                    <Text style={styles.txDate}>{formatDateLabel(tx.createdAt)}</Text>
                  </View>
                  <Text style={[styles.txAmount, { color: tx.direction === 'credit' ? colors.successText : colors.textPrimary }]}>
                    {tx.direction === 'credit' ? '+' : '-'}{formatFromFiat(Math.abs(tx.amount), 'GBP', { displayMode: 'fiat' })}
                  </Text>
                </View>
                {idx < transactions.length - 1 && <View style={styles.separator} />}
              </View>
            ))}
            {hasMore && pageError ? (
              // Recovery grammar mirrors WalletTransactionHistory: a failed
              // page keeps `hasMore` and offers an inline retry in the same
              // footer slot, never a dead-end toast.
              <Pressable
                style={({ pressed }) => [styles.loadMoreBtn, pressed && styles.loadMoreBtnPressed]}
                onPress={() => { setPageError(false); void handleLoadMore(); }}
                accessibilityRole="button"
                accessibilityLabel={t('commerce:wallet.history.loadMoreRetryA11y')}
              >
                <Text style={[styles.loadMoreText, { color: colors.textPrimary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                  {t('commerce:wallet.history.loadMoreRetry')}
                </Text>
              </Pressable>
            ) : hasMore ? (
              <Pressable
                style={({ pressed }) => [styles.loadMoreBtn, pressed && styles.loadMoreBtnPressed]}
                onPress={() => void handleLoadMore()}
                disabled={isLoadingMore}
                accessibilityRole="button"
                accessibilityLabel={t('commerce:wallet.history.loadMoreA11y')}
                accessibilityState={{ disabled: isLoadingMore, busy: isLoadingMore }}
              >
                {isLoadingMore ? (
                  <Text style={[styles.loadMoreText, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                    {t('commerce:wallet.history.loadingMore')}
                  </Text>
                ) : (
                  <Text style={styles.loadMoreText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                    {t('commerce:wallet.history.loadMore')}
                  </Text>
                )}
              </Pressable>
            ) : null}
          </View>
        </>
      )}
    </FlagshipScreen>
  );
}

/** Transaction-type circle leading each row. Not an avatar rung (24/32/40/48);
 *  it is this row's own geometry — and the row hairline's inset follows it, the
 *  same divider-inset grammar as OrderLedgerRow's THUMB_SIZE. */
const TX_ICON_SIZE = 36;

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  // ── Net flow hero — flat, no card ──
  heroSection: {
    paddingHorizontal: Space.md,
    paddingTop: Space.md,
    paddingBottom: Space.sm },
  heroLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.label.letterSpacing,
    textTransform: 'uppercase' },
  heroValue: {
    fontSize: TypographyV2.priceHero.size,
    lineHeight: TypographyV2.priceHero.lineHeight,
    fontFamily: TypographyV2.priceHero.fontFamily,
    letterSpacing: TypographyV2.priceHero.letterSpacing,
    fontVariant: ['tabular-nums'],
    marginTop: Space.xs },
  heroSubtitle: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    marginTop: Space.xs },
  sectionLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.label.letterSpacing,
    textTransform: 'uppercase',
    paddingHorizontal: Space.md,
    paddingTop: Space.lg,
    paddingBottom: Space.sm },
  // ── Flat transaction rows — no card wrapper ──
  txRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Space.md,
    paddingVertical: Space.smPlus,
    minHeight: Control.row,
    gap: Space.smPlus },
  txIcon: {
    width: TX_ICON_SIZE,
    height: TX_ICON_SIZE,
    alignItems: 'center',
    justifyContent: 'center' },
  txInfo: {
    flex: 1,
    gap: Space.xxs },
  txLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    color: colors.textPrimary },
  txDate: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    color: colors.textMuted },
  txAmount: {
    fontSize: TypographyV2.priceList.size,
    lineHeight: TypographyV2.priceList.lineHeight,
    fontFamily: TypographyV2.priceList.fontFamily,
    letterSpacing: TypographyV2.priceList.letterSpacing,
    fontVariant: ['tabular-nums'],
    textAlign: 'right' },
  separator: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.borderSubtle,
    marginLeft: Space.md + TX_ICON_SIZE + Space.smPlus },
  loadMoreBtn: {
    alignItems: 'center',
    paddingVertical: Space.md,
    marginTop: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderSubtle },
  loadMoreBtnPressed: {
    opacity: 0.6 },
  loadMoreText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.brand,
    letterSpacing: TypographyV2.body.letterSpacing } });
}

// ── Ledger skeleton (EBAY-011 same-slot loading) ──
// Reserves the payout ledger's final geometry: the net-flow hero
// (label / priceHero value / meta subtitle), the ORDER LEDGER section label,
// and Control.row transaction rows (36pt icon slot + two meta lines +
// priceList amount) — the same paddings and line heights the live rows
// declare, so data landing causes no reflow.
function LedgerSkeleton() {
  return (
    <View>
      <View style={ledgerSkeletonStyles.hero}>
        <SkeletonTextLine width="34%" height={TypographyV2.meta.lineHeight} />
        <SkeletonTextLine
          width="46%"
          height={TypographyV2.priceHero.lineHeight}
          style={{ marginTop: Space.xs }}
        />
        <SkeletonTextLine
          width="26%"
          height={TypographyV2.meta.lineHeight}
          style={{ marginTop: Space.xs }}
        />
      </View>
      <View style={ledgerSkeletonStyles.sectionLabel}>
        <SkeletonTextLine width={112} height={TypographyV2.meta.lineHeight} />
      </View>
      {Array.from({ length: 6 }).map((_, i) => (
        <View key={i} style={ledgerSkeletonStyles.txRow}>
          <SkeletonBlock
            width={TX_ICON_SIZE}
            height={TX_ICON_SIZE}
            radius={Radius.sm}
          />
          <View style={ledgerSkeletonStyles.txInfo}>
            <SkeletonTextLine width="58%" height={TypographyV2.meta.lineHeight} />
            <SkeletonTextLine width="38%" height={TypographyV2.meta.lineHeight} />
          </View>
          <SkeletonTextLine width={64} height={TypographyV2.priceList.lineHeight} />
        </View>
      ))}
    </View>
  );
}

const ledgerSkeletonStyles = StyleSheet.create({
  hero: {
    paddingHorizontal: Space.md,
    paddingTop: Space.md,
    paddingBottom: Space.sm },
  sectionLabel: {
    paddingHorizontal: Space.md,
    paddingTop: Space.lg,
    paddingBottom: Space.sm },
  txRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Space.md,
    paddingVertical: Space.smPlus,
    minHeight: Control.row,
    gap: Space.smPlus },
  txInfo: {
    flex: 1,
    gap: Space.xxs },
});
