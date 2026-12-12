/**
 * EditGroupStates — the gate states for the edit-group screen: missing or
 * non-group conversation, the permission check in flight, and the
 * restricted state for members when group-info editing is admin-limited.
 * Presentation only; extracted verbatim from EditGroupScreen.
 */
import React from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { FlagshipHeader, FlagshipScreen } from '../flagship';
import { Caption } from '../ui/Text';
import { AppIcon } from '../common/AppIcon';
import { AnimatedPressable } from '../AnimatedPressable';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { Control, Space } from '../../theme/designTokens';

export function EditGroupNotFound({ onBack }: { onBack: () => void }) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('groups');
  return (
    <FlagshipScreen
      header={<FlagshipHeader title={t('edit.title')} onBack={onBack} />}
      scrollEnabled={false}
    >
      <View style={styles.center}>
        <Caption color={colors.textMuted}>{t('info.notFound')}</Caption>
      </View>
    </FlagshipScreen>
  );
}

export function EditGroupChecking({ onBack }: { onBack: () => void }) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('groups');
  return (
    <FlagshipScreen
      header={<FlagshipHeader title={t('edit.title')} onBack={onBack} />}
      scrollEnabled={false}
    >
      <View style={styles.center} accessibilityLabel={t('edit.checkingPermissions')}>
        <ActivityIndicator color={colors.textPrimary} />
      </View>
    </FlagshipScreen>
  );
}

export function EditGroupPermissionUnavailable({
  onBack,
  onRetry,
}: {
  onBack: () => void;
  onRetry: () => void;
}) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('groups');
  return (
    <FlagshipScreen
      header={<FlagshipHeader title={t('edit.title')} onBack={onBack} />}
      scrollEnabled={false}
    >
      <View style={styles.center}>
        <AppIcon name="cloud-offline-outline" size="lg" color="textMuted" accessible={false} />
        <Caption color={colors.textMuted} style={styles.permissionCopy}>
          {t('edit.permissionCheckFailed')}
        </Caption>
        <AnimatedPressable
          onPress={onRetry}
          style={styles.retryButton}
          activeOpacity={0.7}
          scaleValue={0.98}
          accessibilityRole="button"
          accessibilityLabel={t('edit.retryPermissionsA11y')}
        >
          <Caption color={colors.brand}>{t('edit.retryPermissions')}</Caption>
        </AnimatedPressable>
      </View>
    </FlagshipScreen>
  );
}

export function EditGroupRestricted({ onBack }: { onBack: () => void }) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('groups');
  return (
    <FlagshipScreen
      header={<FlagshipHeader title={t('edit.identityTitle')} onBack={onBack} />}
      scrollEnabled={false}
    >
      <View style={styles.center}>
        <AppIcon name="lock" size="lg" color="textMuted" accessible={false} />
        <Caption color={colors.textMuted} style={styles.permissionCopy}>
          {t('edit.restrictedBody')}
        </Caption>
      </View>
    </FlagshipScreen>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.xl,
  },
  permissionCopy: {
    textAlign: 'center',
    maxWidth: 280,
  },
  retryButton: {
    minHeight: Control.row,
    minWidth: 88,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Space.md,
  },
});
