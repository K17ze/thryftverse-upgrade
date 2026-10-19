import React, { useState, useMemo, useCallback } from 'react';
import { View, Text, StyleSheet, Modal, Pressable, ScrollView, TextInput, Switch } from 'react-native';
import { Space, Radius, Stroke, Control} from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme } from '../../theme/ThemeContext';
import { AnimatedPressable } from '../AnimatedPressable';
import { CachedImage } from '../CachedImage';
import { AppIcon } from '../common/AppIcon';
import { AppButton } from '../ui/AppButton';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { useCurrencyContext } from '../../context/CurrencyContext';
import { CURRENCIES } from '../../constants/currencies';
import { convertDisplayToGbpAmount, convertGbpToDisplayAmount, sanitizeDecimalInput } from '../../utils/currencyAuthoringFlows';
import { haptics } from '../../utils/haptics';
import { useAppTranslation } from '../../i18n/useAppTranslation';

// ── Types ────────────────────────────────────────────────────────────────────

export interface OfferToLikersSheetProps {
  visible: boolean;
  listing: {
    id: string;
    title: string;
    price: number;
    image?: string;
    likes: number;
  } | null;
  onClose: () => void;
  onSend: (params: {
    listingId: string;
    discountPercent: number;
    /** GBP — the canonical currency the offers API transacts in. */
    offerPriceGbp: number;
    includeFreeShipping: boolean;
    expiryHours: number;
    likerCount: number;
  }) => void;
  /** Disables the CTA while the parent's submit is in flight. */
  sending?: boolean;
}

const DISCOUNT_PRESETS = [10, 15, 20, 25];
const EXPIRY_OPTIONS = [24, 48, 72];

// ── Component ────────────────────────────────────────────────────────────────

