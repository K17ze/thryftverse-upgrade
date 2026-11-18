import React, { useMemo } from 'react';
import { View, StyleSheet, Platform } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Radius, Space, Stroke } from '../../theme/designTokens';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { AppButton } from '../ui/AppButton';
import { saveCtaTitle } from './outfitBuilderViewModels';

export interface OutfitBuilderFooterProps {
  filledCount: number;
  onSave: () => void;
  onShare: () => void;
  isSaving?: boolean;
}

/** Footer CTA — share shortcut + save button gated on ≥2 selected items. */
function OutfitBuilderFooterImpl({ filledCount, onSave, onShare, isSaving = false }: OutfitBuilderFooterProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.footer}>
      <View style={styles.footerRow}>
        <AnimatedPressable
          style={styles.shareBtn}
          onPress={onShare}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="Share outfit"
          hapticFeedback="light"
        >
          <AppIcon concept="share" size="standard" color="textPrimary" decorative />
        </AnimatedPressable>
        <View style={{ flex: 1 }}>
          <AppButton
            title={isSaving ? 'Saving outfit…' : saveCtaTitle(filledCount)}
            variant={filledCount >= 2 ? 'primary' : 'secondary'}
            size="lg"
            onPress={() => { void onSave(); }}
            disabled={filledCount < 2 || isSaving}
            loading={isSaving}
            icon={<AppIcon concept="bookmark" size="compact" color={filledCount >= 2 ? colors.background : colors.textPrimary} decorative />}
            trailingIcon={<AppIcon concept="forward" size="compact" color={filledCount >= 2 ? colors.background : colors.textMuted} decorative />}
          />
        </View>
      </View>
    </View>
  );
}

export const OutfitBuilderFooter = React.memo(OutfitBuilderFooterImpl);

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  footer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: Space.md,
    paddingTop: Space.sm,
    paddingBottom: Platform.OS === 'ios' ? Space.md : Space.sm,
    backgroundColor: colors.background,
    borderTopWidth: Stroke.standard,
    borderTopColor: colors.border },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm },
  shareBtn: {
    width: Space.xlXxl,
    height: Space.xlXxl,
    borderRadius: Radius.md,
    borderWidth: Stroke.standard,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    justifyContent: 'center',
    alignItems: 'center' } });
}
