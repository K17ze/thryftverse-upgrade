import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { BottomSheet } from '../BottomSheet';
import { CachedImage } from '../CachedImage';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { AppButton } from '../ui/AppButton';
import { AppSwitch } from '../primitives';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Radius, Space } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { parseApiError } from '../../lib/apiClient';
import { CURRENCIES } from '../../constants/currencies';
import { groupedNumber } from '../../utils/currency';
import {
  fetchListingByIdFromApi,
  patchListingOnApi,
  type ListingApiItem,
} from '../../services/listingsApi';

export interface OfferSettingsSheetProps {
  visible: boolean;
  /** The listing whose offer rules are being managed (the seller's own). */
  listing: ListingApiItem | null;
  /** Called once a save has persisted — the host refreshes the row. */
  onSaved?: () => void;
  onDismiss: () => void;
}

/**
 * OfferSettingsSheet — the per-listing offer rules surface (the eBay
 * "View offer settings" action, OBSERVED in eBay_6.280.0.4.apk:
 * seller_hub_lists_action_view_offer_settings / bo_offer_settings).
 *
 * It manages the two server-enforced levers that already exist on the row:
 * the offers opt-out (listings.accepts_offers, migration 378) and the
 * minimum-offer floor (listings.min_offer_pct, migration 362). Both are
 * enforced server-side — offers below the floor are rejected at creation
 * (listingOffers.ts OFFER_BELOW_FLOOR) and a closed listing hides the PDP
 * CTA. The sheet never re-derives enforcement; it reads the server's current
 * state, writes the two columns through PATCH /listings/:id, and shows the
 * server-computed floor so the seller sees the real number buyers are held
 * to. The write carries `expectedUpdatedAt`, so a listing edited on another
 * device in the meantime is a 409, never a silent overwrite.
 *
 * Truthful copy (AGENTS.md §11): the floor figure is the server's, the empty
 * state says "any offer is considered" rather than inventing a floor, and a
 * closed-offers state says exactly what the buyer sees.
 */
