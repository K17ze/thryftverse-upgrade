import React, { useMemo } from 'react';
import { Text, View, type LayoutChangeEvent } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useAppTheme } from '../../../theme/ThemeContext';
import { Control, Space } from '../../../theme/designTokens';
import { CreatorIconButton } from '../../controls';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { createDrawingWorkspaceStyles } from './drawingWorkspaceStyles';
import type { DrawingPersistence } from './useDrawingPersistence';

interface DrawingWorkspaceHeaderProps {
  topInset: number;
  ready: boolean;
  hiddenPreview: boolean;
  persistence: Pick<DrawingPersistence, 'status' | 'busy' | 'failedAction' | 'retry'>;
  snapshotPending?: boolean;
  snapshotError?: 'active' | 'unavailable' | null;
  onRetrySnapshot?: () => void;
  onClose: () => void;
  onDone: () => void;
  onLayout: (event: LayoutChangeEvent) => void;
}

export const DrawingWorkspaceHeader = React.memo(function DrawingWorkspaceHeader({
  topInset,
  ready,
  hiddenPreview,
  persistence,
  snapshotPending = false, snapshotError, onRetrySnapshot,
  onClose,
  onDone,
  onLayout,
}: DrawingWorkspaceHeaderProps) {
  const { colors } = useAppTheme();
  const { t } = useTranslation('creator');
  const styles = useMemo(() => createDrawingWorkspaceStyles(colors), [colors]);
  return (
    <View style={[styles.topBar, { paddingTop: topInset + Space.xs }]} onLayout={onLayout}>
      <CreatorIconButton
        icon="close"
        disabled={persistence.busy || snapshotPending}
        onPress={onClose}
        accessibilityLabel={t('drawing.close')}
        accessibilityHint={t('drawing.closeHint')}
      />
      <View style={{ flex: 1, marginHorizontal: Space.sm }}>
        {hiddenPreview && (
          <Text
            style={[styles.fallbackText, { textAlign: 'center' }]}
            accessibilityHint={t('drawing.hiddenPreviewHint')}
          >
            {t('drawing.hiddenPreview')}
          </Text>
        )}
        {snapshotPending ? <Text style={[styles.fallbackText, { textAlign: 'center' }]} accessibilityLiveRegion="polite">
          {t('drawing.finishingStroke')}</Text> : snapshotError ? <AnimatedPressable onPress={onRetrySnapshot}
          accessibilityLabel={t(snapshotError === 'active' ? 'drawing.finishStrokeFirst' : 'drawing.snapshotFailed')}
          accessibilityHint={t('drawing.retrySnapshotHint')} style={{ minHeight: Control.hit, justifyContent: 'center' }}>
          <Text style={[styles.fallbackText, { color: colors.dangerText, textAlign: 'center' }]} accessibilityRole="alert">
            {t(snapshotError === 'active' ? 'drawing.finishStrokeFirst' : 'drawing.snapshotFailed')}</Text>
        </AnimatedPressable> : persistence.status === 'failed' ? (
          <AnimatedPressable
            onPress={persistence.retry}
            accessibilityLabel={`${t(persistence.failedAction === 'discard' ? 'drawing.discardFailed' : 'drawing.saveFailed')}. ${t('drawing.retrySave')}`}
            accessibilityHint={t('drawing.retrySaveHint')}
            style={{ minHeight: Control.hit, justifyContent: 'center' }}
          >
            <Text
              accessibilityRole="alert"
              style={[styles.fallbackText, { color: colors.dangerText, textAlign: 'center' }]}
            >
              {t(
                persistence.failedAction === 'discard'
                  ? 'drawing.discardFailed'
                  : 'drawing.saveFailed',
              )}
            </Text>
            <Text style={[styles.fallbackText, { color: colors.brand, textAlign: 'center' }]}>
              {t('drawing.retrySave')}
            </Text>
          </AnimatedPressable>
        ) : (
          persistence.status !== 'idle' && (
            <Text
              accessibilityLiveRegion="polite"
              style={[styles.fallbackText, { textAlign: 'center' }]}
            >
              {t(persistence.status === 'saving' ? 'drawing.saving' : 'drawing.saved')}
            </Text>
          )
        )}
      </View>
      <AnimatedPressable
        disabled={!ready}
        accessibilityState={{ disabled: !ready, busy: persistence.busy || snapshotPending }}
        accessibilityLabel={t('drawing.done')}
        accessibilityHint={t('drawing.doneHint')}
        onPress={onDone}
        style={[styles.doneButton, { backgroundColor: colors.brand }]}
      >
        <Text style={[styles.doneText, { color: colors.textInverse }]}>{t('drawing.done')}</Text>
      </AnimatedPressable>
    </View>
  );
});
