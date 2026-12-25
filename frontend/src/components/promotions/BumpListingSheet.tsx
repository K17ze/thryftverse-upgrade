import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { BottomSheet } from '../BottomSheet';
import { CachedImage } from '../CachedImage';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { AppButton } from '../ui/AppButton';
import { AppSegmentControl } from '../ui/AppSegmentControl';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Radius, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { useStore } from '../../store/useStore';
import { parseApiError } from '../../lib/apiClient';
import { getSellerWalletBalances } from '../../services/walletApi';
import type { ListingApiItem } from '../../services/listingsApi';
import {
  createListingBump,
  fetchListingBumpState,
  type BumpDurationDays,
  type BumpPricingRow,
  type ListingBumpState,
} from '../../services/listingBumpsApi';
import { createStableId } from '../../utils/createStableId';

/** Server-stamped ISO date → "12 Mar, 14:05"; falls back to the raw string. */
function formatMoment(iso: string): string {
  const d = new Date(iso);
  return isNaN(d.getTime())
    ? iso
    : d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export interface BumpListingSheetProps {
  visible: boolean;
  /** The listing being bumped (must be the seller's own active listing). */
  listing: ListingApiItem | null;
  /** Called after a bump is successfully created (or replayed). */
  onCreated?: () => void;
  /** Opens the wallet so the seller can top up before bumping. */
  onOpenWallet?: () => void;
  onDismiss: () => void;
}

/**
 * BumpListingSheet — the one-off paid re-surfacing action (migration 423),
 * the counterpart of PromoteListingSheet.
 *
 * Truthful copy (AGENTS.md §11): the sheet tells the seller exactly what the
 * money buys — the listing goes back to the top of the discovery feed for a
 * fixed window, with a visible "Bumped" marker, charged once from their
 * balance. It never promises a sale, a rank, or reach it cannot evidence.
 * The fee table comes from the server; the submit carries an idempotency key
 * so a retried tap can never double-charge.
 */
export function BumpListingSheet({
  visible,
  listing,
  onCreated,
  onOpenWallet,
  onDismiss,
}: BumpListingSheetProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { formatFromFiat } = useFormattedPrice();
  const currentUser = useStore((s) => s.currentUser);

  const [pricing, setPricing] = useState<BumpPricingRow[]>([]);
  const [activeBump, setActiveBump] = useState<ListingBumpState | null>(null);
  const [duration, setDuration] = useState<BumpDurationDays>(7);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [succeeded, setSucceeded] = useState(false);
  const [createdBump, setCreatedBump] = useState<ListingBumpState | null>(null);
  const [balanceMinor, setBalanceMinor] = useState<number | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState(() => createStableId('bump'));

  useEffect(() => {
    if (!visible) return;
    setPricing([]);
    setActiveBump(null);
    setDuration(7);
    setLoading(false);
    setSubmitting(false);
    setFormError(null);
    setSucceeded(false);
    setCreatedBump(null);
    setBalanceMinor(null);
    setIdempotencyKey(createStableId('bump'));

    let cancelled = false;
    const uid = currentUser?.id;
    const listingId = listing?.id;
    if (listingId) {
      setLoading(true);
      // The fee table AND the live-bump state ride the same owner-gated read
      // — the sheet never hardcodes a price and never offers a bump the
      // server would refuse.
      fetchListingBumpState(listingId)
        .then((res) => {
          if (cancelled) return;
          setPricing(res.pricing ?? []);
          setActiveBump(res.active ?? null);
          const preferred = (res.pricing ?? []).find((p) => p.durationDays === 7);
          if (preferred) setDuration(preferred.durationDays);
        })
        .catch(() => {
          // State unavailable — the form stays empty and the submit disabled;
          // the server remains the gate on retry.
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }
    if (uid) {
      getSellerWalletBalances(uid)
        .then((res) => {
          // A partial wallet payload must not poison the affordability gate
          // with NaN — leave the balance unknown instead.
          if (!cancelled && Number.isFinite(res.balances.availableGbp)) {
            setBalanceMinor(Math.round(res.balances.availableGbp * 100));
          }
        })
        .catch(() => {
          // Balance unknown — leave it unset; the server remains the gate.
        });
    }
    return () => {
      cancelled = true;
    };
  }, [visible, currentUser?.id, listing?.id]);

  const selectedPrice = useMemo(
    () => pricing.find((p) => p.durationDays === duration) ?? null,
    [pricing, duration],
  );

  const priceLabel = selectedPrice
    ? formatFromFiat(selectedPrice.priceMinor / 100, 'GBP')
    : null;

  // Balance gate — only blocks when the balance is actually known and too
  // low; an unknown balance never disables submit (server stays the gate).
  const insufficientBalance =
    balanceMinor !== null &&
    selectedPrice !== null &&
    selectedPrice.priceMinor > balanceMinor;

  const canSubmit =
    Boolean(listing) &&
    !loading &&
    !submitting &&
    selectedPrice !== null &&
    !activeBump &&
    !insufficientBalance;

  const handleSubmit = async () => {
    if (!listing || !selectedPrice || activeBump || insufficientBalance) return;
    setSubmitting(true);
    setFormError(null);
    try {
      const result = await createListingBump({
        listingId: listing.id,
        durationDays: selectedPrice.durationDays,
        idempotencyKey,
      });
      setCreatedBump(result.bump ?? null);
      setSucceeded(true);
      onCreated?.();
    } catch (error) {
      const parsed = parseApiError(error, "Couldn't start the bump.");
      setFormError(parsed.message);
    } finally {
      setSubmitting(false);
    }
  };

  const listingAnchor = listing ? (
    <View style={styles.listingRow}>
      {listing.images[0] ? (
        <CachedImage
          uri={listing.images[0]}
          style={styles.listingThumb}
          containerStyle={styles.listingThumbWrap}
          contentFit="cover"
        />
      ) : (
        <View style={[styles.listingThumbWrap, styles.listingThumbFallback]}>
          <AppIcon name="image" size={IconSize.sm} color="textMuted" opticalCenter accessible={false} />
        </View>
      )}
      <View style={styles.listingRowBody}>
        <Text style={styles.listingTitle} numberOfLines={1}>{listing.title}</Text>
        {Number.isFinite(listing.priceGbp) ? (
          <Text style={styles.listingPrice}>{formatFromFiat(listing.priceGbp, 'GBP')}</Text>
        ) : null}
      </View>
    </View>
  ) : null;

  const durationOptions = useMemo(
    () =>
      pricing.map((p) => ({
        value: String(p.durationDays),
        label: `${p.durationDays} ${p.durationDays === 1 ? 'day' : 'days'}`,
      })),
    [pricing],
  );

  return (
    <BottomSheet visible={visible} onDismiss={onDismiss} variant="form" snapPoint={0.6}>
      <View style={styles.container}>
        {succeeded ? (
          <>
            <Text style={styles.title} accessibilityRole="header">
              Bumped to the top
            </Text>
            {listingAnchor}
            <Text style={styles.subtitle}>
              {listing?.title ?? 'This listing'} now leads the discovery feed
              {createdBump?.expiresAt
                ? ` until ${formatMoment(createdBump.expiresAt)}`
                : ' for its window'}. Buyers see a “Bumped” marker for exactly
              that window. Charged once: {createdBump
                ? formatFromFiat(createdBump.priceMinor / 100, 'GBP')
                : priceLabel ?? 'the fee'}.
            </Text>
            <View style={styles.footer}>
              <AppButton
                title="Done"
                onPress={onDismiss}
                variant="primary"
                size="lg"
                accessibilityLabel="Close bump confirmation"
              />
            </View>
          </>
        ) : activeBump ? (
          <>
            <Text style={styles.title} accessibilityRole="header">
              Already bumped
            </Text>
            {listingAnchor}
            <Text style={styles.subtitle}>
              This listing is already at the top of the feed until{' '}
              {formatMoment(activeBump.expiresAt)}. The marker and the boost end
              together — bump again after it expires.
            </Text>
            <View style={styles.footer}>
              <AppButton
                title="Close"
                onPress={onDismiss}
                variant="primary"
                size="lg"
                accessibilityLabel="Close"
              />
            </View>
          </>
        ) : (
          <>
            <Text style={styles.title} accessibilityRole="header">
              Bump to the top
            </Text>
            {listingAnchor}
            <Text style={styles.subtitle}>
              Your listing goes back to the top of the discovery feed for a
              fixed window, with a visible “Bumped” marker. Charged once from
              your balance — no daily fee, no auto-renew.
            </Text>

            {balanceMinor !== null ? (
              <View style={styles.balanceRow}>
                <Text style={styles.balanceLabel}>Available balance</Text>
                <Text
                  style={[
                    styles.balanceValue,
                    insufficientBalance ? { color: colors.dangerText } : null,
                  ]}
                >
                  {formatFromFiat(balanceMinor / 100, 'GBP')}
                </Text>
              </View>
            ) : null}
            {insufficientBalance && priceLabel ? (
              <Text style={styles.errorText} accessibilityLiveRegion="polite">
                Not enough to cover the {priceLabel} bump — top up your balance
                first.
              </Text>
            ) : null}

            {loading ? (
              <Text style={styles.attributionNote}>Loading the fee table…</Text>
            ) : pricing.length === 0 ? (
              <Text style={styles.attributionNote}>
                The fee table is unavailable right now — try again in a moment.
              </Text>
            ) : (
              <View style={styles.section}>
                <Text style={styles.sectionLabel}>How long on top?</Text>
                <AppSegmentControl
                  options={durationOptions}
                  value={String(duration)}
                  onChange={(value) => {
                    const next = Number(value) as BumpDurationDays;
                    if (pricing.some((p) => p.durationDays === next)) setDuration(next);
                  }}
                />
                {selectedPrice ? (
                  <Text style={styles.attributionNote}>
                    One-off charge: {formatFromFiat(selectedPrice.priceMinor / 100, 'GBP')}
                  </Text>
                ) : null}
              </View>
            )}

            {formError ? (
              <Text style={styles.errorText} accessibilityLiveRegion="polite">
                {formError}
              </Text>
            ) : null}

            <View style={styles.footer}>
              <AppButton
                title={priceLabel ? `Bump · ${priceLabel}` : 'Bump to the top'}
                onPress={() => void handleSubmit()}
                disabled={!canSubmit}
                loading={submitting}
                variant="primary"
                size="lg"
                accessibilityLabel="Start paid bump"
                accessibilityHint="Charges the one-off fee from your seller balance"
              />
              {insufficientBalance && onOpenWallet ? (
                <AppButton
                  title="Top up in Wallet"
                  onPress={onOpenWallet}
                  variant="ghost"
                  size="md"
                  accessibilityLabel="Open wallet to top up your balance"
                />
              ) : null}
            </View>
          </>
        )}
      </View>
    </BottomSheet>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      flex: 1,
      paddingTop: Space.xs },
    title: {
      fontSize: TypographyV2.sectionTitle.size,
      lineHeight: TypographyV2.sectionTitle.lineHeight,
      fontFamily: TypographyV2.sectionTitle.fontFamily,
      letterSpacing: TypographyV2.sectionTitle.letterSpacing,
      color: colors.textPrimary },
    subtitle: {
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
      fontFamily: TypographyV2.body.fontFamily,
      letterSpacing: TypographyV2.body.letterSpacing,
      color: colors.textSecondary,
      marginTop: Space.xs,
      marginBottom: Space.md },
    attributionNote: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textMuted,
      marginTop: -Space.xs,
      marginBottom: Space.md },
    // Listing anchor — flat row, hairline below, no card chrome.
    listingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingVertical: Space.sm,
      marginTop: Space.xs,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border },
    listingThumbWrap: {
      width: Space.xxl,
      height: Space.xxl,
      borderRadius: Radius.md,
      overflow: 'hidden' },
    listingThumb: {
      width: Space.xxl,
      height: Space.xxl },
    listingThumbFallback: {
      backgroundColor: colors.surfaceAlt,
      alignItems: 'center',
      justifyContent: 'center' },
    listingRowBody: {
      flex: 1,
      gap: Space.xxs,
      minWidth: 0 },
    listingTitle: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      letterSpacing: TypographyV2.body.letterSpacing,
      color: colors.textPrimary },
    listingPrice: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary },
    balanceRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: Space.sm },
    balanceLabel: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted },
    balanceValue: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textPrimary },
    section: {
      paddingVertical: Space.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border },
    sectionLabel: {
      fontSize: TypographyV2.label.size,
      fontFamily: TypographyV2.label.fontFamily,
      letterSpacing: TypographyV2.label.letterSpacing,
      color: colors.textSecondary,
      marginBottom: Space.sm },
    errorText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.dangerText,
      marginTop: Space.xs },
    footer: {
      marginTop: Space.md,
      gap: Space.sm },
  });