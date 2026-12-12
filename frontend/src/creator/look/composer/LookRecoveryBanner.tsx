import React from 'react';
import { View, Text } from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import type { CreatorContextValue } from '../../core/session/CreatorContext';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { lookComposerStyles as styles } from '../LookComposerStyles';
import { DraftSaveFailure } from '../../shared/DraftSaveFailure';

// ── Crash recovery banner (presentational) ──────────────────────────
// Extracted from LookComposerScreen — pure relocation, no changes.
export function LookRecoveryBanner({
  autosaveStatus,
  retryAutosave,
  accountChanged,
  isDirty,
  saveDeviceRecoveryCopy,
  hasPendingRecovery,
  recoverCrashedProject,
  dismissRecovery,
  colors }: {
  autosaveStatus: CreatorContextValue['autosaveStatus'];
  retryAutosave: CreatorContextValue['retryAutosave'];
  accountChanged: boolean;
  isDirty: boolean;
  saveDeviceRecoveryCopy: CreatorContextValue['saveDeviceRecoveryCopy'];
  hasPendingRecovery: boolean;
  recoverCrashedProject: CreatorContextValue['recoverCrashedProject'];
  dismissRecovery: CreatorContextValue['dismissRecovery'];
  colors: ReturnType<typeof useAppTheme>['colors'];
}) {
  const { t } = useAppTranslation('creator');
  return (
    <>
      {(autosaveStatus === 'failed' || (accountChanged && isDirty)) && (
        <DraftSaveFailure onRetry={retryAutosave} accountChanged={accountChanged} onSaveDeviceCopy={saveDeviceRecoveryCopy} />
      )}
      {/* ── Crash recovery banner ──────────────────────────────────── */}
      {/* When a pending crash journal entry is detected, show a recovery
          prompt at the top of the composer. The user can recover the
          last saved project or dismiss the prompt. */}
      {hasPendingRecovery && (
        <View style={[styles.recoveryBanner, { borderLeftColor: colors.brand, backgroundColor: colors.surfaceAlt }]}>
          <AppIcon name="alert" size="standard" color="textPrimary" decorative />
          <Text style={[styles.recoveryText, { color: colors.textPrimary }]}>{t('look.recovery.title')}</Text>
          <AnimatedPressable
            onPress={() => { void recoverCrashedProject(); }}
            style={[styles.recoveryBtn, { backgroundColor: colors.brand }]}
            accessibilityLabel={t('look.recovery.recoverA11y')}
            accessibilityHint={t('look.recovery.recoverHint')}
            accessibilityRole="button"
          >
            <Text style={[styles.recoveryBtnText, { color: colors.textInverse }]}>{t('look.recovery.recover')}</Text>
          </AnimatedPressable>
          <AnimatedPressable
            onPress={dismissRecovery}
            style={styles.recoveryDismiss}
            accessibilityLabel={t('look.recovery.dismissA11y')}
            accessibilityHint={t('look.recovery.dismissHint')}
            accessibilityRole="button"
          >
            <AppIcon concept="close" size="sm" color="textSecondary" decorative />
          </AnimatedPressable>
        </View>
      )}
    </>
  );
}
