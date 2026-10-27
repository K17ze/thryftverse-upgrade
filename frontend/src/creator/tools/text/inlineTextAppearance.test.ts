import { describe, expect, it } from 'vitest';
import { resolveInlineTextAppearance, highlightModeFor } from './inlineTextAppearance';
import { toHexString } from '../../color/ColorMath';
import type { CreatorLayer } from '../../core/projectStore/composition';
import type { CreatorColor } from '../../color/ColorTypes';

type TextPayload = Extract<CreatorLayer, { type: 'text' }>['payload'];

const background = {
  color: { space: 'srgb' as const, r: 0.08, g: 0.08, b: 0.1, a: 0.72 },
  radius: 6,
  paddingX: 10,
  paddingY: 6,
  style: 'highlight' as const,
};

const box: CreatorColor = { space: 'srgb', r: 0.9, g: 0.4, b: 0.1, a: 0.85 };
const ink: CreatorColor = { space: 'srgb', r: 0.1, g: 0.6, b: 0.9, a: 1 };

function payload(overrides: Partial<TextPayload> = {}): TextPayload {
  return {
    text: 'Caption',
    textStyle: 'clean',
    fill: { space: 'srgb', r: 1, g: 1, b: 1, a: 1 },
    textColor: '#ffffff',
    alignment: 'center',
    opacity: 1,
    ...overrides,
  } as TextPayload;
}

describe('resolveInlineTextAppearance box color target', () => {
  it('recolors the structured caption box while keeping its geometry and the text fill', () => {
    const layer = payload({ background });
    const resolved = resolveInlineTextAppearance(layer, 'semi', '#ffffff', undefined, box);
    expect(resolved.background).toEqual({ ...background, color: box });
    expect(resolved.backgroundColor).toBe(toHexString(box));
    expect(resolved.fill).toEqual(layer.fill);
    expect(resolved.textColor).toBe('#ffffff');
  });

  it('recolors a legacy backgroundColor layer without inventing a structured background', () => {
    const resolved = resolveInlineTextAppearance(
      payload({ backgroundColor: '#335577' }), 'solid', '#ffffff', undefined, box);
    expect(resolved.background).toBeUndefined();
    expect(resolved.backgroundColor).toBe(toHexString(box));
  });

  it('applies the chosen color over a freshly selected highlight mode', () => {
    const resolved = resolveInlineTextAppearance(payload(), 'solid', '#ffffff', undefined, box);
    expect(highlightModeFor(payload())).toBe('none');
    expect(resolved.background).toEqual({ color: box, radius: 6, paddingX: 10, paddingY: 6 });
    expect(resolved.fill).toEqual({ space: 'srgb', r: 18 / 255, g: 18 / 255, b: 18 / 255, a: 1 });
  });

  it('drops the box color when the highlight cycles to none, and stays orthogonal to a fill override', () => {
    const cleared = resolveInlineTextAppearance(payload({ background }), 'none', '#ffffff', ink, box);
    expect(cleared.background).toBeUndefined();
    expect(cleared.backgroundColor).toBeUndefined();

    const both = resolveInlineTextAppearance(payload({ background }), 'semi', '#ffffff', ink, box);
    expect(both.fill).toEqual(ink);
    expect(both.background).toMatchObject({ color: box });
  });
});
