import React from 'react';
import { View, Text } from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import { Space, IconGrammar } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { useAppTheme } from '../../../theme/ThemeContext';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { createOverlayStyles } from './layerContentShared';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

export function QuestionLayerContent({ layer }: { layer: Extract<CreatorLayer, { type: 'question' }> }) {
  const { payload } = layer;
  const { colors } = useAppTheme();
  const o = React.useMemo(() => createOverlayStyles(colors), [colors]);
  const { t } = useAppTranslation('creator');
  return (
    <View style={[o.overlayPill, { minWidth: 180, maxWidth: '100%' }, { backgroundColor: payload.backgroundColor }]} accessibilityLabel={t('layers.questionA11y', { prompt: payload.prompt })}
    accessibilityHint={t('layers.questionHint')} accessibilityRole="search">
      {/* The prompt colour is part of the document: `QuestionPicker.tsx:31-44`
          writes `backgroundColor` and `textColor` as a pair, and the published
          render paints the card with them (`compositionRenderer.ts:1826-1838`).
          Reading the theme instead put theme ink on a fixed card - black prompt
          on a dark red card in the light theme, and an exported frame that did
          not match what was composed. */}
      {/* `overlayPill` centres its children, and both renderers centre each line of the prompt inside the
          room they measured (`emitText` with `anchor: 'middle'`, `buildCardParagraph` with align 'center').
          The preview has to say the same thing, the way `VoteLayerContent.tsx:28` says it for a poll. */}
      <Text style={[o.overlayBodySemibold, { color: payload.textColor, fontSize: TypographyV2.bodyStrong.size, textAlign: 'center', marginBottom: Space.sm }]}>{payload.prompt}</Text>
      <View style={o.overlayInputAffordance}>
        <AppIcon name="chatbubbles-outline" size={IconGrammar.metadata} color={colors.textSecondary} decorative />
        {/* An input row is one line. The hint is clamped here exactly as the frame clamps it with
            `fitLabel` and the exported file with its own paragraph bound, so a placeholder the author
            wrote long ellipsises at the room between the glyph and the ring instead of growing the row
            the ring is centred in. An Android field hint behaves the same way - Depop's
            `RefundFixedAmountCell.setHint` sets its `AppCompatEditText` hint and the field shows one
            line of it. */}
        <Text numberOfLines={1} style={{ flex: 1, color: colors.textSecondary, fontFamily: TypographyV2.bodyStrong.fontFamily, fontSize: TypographyV2.meta.size }}>{payload.placeholder}</Text>
        <View style={o.overlaySendHint}>
          <AppIcon name="arrow-up" size={IconGrammar.badge} color={colors.textMuted} decorative />
        </View>
      </View>
    </View>
  );
}
