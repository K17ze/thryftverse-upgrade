import React from 'react';
import { View, Text } from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import { Space, Radius, IconGrammar } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { useAppTheme } from '../../../theme/ThemeContext';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { timeChipText } from '../../../../modules/thryft-media-export/src/stickerChipGeometry';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

// ── Time layer content ─────────────────────────────────────────────
export function TimeLayerContent({ layer }: { layer: Extract<CreatorLayer, { type: 'time' }> }) {
  const { payload } = layer;
  const { colors } = useAppTheme();
  // The same resolver the export gates on: a stored `label` wins, a legacy
  // payload formats `displayTime` on this engine, and an unparseable one draws
  // the chip's chrome with no clock — never the words "Invalid Date".
  const timeStr = timeChipText(payload) ?? '';
  const { t } = useAppTranslation('creator');
  return (
    <View style={{
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingHorizontal: Space.smMd,
      paddingVertical: Space.sm,
      borderRadius: Radius.md,
      backgroundColor: payload.backgroundColor ?? colors.mediaOverlayScrim,
      minWidth: 80 }} accessibilityLabel={timeStr ? t('layers.timeA11y', { time: timeStr }) : t('layers.timeName')} accessibilityRole="text" accessibilityHint={t('layers.timeHint')}>
      <AppIcon name="time-outline" size={IconGrammar.metadata} color={payload.textColor} decorative />
      <Text style={{ fontFamily: TypographyV2.meta.fontFamily, fontSize: TypographyV2.caption.size, color: payload.textColor }} numberOfLines={1}>
        {timeStr}
      </Text>
    </View>
  );
}
