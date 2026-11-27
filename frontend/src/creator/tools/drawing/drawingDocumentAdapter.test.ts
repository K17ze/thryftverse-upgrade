import { describe, expect, it } from 'vitest';
import { compositionDrawingStrokes, workspaceDrawing } from './drawingDocumentAdapter';
import type { DrawingDocument } from '../../core/projectStore/composition/drawingTypes';
import { traceDrawingPath } from '../../../../modules/thryft-media-export/src/drawingGeometry';
import { CreatorLayerSchema } from '../../core/projectStore/composition/layers';
import { DRAWING_EMOJI_ARTWORK_ID, requireDrawingEmojiArtwork } from '../../../../modules/thryft-media-export/src/drawingEmojiArtwork';
import { DEFAULT_EMOJI_CHARACTER, DEFAULT_EMOJI_ROTATION_RANGE } from '../../../../modules/thryft-media-export/src/drawingDefaults';

const drawing = (): DrawingDocument => ({ width: 320, height: 400, strokes: [
  { id: 'pen', brushType: 'pen', size: 10, opacity: 0.25, color: '#ffffff',
    points: [{ x: 32, y: 40 }, { x: 160, y: 200 }, { x: 288, y: 360 }] },
  { id: 'emoji', brushType: 'emoji', size: 5, opacity: 0.5, color: '#ffffff', points: [{ x: 160, y: 100 }],
    emojiConfig: { emoji: '🔥', size: 32, spacing: 24, rotation: 0, jitter: 0.2, artworkId: DRAWING_EMOJI_ARTWORK_ID } },
] });
describe('editable drawing document', () => {
  it.each([0, -1, Infinity])('rejects invalid authored emoji dimensions (%s)', dimension => {
    const strokes = compositionDrawingStrokes(drawing());
    strokes[1].emojiSize = dimension;
    expect(CreatorLayerSchema.safeParse({ id: 'invalid', type: 'draw', payload: { strokes } }).success).toBe(false);
    strokes[1].emojiSize = 4; strokes[1].emojiSpacing = dimension;
    expect(CreatorLayerSchema.safeParse({ id: 'invalid', type: 'draw', payload: { strokes } }).success).toBe(false);
  });
  it('saves and reopens physical emoji controls converted into smaller authored units', () => {
    const source = drawing(); source.strokes = [source.strokes[1]];
    source.strokes[0].emojiConfig = { ...source.strokes[0].emojiConfig!, size: 4, spacing: 2 };
    const saved = CreatorLayerSchema.parse({ id: 'scaled', type: 'draw', scale: 2,
      payload: { strokes: compositionDrawingStrokes(source) } });
    if (saved.type !== 'draw') throw new Error('Expected draw layer');
    const restored = workspaceDrawing(saved.payload, source.width, source.height);
    expect(restored.strokes[0].emojiConfig).toMatchObject({ size: 4, spacing: 2 });
    expect(restored.strokes[0].emojiConfig!.size * saved.scale).toBe(8);
    expect(restored.strokes[0].emojiConfig!.spacing * saved.scale).toBe(4);
  });
  it('retains authored opacity, points and brush dimensions through persistence and reopening', () => {
    const source = drawing(); const strokes = compositionDrawingStrokes(source);
    expect(strokes[0]).toMatchObject({ opacity: 0.25, width: 10, sourceWidth: 320,
      points: [{ x: 0.1, y: 0.1 }, { x: 0.5, y: 0.5 }, { x: 0.9, y: 0.9 }] });
    const saved = CreatorLayerSchema.parse({ id: 'draw', type: 'draw', payload: { strokes } });
    if (saved.type !== 'draw') throw new Error('Expected draw layer');
    const restored = workspaceDrawing(saved.payload, 320, 400);
    expect(restored.strokes.map(stroke => ({ ...stroke, id: undefined })))
      .toEqual(source.strokes.map(stroke => ({ ...stroke, id: undefined })));
  });
  it('reopens at a different resolution without changing normalized coverage or brush proportions', () => {
    const strokes = compositionDrawingStrokes(drawing());
    const restored = workspaceDrawing({ strokes, opacity: 1 }, 640, 800);
    expect(restored.strokes[0]).toMatchObject({ size: 20, opacity: 0.25, points: [{ x: 64, y: 80 }, { x: 320, y: 400 }, { x: 576, y: 720 }] });
    expect(restored.strokes[1].emojiConfig).toMatchObject({ size: 64, spacing: 48 });
    const resaved = compositionDrawingStrokes(restored);
    expect(resaved[0].points).toEqual(strokes[0].points);
    expect(resaved[0].width / resaved[0].sourceWidth!).toBe(strokes[0].width / strokes[0].sourceWidth!);
  });
  it('preserves strokes outside the canvas boundary so the renderer clips without reshaping the curve', () => {
    const source = drawing(); source.strokes[0].points[0].x = -32;
    expect(compositionDrawingStrokes(source)[0].points[0].x).toBe(-0.1);
  });
  it('scales the full curve consistently while retaining a visible tap segment', () => {
    function trace(scale: number, points = drawing().strokes[0].points) {
      const commands: number[][] = [];
      traceDrawingPath({ moveTo: (...p) => commands.push(p), lineTo: (...p) => commands.push(p),
        cubicTo: (...p) => commands.push(p) }, points.map(p => ({ x: p.x * scale, y: p.y * scale })));
      return commands;
    }
    expect(trace(3)).toEqual(trace(1).map(command => command.map(value => value * 3)));
    expect(trace(1, [{ x: 10, y: 20 }])).toEqual([[10, 20], [10.001, 20.001]]);
  });
  it('reopens a stroke whose character was never stored as a stroke that can draw', () => {
    // A record written without the emoji character — an older document, or a build that left the field out —
    // restored as `emoji: ''`. The authoring canvas then threw 'Required emoji drawing settings are
    // missing', export threw 'This emoji artwork is unavailable', and the web preview drew a flame: the
    // same saved drawing worked on one surface and failed on two. The recovery value is the one
    // `drawingDefaults.ts` states, and it is a glyph the artwork table can actually resolve.
    const strokes = compositionDrawingStrokes(drawing());
    strokes[1].emoji = ''; delete strokes[1].emojiRotation;
    const saved = CreatorLayerSchema.parse({ id: 'legacy', type: 'draw', payload: { strokes } });
    if (saved.type !== 'draw') throw new Error('Expected draw layer');
    const restored = workspaceDrawing(saved.payload, 320, 400);
    expect(restored.strokes[1].emojiConfig?.emoji).toBe(DEFAULT_EMOJI_CHARACTER);
    expect(restored.strokes[1].emojiConfig?.rotation).toBe(DEFAULT_EMOJI_ROTATION_RANGE);
    expect(() => requireDrawingEmojiArtwork(restored.strokes[1].emojiConfig!.emoji,
      restored.strokes[1].emojiConfig!.artworkId)).not.toThrow();
  });
});
