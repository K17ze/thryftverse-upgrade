import { beforeEach, expect, it, vi } from 'vitest';
import { Skia } from '@shopify/react-native-skia';
import { drawDrawingLayer } from '../../../../modules/thryft-media-export/src/drawingRenderer';
import { requireDrawingEmojiArtwork } from '../../../../modules/thryft-media-export/src/drawingEmojiArtwork';

const canvas = vi.hoisted(() => ({ save: vi.fn(), restore: vi.fn(), rotate: vi.fn(), clipRect: vi.fn(),
  saveLayer: vi.fn(), translate: vi.fn(), drawSvg: vi.fn() }));
vi.mock('@shopify/react-native-skia', () => ({ ClipOp: { Intersect: 0 }, BlendMode: {}, PaintStyle: {},
  StrokeCap: {}, StrokeJoin: {}, Skia: { Paint: () => ({ setAlphaf: vi.fn(), dispose: vi.fn() }),
    Surface: { MakeOffscreen: () => ({ getCanvas: () => canvas }) }, SVG: { MakeFromString: () => ({}) } } }));

beforeEach(() => vi.clearAllMocks());
it('passes sub-four-unit spacing through the actual export renderer without changing stamp density', () => {
  const surface = Skia.Surface.MakeOffscreen(20, 20);
  const artwork = requireDrawingEmojiArtwork('🔥'); const svg = Skia.SVG.MakeFromString(artwork.svg);
  if (!surface || !svg) throw new Error('Expected controlled native renderer boundary');
  drawDrawingLayer(surface.getCanvas(), { x: 0.5, y: 0.5, width: 1, height: 1, rotation: 0, scale: 1, opacity: 1,
    payload: { opacity: 1, strokes: [{ tool: 'emoji', color: '#ffffff', width: 1, sourceWidth: 20,
      emoji: '🔥', emojiSize: 2, emojiSpacing: 2, emojiRotation: 0, emojiJitter: 0, opacity: 1,
      points: [{ x: 0.1, y: 0.5 }, { x: 0.9, y: 0.5 }] }] } }, 20, 20, new Map([[artwork.sha256, svg]]));
  expect(canvas.drawSvg).toHaveBeenCalledTimes(9);
  expect(canvas.translate.mock.calls.map(call => call[0])).toEqual([1, 3, 5, 7, 9, 11, 13, 15, 17]);
});
