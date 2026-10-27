import React from 'react';
import { View, Text } from 'react-native';
import { Space, Radius } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { hashtagChipText } from '../../../../modules/thryft-media-export/src/stickerChipGeometry';

// ── Hashtag layer content ──────────────────────────────────────────
export function HashtagLayerContent({ layer }: { layer: Extract<CreatorLayer, { type: 'hashtag' }> }) {
  const { payload } = layer;
  // The same resolver the export gates on: a tag with nothing in it draws the
  // mark alone, which is what the published render draws for the same payload.
  const tag = hashtagChipText(payload) ?? '#';
  return (
    <View style={{
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingHorizontal: Space.smMd,
      paddingVertical: Space.sm,
      borderRadius: Radius.md,
      backgroundColor: payload.backgroundColor,
      minWidth: 80 }} accessibilityLabel={`Hashtag, ${tag}`} accessibilityRole="link" accessibilityHint="Opens the hashtag feed when published">
      <Text style={{ fontFamily: TypographyV2.meta.fontFamily, fontSize: TypographyV2.caption.size, color: payload.textColor }} numberOfLines={1}>
        {tag}
      </Text>
    </View>
  );
}
