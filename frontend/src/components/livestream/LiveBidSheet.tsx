/**
 * LiveBidSheet — quick-bid sheet for the current lot: current bid readout,
 * the minimum next bid, the increment ladder, a custom amount, and the
 * armed max-bid (ceiling) control.
 *
 * The ceiling grammar is the auction department's BidSheet entry stage
 * (one grammar across departments, not two): the max bid is the default —
 * every bid is a ceiling the engine defends (migration 358) — the toggle
 * is the explicit-bid escape, the validation is the same
 * (max >= bid, max >= minimum to lead), and the copy comes from the same
 * `commerce:bidSheet` block the auction sheet reads. The quick ladder and
 * the server-driven bid error path are the live surface's own and stay.
 *
 * Every submit path — a ladder rung or the custom amount — passes through
 * ONE validated gate, so a quick-rung tap can never arm a ceiling the
 * bidder has not stated.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, Control, Stroke } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppInput } from '../ui/AppInput';
import { AppSwitch } from '../primitives/AppSwitch';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { useCurrencyContext } from '../../context/CurrencyContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import {
  sanitizeDecimalInput,
  convertDisplayToGbpAmount,
} from '../../utils/currencyAuthoringFlows';
import { getSuggestedBid } from '../../utils/transactionSheetLogic';
import type { LiveLot } from '../../services/liveShoppingApi';
import { LiveSheetScaffold } from './LiveSheetScaffold';
import {
  deriveLotStatus,
  lotStatusLabel,
  minimumNextBid,
  suggestedBidAmounts } from './livestreamUtils';

interface LiveBidSheetProps {
  lot: LiveLot;
  bidPending: boolean;
  /** Submits the bid. `ceiling` (GBP major units) is the armed max-bid the
   *  ceiling control carries — undefined on a plain bid (toggle off). */
  onBid: (amount: number, ceiling?: number) => void;
  onClose: () => void;
}

