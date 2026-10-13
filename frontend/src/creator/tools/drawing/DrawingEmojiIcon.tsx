import React from 'react';
import { SvgXml } from 'react-native-svg';
import { requireDrawingEmojiArtwork } from '../../../../modules/thryft-media-export/src/drawingEmojiArtwork';

/** The selector shows the same artwork that is persisted and exported. */
export function DrawingEmojiIcon({ emoji, size = 28 }: { emoji: string; size?: number }) {
  return <SvgXml xml={requireDrawingEmojiArtwork(emoji).svg} width={size} height={size}
    pointerEvents="none" accessible={false} />;
}
