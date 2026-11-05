import React from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, ActivityIndicator } from 'react-native';
import { BottomSheet } from '../BottomSheet';
import { AppIcon } from '../common/AppIcon';
import { Control, LetterSpacing, Radius, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { CommercePaymentMethod } from '../../services/commerceApi';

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
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  return (
    <BottomSheet visible={visible} onDismiss={onDismiss} snapPoint={0.55}>
      <Text style={styles.title}>Select payment method</Text>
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
              accessibilityState={{ selected: isSelected }}
              accessibilityLabel={`${method.label}${method.details ? `, ${method.details}` : ''}${
                isSelected ? ', selected' : ''
              }`}
            >
              <View style={styles.rowLeft}>
                <View style={styles.cardIconWrap}>
                  {method.type === 'apple_pay' ? (
                    <Text style={styles.walletIconText}>Apple Pay</Text>
                  ) : method.type === 'google_pay' ? (
                    <Text style={styles.walletIconText}>Google Pay</Text>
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
                    <Text style={styles.methodLabel}>{method.label}</Text>
                    {method.isDefault && (
                      <View style={styles.defaultBadge}>
                        <Text style={styles.defaultBadgeText}>Default</Text>
                      </View>
                    )}
                  </View>
                  {method.details ? (
                    <Text style={styles.methodDetails}>{method.details}</Text>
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

        {/* Add new card action */}
        {onAddCard && (
          <Pressable
            onPress={onAddCard}
            disabled={isSelecting}
            style={({ pressed }) => [styles.addCardRow, pressed && styles.addCardRowPressed]}
            accessibilityRole="button"
            accessibilityLabel="Add a new card"
          >
            <View style={styles.addCardIconWrap}>
              <AppIcon name="add-circle-outline" size="compact" color="brand" decorative />
            </View>
            <Text style={styles.addCardText}>Add new card</Text>
            <AppIcon concept="chevron-right" size="sm" color="textMuted" decorative />
          </Pressable>
        )}
      </ScrollView>

      {/* Secure payment trust indicator */}
      <View style={styles.trustFooter}>
        <AppIcon concept="lock" size="micro" color="textMuted" decorative />
        <Text style={styles.trustText}>Card details are collected securely</Text>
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
  walletIconText: {
    fontSize: TypographyV2.meta.size,
    fontWeight: '700',
    color: colors.textPrimary },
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
