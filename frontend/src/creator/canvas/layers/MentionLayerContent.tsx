import React from 'react';
import { View, Text } from 'react-native';
import { Space } from '../../../theme/designTokens';
import { useAppTheme } from '../../../theme/ThemeContext';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { createOverlayStyles } from './layerContentShared';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

export function MentionLayerContent({ layer }: { layer: Extract<CreatorLayer, { type: 'mention' }> }) {
  const { payload } = layer;
  const { colors } = useAppTheme();
  const o = React.useMemo(() => createOverlayStyles(colors), [colors]);
  const { t } = useAppTranslation('creator');
  return (
    <View style={[o.overlayPill, { flexDirection: 'row', paddingHorizontal: Space.smMd, paddingVertical: Space.xs }]} accessibilityLabel={t('layers.mentionA11y', { username: payload.username })}
    accessibilityHint={t('layers.mentionHint')} accessibilityRole="link">
      <Text style={o.overlayBodySemibold}>@{payload.username}</Text>
    </View>
  );
}