export function LiveBidSheet({ lot, bidPending, onBid, onClose }: LiveBidSheetProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { t } = useAppTranslation('liveStreamViewer');
  // The ceiling control's copy is the auction BidSheet's — the same
  // `commerce:bidSheet` block, so one ceiling reads with one set of words
  // on every surface that offers it.
  const { t: tBid } = useAppTranslation('commerce');
  const { formatFromFiat, currencySymbol } = useFormattedPrice();
  const { currencyCode, fxRates } = useCurrencyContext();

  const suggestedBids = useMemo(
    () => suggestedBidAmounts(lot.currentPrice, lot.minIncrementMinor),
    [lot.currentPrice, lot.minIncrementMinor],
  );
  // The floor the sheet states and the ceiling validates against. Null
  // (unknown increment) renders no floor line and skips the
  // max-below-minimum clause — the server's BID_TOO_LOW stays the
  // authority either way.
  const minNextGbp = useMemo(
    () => minimumNextBid(lot),
    [lot.currentPrice, lot.minIncrementMinor],
  );

  // Custom amount — prefilled at the minimum to lead, in the viewer's
  // display currency (the wire is GBP; conversion rides the same
  // authoring helpers the auction bid box uses).
  const [bidInput, setBidInput] = useState(() =>
    minNextGbp != null ? getSuggestedBid(minNextGbp, currencyCode, fxRates) : '',
  );
  // G-18 (auction department): the max bid is the default grammar — every
  // bid is a ceiling the engine defends. The toggle is the explicit-bid
  // escape; it resets to ON on every open because this sheet mounts fresh.
  const [proxyEnabled, setProxyEnabled] = useState(true);
  const [maxBidInput, setMaxBidInput] = useState('');
  const [error, setError] = useState<string | null>(null);

  // The lot can close while the sheet is open — a terminal status replaces
  // the bid controls rather than letting a dead suggestion submit a bid the
  // server will reject.
  const lotOpen = lot.status === 'active';
  const closedStatus = lotOpen ? null : deriveLotStatus(lot);

  const parsedBidDisplay = Number(bidInput);
  const canSubmitCustom = Number.isFinite(parsedBidDisplay) && parsedBidDisplay > 0;

  /**
   * The one validated submit gate. Runs the auction's ceiling validation
   * (enter a max, max >= bid, max >= minimum to lead) before the bid goes
   * out, on every path — a ladder rung and the custom amount alike — so
   * the armed commitment is always one the bidder stated.
   */
  const submitBid = (amountGbp: number) => {
    if (bidPending) return;
    setError(null);
    if (!proxyEnabled) {
      onBid(amountGbp);
      return;
    }
    const raw = Number(maxBidInput);
    if (!Number.isFinite(raw) || raw <= 0) {
      setError(tBid('bidSheet.errors.enterMaxBid'));
      return;
    }
    const maxGbp = convertDisplayToGbpAmount(raw, currencyCode, fxRates);
    if (!Number.isFinite(maxGbp) || maxGbp <= 0) {
      setError(tBid('bidSheet.errors.convertMaxBid'));
      return;
    }
    if (maxGbp < amountGbp) {
      setError(tBid('bidSheet.errors.maxBidBelowBid'));
      return;
    }
    if (minNextGbp != null && maxGbp < minNextGbp) {
      setError(tBid('bidSheet.errors.maxBidBelowMin'));
      return;
    }
    onBid(amountGbp, maxGbp);
  };

  const handlePlaceCustom = () => {
    if (!canSubmitCustom) return;
    const amountGbp = convertDisplayToGbpAmount(parsedBidDisplay, currencyCode, fxRates);
    if (!Number.isFinite(amountGbp) || amountGbp <= 0) return;
    submitBid(amountGbp);
  };

  return (
    <LiveSheetScaffold onClose={onClose} overlayAccessibilityLabel={t('a11y.closeBidSheet')}>
      <Text style={[styles.sheetTitle, { color: colors.textPrimary }]}>{t('bidSheet.title')}</Text>
      <Text style={[styles.sheetFieldLabel, { color: colors.textSecondary, textAlign: 'center' }]}>
        {t('bidSheet.currentBid')}
      </Text>
      <Text style={[styles.sheetPrice, { color: colors.textPrimary, textAlign: 'center' }]}>
        {formatFromFiat(lot.currentPrice, 'GBP')}
      </Text>
      {lotOpen && minNextGbp != null ? (
        <Text style={[styles.minNextLine, { color: colors.textSecondary }]}>
          {t('bidSheet.minNextBid')} · {formatFromFiat(minNextGbp, 'GBP')}
        </Text>
      ) : null}
      {closedStatus ? (
        <Text
          style={[
            styles.sheetFieldLabel,
            {
              color: closedStatus === 'sold'
                ? colors.successText
                : closedStatus === 'closing'
                  ? colors.warningText
                  : colors.textSecondary,
              textAlign: 'center',
            },
          ]}
        >
          {lotStatusLabel(closedStatus, lot.currentPrice, t)}
        </Text>
      ) : null}
      {lotOpen ? (
        <>
          {/* Custom amount — the dominant input. Prefilled at the minimum
              to lead; the currency prefix is the viewer's display currency
              because the field is authored in it (the wire is GBP). */}
          <AppInput
            value={bidInput}
            onChangeText={(v) => {
              setBidInput(sanitizeDecimalInput(v));
              setError(null);
            }}
            keyboardType="decimal-pad"
            placeholder="0.00"
            prefix={currencySymbol}
            accessibilityLabel={tBid('bidSheet.a11y.bidAmount')}
            accessibilityHint={tBid('bidSheet.a11y.bidAmountHint', { currency: currencyCode })}
            editable={!bidPending}
          />

          {/* Quick ladder — the live surface's quick amounts. Each rung
              submits through the same validated ceiling gate. */}
          <View style={styles.quickBidRow}>
            {suggestedBids.map((amount) => (
              <AnimatedPressable
                key={amount}
                onPress={() => submitBid(amount)}
                disabled={bidPending}
                style={[styles.quickBidBtn, { borderColor: colors.border }]}
                hapticFeedback="medium"
                accessibilityRole="button"
                accessibilityLabel={t('a11y.bidAmount', { amount: formatFromFiat(amount, 'GBP') })}
                accessibilityState={{ busy: bidPending }}
              >
                <Text style={[styles.quickBidText, { color: colors.textPrimary }]}>
                  {formatFromFiat(amount, 'GBP')}
                </Text>
              </AnimatedPressable>
            ))}
          </View>

          {/* Max-bid ceiling control — the auction BidSheet's toggle
              grammar: default on, restrained switch, no card chrome. */}
          <View style={styles.proxyToggleRow}>
            <Text style={[styles.proxyToggleLabel, { color: colors.textPrimary }]}>
              {tBid('bidSheet.entry.proxyLabel')}
            </Text>
            <AppSwitch
              value={proxyEnabled}
              onValueChange={(v) => {
                setProxyEnabled(v);
                setError(null);
                if (!v) setMaxBidInput('');
              }}
              disabled={bidPending}
              accessibilityLabel={tBid('bidSheet.a11y.proxyToggle')}
            />
          </View>

          {proxyEnabled ? (
            <AppInput
              value={maxBidInput}
              onChangeText={(v) => {
                setMaxBidInput(sanitizeDecimalInput(v));
                setError(null);
              }}
              keyboardType="decimal-pad"
              placeholder="0.00"
              prefix={currencySymbol}
              accessibilityLabel={tBid('bidSheet.a11y.maxBidAmount')}
              accessibilityHint={tBid('bidSheet.a11y.maxBidAmountHint', { currency: currencyCode })}
              editable={!bidPending}
            />
          ) : null}

          {error ? (
            <Text
              style={[styles.errorLine, { color: colors.dangerText }]}
              accessibilityRole="alert"
              accessibilityLiveRegion="polite"
            >
              {error}
            </Text>
          ) : null}

          {/* The binding-bid disclosure — stated before the amount is
              committed, not buried under the action. */}
          <Text style={[styles.disclosureLine, { color: colors.textSecondary }]}>
            {t('bidSheet.riskDisclosure')}
          </Text>

          <AnimatedPressable
            onPress={handlePlaceCustom}
            disabled={bidPending || !canSubmitCustom}
            style={[
              styles.placeBtn,
              { backgroundColor: colors.danger },
              (bidPending || !canSubmitCustom) && styles.placeBtnDisabled,
            ]}
            hapticFeedback="medium"
            accessibilityRole="button"
            accessibilityLabel={t('bid.placeBid')}
            accessibilityState={{ busy: bidPending, disabled: !canSubmitCustom }}
          >
            {bidPending ? (
              <ActivityIndicator size="small" color={colors.scrimTextPrimary} />
            ) : (
              <Text style={[styles.placeBtnText, { color: colors.scrimTextPrimary }]}>
                {t('bid.placeBid')}
              </Text>
            )}
          </AnimatedPressable>
        </>
      ) : null}
      <AnimatedPressable
        onPress={onClose}
        style={styles.sheetCloseBtn}
        hapticFeedback="light"
        accessibilityRole="button"
        accessibilityLabel={t('bidSheet.cancel')}
      >
        <Text style={[styles.sheetCloseText, { color: colors.textSecondary }]}>{t('bidSheet.cancel')}</Text>
      </AnimatedPressable>
    </LiveSheetScaffold>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  sheetTitle: {
    fontSize: TypographyV2.sectionTitle.size,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing,
    textAlign: 'center' },
  sheetFieldLabel: {
    fontSize: TypographyV2.label.size,
    lineHeight: TypographyV2.label.lineHeight,
    fontFamily: TypographyV2.label.fontFamily,
    letterSpacing: TypographyV2.label.letterSpacing },
  sheetPrice: {
    fontSize: TypographyV2.priceHero.size,
    lineHeight: TypographyV2.priceHero.lineHeight,
    fontFamily: TypographyV2.priceHero.fontFamily,
    letterSpacing: TypographyV2.priceHero.letterSpacing,
    fontVariant: ['tabular-nums'] },
  minNextLine: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'],
    textAlign: 'center' },
  quickBidRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Space.sm,
    justifyContent: 'center' },
  quickBidBtn: {
    paddingHorizontal: Space.lg,
    minHeight: Control.row,
    borderRadius: Radius.md,
    borderWidth: Stroke.standard,
    minWidth: Space.xxl * 2,
    alignItems: 'center',
    justifyContent: 'center' },
  quickBidText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    fontVariant: ['tabular-nums'] },
  proxyToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between' },
  proxyToggleLabel: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily },
  errorLine: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    textAlign: 'center' },
  disclosureLine: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    textAlign: 'center' },
  placeBtn: {
    minHeight: Control.row,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center' },
  placeBtnDisabled: {
    opacity: 0.5 },
  placeBtnText: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  sheetCloseBtn: {
    minHeight: Control.row,
    alignItems: 'center',
    justifyContent: 'center' },
  sheetCloseText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily } });