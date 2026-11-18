import React from 'react';
import { View, Text } from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import { IconGrammar, FontFamily, Space } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { useAppTheme } from '../../../theme/ThemeContext';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { createOverlayStyles } from './layerContentShared';
// The badge's text is the export's text too: one rule, both renderers
// (`modules/thryft-media-export/src/stickerTimeFormats.ts`).
import { formatTimerLabel } from '../../../../modules/thryft-media-export/src/stickerTimeFormats';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

export function VoteLayerContent({ layer }: { layer: Extract<CreatorLayer, { type: 'vote' }> }) {
  const { payload } = layer;
  const { colors } = useAppTheme();
  const o = React.useMemo(() => createOverlayStyles(colors), [colors]);
  const hasTimer = payload.timerMs !== undefined && payload.timerMs > 0;
  const timerLabel = hasTimer ? formatTimerLabel(payload.timerMs!) : '';
  const { t } = useAppTranslation('creator');

  return (
    <View
      style={[o.overlayPill, { gap: Space.sm, minWidth: 160 }, payload.backgroundColor && { backgroundColor: payload.backgroundColor }]}
      accessibilityLabel={t('layers.voteA11y', { question: payload.question, timer: hasTimer ? t('layers.voteTimer', { label: timerLabel }) : '' })}
      accessibilityHint={t('layers.voteHint')}
      accessibilityRole="summary"
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Space.sm, flexWrap: 'wrap', justifyContent: 'center' }}>
        <Text style={[o.overlayBodySemibold, { textAlign: 'center', flexShrink: 1 }]}>{payload.question}</Text>
        {hasTimer && (
          <View style={o.overlayTimerBadge}>
            <AppIcon name="timer-outline" size={IconGrammar.badge} color={colors.textPrimary} decorative />
            <Text style={[o.overlayLabel, { fontFamily: TypographyV2.body.fontFamily }]}>{timerLabel}</Text>
          </View>
        )}
      </View>
      <View style={{ flexDirection: 'row', gap: Space.sm, flexWrap: 'wrap', justifyContent: 'center' }}>
        {payload.options.map((opt) => (
          <View key={opt.id} style={o.overlayOption}>
            <Text style={[o.overlayLabel, { fontFamily: FontFamily.medium, fontSize: TypographyV2.caption.size }]} numberOfLines={1}>{opt.label}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}
