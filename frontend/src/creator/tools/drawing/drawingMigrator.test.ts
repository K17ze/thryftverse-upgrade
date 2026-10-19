import { describe, expect, it } from 'vitest';
import { migrateDrawPayload, DRAWING_DOC_VERSION } from './drawingMigrator';
import { CreatorLayerSchema } from '../../core/projectStore/composition/layers';
import { DRAWING_EMOJI_ARTWORK_ID } from '../../../../modules/thryft-media-export/src/drawingEmojiArtwork';
import type { CreatorLayer } from '../../core/projectStore/composition';

type DrawPayload = Extract<CreatorLayer, { type: 'draw' }>['payload'];

/** Runtime payloads may carry legacy/invalid fields — cast through the seam. */
function legacy(strokes: unknown[], opacity?: unknown): DrawPayload {
  return { strokes, opacity } as unknown as DrawPayload;
}

describe('drawingMigrator — SnapDoc-style versioned migration', () => {
  it('is idempotent — migrating a current payload is a no-op', () => {
    const payload: DrawPayload = {
      strokes: [
        { points: [{ x: 0.1, y: 0.2 }, { x: 0.9, y: 0.8 }], color: '#ff0000', width: 8,
          opacity: 0.5, tool: 'marker', emojiSize: 32, emojiSpacing: 24, emojiJitter: 0,
          sourceWidth: 320, sourceHeight: 400 },
      ],
      opacity: 1,
    };
    const once = migrateDrawPayload(payload);
    expect(migrateDrawPayload(once)).toEqual(once);
  });

  it('falls back to pen for pre-pills strokes with unknown tools', () => {
    const migrated = migrateDrawPayload(
      legacy([{ points: [{ x: 0.5, y: 0.5 }], color: '#ffffff', width: 4, tool: 'quill' }]),
    );
    expect(migrated.strokes[0]!.tool).toBe('pen');
  });

  it('drops non-finite point coordinates and unrenderable strokes', () => {
    const migrated = migrateDrawPayload(
      legacy([
        { points: [{ x: 0.1, y: 0.1 }, { x: Number.NaN, y: 0.5 }, { x: 0.9, y: 0.9 }],
          color: '#ffffff', width: 4, tool: 'pen' },
        { points: [{ x: Number.POSITIVE_INFINITY, y: 0 }], color: '#ffffff', width: 4, tool: 'pen' },
        { points: 'not-an-array', color: '#ffffff', width: 4, tool: 'pen' },
      ]),
    );
    expect(migrated.strokes).toHaveLength(1);
    expect(migrated.strokes[0]!.points).toEqual([{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.9 }]);
  });

  it('clamps authored params into the stroke schema ranges', () => {
    const migrated = migrateDrawPayload(
      legacy([
        { points: [{ x: 0.5, y: 0.5 }], color: '#ffffff', width: 99999, opacity: 4, tool: 'pen' },
        { points: [{ x: 0.5, y: 0.5 }], color: '#ffffff', width: -2, opacity: -1, tool: 'pen' },
      ]),
    );
    expect(migrated.strokes[0]).toMatchObject({ width: 10000, opacity: 1 });
    // Non-positive width cannot render — the schema default applies.
    expect(migrated.strokes[1]).toMatchObject({ width: 4, opacity: 0 });
  });

  it('repairs invalid colors and drops each invalid source dimension', () => {
    const migrated = migrateDrawPayload(
      legacy([
        { points: [{ x: 0.5, y: 0.5 }], color: 'not-a-color', width: 4, tool: 'pen',
          sourceWidth: 320 },
        { points: [{ x: 0.5, y: 0.5 }], color: '#ffffff', width: 4, tool: 'pen',
          sourceWidth: 0, sourceHeight: 400 },
      ]),
    );
    expect(migrated.strokes[0]!.color).toBe('#ffffff');
    // Each member is validated independently — a valid sourceWidth survives.
    expect(migrated.strokes[0]!.sourceWidth).toBe(320);
    expect(migrated.strokes[0]!.sourceHeight).toBeUndefined();
    expect(migrated.strokes[1]!.sourceWidth).toBeUndefined();
    expect(migrated.strokes[1]!.sourceHeight).toBe(400);
  });

  it('normalizes emoji strokes to a complete config with pinned artwork', () => {
    const migrated = migrateDrawPayload(
      legacy([{ points: [{ x: 0.5, y: 0.5 }], color: '#ffffff', width: 4, tool: 'emoji' }]),
    );
    const stroke = migrated.strokes[0]!;
    expect(stroke.emoji).toBe('🔥');
    expect(stroke.emojiArtworkId).toBe(DRAWING_EMOJI_ARTWORK_ID);
    expect(stroke.emojiSize).toBe(32);
    expect(stroke.emojiSpacing).toBe(24);
    expect(stroke.emojiJitter).toBe(0);
    // Non-emoji strokes never gain emoji-only fields.
    const pen = migrateDrawPayload(
      legacy([{ points: [{ x: 0.5, y: 0.5 }], color: '#ffffff', width: 4, tool: 'pen' }]),
    );
    expect(pen.strokes[0]!.emoji).toBeUndefined();
    expect(pen.strokes[0]!.emojiArtworkId).toBeUndefined();
  });

  it('clamps emoji rotation and clamps the layer opacity', () => {
    const migrated = migrateDrawPayload(
      legacy(
        [{ points: [{ x: 0.5, y: 0.5 }], color: '#ffffff', width: 4, tool: 'emoji',
          emoji: '✨', emojiRotation: 400, emojiJitter: 9 }],
        7,
      ),
    );
    expect(migrated.strokes[0]!.emoji).toBe('✨');
    expect(migrated.strokes[0]!.emojiRotation).toBe(180);
    expect(migrated.strokes[0]!.emojiJitter).toBe(1);
    expect(migrated.opacity).toBe(1);
  });

  it('migrated output always satisfies the current draw-layer schema', () => {
    const migrated = migrateDrawPayload(
      legacy(
        [
          { points: [{ x: 'bad', y: 0.5 }, { x: 0.5, y: 0.5 }], width: 4, tool: 'emoji' },
          { points: [{ x: 0.25, y: 0.75 }], color: '#abc', width: 4, tool: 'neon',
            sourceWidth: 0, sourceHeight: 400 },
        ],
        'garbage',
      ),
    );
    const parsed = CreatorLayerSchema.safeParse({ id: 'migrated', type: 'draw', payload: migrated });
    expect(parsed.success).toBe(true);
    expect(DRAWING_DOC_VERSION).toBeGreaterThanOrEqual(1);
  });
});
