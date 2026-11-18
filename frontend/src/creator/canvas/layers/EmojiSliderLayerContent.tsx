import React from 'react';
import { View, Text } from 'react-native';
import { Radius, Space } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { useAppTheme } from '../../../theme/ThemeContext';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { EmojiArtworkIcon } from '../../shared/emojiArtworkIcon';
import { createOverlayStyles } from './layerContentShared';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

export function EmojiSliderLayerContent({ layer }: { layer: Extract<CreatorLayer, { type: 'emojiSlider' }> }) {
  const { payload } = layer;
  const { colors } = useAppTheme();
  const o = React.useMemo(() => createOverlayStyles(colors), [colors]);
  const { t } = useAppTranslation('creator');
  return (
    <View style={[o.overlayPill, { minWidth: 200, maxWidth: '100%' }]} accessibilityLabel={t('layers.emojiSliderA11y', { emoji: payload.emoji, question: payload.question })}
    accessibilityHint={t('layers.emojiSliderHint')} accessibilityRole="adjustable">
      <Text style={[o.overlayBodySemibold, { marginBottom: Space.smMd, textAlign: 'center' }]}>{payload.question}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Space.smMd }}>
        <EmojiArtworkIcon emoji={payload.emoji} size={TypographyV2.display.size} />
        <View style={o.overlayTrack}>
          <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: '50%', borderRadius: Radius.full, backgroundColor: payload.sliderColor }} />
          <View style={[o.overlayThumb, { borderColor: payload.sliderColor }]} />
        </View>
        {payload.endLabel ? (
          <Text style={{ color: colors.textSecondary, fontFamily: TypographyV2.display.fontFamily, fontSize: TypographyV2.meta.size }}>{payload.endLabel}</Text>
        ) : null}
      </View>
    </View>
  );
}
