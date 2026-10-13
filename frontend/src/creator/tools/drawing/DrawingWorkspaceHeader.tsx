import React, { useMemo } from 'react';
import { Text, View, type LayoutChangeEvent } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useAppTheme } from '../../../theme/ThemeContext';
import { Space } from '../../../theme/designTokens';
import { CreatorIconButton } from '../../controls';
import { PressScale } from '../../shared/CreatorAnimations';
import { createDrawingWorkspaceStyles } from './drawingWorkspaceStyles';

interface DrawingWorkspaceHeaderProps {
  topInset: number;
  ready: boolean;
  hiddenPreview: boolean;
  onClose: () => void;
  onDone: () => void;
  onLayout: (event: LayoutChangeEvent) => void;
}

export const DrawingWorkspaceHeader = React.memo(function DrawingWorkspaceHeader({
  topInset,
  ready,
  hiddenPreview,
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
        onPress={onClose}
        accessibilityLabel={t('drawing.close')}
        accessibilityHint={t('drawing.closeHint')}
      />
      {hiddenPreview && (
        <Text
          style={[
            styles.fallbackText,
            { flex: 1, marginHorizontal: Space.sm, textAlign: 'center' },
          ]}
          accessibilityHint={t('drawing.hiddenPreviewHint')}
        >
          {t('drawing.hiddenPreview')}
        </Text>
      )}
      <PressScale
        disabled={!ready}
        accessibilityState={{ disabled: !ready }}
        accessibilityLabel={t('drawing.done')}
        accessibilityHint={t('drawing.doneHint')}
        onPress={onDone}
        style={[styles.doneButton, { backgroundColor: colors.brand, opacity: ready ? 1 : 0.4 }]}
      >
        <Text style={[styles.doneText, { color: colors.textInverse }]}>{t('drawing.done')}</Text>
      </PressScale>
    </View>
  );
});
