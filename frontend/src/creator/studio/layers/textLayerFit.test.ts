// textLayerFit — caption commit helpers: measured-box fitting, content
// scaling parity, and the draft/edit commit policy.
import { describe, expect, it, vi } from 'vitest';
import type { CreatorLayer } from '../../core/projectStore/composition';
import {
  commitTextEdit,
  fitTextLayerBox,
  layerScalesContent,
  TEXT_BOX_MAX_WIDTH,
  TEXT_BOX_MIN_HIT_PX,
  textLayerPaddingPx,
  type TextLayer,
} from './textLayerFit';

const canvas = { width: 400, height: 400 };

function makeTextLayer(overrides: Partial<TextLayer> = {}): TextLayer {
  return {
    id: 't1',
    type: 'text',
    x: 0.5,
    y: 0.5,
    width: 0.7,
    height: 0.12,
    scale: 1,
    rotation: 0,
    zIndex: 1,
    locked: false,
    hidden: false,
    opacity: 1,
    payload: {
      text: 'Hello',
      textStyle: 'clean',
      alignment: 'center',
      textColor: '#ffffff',
      fill: { space: 'srgb', r: 1, g: 1, b: 1, a: 1 },
      ...overrides.payload,
    },
    ...overrides,
  } as TextLayer;
}

describe('fitTextLayerBox', () => {
  it('fits a short word to the measured block plus rendered padding', () => {
    const fit = fitTextLayerBox({ width: 60, height: 20 }, canvas, { x: 12, y: 8 });
    // (60 + 24) / 400, (20 + 16) / 400 — but the height clamps to 44pt.
    expect(fit).toEqual({ width: 0.21, height: TEXT_BOX_MIN_HIT_PX / canvas.height });
  });

  it('clamps tiny text up to the 44pt hit target on both axes', () => {
    const fit = fitTextLayerBox({ width: 5, height: 5 }, canvas, { x: 12, y: 8 });
    expect(fit).toEqual({
      width: TEXT_BOX_MIN_HIT_PX / canvas.width,
      height: TEXT_BOX_MIN_HIT_PX / canvas.height,
    });
  });

  it('keeps wrapped long text inside the maximum box width', () => {
    // Ghost-measured at the wrap bound — the block is wider than max.
    const fit = fitTextLayerBox({ width: 500, height: 90 }, canvas, { x: 10, y: 6 });
    expect(fit?.width).toBe(TEXT_BOX_MAX_WIDTH);
    expect(fit?.height).toBeCloseTo((90 + 12) / canvas.height);
  });

  it('grows tall for multi-line text without a height cap', () => {
    const fit = fitTextLayerBox({ width: 300, height: 200 }, canvas, { x: 12, y: 8 });
    expect(fit?.width).toBeCloseTo((300 + 24) / canvas.width);
    expect(fit?.height).toBeCloseTo((200 + 16) / canvas.height);
  });

  it('returns null for unusable measurements and degenerate canvases', () => {
    expect(fitTextLayerBox(null, canvas, { x: 12, y: 8 })).toBeNull();
    expect(fitTextLayerBox({ width: 0, height: 10 }, canvas, { x: 12, y: 8 })).toBeNull();
    expect(fitTextLayerBox({ width: 10, height: -1 }, canvas, { x: 12, y: 8 })).toBeNull();
    expect(fitTextLayerBox({ width: 10, height: 10 }, { width: 0, height: 400 }, { x: 12, y: 8 })).toBeNull();
    expect(fitTextLayerBox({ width: 10, height: 10 }, { width: 400, height: 0 }, { x: 12, y: 8 })).toBeNull();
  });
});

describe('textLayerPaddingPx', () => {
  it('uses background padding when authored and defaults otherwise', () => {
    expect(textLayerPaddingPx({ paddingX: 10, paddingY: 6 }, 2)).toEqual({ x: 20, y: 12 });
    // The default is the published text-box inset (8/4), the same value the
    // on-device exporter and the server renderer subtract from the box to get
    // the width a caption wraps to. It is not a canvas-local preference: a
    // different inset here would set the same text at different line breaks
    // in the exported frame than on the canvas.
    expect(textLayerPaddingPx(undefined, 2)).toEqual({ x: 16, y: 8 });
  });
});

