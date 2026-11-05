import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import type { ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, HitSlop, DockConstants } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { haptics } from '../../utils/haptics';
import { AppIcon } from '../../components/common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';

interface ListingPreviewFooterProps {
  origin?: 'sell' | 'edit';
  onBack: () => void;
  bottomInset: number;
}

export function ListingPreviewFooter({
  origin,
  onBack,
  bottomInset }: ListingPreviewFooterProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('preview');
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const secondaryLabel = origin === 'sell'
    ? t('footer.returnToPublish')
    : origin === 'edit'
    ? t('footer.returnToSave')
    : null;

  return (
    <View style={[styles.container, { paddingBottom: Math.max(bottomInset, 12) }]}>
      <Pressable
        style={styles.secondaryBtn}
        onPress={() => { haptics.press(); onBack(); }}
        hitSlop={HitSlop.around(IconSize.sm)}
        accessibilityRole="button"
        accessibilityLabel={t('footer.backToEdit')}
      >
        <AppIcon name="chevron-back" size={IconSize.sm} color="textPrimary" accessible={false} />
        <Text style={styles.secondaryText}>{t('footer.backToEdit')}</Text>
      </Pressable>

      {secondaryLabel && (
        <Pressable
          style={styles.primaryBtn}
          onPress={() => { haptics.press(); onBack(); }}
          hitSlop={{ top: HitSlop.around(IconSize.sm), bottom: HitSlop.around(IconSize.sm), left: HitSlop.around(IconSize.sm), right: HitSlop.around(IconSize.sm) }}
          accessibilityRole="button"
          accessibilityLabel={secondaryLabel}
        >
          <Text style={styles.primaryText}>{secondaryLabel}</Text>
        </Pressable>
      )}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  container: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingTop: Space.md,
    backgroundColor: colors.background,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingVertical: Space.smMd,
    paddingHorizontal: Space.md,
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    minHeight: DockConstants.secondaryButtonHeight },
  secondaryText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary },
  primaryBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Space.smMd,
    borderRadius: Radius.lg,
    backgroundColor: colors.brand,
    minHeight: DockConstants.secondaryButtonHeight },
  primaryText: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    color: colors.textInverse } });
}