export function OfferToLikersSheet({
  visible,
  listing,
  onClose,
  onSend,
  sending = false }: OfferToLikersSheetProps) {
  const { colors } = useAppTheme();
  const themed = {
    textPrimary: colors.textPrimary,
    textSecondary: colors.textSecondary,
    textMuted: colors.textMuted,
    brand: colors.brand,
    border: colors.border,
    borderSubtle: colors.borderSubtle,
    brandSubtle: colors.brandSubtle,
    dangerSubtle: colors.dangerSubtle,
    successSubtle: colors.successSubtle,
    warningSubtle: colors.warningSubtle,
    brandBorder: colors.brandBorder,
    dangerBorder: colors.dangerBorder,
    successBorder: colors.successBorder,
    warningBorder: colors.warningBorder,
    surface: colors.surface,
    surfaceAlt: colors.surfaceAlt,
    surfaceElevated: colors.surfaceElevated,
    danger: colors.dangerText,
    success: colors.successText,
    warning: colors.warningText,
    background: colors.background,
    textInverse: colors.textInverse,
    overlay: colors.overlay };
  const styles = React.useMemo(() => createStyles(themed), [themed]);
  const { formatFromFiat } = useFormattedPrice();
  const { t } = useAppTranslation('offers');
  const { currencyCode, fxRates } = useCurrencyContext();
  const currencySymbol = CURRENCIES[currencyCode].symbol;

  const [selectedDiscount, setSelectedDiscount] = useState(15);
  const [customPrice, setCustomPrice] = useState('');
  const [useCustomPrice, setUseCustomPrice] = useState(false);
  const [includeFreeShipping, setIncludeFreeShipping] = useState(false);
  const [expiryHours, setExpiryHours] = useState(48);

  // Reset state when sheet opens for a new listing
  React.useEffect(() => {
    if (visible && listing) {
      setSelectedDiscount(15);
      setCustomPrice('');
      setUseCustomPrice(false);
      setIncludeFreeShipping(false);
      setExpiryHours(48);
    }
  }, [visible, listing?.id]);

  const askingPrice = listing?.price ?? 0;

  // Always GBP. `customPrice` is authored in the display currency, so the
  // custom path converts back — sending a display amount to a GBP-priced
  // endpoint would silently misprice every offer.
  const computedOfferPriceGbp = useMemo(() => {
    if (useCustomPrice) {
      const displayAmount = parseFloat(customPrice) || 0;
      const gbp = convertDisplayToGbpAmount(displayAmount, currencyCode, fxRates);
      return Number.isFinite(gbp) ? gbp : 0;
    }
    return askingPrice * (1 - selectedDiscount / 100);
  }, [useCustomPrice, customPrice, askingPrice, selectedDiscount, currencyCode, fxRates]);

  const formattedOfferPrice = formatFromFiat(computedOfferPriceGbp, 'GBP');
  const formattedAskingPrice = formatFromFiat(askingPrice, 'GBP');
  const savingsAmount = askingPrice - computedOfferPriceGbp;
  const formattedSavings = formatFromFiat(savingsAmount, 'GBP');

  const likerCount = listing?.likes ?? 0;

  const handleDiscountSelect = useCallback((pct: number) => {
    setSelectedDiscount(pct);
    setUseCustomPrice(false);
    haptics.tap();
  }, []);

  const handleCustomPriceFocus = useCallback(() => {
    setUseCustomPrice(true);
    // Pre-fill with the current discount-based price
    const displayAmount = convertGbpToDisplayAmount(
      askingPrice * (1 - selectedDiscount / 100),
      currencyCode,
      fxRates,
    );
    setCustomPrice((Number.isFinite(displayAmount) ? displayAmount : askingPrice).toFixed(2));
  }, [askingPrice, selectedDiscount, currencyCode, fxRates]);

  const handleCustomPriceChange = useCallback((value: string) => {
    setCustomPrice(sanitizeDecimalInput(value));
  }, []);

  const handleSend = useCallback(() => {
    if (!listing || computedOfferPriceGbp <= 0 || sending) return;
    haptics.press();
    const discountPercent = useCustomPrice
      ? Math.round(((askingPrice - computedOfferPriceGbp) / askingPrice) * 100)
      : selectedDiscount;
    onSend({
      listingId: listing.id,
      discountPercent,
      offerPriceGbp: computedOfferPriceGbp,
      includeFreeShipping,
      expiryHours,
      likerCount });
  }, [listing, computedOfferPriceGbp, sending, useCustomPrice, askingPrice, selectedDiscount, includeFreeShipping, expiryHours, likerCount, onSend]);

  if (!listing) return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={styles.sheet}>
          <View style={styles.handle} />

          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <View style={styles.headerIconWrap}>
                <AppIcon name="heart-outline" size="md" color="brand" accessible={false} />
              </View>
              <View>
                <Text style={styles.title}>{t('offers:likers.title')}</Text>
                <Text style={styles.subtitle}>
                  {t('offers:likers.subtitle', { count: likerCount })}
                </Text>
              </View>
            </View>
            <Pressable
              onPress={onClose}
              hitSlop={16}
              accessibilityRole="button"
              accessibilityLabel={t('offers:likers.closeA11y')}
            >
              <Text style={styles.closeText}>{t('offers:likers.close')}</Text>
            </Pressable>
          </View>

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            {/* Item preview */}
            <View style={styles.itemRow}>
              {listing.image ? (
                <CachedImage uri={listing.image} style={styles.itemImage} contentFit="cover" />
              ) : (
                <View style={styles.itemImageFallback}>
                  <AppIcon name="shirt-outline" size="md" color="textMuted" accessible={false} />
                </View>
              )}
              <View style={styles.itemInfo}>
                <Text style={styles.itemTitle} numberOfLines={2}>{listing.title}</Text>
                <Text style={styles.itemPrice}>
                  {t('offers:likers.listedAt', { amount: formattedAskingPrice })}
                </Text>
              </View>
            </View>

            {/* Discount presets */}
            <Text style={styles.sectionLabel}>{t('offers:likers.discountLabel')}</Text>
            <View style={styles.discountRow}>
              {DISCOUNT_PRESETS.map((pct) => {
                const isActive = !useCustomPrice && selectedDiscount === pct;
                const discountedGbp = askingPrice * (1 - pct / 100);
                const displayAmount = convertGbpToDisplayAmount(discountedGbp, currencyCode, fxRates);
                const amountText = `${currencySymbol}${displayAmount.toFixed(0)}`;
                const label = Number.isFinite(displayAmount)
                  ? t('offers:likers.discountChip', { percent: pct, amount: amountText })
                  : `${pct}%`;
                return (
                  <AnimatedPressable
                    key={pct}
                    style={[styles.discountChip, isActive && styles.discountChipActive]}
                    onPress={() => handleDiscountSelect(pct)}
                    activeOpacity={0.8}
                    scaleValue={0.97}
                    accessibilityRole="button"
                    accessibilityLabel={t('offers:likers.discountChipA11y', { percent: pct, amount: amountText })}
                    accessibilityState={{ selected: isActive }}
                  >
                    <Text style={[styles.discountChipText, isActive && styles.discountChipTextActive]}>
                      {label}
                    </Text>
                  </AnimatedPressable>
                );
              })}
            </View>

            {/* Custom price input */}
            <Pressable
              style={styles.customPriceToggle}
              onPress={handleCustomPriceFocus}
              accessibilityRole="button"
              accessibilityLabel={t('offers:likers.customPriceA11y')}
            >
              <View style={styles.customPriceToggleLeft}>
                <AppIcon name="create-outline" size="sm" color="textSecondary" accessible={false} />
                <Text style={styles.customPriceToggleLabel}>{t('offers:likers.customPrice')}</Text>
              </View>
              {useCustomPrice && (
                <View style={styles.customPriceInputRow}>
                  <Text style={styles.currencySymbol}>{currencySymbol}</Text>
                  <TextInput
                    style={styles.customPriceInput}
                    value={customPrice}
                    onChangeText={handleCustomPriceChange}
                    keyboardType="decimal-pad"
                    selectionColor={themed.brand}
                    placeholderTextColor={themed.textMuted}
                    placeholder="0.00"
                    accessibilityLabel={t('offers:likers.customPriceInputA11y')}
                  />
                </View>
              )}
            </Pressable>

            {/* Free shipping toggle */}
            <View style={styles.toggleRow}>
              <View style={styles.toggleLeft}>
                <View style={[styles.toggleIconWrap, { backgroundColor: includeFreeShipping ? themed.successSubtle : themed.surfaceAlt }]}>
                  <AppIcon
                    name="car-outline"
                    size="sm"
                    color={includeFreeShipping ? 'successText' : 'textMuted'}
                    accessible={false}
                  />
                </View>
                <View>
                  <Text style={styles.toggleTitle}>{t('offers:likers.freeShipping')}</Text>
                  <Text style={styles.toggleSub}>{t('offers:likers.freeShippingSub')}</Text>
                </View>
              </View>
              <Switch
                value={includeFreeShipping}
                onValueChange={(v) => { setIncludeFreeShipping(v); haptics.tap(); }}
                accessibilityRole="switch"
                accessibilityLabel={t('offers:likers.freeShippingA11y')}
                accessibilityState={{ checked: includeFreeShipping }}
              />
            </View>

            {/* Expiry selector */}
            <Text style={styles.sectionLabel}>{t('offers:likers.validFor')}</Text>
            <View style={styles.expiryRow}>
              {EXPIRY_OPTIONS.map((hours) => (
                <AnimatedPressable
                  key={hours}
                  style={[styles.expiryChip, expiryHours === hours && styles.expiryChipActive]}
                  onPress={() => { setExpiryHours(hours); haptics.tap(); }}
                  activeOpacity={0.8}
                  scaleValue={0.97}
                  accessibilityRole="button"
                  accessibilityLabel={t('offers:likers.validForA11y', { hours })}
                  accessibilityState={{ selected: expiryHours === hours }}
                >
                  <Text style={[styles.expiryChipText, expiryHours === hours && styles.expiryChipTextActive]}>
                    {hours}h
                  </Text>
                </AnimatedPressable>
              ))}
            </View>
            <Text style={styles.expiryHint}>
              {t('offers:likers.expiryHint', { hours: expiryHours })}
            </Text>

            {/* Summary */}
            <View style={styles.summaryCard}>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>{t('offers:likers.summaryOfferPrice')}</Text>
                <Text style={styles.summaryValue}>{formattedOfferPrice}</Text>
              </View>
              <View style={[styles.summaryRow, styles.summaryRowDivider]}>
                <Text style={styles.summaryLabel}>{t('offers:likers.summaryBuyerSaves')}</Text>
                <Text style={[styles.summaryValue, { color: themed.success }]}>{formattedSavings}</Text>
              </View>
              {includeFreeShipping && (
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>{t('offers:likers.summaryShipping')}</Text>
                  <Text style={[styles.summaryValue, { color: themed.success }]}>
                    {t('offers:likers.summaryShippingFree')}
                  </Text>
                </View>
              )}
            </View>

            {/* Info note */}
            <View style={styles.infoNote}>
              <AppIcon name="lock-closed-outline" size="xs" color="textMuted" accessible={false} />
              <Text style={styles.infoNoteText}>
                {t('offers:likers.infoNote')}
              </Text>
            </View>
          </ScrollView>

          {/* Footer CTA */}
          <View style={styles.footer}>
            <AppButton
              style={styles.sendBtn}
              title={t('offers:likers.sendCta', { count: likerCount })}
              subtitle={formattedOfferPrice}
              icon={<AppIcon name="paper-plane-outline" size="sm" color="textInverse" accessible={false} />}
              variant="primary"
              size="lg"
              onPress={handleSend}
              disabled={computedOfferPriceGbp <= 0 || likerCount === 0 || sending}
              accessibilityLabel={t('offers:likers.sendA11y', { amount: formattedOfferPrice, count: likerCount })}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

// ── Styles ───────────────────────────────────────────────────────────────────

const createStyles = (themed: {
  textPrimary: string; textSecondary: string; textMuted: string;
  brand: string; border: string; borderSubtle: string;
  brandSubtle: string; dangerSubtle: string; successSubtle: string; warningSubtle: string;
  brandBorder: string; dangerBorder: string; successBorder: string; warningBorder: string;
  surface: string; surfaceAlt: string; surfaceElevated: string;
  danger: string; success: string; warning: string;
  background: string; textInverse: string; overlay: string;
}) => StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: themed.overlay },
  sheet: {
    backgroundColor: themed.background,
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    paddingBottom: Space.xl,
    maxHeight: '85%' },
  handle: {
    width: 36,
    height: 4,
    borderRadius: Radius.sm,
    backgroundColor: themed.border,
    alignSelf: 'center',
    marginTop: Space.sm,
    marginBottom: Space.xs },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingHorizontal: Space.md,
    paddingBottom: Space.sm },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.sm,
    flex: 1,
    paddingRight: Space.sm },
  headerIconWrap: {
    width: 32,
    height: 32,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Space.xxs },
  title: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    color: themed.textPrimary,
    marginBottom: Space.xxs },
  subtitle: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: themed.textSecondary,
    lineHeight: TypographyV2.meta.lineHeight },
  closeText: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    color: themed.brand,
    marginTop: Space.xs },
  scroll: {
    paddingHorizontal: Space.md },
  scrollContent: {
    paddingBottom: Space.lg },

  // Item preview
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm + 2,
    backgroundColor: themed.surface,
    borderRadius: Radius.lg,
    padding: Space.md,
    marginBottom: Space.lg },
  itemImage: {
    width: 56,
    height: 56,
    borderRadius: Radius.md },
  itemImageFallback: {
    width: 56,
    height: 56,
    borderRadius: Radius.md,
    backgroundColor: themed.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center' },
  itemInfo: {
    flex: 1 },
  itemTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    color: themed.textPrimary,
    marginBottom: Space.xs,
    lineHeight: TypographyV2.bodyStrong.lineHeight },
  itemPrice: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: themed.textMuted },

  // Section labels
  sectionLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: themed.textSecondary,
    letterSpacing: 0.2,
    marginBottom: Space.sm },

  // Discount chips
  discountRow: {
    flexDirection: 'row',
    gap: Space.xs,
    marginBottom: Space.md },
  discountChip: {
    flex: 1,
    paddingVertical: Space.sm + 2,
    borderRadius: Radius.md,
    backgroundColor: themed.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: themed.border,
    alignItems: 'center',
    minHeight: 48,
    justifyContent: 'center' },
  discountChipActive: {
    backgroundColor: themed.brandSubtle,
    borderColor: themed.brand,
    borderWidth: Stroke.emphasis },
  discountChipText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: themed.textSecondary,
    textAlign: 'center' },
  discountChipTextActive: {
    color: themed.brand },

  // Custom price
  customPriceToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: themed.surface,
    borderRadius: Radius.md,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm + 2,
    minHeight: 48,
    marginBottom: Space.md },
  customPriceToggleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm },
  customPriceToggleLabel: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: themed.textPrimary },
  customPriceInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs },
  currencySymbol: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: themed.brand },
  customPriceInput: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: themed.textPrimary,
    minWidth: 60,
    paddingVertical: 0 },

  // Toggle row
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: themed.surface,
    borderRadius: Radius.md,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm + 2,
    minHeight: 56,
    marginBottom: Space.lg },
  toggleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    flex: 1,
    paddingRight: Space.sm },
  toggleIconWrap: {
    width: 32,
    height: 32,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center' },
  toggleTitle: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: themed.textPrimary,
    marginBottom: Space.xxs },
  toggleSub: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: themed.textMuted,
    lineHeight: TypographyV2.meta.lineHeight },

  // Expiry
  expiryRow: {
    flexDirection: 'row',
    gap: Space.xs,
    marginBottom: Space.xs },
  expiryChip: {
    flex: 1,
    paddingVertical: Space.sm + 2,
    borderRadius: Radius.md,
    backgroundColor: themed.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: themed.border,
    alignItems: 'center',
    minHeight: Control.hit,
    justifyContent: 'center' },
  expiryChipActive: {
    backgroundColor: themed.brandSubtle,
    borderColor: themed.brand,
    borderWidth: Stroke.emphasis },
  expiryChipText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: themed.textSecondary },
  expiryChipTextActive: {
    color: themed.brand },
  expiryHint: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: themed.textMuted,
    marginTop: Space.xs,
    lineHeight: TypographyV2.meta.lineHeight,
    marginBottom: Space.lg },

  // Summary
  summaryCard: {
    backgroundColor: themed.surface,
    borderRadius: Radius.lg,
    padding: Space.md,
    marginBottom: Space.md },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Space.sm },
  summaryRowDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: themed.border,
    marginTop: Space.xxs,
    paddingTop: Space.smMd },
  summaryLabel: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: themed.textSecondary },
  summaryValue: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: themed.textPrimary },

  // Info note
  infoNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.xs + 2,
    paddingHorizontal: Space.xs },
  infoNoteText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: themed.textMuted,
    lineHeight: TypographyV2.meta.lineHeight },

  // Footer
  footer: {
    paddingHorizontal: Space.md,
    paddingTop: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: themed.border },
  sendBtn: {
    width: '100%' } });
