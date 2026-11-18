import React from 'react';
import { View, Text } from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import { FontFamily, Space } from '../../../theme/designTokens';
import { useAppTheme } from '../../../theme/ThemeContext';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { createOverlayStyles } from './layerContentShared';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

export function LookLayerContent({ layer }: { layer: Extract<CreatorLayer, { type: 'look' }> }) {
  const { payload } = layer;
  const { colors } = useAppTheme();
  const o = React.useMemo(() => createOverlayStyles(colors), [colors]);
  const { t } = useAppTranslation('creator');
  return (
    <View style={[o.overlayPill, { flexDirection: 'row', gap: Space.xs }]} accessibilityLabel={t('layers.lookA11y', { caption: payload.snapshotCaption || t('layers.lookFallbackCaption') })}
    accessibilityHint={t('layers.lookHint')} accessibilityRole="link">
      <AppIcon name="shirt-outline" size="micro" color="textPrimary" decorative />
      <Text style={[o.overlayLabel, { fontFamily: FontFamily.medium }]} numberOfLines={1}>{payload.snapshotCaption || t('layers.lookFallbackCaption')}</Text>
    </View>
  );
}
