/**
 * transformChrome.test.ts — the contract, not the pixels.
 *
 * The weights in transformChrome.ts were read out of the reference apps' own
 * dimension tables (.flagship/oct13-rea, 2026-10-26) and recorded in
 * docs/research/editor-chrome-reference-standard-2026-10-26.md. A quiet 1pt
 * neutral outline is easy to "upgrade" back into a 2pt brand rectangle by
 * accident, so the grammar is pinned here the way the export-card parity tests
 * pin card geometry. These tests read source text on purpose: the defect was
 * that five subsystems each chose their own stroke, so what must not regress is
 * the choice itself.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { Stroke } from '../../theme/designTokens';
import { TransformChrome } from './transformChrome';

const read = (relative: string) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');

describe('TransformChrome — marks drawn over content', () => {
  it('draws the selection outline at the content weight, not the control weight', () => {
    expect(TransformChrome.outline.width).toBe(Stroke.standard);
    // 2pt is what the reference tables spend on a focused control or a canvas
    // container; it must not reappear as the outline of the layer itself.
    expect(Stroke.emphasis).toBeGreaterThan(Stroke.standard);
  });

  it('withdraws the outline while a finger is doing the work', () => {
    expect(TransformChrome.outline.activeAlpha).toBe(0);
    expect(TransformChrome.outline.idleAlpha).toBeGreaterThan(0);
  });

  it('never tints a boundary over content with brand ink', () => {
    expect(TransformChrome.outline.color).toMatch(/^rgba\(255,255,255,/);
    for (const path of ['../studio/layers/LayerRenderer.tsx', '../surfaces/cutoutSheet/CutoutCanvas.tsx']) {
      expect(read(path)).not.toMatch(/borderColor: colors\.brand/);
    }
    // The crop frame keeps scrim ink, and only the corner marks carry emphasis.
    expect(read('../surfaces/cropSheet/CropStage.tsx')).toMatch(/cropBorder[\s\S]{0,120}borderColor: colors\.scrimTextPrimary/);
  });

  it('draws the crop boundary the way the observed reference cropper does', () => {
    // com.pinterest.kit.view.ImageCropperLayout draws four 40%-black dim bands,
    // a 5% wash inside the rect and filled white corner arms 17dp×5dp — and no
    // perimeter line at all. The frame line here therefore exists only while
    // the crop is being moved, at the 1dp content weight.
    expect(TransformChrome.crop.frameIdleAlpha).toBe(0);
    expect(TransformChrome.crop.frameActiveAlpha).toBeGreaterThan(0);
    expect(TransformChrome.crop.frameWidth).toBe(Stroke.standard);
    expect(TransformChrome.crop.cornerIdleAlpha).toBe(1);
    expect(TransformChrome.crop.cornerActiveAlpha).toBe(1);
    expect(TransformChrome.crop.cornerArmLength).toBeGreaterThan(TransformChrome.crop.cornerArmThickness);
    expect(TransformChrome.crop.cornerArmThickness).toBeGreaterThanOrEqual(Stroke.emphasis);
    // And the dim is the observed 0x66000000, not the app's generic 0.60 media scrim.
    expect(TransformChrome.crop.dimColor).toBe('rgba(0,0,0,0.40)');
    expect(read('../surfaces/cropSheet/cropSheetStyles.ts')).toMatch(/cropBorder: \{\s*position: 'absolute',\s*borderWidth: Stroke\.standard \}/);
    expect(read('../surfaces/cropSheet/CropStage.tsx')).toMatch(/TransformChrome\.crop\.dimColor/);
    expect(read('../surfaces/cropSheet/cropSheetStyles.ts')).toMatch(/corner: \{\s*position: 'absolute',\s*width: TransformChrome\.crop\.cornerArmLength,/);
    expect(read('../surfaces/cropSheet/cropSheetStyles.ts')).not.toMatch(/cornerTL: \{[\s\S]{0,80}top: -/);
  });

  it('ramps every transient mark instead of painting it constant', () => {
    expect(TransformChrome.crop.frameIdleAlpha).toBeLessThan(TransformChrome.crop.frameActiveAlpha);
    expect(TransformChrome.crop.reticleIdleAlpha).toBeLessThan(TransformChrome.crop.reticleActiveAlpha);
    // Safe-margin rules are composition guidance: absent at rest, present while composing.
    expect(TransformChrome.safeMargin.idleAlpha).toBe(0);
    expect(TransformChrome.safeMargin.activeAlpha).toBeGreaterThan(0);
    expect(TransformChrome.handleStem.idleAlpha).toBeLessThan(TransformChrome.handleStem.activeAlpha);
  });

  it('drives the chrome from the live gesture and supplies the signal itself', () => {
    const layer = read('../studio/layers/LayerRenderer.tsx');
    expect(layer).toMatch(/useDerivedValue/);
    expect(layer).toMatch(/session\.value\.active & TRANSFORM_PARTS/);
    const canvas = read('../studio/CreatorCanvas.tsx');
    expect(canvas).toMatch(/const localManipulationActiveSV = useSharedValue\(0\)/);
    expect(canvas).toMatch(/composeActiveSV=\{canvasManipulationActiveSV\}/);
  });

  it('does not make a handle harder to hit in order to make it quieter', () => {
    const handles = read('../studio/layers/SelectionHandles.tsx');
    const size = Number(handles.match(/const handleSize = (\d+)/)?.[1]);
    const slop = Number(handles.match(/const handleHitSlop = \{ top: (\d+)/)?.[1]);
    expect(size).toBeGreaterThan(0);
    expect(slop).toBeGreaterThan(0);
    expect(size + slop * 2).toBeGreaterThanOrEqual(44);
  });
});
