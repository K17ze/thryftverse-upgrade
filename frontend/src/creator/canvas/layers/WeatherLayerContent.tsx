import React from 'react';
import { View, Text } from 'react-native';
import { Radius, Space } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { useAppTheme } from '../../../theme/ThemeContext';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { EmojiArtworkIcon } from '../../shared/emojiArtworkIcon';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

// ── Weather layer content ──────────────────────────────────────────
export function WeatherLayerContent({ layer }: { layer: Extract<CreatorLayer, { type: 'weather' }> }) {
  const { payload } = layer;
  const { colors } = useAppTheme();
  // The same reading `weatherCardTexts` builds for the export and the
  // published render: the degree only exists with a number in it - a payload
  // with no temperature draws the condition alone, never "NaN°".
  const temp = typeof payload.temperature === 'number' && Number.isFinite(payload.temperature)
    ? `${Math.round(payload.temperature)}°`
    : '';
  const mainLine = `${temp} ${payload.condition ?? ''}`.trim();
  const { t } = useAppTranslation('creator');
  return (
    <View style={{
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingHorizontal: Space.md,
      paddingVertical: Space.smMd,
      borderRadius: Radius.md,
      backgroundColor: payload.backgroundColor ?? colors.mediaOverlayScrim,
      minWidth: 120 }} accessibilityLabel={t('layers.weatherA11y', { main: mainLine, location: payload.locationName ? t('layers.weatherLocation', { location: payload.locationName }) : '' })} accessibilityRole="text" accessibilityHint={t('layers.weatherHint')}>
      <EmojiArtworkIcon emoji={payload.emoji} size={TypographyV2.priceList.size} />
      <View style={{ gap: Space.xxs }}>
        <Text style={{ fontFamily: TypographyV2.meta.fontFamily, fontSize: TypographyV2.caption.size, color: payload.textColor }} numberOfLines={1}>
          {mainLine}
        </Text>
        {payload.locationName ? (
          <Text style={{ fontFamily: TypographyV2.meta.fontFamily, fontSize: TypographyV2.meta.size, color: payload.textColor, opacity: 0.7 }} numberOfLines={1}>
            {payload.locationName}
          </Text>
        ) : null}
      </View>
    </View>
  );
}
