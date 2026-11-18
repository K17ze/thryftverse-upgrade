import React from 'react';
import { View, Text } from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import { Space, Radius, IconGrammar } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { useAppTheme } from '../../../theme/ThemeContext';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { locationChipText } from '../../../../modules/thryft-media-export/src/stickerChipGeometry';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

// ── Location layer content ─────────────────────────────────────────
export function LocationLayerContent({ layer }: { layer: Extract<CreatorLayer, { type: 'location' }> }) {
  const { payload } = layer;
  const { colors } = useAppTheme();
  // The same resolver the export gates on: a place name with nothing in it
  // leaves the pin alone on the pill, which is what the published render draws.
  const place = locationChipText(payload) ?? '';
  const { t } = useAppTranslation('creator');
  return (
    <View style={{
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingHorizontal: Space.smMd,
      paddingVertical: Space.sm,
      borderRadius: Radius.md,
      backgroundColor: colors.mediaOverlayScrim,
      minWidth: 100 }} accessibilityLabel={place ? t('layers.locationA11y', { place }) : t('layers.locationName')} accessibilityRole="link" accessibilityHint={t('layers.locationHint')}>
      <AppIcon name="location-outline" size={IconGrammar.metadata} color={colors.scrimTextPrimary} decorative />
      <Text style={{ fontFamily: TypographyV2.meta.fontFamily, fontSize: TypographyV2.caption.size, color: colors.scrimTextPrimary }} numberOfLines={1}>
        {place}
      </Text>
    </View>
  );
}
