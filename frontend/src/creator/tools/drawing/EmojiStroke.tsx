import React, { useMemo } from 'react';
import { Group, ImageSVG, Skia } from '@shopify/react-native-skia';
import { emojiArtworkBounds, requireDrawingEmojiArtwork } from '../../../../modules/thryft-media-export/src/drawingEmojiArtwork';
import { layoutEmojiStamps } from './emojiStampLayout';

interface Props {
  emoji: string; artworkId?: string; points: Array<{ x: number; y: number }>;
  size: number; spacing: number; jitter: number; rotation?: number; opacity: number; seed: number;
}

/** Vector stamps stay in painter order with pen/eraser strokes on the same canvas. */
export const EmojiStroke = React.memo(function EmojiStroke({ emoji, artworkId, points, size, spacing, jitter,
  rotation = 15, opacity, seed }: Props) {
  const artwork = requireDrawingEmojiArtwork(emoji, artworkId);
  // Each stroke owns its SVG DOM; the native renderer may set its viewport.
  const svg = useMemo(() => {
    const parsed = Skia.SVG.MakeFromString(artwork.svg);
    if (!parsed) throw new Error('Emoji artwork could not be rendered. Your drawing is preserved.');
    return parsed;
  }, [artwork.svg]);
  const paint = useMemo(() => { const value = Skia.Paint(); value.setAlphaf(opacity); return value; }, [opacity]);
  const bounds = emojiArtworkBounds(artwork, size);
  const stamps = useMemo(() => layoutEmojiStamps(points, spacing, jitter, size, seed, rotation),
    [points, spacing, jitter, size, seed, rotation]);
  return <Group layer={paint}>{stamps.map((stamp, index) => (
    <Group key={index} origin={{ x: stamp.x, y: stamp.y }} transform={[{ rotate: stamp.rotation * Math.PI / 180 }]}>
      <ImageSVG svg={svg} x={stamp.x - bounds.width / 2} y={stamp.y - bounds.height / 2}
        width={bounds.width} height={bounds.height} />
    </Group>
  ))}</Group>;
});
