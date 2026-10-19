import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Control, HitSlop, Radius, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { IconSize } from '../../theme/iconTokens';
import { SkeletonBlock, SkeletonCircle, SkeletonTextLine } from '../flagship';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { CachedImage } from '../CachedImage';
import { AppButton } from '../ui/AppButton';
import { AppInput } from '../ui/AppInput';
import { BottomSheet } from '../BottomSheet';
import { ConfirmationSheet } from '../ConfirmationSheet';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { useHaptic } from '../../hooks/useHaptic';
import { useToast } from '../../context/ToastContext';
import { parseApiError } from '../../lib/apiClient';
import { fetchSellerInventoryTotals } from '../../services/sellerHubApi';
import {
  enableShopBoost,
  endShopBoost,
  fetchShopBoost,
  PROMOTION_MAX_DAILY_BUDGET_MINOR,
  PROMOTION_MIN_DAILY_BUDGET_MINOR,
  type ShopBoostEnrolment,
  type ShopBoostStatus,
} from '../../services/promotionsApi';

export interface ShopBoostSectionProps {
  /**
   * True while the host surface is on screen — the status fetch fires on
   * open (and re-open), never eagerly in the background. The GET runs the
   * backend's enrolment/settlement sweep first, so it is the freshest read
   * of boost state the API offers.
   */
  active: boolean;
  /**
   * Called after boost state changes (enabled / ended / reconciled on a
   * 409) so the host can refresh the promotions list — boost enrolments
   * are real listing_promotions rows that appear in it.
   */
  onChanged?: () => void;
  /** Opens the wallet so the seller can top up before boosting (402 path). */
  onOpenWallet?: () => void;
}

/** Integer counters from the payload — a malformed/partial value renders
 *  nothing rather than "NaN". */
function formatCount(n: number | null | undefined): string | null {
  return typeof n === 'number' && Number.isFinite(n) ? n.toLocaleString() : null;
}

/** The rollup is a glance, not the manage list — top enrolments by spend;
 *  the full per-promotion list sits below this section. */
const ROLLUP_ROW_CAP = 5;

/**
 * ShopBoostSection — the whole-shop Sponsored toggle (Depop parity, W28-D
 * backend). Web mirror: web/src/components/seller/promotions/ShopBoostSection.
 *
 * One control boosts every live listing under one per-listing daily budget
 * and auto-boosts listings published while it's on (enforced by the backend
 * enrolment sweep, not a client flag). The billing model is unchanged —
 * each boosted listing bills its own flat daily fee from the payable
 * balance — so the copy states the cost honestly: per-listing fee × boosted
 * count, "up to £X/day". No fee-on-sale implication, ever.
 *
 * Self-contained: fetches GET /seller/shop-boost when `active` flips on,
 * owns the enable/end sheets, and notifies the host via `onChanged` so the
 * promotions list (which now contains the boost's enrolment rows) refetches.
 */