export function OfferSettingsSheet({
  visible,
  listing,
  onSaved,
  onDismiss,
}: OfferSettingsSheetProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { formatFromFiat } = useFormattedPrice();
  const gbpSymbol = CURRENCIES.GBP.symbol;

  const [loading, setLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  // Form state, seeded from the server's current row — never guessed.
  const [acceptsOffers, setAcceptsOffers] = useState(true);
  const [minOfferPct, setMinOfferPct] = useState('');
  const [priceGbp, setPriceGbp] = useState<number | null>(null);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  // What the seller just saved — the confirmation restates the real state.
  const [savedSummary, setSavedSummary] = useState<{
    acceptsOffers: boolean;
    floorGbp: number | null;
  } | null>(null);

  useEffect(() => {
    if (!visible) return;
    setLoading(false);
    setLoadFailed(false);
    setSubmitting(false);
    setFormError(null);
    setSaved(false);
    setSavedSummary(null);
    setAcceptsOffers(true);
    setMinOfferPct('');
    setPriceGbp(null);
    setUpdatedAt(null);

    let cancelled = false;
    const listingId = listing?.id;
    if (!listingId) return;

    setLoading(true);
    fetchListingByIdFromApi(listingId)
      .then((res) => {
        if (cancelled) return;
        const row = res.listing;
        if (!res.ok || !row) {
          // The server refused or the row vanished — show the honest failure
          // and keep submit disabled rather than editing a guess.
          setLoadFailed(true);
          return;
        }
        // READ wire projects the opt-out as `openToOffers`; undefined (a row
        // that predates the projection) means offers are open — the column
        // default is true and only an explicit false closes them.
        setAcceptsOffers(row.openToOffers !== false);
        setMinOfferPct(row.minOfferPct == null ? '' : String(row.minOfferPct));
        setPriceGbp(Number.isFinite(row.priceGbp) ? row.priceGbp : null);
        setUpdatedAt(row.updatedAt ?? row.createdAt ?? null);
      })
      .catch(() => {
        if (!cancelled) setLoadFailed(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [visible, listing?.id]);

  // Live floor preview — the SAME trivial fraction the edit flow shows
  // (price × pct / 100). The server recomputes and enforces the real floor on
  // save; this is a preview of the seller's own arithmetic, not a decision.
  const trimmedPct = minOfferPct.trim();
  const parsedPct = trimmedPct === '' ? null : Number(trimmedPct);
  const pctValid =
    parsedPct === null ||
    (Number.isInteger(parsedPct) && parsedPct >= 0 && parsedPct <= 100);
  const liveFloorGbp =
    parsedPct !== null &&
    parsedPct > 0 &&
    priceGbp !== null &&
    priceGbp > 0
      ? (priceGbp * parsedPct) / 100
      : null;

  const canSubmit =
    Boolean(listing) && !loading && !loadFailed && !submitting && pctValid;

  const handleSubmit = async () => {
    if (!listing || !canSubmit) return;
    setSubmitting(true);
    setFormError(null);
    try {
      // '' clears the floor (PATCH null semantics — listingPatch.ts marks
      // minOfferPct nullable); a set value is the seller's integer percent.
      const patchPct = parsedPct === null ? null : parsedPct;
      const result = await patchListingOnApi(listing.id, {
        acceptsOffers,
        minOfferPct: patchPct,
        expectedUpdatedAt: updatedAt,
      });
      if (!result.ok) {
        setFormError('The settings could not be saved. Check your connection and try again.');
        return;
      }
      setSavedSummary({
        acceptsOffers,
        floorGbp: patchPct !== null && patchPct > 0 && priceGbp !== null
          ? (priceGbp * patchPct) / 100
          : null,
      });
      setSaved(true);
      onSaved?.();
    } catch (error) {
      const parsed = parseApiError(
        error,
        'The settings could not be saved. Check your connection and try again.',
      );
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
        <Text style={styles.listingTitle} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          {listing.title}
        </Text>
        {Number.isFinite(listing.priceGbp) ? (
          <Text style={styles.listingPrice}>{formatFromFiat(listing.priceGbp, 'GBP')}</Text>
        ) : null}
      </View>
    </View>
  ) : null;

  return (
    <BottomSheet visible={visible} onDismiss={onDismiss} variant="form" snapPoint={0.6}>
      <View style={styles.container}>
        {saved && savedSummary ? (
          <>
            <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              Offer settings saved
            </Text>
            {listingAnchor}
            <Text style={styles.subtitle}>
              {savedSummary.acceptsOffers
                ? 'This listing accepts offers.'
                : 'This listing no longer accepts offers — the Make-offer button is hidden.'}
              {savedSummary.acceptsOffers && savedSummary.floorGbp !== null
                ? ` Offers below ${gbpSymbol}${groupedNumber(savedSummary.floorGbp, 2)} are rejected automatically.`
                : savedSummary.acceptsOffers
                  ? ' Any offer amount is considered.'
                  : ''}
            </Text>
            <View style={styles.footer}>
              <AppButton
                title="Done"
                onPress={onDismiss}
                variant="primary"
                size="lg"
                accessibilityLabel="Close offer settings"
              />
            </View>
          </>
        ) : (
          <>
            <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              Offer settings
            </Text>
            {listingAnchor}
            <Text style={styles.subtitle}>
              Choose whether this listing accepts offers, and the lowest offer
              you will consider. The floor is enforced server-side — offers
              below it are rejected before they reach you.
            </Text>

            {loading ? (
              <Text style={styles.attributionNote}>Loading your current settings…</Text>
            ) : loadFailed ? (
              <Text style={styles.errorText} accessibilityLiveRegion="polite">
                Your current settings could not be loaded. Check your connection
                and reopen this sheet — nothing has been changed.
              </Text>
            ) : (
              <>
                <View style={styles.section}>
                  <AppSwitch
                    value={acceptsOffers}
                    onValueChange={setAcceptsOffers}
                    label="Accept offers"
                    testID="offer-settings-accepts"
                  />
                  <Text style={styles.helperText}>
                    {acceptsOffers
                      ? 'Buyers can send offers on this listing.'
                      : 'The Make-offer button is hidden and new offers are rejected.'}
                  </Text>
                </View>

                <View style={[styles.section, !acceptsOffers && styles.sectionMuted]}>
                  <Text style={styles.sectionLabel}>Minimum offer</Text>
                  <View style={styles.pctRow}>
                    <TextInput
                      style={[styles.pctInput, !acceptsOffers && styles.pctInputDisabled]}
                      value={minOfferPct}
                      onChangeText={setMinOfferPct}
                      placeholder="No minimum"
                      placeholderTextColor={colors.textMuted}
                      keyboardType="number-pad"
                      maxLength={3}
                      editable={acceptsOffers}
                      accessibilityLabel="Minimum offer, percent of the list price"
                      testID="offer-settings-min-pct"
                    />
                    <Text style={styles.pctSuffix}>%</Text>
                  </View>
                  {acceptsOffers ? (
                    <Text style={styles.helperText} accessibilityLiveRegion="polite">
                      {liveFloorGbp !== null
                        ? `Offers below ${gbpSymbol}${groupedNumber(liveFloorGbp, 2)} will be rejected.`
                        : trimmedPct === ''
                          ? 'No minimum — any offer amount is considered.'
                          : null}
                    </Text>
                  ) : (
                    <Text style={styles.helperText}>
                      Set a minimum before reopening offers.
                    </Text>
                  )}
                  {!pctValid ? (
                    <Text style={styles.errorText} accessibilityLiveRegion="polite">
                      Enter a whole number from 0 to 100, or leave it empty.
                    </Text>
                  ) : null}
                </View>
              </>
            )}

            {formError ? (
              <Text style={styles.errorText} accessibilityLiveRegion="polite">
                {formError}
              </Text>
            ) : null}

            <View style={styles.footer}>
              <AppButton
                title="Save"
                onPress={() => void handleSubmit()}
                disabled={!canSubmit}
                loading={submitting}
                variant="primary"
                size="lg"
                accessibilityLabel="Save offer settings"
              />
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
    // Listing anchor — flat row, hairline above, no card chrome (the bump
    // sheet's anchor grammar, so the two seller sheets read as one family).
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
    section: {
      paddingVertical: Space.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border },
    // The floor row dims with the toggle — a floor under closed offers is
    // dead state, and the edit flow already rules it this way.
    sectionMuted: {
      opacity: 0.5 },
    sectionLabel: {
      fontSize: TypographyV2.label.size,
      fontFamily: TypographyV2.label.fontFamily,
      letterSpacing: TypographyV2.label.letterSpacing,
      color: colors.textSecondary,
      marginBottom: Space.sm },
    pctRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs },
    pctInput: {
      minWidth: Space.xl,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      borderRadius: Radius.md,
      paddingHorizontal: Space.sm,
      paddingVertical: Space.xs,
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textPrimary },
    pctInputDisabled: {
      backgroundColor: colors.surfaceAlt },
    pctSuffix: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textSecondary },
    helperText: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
      marginTop: Space.xs },
    errorText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.dangerText,
      marginTop: Space.xs },
    footer: {
      marginTop: Space.md,
      gap: Space.sm },
  });