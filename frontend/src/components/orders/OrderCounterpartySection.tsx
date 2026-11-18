import React, { useMemo } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Radius, Stroke, Control } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { CachedImage } from '../CachedImage';
import { haptics } from '../../utils/haptics';
import { openProfile } from '../../navigation/openProfile';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export interface CounterpartyInfo {
  role: 'Seller' | 'Buyer';
  id: string;
  username: string;
  avatar?: string | null;
}

interface Props {
  counterparty: CounterpartyInfo;
  listingId: string;
  currentUserId?: string;
  onMessage: (counterparty: CounterpartyInfo, listingId: string) => void;
  navigation: any;
}

export function OrderCounterpartySection({
  counterparty,
  listingId,
  currentUserId,
  onMessage,
  navigation }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('orders');
  // The role labels are receipt copy and live in the commerce namespace
  // (en.json order.receipt.roleSeller / roleBuyer — the same keys
  // OrderReceiptScreen reads). Reading them through the typed `orders` seam with a
  // `commerce:` prefix does not resolve, so this reads them from their owner.
  const { t: tReceipt } = useAppTranslation('commerce');
  const roleLabel = tReceipt(counterparty.role === 'Seller' ? 'order.receipt.roleSeller' : 'order.receipt.roleBuyer');
  const roleNoun = roleLabel.toLowerCase();

  const themed = useMemo(() => ({
    sectionLabel: { color: colors.textMuted },
    counterpartyName: { color: colors.textPrimary },
    counterpartyBtn: { borderColor: colors.border },
    counterpartyBtnText: { color: colors.brand } }), [colors]);

  return (
    <View style={styles.counterpartySection}>
      <Text style={[styles.sectionLabel, themed.sectionLabel]}>{roleLabel}</Text>
      <View style={styles.counterpartyRow}>
        <Pressable
          style={styles.counterpartyIdentity}
          onPress={() => { haptics.tap(); openProfile(navigation, counterparty.id, currentUserId); }}
          accessibilityRole="button"
          accessibilityLabel={t('detail.viewProfileA11y', { role: roleLabel, username: counterparty.username })}
        >
          <CachedImage
            uri={counterparty.avatar ?? ''}
            style={styles.counterpartyAvatar}
            contentFit="cover"
          />
          <Text style={[styles.counterpartyName, themed.counterpartyName]} numberOfLines={1}>
            @{counterparty.username}
          </Text>
        </Pressable>
        <View style={styles.counterpartyActions}>
          <Pressable
            style={({ pressed }) => [styles.counterpartyBtn, themed.counterpartyBtn, pressed && styles.counterpartyBtnPressed]}
            onPress={() => onMessage(counterparty, listingId)}
            accessibilityRole="button"
            accessibilityLabel={t('detail.actionMessageRole', { role: roleNoun })}
          >
            <Text style={[styles.counterpartyBtnText, themed.counterpartyBtnText]}>{t('common:buttons.message')}</Text>
          </Pressable>
          <Pressable
            style={({ pressed }) => [styles.counterpartyBtn, themed.counterpartyBtn, pressed && styles.counterpartyBtnPressed]}
            onPress={() => { haptics.tap(); openProfile(navigation, counterparty.id, currentUserId); }}
            accessibilityRole="button"
            accessibilityLabel={t('detail.viewRoleProfileA11y', { role: roleNoun })}
          >
            <Text style={[styles.counterpartyBtnText, themed.counterpartyBtnText]}>{t('detail.viewProfile')}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  counterpartySection: {
    paddingVertical: Space.sm },
  counterpartyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.sm },
  counterpartyIdentity: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm },
  counterpartyAvatar: {
    width: Space.xxl,
    height: Space.xxl,
    borderRadius: Radius.full },
  counterpartyName: {
    flex: 1,
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing },
  counterpartyActions: {
    flexDirection: 'row',
    gap: Space.sm },
  counterpartyBtn: {
    paddingVertical: Space.sm,
    paddingHorizontal: Space.md,
    borderRadius: Radius.md,
    borderWidth: Stroke.standard,
    minHeight: Control.row,
    alignItems: 'center',
    justifyContent: 'center' },
  counterpartyBtnText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },
  counterpartyBtnPressed: {
    opacity: 0.7 },
  sectionLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    textTransform: 'uppercase',
    marginBottom: Space.sm } });
