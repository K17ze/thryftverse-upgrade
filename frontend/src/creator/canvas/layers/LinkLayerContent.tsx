import React from 'react';
import { View, Text } from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import { Radius, IconGrammar, Space } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { linkChipText } from '../../../../modules/thryft-media-export/src/stickerChipGeometry';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

// ── Link layer content ─────────────────────────────────────────────
export function LinkLayerContent({ layer }: { layer: Extract<CreatorLayer, { type: 'link' }> }) {
  const { payload } = layer;
  // The same resolver the export gates on: an empty call to action leaves the
  // chain alone on the pill, which is what the published render draws.
  const cta = linkChipText(payload) ?? '';
  const { t } = useAppTranslation('creator');
  // The destination the call to action points at, set small under it. A
  // persisted payload can predate the picker's normalisation — or arrive from
  // a draft or an import — so a URL that will not parse hides the line rather
  // than throwing into the canvas.
  const host = React.useMemo(() => {
    if (typeof payload.url !== 'string' || payload.url.length === 0) return null;
    try {
      return new URL(payload.url).hostname || null;
    } catch {
      return null;
    }
  }, [payload.url]);
  return (
    <View style={{
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingHorizontal: Space.md,
      paddingVertical: Space.smMd,
      borderRadius: Radius.md,
      backgroundColor: payload.backgroundColor,
      minWidth: 120 }} accessibilityLabel={[t('layers.linkName'), cta, host].filter(Boolean).join(', ')} accessibilityRole="link" accessibilityHint={t('layers.linkHint')}>
      <AppIcon name="link-outline" size={IconGrammar.metadata} color={payload.textColor} decorative />
      <View style={{ flexShrink: 1 }}>
        <Text style={{ fontFamily: TypographyV2.meta.fontFamily, fontSize: TypographyV2.caption.size, color: payload.textColor }} numberOfLines={1}>
          {cta}
        </Text>
        {host ? (
          <Text style={{ fontFamily: TypographyV2.meta.fontFamily, fontSize: TypographyV2.meta.size, color: payload.textColor, opacity: 0.72 }} numberOfLines={1}>
            {host}
          </Text>
        ) : null}
      </View>
    </View>
  );
}
