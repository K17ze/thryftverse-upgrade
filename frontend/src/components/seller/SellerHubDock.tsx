import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, FontFamily, DockConstants } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export interface SellerHubDockProps {
  onListNewPiece: () => void;
}

/**
 * SellerHubDock — the primary action below the scroll, with its own safe area.
 * Extracted so SellerHubScreen stays a lean orchestrator; behavior and
 * feedback (medium haptic, 0.97 press) are unchanged.
 */
export const SellerHubDock: React.FC<SellerHubDockProps> = ({ onListNewPiece }) => {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const { t } = useAppTranslation('myProfile');

  return (
    <View
      pointerEvents="box-none"
      style={[styles.primaryDock, { paddingBottom: Math.max(Space.lg, insets.bottom + Space.sm) }]}
    >
      <AnimatedPressable
        style={[styles.primaryActionBtn, { backgroundColor: colors.brand }]}
        onPress={onListNewPiece}
        activeOpacity={0.8}
        scaleValue={0.97}
        hapticFeedback="medium"
        accessibilityRole="button"
        accessibilityLabel={t('sellerHub.dock.listNewPieceA11y')}
      >
        <Text style={[styles.primaryActionText, { color: colors.textInverse }]}>{t('sellerHub.dock.listNewPiece')}</Text>
      </AnimatedPressable>
    </View>
  );
};

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    primaryDock: {
      backgroundColor: colors.background,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.borderSubtle,
      paddingTop: Space.sm,
      paddingHorizontal: Space.md,
      paddingBottom: Space.lg,
    },
    primaryActionBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Space.xs,
      minHeight: DockConstants.primaryButtonHeight,
      paddingVertical: Space.sm,
      borderRadius: Radius.md,
    },
    primaryActionText: {
      fontSize: TypographyV2.bodyStrong.size,
      lineHeight: TypographyV2.bodyStrong.lineHeight,
      letterSpacing: TypographyV2.bodyStrong.letterSpacing,
      fontFamily: FontFamily.bold,
    },
  });
}
