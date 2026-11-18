import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { BottomSheet } from '../BottomSheet';
import { AppIcon } from '../common/AppIcon';
import { Control, HitSlop, Space } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { toEtaLabelFromRange, sellerCoveredPostageLabel } from '../../utils/checkoutFlow';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { ShippingQuoteItem } from '../../services/commerceApi';
import { IconSize } from '../../theme/iconTokens';

interface Props {
  visible: boolean;
  onDismiss: () => void;
  /** Persisted server-issued quotes — each carries a quoteId that
   *  POST /orders accepts directly. */
  quotes: ShippingQuoteItem[];
  /** quoteId of the currently applied option (null = carrier fallback). */
  selectedQuoteId: string | null;
  onSelect: (quote: ShippingQuoteItem) => void | Promise<void>;
  busy?: boolean;
  error?: string | null;
  onRefresh?: () => void | Promise<void>;
}

/** Select among persisted delivery quotes without hiding quote state in local UI. */
export function CheckoutDeliverySelector({
  visible,
  onDismiss,
  quotes,
  selectedQuoteId,
  onSelect,
  busy = false,
  error,
  onRefresh,
}: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { formatFromFiat } = useFormattedPrice();

  return (
    <BottomSheet visible={visible} onDismiss={onDismiss} snapPoint={0.55}>
      <View style={styles.heading}>
        <Text style={styles.title}>{t('deliverySelector.title')}</Text>
        <Pressable onPress={onDismiss} style={({ pressed }) => [styles.close, pressed && styles.rowPressed]} hitSlop={HitSlop.around(IconSize.standard)}
          accessibilityRole="button" accessibilityLabel={t('deliverySelector.close')}>
          <AppIcon concept="close" size="standard" color="textPrimary" decorative />
        </Pressable>
      </View>

      <View style={styles.list}>
        {quotes.map((quote) => {
          const isSelected = quote.quoteId != null && quote.quoteId === selectedQuoteId;
          const disabled = busy || typeof quote.quoteId !== 'string' || quote.quoteId.trim().length === 0;
          const eta = toEtaLabelFromRange(quote.etaMinDays, quote.etaMaxDays);
          // Keep buyer-billable postage semantics: carrier label cost is not
          // presented as the buyer's charge when the seller covers shipping.
          const priceLabel = quote.shippingPayer === 'seller'
            ? sellerCoveredPostageLabel()
            : formatFromFiat(quote.buyerPostageGbp ?? quote.priceFromGbp, 'GBP');
          const meta = [eta, quote.tracking ? t('deliverySelector.tracked') : null,
            quote.live ? t('deliverySelector.live') : t('deliverySelector.estimated')]
            // eslint-disable-next-line i18next/no-literal-string -- punctuation separates translated metadata values.
            .filter(Boolean).join(' · ');
          return (
            <Pressable
              key={quote.quoteId ?? quote.carrierId}
              onPress={() => onSelect(quote)}
              disabled={disabled}
              hitSlop={{ top: 4, bottom: 4, left: 8, right: 8 }}
              style={({ pressed }) => [
                styles.row,
                isSelected && styles.rowSelected,
                disabled && styles.rowDisabled,
                pressed && !disabled && styles.rowPressed,
              ]}
              accessibilityRole="radio"
              accessibilityState={{ checked: isSelected, disabled }}
              accessibilityLabel={`${quote.label}, ${priceLabel}, ${meta}`}
              accessibilityHint={t('deliverySelector.choose')}
            >
              <AppIcon
                name={isSelected ? 'checkmark-circle' : 'radio-button-off'}
                size="standard"
                color={isSelected ? 'brand' : 'textMuted'}
                decorative
              />
              <View style={styles.rowInfo}>
                <View style={styles.optionTextCol}>
                  <Text style={styles.optionLabel} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{quote.label}</Text>
                  <Text style={styles.optionMeta} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{meta}</Text>
                </View>
                <Text style={styles.optionPrice} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{priceLabel}</Text>
              </View>
            </Pressable>
          );
        })}
        {quotes.length === 0 && (
          <View style={styles.empty}>
            <Text style={styles.emptyText} accessibilityLiveRegion="polite">
              {busy ? t('deliverySelector.updating') : error || t('deliverySelector.empty')}
            </Text>
            {!busy && onRefresh && (
              <Pressable
                onPress={() => void onRefresh()}
                accessibilityRole="button"
                accessibilityLabel={t('deliverySelector.retry')}
                style={({ pressed }) => [styles.retry, pressed && styles.rowPressed]}
              >
                <Text style={styles.retryText}>{t('deliverySelector.retry')}</Text>
              </Pressable>
            )}
          </View>
        )}
      </View>

      {quotes.length > 0 && <View style={styles.noteFooter}>
        <Text style={styles.noteText} accessibilityLiveRegion="polite">{t(busy ? 'deliverySelector.updating' : 'deliverySelector.updatesTotal')}</Text>
      </View>}
    </BottomSheet>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  heading: { minHeight: Control.row, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    gap: Space.sm, paddingHorizontal: Space.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderSubtle },
  title: { flex: 1, fontSize: TypographyV2.sectionTitle.size, fontFamily: TypographyV2.sectionTitle.fontFamily,
    color: colors.textPrimary, textAlign: 'left' },
  close: { minWidth: 44, minHeight: Control.hit, alignItems: 'center', justifyContent: 'center' },
  list: { paddingHorizontal: Space.md, paddingBottom: Space.xl },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: Math.max(Control.row, 44), paddingVertical: Space.sm,
    gap: Space.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderSubtle },
  rowPressed: { opacity: 0.76 },
  rowDisabled: { opacity: 0.45 },
  // Selected option gets the same brandSubtle wash the payment sheet uses —
  // one selection grammar across both pickers.
  rowSelected: { backgroundColor: colors.brandSubtle },
  rowInfo: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: Space.sm },
  optionTextCol: { flex: 1, minWidth: 0, gap: Space.xxs },
  empty: { paddingVertical: Space.lg, gap: Space.sm, alignItems: 'flex-start' },
  emptyText: { fontSize: TypographyV2.body.size, lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily, color: colors.textSecondary },
  retry: { minHeight: Control.hit, minWidth: 44, justifyContent: 'center', paddingHorizontal: Space.xs },
  retryText: { fontSize: TypographyV2.bodyStrong.size, lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily, color: colors.brand },
  optionLabel: { fontSize: TypographyV2.body.size, lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily, color: colors.textPrimary },
  optionMeta: { fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily, color: colors.textSecondary },
  optionPrice: { flexShrink: 1, fontSize: TypographyV2.bodyStrong.size, lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily, fontVariant: ['tabular-nums'], color: colors.textPrimary,
    textAlign: 'right' },
  noteFooter: { paddingVertical: Space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.borderSubtle },
  noteText: { fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily, color: colors.textMuted, textAlign: 'center' },
});
