import React from 'react';
import { View, Text } from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import { Space } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { useAppTheme } from '../../../theme/ThemeContext';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { EmojiArtworkIcon } from '../../shared/emojiArtworkIcon';
import { createOverlayStyles } from './layerContentShared';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

export function QuizLayerContent({ layer }: { layer: Extract<CreatorLayer, { type: 'quiz' }> }) {
  const { payload } = layer;
  const { colors } = useAppTheme();
  const o = React.useMemo(() => createOverlayStyles(colors), [colors]);
  const { t } = useAppTranslation('creator');
  return (
    <View style={[o.overlayPill, { gap: Space.smMd, minWidth: 180 }]} accessibilityLabel={t('layers.quizA11y', { emoji: payload.emoji, question: payload.question })}
    accessibilityHint={t('layers.quizHint')} accessibilityRole="summary">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Space.sm }}>
        <EmojiArtworkIcon emoji={payload.emoji} size={TypographyV2.sectionTitle.size} />
        <Text style={[o.overlayBody, { fontFamily: TypographyV2.sectionTitle.fontFamily, flex: 1 }]}>{payload.question}</Text>
      </View>
      <View style={{ gap: Space.sm }}>
        {payload.options.map((opt) => {
          const isCorrect = opt.id === payload.correctOptionId;
          return (
            <View key={opt.id} style={[
              o.overlayOption,
              { flexDirection: 'row', justifyContent: 'space-between', maxWidth: '100%', flex: 0 },
              isCorrect && o.overlayOptionCorrect,
            ]}>
              <Text style={[o.overlayOptionText, isCorrect && o.overlayOptionTextCorrect]}>
                {opt.label}
              </Text>
              {isCorrect && (
                <View style={o.overlayCorrectBadge}>
                  <AppIcon concept="check" size="micro" color="surface" decorative />
                </View>
              )}
            </View>
          );
        })}
      </View>
    </View>
  );
}
