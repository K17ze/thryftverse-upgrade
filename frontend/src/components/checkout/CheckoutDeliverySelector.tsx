import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { BottomSheet } from '../BottomSheet';
import { AppIcon } from '../common/AppIcon';
import { AppButton } from '../ui/AppButton';
import { Control, Space, RowGeometry } from '../../theme/designTokens';
import { MAX_FONT_SCALE, TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { isSelectableShippingQuote, sellerCoveredPostageLabel, toEtaLabelFromRange } from '../../utils/checkoutFlow';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { formatTime } from '../../utils/dateFormat';
import type { ShippingQuoteItem } from '../../services/commerceApi';

interface Props {
  visible: boolean;
  onDismiss: () => void;
  quotes: ShippingQuoteItem[];
  selectedQuoteId: string | null;
  onSelect: (quote: ShippingQuoteItem) => void | Promise<void>;
  destination?: string;
  busy?: boolean;
  applying?: boolean;
  error?: string | null;
  onRefresh?: () => void | Promise<void>;
}

export function CheckoutDeliverySelector({
  visible,
  onDismiss,
  quotes,
  selectedQuoteId,
  onSelect,
  destination,
  busy = false,
  applying = false,
  error,
  onRefresh,
}: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');
  const { formatFromFiat } = useFormattedPrice();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [draftId, setDraftId] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) setDraftId(null);
  }, [visible]);

  const available = quotes.filter((quote) => isSelectableShippingQuote(quote));
  const selected = available.find((quote) => quote.quoteId === (draftId ?? selectedQuoteId));
  const draftUnavailable = draftId != null && !selected;
  const locked = busy || applying;
  const canConfirm = !locked && !!selected;

  // eBay delivery-disclosure pattern: the quote's server-issued validity
  // window is stated beside the commit action, so the buyer knows the price
  // they are confirming is held only until then (quotes are minted with a
  // short TTL; the screen re-fetches at expiry). Fail-closed: a quote with
  // no expiresAt, or a seller-covered tender with no buyer price to hold,
  // renders nothing rather than a validity claim it cannot evidence.
  const priceHeldLabel = selected && selected.expiresAt && selected.shippingPayer !== 'seller'
    ? t('deliverySelector.priceHeldUntil', { time: formatTime(selected.expiresAt) })
    : null;

  const header = (
    <View style={styles.heading}>
      <View style={styles.headingText}>
        <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
          {t('deliverySelector.title')}
        </Text>
        {destination ? (
          <Text style={styles.meta} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {t('deliverySelector.destination', { destination })}
          </Text>
        ) : null}
      </View>
      <Pressable
        onPress={onDismiss}
        style={({ pressed }) => [styles.close, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={t('deliverySelector.close')}
      >
        <AppIcon concept="close" size="standard" color="textPrimary" decorative />
      </Pressable>
    </View>
  );

  const footer = available.length > 0 ? (
    <View style={styles.footer}>
      {priceHeldLabel ? (
        <Text style={styles.priceHeld} accessibilityLiveRegion="polite" maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          {priceHeldLabel}
        </Text>
      ) : null}
      <AppButton
        title={t('deliverySelector.apply')}
        disabled={!canConfirm}
        loading={applying}
        hapticFeedback="none"
        onPress={() => { if (selected && canConfirm) void onSelect(selected); }}
      />
    </View>
  ) : undefined;

  return (
    <BottomSheet
      visible={visible}
      onDismiss={onDismiss}
      variant="transaction"
      snapPoint={0.68}
      header={header}
      footer={footer}
    >
      <View style={styles.list}>
        {available.length > 0 ? (
          <View accessibilityRole="radiogroup">
            {available.map((quote) => {
              const checked = quote.quoteId === selected?.quoteId;
              const eta = toEtaLabelFromRange(quote.etaMinDays, quote.etaMaxDays);
              const price = quote.shippingPayer === 'seller'
                ? sellerCoveredPostageLabel()
                : formatFromFiat(quote.buyerPostageGbp ?? quote.priceFromGbp, 'GBP');
              const meta = [
                quote.tracking ? t('deliverySelector.tracked') : null,
                !quote.live ? t('deliverySelector.estimated') : null,
                quote.quoteId === selectedQuoteId ? t('deliverySelector.current') : null,
              ].filter(Boolean).join(' · ');

              return (
                <Pressable
                  key={quote.quoteId}
                  onPress={() => setDraftId(quote.quoteId)}
                  disabled={locked}
                  style={({ pressed }) => [styles.row, pressed && styles.pressed]}
                  accessibilityRole="radio"
                  accessibilityState={{ checked, disabled: locked }}
                  accessibilityLabel={[quote.label, eta, price, meta].filter(Boolean).join(', ')}
                >
                  <AppIcon
                    name={checked ? 'radio-button-on' : 'radio-button-off'}
                    size="standard"
                    color={checked ? 'brand' : 'textMuted'}
                    decorative
                  />
                  <View style={styles.option}>
                    <View style={styles.optionHeadline}>
                      <Text style={styles.optionTitle} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{quote.label}</Text>
                      <Text style={styles.price} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{price}</Text>
                    </View>
                    <Text style={styles.eta} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{eta}</Text>
                    {meta ? <Text style={styles.meta} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{meta}</Text> : null}
                  </View>
                </Pressable>
              );
            })}
          </View>
        ) : null}

        {busy || draftUnavailable || available.length === 0 ? (
          <View style={styles.status}>
            <Text style={styles.meta} accessibilityLiveRegion="polite" maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              {busy ? t('deliverySelector.updating') : available.length === 0 ? error || t('deliverySelector.empty') : t('checkout.error.deliveryChangedBody')}
            </Text>
            {!locked && available.length === 0 && onRefresh ? (
              <Pressable
                onPress={() => void onRefresh()}
                accessibilityRole="button"
                style={({ pressed }) => [styles.retry, pressed && styles.pressed]}
              >
                <Text style={styles.retryLabel} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                  {t('deliverySelector.retry')}
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>
    </BottomSheet>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  heading: {
    minHeight: Control.row, flexDirection: 'row', alignItems: 'center', gap: Space.sm,
    paddingStart: Space.lg, paddingEnd: Space.sm, paddingBottom: Space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderSubtle,
  },
  headingText: { flex: 1, minWidth: 0, gap: Space.xxs },
  title: {
    fontSize: TypographyV2.sectionTitle.size, lineHeight: TypographyV2.sectionTitle.lineHeight,
    fontFamily: TypographyV2.sectionTitle.fontFamily, color: colors.textPrimary,
  },
  close: { minWidth: Control.hit, minHeight: Control.hit, alignItems: 'center', justifyContent: 'center' },
  list: { paddingHorizontal: Space.lg, paddingBottom: Space.md },
  row: {
    minHeight: RowGeometry.target, // a floor only: this option's height is its headline, ETA and meta lines plus its padding
    paddingVertical: Space.md, flexDirection: 'row', alignItems: 'center', gap: Space.smPlus,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderSubtle,
  },
  option: { flex: 1, minWidth: 0, gap: Space.xxs },
  optionHeadline: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: Space.sm },
  optionTitle: {
    flexGrow: 1, flexShrink: 1,
    fontSize: TypographyV2.bodyStrong.size, lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily, color: colors.textPrimary,
  },
  eta: {
    fontSize: TypographyV2.body.size, lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily, color: colors.textPrimary,
  },
  meta: {
    fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily, color: colors.textSecondary,
  },
  price: {
    flexShrink: 1, fontSize: TypographyV2.bodyStrong.size, lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily, fontVariant: ['tabular-nums'],
    color: colors.textPrimary,
  },
  pressed: { opacity: 0.76 },
  status: { paddingVertical: Space.md, gap: Space.xs, alignItems: 'flex-start' },
  retry: { minHeight: Control.hit, minWidth: Control.hit, justifyContent: 'center' },
  retryLabel: {
    fontSize: TypographyV2.bodyStrong.size, lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily, color: colors.brand,
  },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.borderSubtle,
    paddingHorizontal: Space.lg, paddingVertical: Space.sm,
  },
  // One quiet meta line above the commit action — the quote's real validity
  // window, tabular so the clock reads as a fact, not decoration.
  priceHeld: {
    fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily, fontVariant: ['tabular-nums'],
    color: colors.textSecondary, paddingBottom: Space.xs,
  },
});