export function ShopBoostSection({
  active,
  onChanged,
  onOpenWallet,
}: ShopBoostSectionProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { formatFromFiat } = useFormattedPrice();
  const haptic = useHaptic();
  const { show } = useToast();

  // `undefined` = never loaded (skeleton); `null` = loaded, no active boost.
  const [boost, setBoost] = useState<ShopBoostStatus | null | undefined>(undefined);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [enableOpen, setEnableOpen] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [listingsOpen, setListingsOpen] = useState(false);
  const [budgetText, setBudgetText] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  // True when the last enable failure was the 402 balance gate — the sheet
  // then offers the wallet escape hatch.
  const [insufficientBalance, setInsufficientBalance] = useState(false);
  // Uncapped active-listing count for the honest "up to £X/day" estimate —
  // fetched lazily when the enable sheet opens. `null` = unknown (fetch
  // pending/failed), in which case the estimate line is simply omitted.
  const [liveListingsCount, setLiveListingsCount] = useState<number | null>(null);
  // Ref (not state) keeps `load` referentially stable — an unstable callback
  // in the `active` effect would re-fetch on every boost update.
  const hasLoadedRef = useRef(false);

  const load = useCallback(async () => {
    try {
      const status = await fetchShopBoost();
      hasLoadedRef.current = true;
      setBoost(status);
      setLoadError(null);
    } catch (err) {
      // A failed refresh never masks known state — only a first-load
      // failure renders the error row.
      if (!hasLoadedRef.current) {
        setLoadError(parseApiError(err, 'Could not load Boost shop.').message);
      }
    }
  }, []);

  useEffect(() => {
    if (active) void load();
  }, [active, load]);

  // ── Enable form ──────────────────────────────────────────────────────────
  const openEnable = useCallback(() => {
    haptic.medium();
    setBudgetText('');
    setFormError(null);
    setInsufficientBalance(false);
    setEnableOpen(true);
    // Pre-fetch the live-listing count for the honest total estimate — the
    // same uncapped server count the inventory tabs quote. Unknown stays
    // unknown; the estimate line is never fabricated.
    setLiveListingsCount(null);
    fetchSellerInventoryTotals()
      .then((totals) => {
        if (Number.isFinite(totals.active)) setLiveListingsCount(totals.active);
      })
      .catch(() => {});
  }, [haptic]);

  const dailyBudgetMinor = useMemo(() => {
    const n = Number(budgetText.trim());
    if (!Number.isFinite(n) || n <= 0) return null;
    return Math.round(n * 100);
  }, [budgetText]);

  const budgetError = useMemo(() => {
    if (budgetText.trim().length === 0) return 'Enter a daily budget.';
    if (dailyBudgetMinor === null) return 'Enter a valid amount in pounds.';
    if (dailyBudgetMinor < PROMOTION_MIN_DAILY_BUDGET_MINOR) {
      return `Minimum ${formatFromFiat(PROMOTION_MIN_DAILY_BUDGET_MINOR / 100, 'GBP')} per listing, per day.`;
    }
    if (dailyBudgetMinor > PROMOTION_MAX_DAILY_BUDGET_MINOR) {
      return `Maximum ${formatFromFiat(PROMOTION_MAX_DAILY_BUDGET_MINOR / 100, 'GBP')} per listing, per day.`;
    }
    return null;
  }, [budgetText, dailyBudgetMinor, formatFromFiat]);

  const budgetValid = dailyBudgetMinor !== null && budgetError === null;
  // The real ceiling: per-listing fee × the seller's live listings (the same
  // listing set the enrolment sweep covers). Omitted when either side is
  // unknown — never an estimate the server can't back.
  const estimatedDailyTotalMinor =
    budgetValid && liveListingsCount !== null && liveListingsCount > 0 && dailyBudgetMinor !== null
      ? liveListingsCount * dailyBudgetMinor
      : null;

  const handleEnable = useCallback(async () => {
    if (dailyBudgetMinor === null || !budgetValid || pending) return;
    setPending(true);
    setFormError(null);
    setInsufficientBalance(false);
    try {
      const result = await enableShopBoost({
        perListingDailyBudgetMinor: dailyBudgetMinor,
      });
      // The response carries the full rollup — set it directly rather than
      // re-reading.
      setBoost(result.shopBoost);
      setEnableOpen(false);
      haptic.success();
      show('Boost shop on — every live listing is sponsored', 'success');
      onChanged?.();
    } catch (err) {
      const parsed = parseApiError(err, 'Could not turn on Boost shop — try again');
      if (parsed.status === 409 || parsed.code === 'SHOP_BOOST_ALREADY_ACTIVE') {
        // Already on — a concurrent enable (or a retry after a dropped
        // connection) won. Not an error: reconcile to the server's state
        // and say so.
        setEnableOpen(false);
        await load();
        show(parsed.message, 'info');
        onChanged?.();
      } else {
        haptic.error();
        // 402 carries the balance copy verbatim — the seller reads the real
        // reason, never a generic failure.
        setInsufficientBalance(
          parsed.status === 402 || parsed.code === 'INSUFFICIENT_BALANCE',
        );
        setFormError(parsed.message);
      }
    } finally {
      setPending(false);
    }
  }, [dailyBudgetMinor, budgetValid, pending, haptic, show, load, onChanged]);

  const handleEnd = useCallback(async () => {
    if (pending) return;
    setConfirmEnd(false);
    setPending(true);
    try {
      await endShopBoost();
      setBoost(null);
      haptic.success();
      show('Boost shop off — boosted listings left Sponsored placements', 'success');
      onChanged?.();
    } catch (err) {
      const parsed = parseApiError(err, 'Could not turn off Boost shop — try again');
      if (parsed.status === 404 || parsed.code === 'NO_ACTIVE_BOOST') {
        // Already off elsewhere — refresh so the row agrees with the server.
        await load();
        show(parsed.message, 'info');
        onChanged?.();
      } else {
        haptic.error();
        show(parsed.message, 'error');
      }
    } finally {
      setPending(false);
    }
  }, [pending, haptic, show, load, onChanged]);

  // ── Section body ─────────────────────────────────────────────────────────

  // Loading — slim row skeleton; the host surface owns the big states.
  if (boost === undefined && loadError === null) {
    return (
      <View
        style={styles.section}
        accessible
        accessibilityLabel="Loading Boost shop"
        accessibilityState={{ busy: true }}
      >
        <View style={styles.skeletonRow}>
          <SkeletonCircle size={IconSize.md} />
          <SkeletonTextLine width={160} />
          <View style={styles.skeletonTrail}>
            <SkeletonBlock width={88} height={36} />
          </View>
        </View>
      </View>
    );
  }

  const isOn = boost != null;

  // Status line — every figure traces to a real payload field: boosted
  // count, per-listing fee, committed daily ceiling ("up to £X/day").
  let statusCopy: string | null = null;
  let spendCopy: string | null = null;
  if (isOn && boost) {
    const boosted = formatCount(boost.boostedListings);
    if (boosted !== null) {
      statusCopy = `${boosted} ${
        boost.boostedListings === 1 ? 'listing' : 'listings'
      } boosted · ${formatFromFiat(boost.perListingDailyBudgetGbp, 'GBP')}/day each · up to ${formatFromFiat(boost.dailyTotalGbp, 'GBP')}/day`;
    }
    const parts: string[] = [];
    const chargedToday = formatCount(boost.chargedTodayMinor);
    const totalSpend = formatCount(boost.totalSpendMinor);
    const impressions = formatCount(boost.impressions);
    const clicks = formatCount(boost.clicks);
    if (chargedToday !== null) {
      parts.push(`${formatFromFiat(boost.chargedTodayMinor / 100, 'GBP')} charged today`);
    }
    if (totalSpend !== null) {
      parts.push(`${formatFromFiat(boost.totalSpendGbp, 'GBP')} all time`);
    }
    if (impressions !== null) parts.push(`${impressions} impressions`);
    if (clicks !== null) parts.push(`${clicks} taps`);
    const exhausted = formatCount(boost.exhaustedListings);
    if (boost.exhaustedListings > 0 && exhausted !== null) {
      parts.push(`${exhausted} stopped — balance ran out`);
    }
    spendCopy = parts.length > 0 ? parts.join(' · ') : null;
  }

  /** Spend line for one enrolment row — every figure is real posted state;
   *  a non-active enrolment says so in the same quiet grammar (web parity). */
  const enrolmentSpendCopy = (e: ShopBoostEnrolment): string => {
    const parts = [`Spent ${formatFromFiat(e.totalSpendMinor / 100, 'GBP')}`];
    if (e.spendTodayMinor > 0) {
      parts.push(`${formatFromFiat(e.spendTodayMinor / 100, 'GBP')} today`);
    }
    if (e.status === 'paused') parts.push('Paused');
    else if (e.status === 'exhausted') parts.push('Stopped — balance ran out');
    else if (e.status === 'ended') parts.push('Ended');
    return parts.join(' · ');
  };

  return (
    <View style={styles.section} accessibilityLabel="Boost shop">
      <View style={styles.row}>
        <AppIcon
          name="trending"
          size={IconSize.md}
          color="textSecondary"
          opticalCenter
          accessible={false}
          style={styles.icon}
        />
        <View style={styles.body}>
          <View style={styles.titleRow}>
            <Text style={styles.title}>Boost shop</Text>
            {isOn ? (
              <Text style={[styles.onText, { color: colors.successText }]}>On</Text>
            ) : null}
          </View>
          {loadError !== null ? (
            <Text style={styles.mutedCopy} numberOfLines={2}>
              {loadError}
            </Text>
          ) : isOn ? (
            <>
              {statusCopy ? (
                <Text style={styles.statusCopy} numberOfLines={3}>
                  {statusCopy}
                </Text>
              ) : null}
              {spendCopy ? (
                <Text style={styles.mutedCopy} numberOfLines={3}>
                  {spendCopy}
                </Text>
              ) : null}
              <Text style={styles.mutedCopy} numberOfLines={2}>
                New listings you publish are boosted automatically while this is on.
              </Text>
              {/* Per-listing rollup — which listings are boosted and what
                  each has cost. `enrolments` absent on a pre-breakdown
                  payload renders nothing, not a fabricated empty state. */}
              {boost.enrolments !== undefined ? (
                boost.enrolments.length === 0 ? (
                  <Text style={styles.mutedCopy} numberOfLines={2}>
                    No live listings enrolled
                  </Text>
                ) : (
                  <View style={styles.rollup}>
                    <AnimatedPressable
                      onPress={() => {
                        haptic.light();
                        setListingsOpen((v) => !v);
                      }}
                      hitSlop={{ top: HitSlop.around(IconSize.sm), bottom: HitSlop.around(IconSize.sm), left: 8, right: 8 }}
                      scaleValue={0.97}
                      hapticFeedback="none"
                      accessibilityRole="button"
                      accessibilityState={{ expanded: listingsOpen }}
                      accessibilityLabel={`Boosted listings, ${boost.enrolments.length}`}
                      style={styles.disclosureRow}
                    >
                      <Text style={styles.title}>Listings</Text>
                      <Text style={[styles.mutedCopy, styles.disclosureCount]}>
                        {boost.enrolments.length}
                      </Text>
                      <AppIcon
                        name={listingsOpen ? 'chevron-up' : 'chevron-down'}
                        size={IconSize.sm}
                        color="textMuted"
                        accessible={false}
                      />
                    </AnimatedPressable>
                    {listingsOpen ? (
                      <View>
                        {boost.enrolments.slice(0, ROLLUP_ROW_CAP).map((e, i, shown) => (
                          <View
                            key={e.listingId}
                            style={[
                              styles.enrolRow,
                              i < shown.length - 1 && styles.enrolRowBorder,
                            ]}
                          >
                            {e.thumb ? (
                              <CachedImage
                                uri={e.thumb}
                                style={styles.enrolThumb}
                                containerStyle={styles.enrolThumbWrap}
                                contentFit="cover"
                              />
                            ) : (
                              <View style={[styles.enrolThumbWrap, styles.enrolThumbFallback]}>
                                <AppIcon
                                  name="image"
                                  size={IconSize.sm}
                                  color="textMuted"
                                  opticalCenter
                                  accessible={false}
                                />
                              </View>
                            )}
                            <View style={styles.enrolBody}>
                              <Text style={styles.enrolTitle} numberOfLines={1}>
                                {e.title ?? 'Listing'}
                              </Text>
                              <Text style={styles.mutedCopy} numberOfLines={2}>
                                {enrolmentSpendCopy(e)}
                              </Text>
                            </View>
                          </View>
                        ))}
                        {boost.enrolments.length > ROLLUP_ROW_CAP ? (
                          <Text style={[styles.mutedCopy, styles.enrolMore]}>
                            +{boost.enrolments.length - ROLLUP_ROW_CAP} more
                          </Text>
                        ) : null}
                      </View>
                    ) : null}
                  </View>
                )
              ) : null}
            </>
          ) : (
            <Text style={styles.statusCopy}>
              Put every live listing into Sponsored placements at one daily
              budget per listing — new listings are boosted automatically while
              it’s on.
            </Text>
          )}
        </View>
        {loadError !== null ? (
          <AnimatedPressable
            onPress={() => {
              haptic.light();
              setLoadError(null);
              setBoost(undefined);
              void load();
            }}
            hitSlop={8}
            scaleValue={0.97}
            hapticFeedback="none"
            accessibilityRole="button"
            accessibilityLabel="Retry loading Boost shop"
            style={styles.retryAction}
          >
            <Text style={[styles.retryText, { color: colors.brand }]}>Try again</Text>
          </AnimatedPressable>
        ) : isOn ? (
          <AppButton
            title="Turn off"
            variant="ghost"
            size="sm"
            disabled={pending}
            onPress={() => setConfirmEnd(true)}
            accessibilityLabel="Turn off Boost shop"
            accessibilityHint="Ends boosting on every listing"
            style={styles.action}
          />
        ) : (
          <AppButton
            title="Turn on"
            variant="primary"
            size="sm"
            disabled={pending}
            onPress={openEnable}
            accessibilityLabel="Turn on Boost shop"
            accessibilityHint="Boosts every live listing at one daily budget"
            style={styles.action}
          />
        )}
      </View>
      {pending ? (
        <ActivityIndicator
          size="small"
          color={colors.textMuted}
          style={styles.pending}
        />
      ) : null}

      {/* Enable — set the per-listing daily budget with the honest total. */}
      <BottomSheet
        visible={enableOpen}
        onDismiss={() => {
          if (!pending) setEnableOpen(false);
        }}
        variant="form"
        snapPoint={0.6}
      >
        <View style={styles.sheetBody}>
          <Text style={styles.sheetTitle} accessibilityRole="header">
            Boost shop
          </Text>
          <Text style={styles.sheetCopy}>
            Every live listing enters a Sponsored placement at the same flat
            daily fee, debited from your payable balance once a day. Listings
            you publish later are boosted automatically while it’s on.
          </Text>
          <AppInput
            label="Daily budget per listing"
            value={budgetText}
            onChangeText={(text) => {
              setBudgetText(text.replace(/[^0-9.]/g, ''));
              setFormError(null);
              setInsufficientBalance(false);
            }}
            keyboardType="decimal-pad"
            appearance="filled"
            prefix={<Text style={styles.currencyPrefix}>£</Text>}
            placeholder="1.00"
            errorText={
              budgetText.trim().length > 0 ? budgetError ?? undefined : undefined
            }
            helperText={
              budgetError === null
                ? `${formatFromFiat(PROMOTION_MIN_DAILY_BUDGET_MINOR / 100, 'GBP')}–${formatFromFiat(PROMOTION_MAX_DAILY_BUDGET_MINOR / 100, 'GBP')} per listing, per day`
                : undefined
            }
            accessibilityLabel="Daily budget per listing in pounds"
          />
          {estimatedDailyTotalMinor !== null && liveListingsCount !== null ? (
            <Text style={styles.estimateLine}>
              {liveListingsCount} live{' '}
              {liveListingsCount === 1 ? 'listing' : 'listings'} — up to{' '}
              {formatFromFiat(estimatedDailyTotalMinor / 100, 'GBP')}/day total
            </Text>
          ) : null}
          <Text style={styles.sheetNote}>
            A listing your balance can’t cover stops itself rather than serving
            free — you can top up and resume it anytime.
          </Text>
          {formError ? (
            <Text style={styles.formError} accessibilityLiveRegion="polite">
              {formError}
            </Text>
          ) : null}
          <View style={styles.sheetFooter}>
            <AppButton
              title={pending ? 'Turning on…' : 'Turn on Boost shop'}
              onPress={() => void handleEnable()}
              disabled={!budgetValid || pending}
              loading={pending}
              variant="primary"
              size="lg"
              accessibilityLabel="Turn on Boost shop"
              accessibilityHint="Charges each boosted listing the daily fee from your balance"
            />
            {insufficientBalance && onOpenWallet ? (
              <AppButton
                title="Top up in Wallet"
                onPress={onOpenWallet}
                variant="ghost"
                size="md"
                accessibilityLabel="Open wallet to top up your balance"
                accessibilityHint="Leaves Boost shop setup and opens your wallet"
              />
            ) : null}
            <AppButton
              title="Cancel"
              onPress={() => setEnableOpen(false)}
              variant="ghost"
              size="md"
              disabled={pending}
              accessibilityLabel="Cancel"
              accessibilityHint="Dismisses without turning on Boost shop"
            />
          </View>
        </View>
      </BottomSheet>

      {/* End — every enrolment ends, nothing further is billed. */}
      <ConfirmationSheet
        visible={confirmEnd}
        onDismiss={() => setConfirmEnd(false)}
        title="Turn off Boost shop?"
        message={
          boost
            ? `${formatCount(boost.boostedListings) ?? '0'} boosted ${
                boost.boostedListings === 1 ? 'listing leaves' : 'listings leave'
              } Sponsored placements and no further daily fees post. Spend already charged stays on your ledger.`
            : undefined
        }
        confirmLabel="Turn off"
        cancelLabel="Keep it on"
        variant="danger"
        onConfirm={() => void handleEnd()}
      />
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    // Flat section — hairlines + text hierarchy only, no card chrome.
    section: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm + 2,
      marginBottom: Space.xs },
    skeletonRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm },
    skeletonTrail: {
      marginLeft: 'auto' },
    row: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: Space.sm },
    icon: {
      marginTop: Space.xxs },
    body: {
      flex: 1,
      gap: Space.xs / 2,
      minWidth: 0 },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs },
    title: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      letterSpacing: TypographyV2.body.letterSpacing,
      color: colors.textPrimary },
    onText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing },
    statusCopy: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      letterSpacing: TypographyV2.body.letterSpacing,
      lineHeight: TypographyV2.body.lineHeight,
      color: colors.textSecondary,
      fontVariant: ['tabular-nums'] },
    mutedCopy: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      lineHeight: TypographyV2.meta.lineHeight,
      color: colors.textMuted,
      fontVariant: ['tabular-nums'] },
    action: {
      flexShrink: 0 },
    retryAction: {
      minHeight: Control.row,
      justifyContent: 'center',
      paddingHorizontal: Space.xs },
    retryText: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily },
    pending: {
      alignSelf: 'flex-end',
      marginTop: Space.xs },
    // Per-listing rollup — same flat grammar as the section: hairline-
    // separated rows, thumb + title + quiet spend line, no new chrome.
    rollup: {
      marginTop: Space.xs / 2 },
    disclosureRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      minHeight: Control.row },
    disclosureCount: {
      marginRight: 'auto' },
    enrolRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingVertical: Space.sm + 2 },
    enrolRowBorder: {
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border },
    enrolThumbWrap: {
      width: Space.xxl,
      height: Space.xxl,
      borderRadius: Radius.md,
      overflow: 'hidden' },
    enrolThumb: {
      width: Space.xxl,
      height: Space.xxl },
    enrolThumbFallback: {
      backgroundColor: colors.surfaceAlt,
      alignItems: 'center',
      justifyContent: 'center' },
    enrolBody: {
      flex: 1,
      gap: Space.xs / 2,
      minWidth: 0 },
    enrolTitle: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      letterSpacing: TypographyV2.body.letterSpacing,
      color: colors.textPrimary },
    enrolMore: {
      paddingVertical: Space.sm + 2 },
    sheetBody: {
      flex: 1,
      paddingTop: Space.xs },
    sheetTitle: {
      fontSize: TypographyV2.sectionTitle.size,
      lineHeight: TypographyV2.sectionTitle.lineHeight,
      fontFamily: TypographyV2.sectionTitle.fontFamily,
      letterSpacing: TypographyV2.sectionTitle.letterSpacing,
      color: colors.textPrimary },
    sheetCopy: {
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
      fontFamily: TypographyV2.body.fontFamily,
      letterSpacing: TypographyV2.body.letterSpacing,
      color: colors.textSecondary,
      marginTop: Space.xs,
      marginBottom: Space.md },
    currencyPrefix: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textSecondary },
    estimateLine: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      letterSpacing: TypographyV2.body.letterSpacing,
      lineHeight: TypographyV2.body.lineHeight,
      color: colors.textPrimary,
      fontVariant: ['tabular-nums'],
      marginTop: Space.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
      paddingTop: Space.sm },
    sheetNote: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textMuted,
      marginTop: Space.sm },
    formError: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.dangerText,
      marginTop: Space.xs },
    sheetFooter: {
      marginTop: Space.md,
      gap: Space.sm },
  });
