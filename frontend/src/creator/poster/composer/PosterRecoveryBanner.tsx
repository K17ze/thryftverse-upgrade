/**
 * PosterRecoveryBanner — inline crash-recovery notice for the Poster
 * composer.
 *
 * Extracted from PosterComposerScreen (pure extraction — no visual or
 * behavioral change). Presentational only: visibility is decided by the
 * parent (`hasPendingRecovery && <PosterRecoveryBanner />`); all actions
 * arrive as props.
 */
import React from 'react';
import { View, Text, type ViewStyle, type TextStyle } from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import type { ThemeColors } from '../../../theme/ThemeContext';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

// ── Types ────────────────────────────────────────────────────────────

/**
 * The subset of the screen's StyleSheet styles the banner renders. The
 * parent passes its full `styles` object; only these keys are read.
 */
export interface PosterRecoveryBannerStyles {
  recoveryBanner: ViewStyle;
  recoveryText: TextStyle;
  recoveryBtn: ViewStyle;
  recoveryBtnText: TextStyle;
  recoveryDismiss: ViewStyle;
}

export interface PosterRecoveryBannerProps {
  /** Screen styles (the parent's full createStyles() object). */
  styles: PosterRecoveryBannerStyles;
  /** Theme colors. */
  colors: ThemeColors;
  /** Restores the crashed/unsaved project into the editor. */
  recoverCrashedProject: () => Promise<void>;
  /** Dismisses the recovery offer. */
  dismissRecovery: () => void;
}

export function PosterRecoveryBanner({
  styles,
  colors,
  recoverCrashedProject,
  dismissRecovery,
}: PosterRecoveryBannerProps) {
  const { t } = useAppTranslation('creator');
  return (
    <View style={[styles.recoveryBanner, { borderLeftColor: colors.brand }]}>
      <AppIcon concept="error" size="standard" color="textPrimary" decorative />
      <Text style={[styles.recoveryText, { color: colors.textPrimary }]}>{t('poster.recovery.prompt')}</Text>
      <AnimatedPressable
        onPress={() => { void recoverCrashedProject(); }}
        style={styles.recoveryBtn}
        accessibilityLabel={t('poster.recovery.recoverA11y')}
        accessibilityHint={t('poster.recovery.recoverHint')}
        accessibilityRole="button"
      >
        <Text style={[styles.recoveryBtnText, { color: colors.brand }]}>{t('poster.recovery.recover')}</Text>
      </AnimatedPressable>
      <AnimatedPressable
        onPress={dismissRecovery}
        style={styles.recoveryDismiss}
        accessibilityLabel={t('poster.recovery.dismissA11y')}
        accessibilityHint={t('poster.recovery.dismissHint')}
        accessibilityRole="button"
      >
        <AppIcon concept="close" size="standard" color="textSecondary" decorative />
      </AnimatedPressable>
    </View>
  );
}
