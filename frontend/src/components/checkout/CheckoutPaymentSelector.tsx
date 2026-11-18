import React from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, ActivityIndicator } from 'react-native';
import { BottomSheet } from '../BottomSheet';
import { AppIcon } from '../common/AppIcon';
import { Control, LetterSpacing, Radius, Space } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { CommercePaymentMethod } from '../../services/commerceApi';
import { useAppTranslation } from '../../i18n/useAppTranslation';

interface Props {
  visible: boolean;
  onDismiss: () => void;
  methods: CommercePaymentMethod[];
  selectedId?: number;
  onSelect: (method: CommercePaymentMethod) => void | Promise<void>;
  isSelecting?: boolean;
  onAddCard?: () => void;
}

export function CheckoutPaymentSelector({
  visible,
  onDismiss,
  methods,
  selectedId,
  onSelect,
  isSelecting,
  onAddCard }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  return (
    <BottomSheet visible={visible} onDismiss={onDismiss} snapPoint={0.55}>
      <Text style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{t('checkout.paymentSelector.title')}</Text>
      <ScrollView
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
      >
        {methods.map((method) => {
          const isSelected = method.id === selectedId;
          return (
            <Pressable
              key={method.id}
              onPress={() => {
                if (isSelecting) return;
                onSelect(method);
              }}
              disabled={isSelecting}
              style={({ pressed }) => [
                styles.row,
                isSelected && styles.rowSelected,
                pressed && styles.rowPressed,
              ]}
              accessibilityRole="radio"
              accessibilityState={{ checked: isSelected, disabled: isSelecting === true }}
              accessibilityLabel={`${method.label}${method.details ? `, ${method.details}` : ''}${
                isSelected ? `, ${t('checkout.paymentSelector.selected')}` : ''
              }`}
            >
              <View style={styles.rowLeft}>
                <View style={styles.cardIconWrap}>
                  {method.type === 'apple_pay' ? (
                    <AppIcon name="logo-apple" size="standard" color="textPrimary" decorative />
                  ) : method.type === 'google_pay' ? (
                    <AppIcon name="logo-google" size="standard" color="textPrimary" decorative />
                  ) : method.type === 'bank_account' ? (
                    <AppIcon
                      name="business"
                      size="compact"
                      color={isSelected ? 'brand' : 'textSecondary'}
                      decorative
                    />
                  ) : (
                    <AppIcon
                      name="card"
                      variant="filled"
                      size="compact"
                      color={isSelected ? 'brand' : 'textSecondary'}
                      decorative
                    />
                  )}
                </View>
                <View style={styles.rowInfo}>
                  <View style={styles.methodLabelRow}>
                    <Text style={styles.methodLabel} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{method.label}</Text>
                    {method.isDefault && (
                      <View style={styles.defaultBadge}>
                        <Text style={styles.defaultBadgeText} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{t('checkout.paymentSelector.defaultBadge')}</Text>
                      </View>
                    )}
                  </View>
                  {method.details ? (
                    <Text style={styles.methodDetails} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{method.details}</Text>
                  ) : null}
                </View>
              </View>
              {isSelecting && isSelected ? (
                <ActivityIndicator size="small" color={colors.brand} />
              ) : isSelected ? (
                <AppIcon name="checkmark-circle" size="standard" color="brand" decorative />
              ) : (
                <AppIcon name="radio-button-off" size="standard" color="textMuted" decorative />
              )}
            </Pressable>
          );
        })}

        {methods.length === 0 ? (
          <View style={styles.emptyRow}>
            <AppIcon name="card-outline" size="md" color="textMuted" decorative />
            <Text style={styles.emptyText} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              {t('checkout.noPaymentMethod')}
            </Text>
          </View>
        ) : null}

        {/* Add new card action */}
        {onAddCard && (
          <Pressable
            onPress={onAddCard}
            disabled={isSelecting}
            style={({ pressed }) => [styles.addCardRow, pressed && styles.addCardRowPressed]}
            accessibilityRole="button"
            accessibilityLabel={t('checkout.paymentSelector.addCardA11y')}
          >
            <View style={styles.addCardIconWrap}>
              <AppIcon name="add-circle-outline" size="compact" color="brand" decorative />
            </View>
            <Text style={styles.addCardText} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{t('checkout.paymentSelector.addCard')}</Text>
            <AppIcon concept="chevron-right" size="sm" color="textMuted" decorative />
          </Pressable>
        )}
      </ScrollView>

      {/* Secure payment trust indicator */}
      <View style={styles.trustFooter}>
        <AppIcon concept="lock" size="micro" color="textMuted" decorative />
        <Text style={styles.trustText} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{t('checkout.paymentSelector.trustFooter')}</Text>
      </View>
    </BottomSheet>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  title: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    color: colors.textPrimary,
    textAlign: 'center',
    marginBottom: Space.md },
  listContent: {
    paddingHorizontal: Space.md,
    paddingBottom: Space.xl },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: Control.row,
    paddingVertical: Space.md,
    paddingHorizontal: Space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border },
  rowSelected: {
    backgroundColor: colors.brandSubtle },
  rowPressed: {
    opacity: 0.7 },
  rowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.smPlus,
    flex: 1 },
  cardIconWrap: {
    width: 36,
    height: 36,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center' },
  emptyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.smPlus,
    paddingVertical: Space.md,
    paddingHorizontal: Space.md },
  emptyText: {
    flex: 1,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textSecondary },
  rowInfo: {
    flex: 1,
    gap: Space.xxs },
  methodLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm },
  methodLabel: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary },
  methodDetails: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary },
  defaultBadge: {
    backgroundColor: colors.brandSubtle,
    borderRadius: Radius.md,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xxs },
  defaultBadgeText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.brand,
    textTransform: 'uppercase',
    letterSpacing: LetterSpacing.caps },
  addCardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: Control.row,
    gap: Space.smPlus,
    paddingVertical: Space.md,
    paddingHorizontal: Space.md,
    marginTop: Space.xs },
  addCardRowPressed: {
    opacity: 0.7 },
  addCardIconWrap: {
    width: 36,
    height: 36,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center' },
  addCardText: {
    flex: 1,
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    color: colors.brand },
  trustFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xs,
    paddingVertical: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border },
  trustText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
 } });