describe('layerScalesContent', () => {
  it('scales all text layers — including legacy text without authored typography', () => {
    const legacy = makeTextLayer();
    expect(legacy.payload.fontReferenceWidth).toBeUndefined();
    expect(layerScalesContent(legacy)).toBe(true);
    const authored = makeTextLayer({ payload: { ...makeTextLayer().payload, fontReferenceWidth: 360 } });
    expect(layerScalesContent(authored)).toBe(true);
  });

  it('scales draw layers and leaves other layer types unscaled', () => {
    expect(layerScalesContent({ type: 'draw' } as unknown as CreatorLayer)).toBe(true);
    expect(layerScalesContent({ type: 'sticker' } as unknown as CreatorLayer)).toBe(false);
    expect(layerScalesContent({ type: 'media' } as unknown as CreatorLayer)).toBe(false);
  });
});

describe('commitTextEdit', () => {
  function ops() {
    return { addLayer: vi.fn(), updateLayer: vi.fn(), removeLayer: vi.fn() };
  }

  it('discards an empty draft with no document change', () => {
    const { addLayer, updateLayer, removeLayer } = ops();
    const result = commitTextEdit({
      isDraft: true, layer: makeTextLayer({ payload: { ...makeTextLayer().payload, text: '' } }),
      text: '   ', addLayer, updateLayer, removeLayer,
    });
    expect(result).toBe('discarded');
    expect(addLayer).not.toHaveBeenCalled();
    expect(updateLayer).not.toHaveBeenCalled();
    expect(removeLayer).not.toHaveBeenCalled();
  });

  it('commits a non-empty draft as exactly one addLayer with the fitted box', () => {
    const { addLayer, updateLayer, removeLayer } = ops();
    const draft = makeTextLayer({ id: 'draft-1' });
    const fit = { width: 0.3, height: 0.1 };
    const result = commitTextEdit({
      isDraft: true, layer: draft, text: '  Hi  ', fit,
      styleUpdates: { fontReferenceWidth: 360, fontSize: 24 },
      addLayer, updateLayer, removeLayer,
    });
    expect(result).toBe('added');
    expect(addLayer).toHaveBeenCalledTimes(1);
    const committed = addLayer.mock.calls[0][0] as TextLayer;
    expect(committed).toMatchObject({ id: 'draft-1', width: 0.3, height: 0.1 });
    expect(committed.payload).toMatchObject({ text: 'Hi', fontReferenceWidth: 360, fontSize: 24 });
    expect(updateLayer).not.toHaveBeenCalled();
    expect(removeLayer).not.toHaveBeenCalled();
  });

  it('keeps the draft box when measurement produced no fit', () => {
    const { addLayer } = ops();
    commitTextEdit({
      isDraft: true, layer: makeTextLayer(), text: 'Hi', fit: null,
      addLayer, updateLayer: vi.fn(), removeLayer: vi.fn(),
    });
    expect(addLayer.mock.calls[0][0]).toMatchObject({ width: 0.7, height: 0.12 });
  });

  it('removes an existing caption emptied by the user', () => {
    const { addLayer, updateLayer, removeLayer } = ops();
    const result = commitTextEdit({
      isDraft: false, layer: makeTextLayer(), text: ' ',
      addLayer, updateLayer, removeLayer,
    });
    expect(result).toBe('removed');
    expect(removeLayer).toHaveBeenCalledWith('t1');
    expect(updateLayer).not.toHaveBeenCalled();
    expect(addLayer).not.toHaveBeenCalled();
  });

  it('updates an existing caption as one Edit text entry with the fitted box', () => {
    const { addLayer, updateLayer, removeLayer } = ops();
    const fit = { width: 0.4, height: 0.15 };
    const result = commitTextEdit({
      isDraft: false, layer: makeTextLayer(), text: 'New caption', fit,
      styleUpdates: { textStyle: 'headline' },
      addLayer, updateLayer, removeLayer,
    });
    expect(result).toBe('updated');
    expect(updateLayer).toHaveBeenCalledTimes(1);
    expect(updateLayer).toHaveBeenCalledWith('t1', expect.objectContaining({
      type: 'text', width: 0.4, height: 0.15,
      payload: expect.objectContaining({ text: 'New caption', textStyle: 'headline' }),
    }), 'Edit text');
    expect(addLayer).not.toHaveBeenCalled();
    expect(removeLayer).not.toHaveBeenCalled();
  });
});
