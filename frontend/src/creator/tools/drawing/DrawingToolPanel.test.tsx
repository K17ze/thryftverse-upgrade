import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DrawingToolPanel } from './DrawingToolPanel';
import { CreatorIconButton, CreatorSlider } from '../../controls';
import { CreatorSlider as ActualCreatorSlider } from '../../controls/CreatorSlider';
import { brushSizeForType } from './DrawingBrushes';
import type { BrushType } from '../../core/projectStore/composition/drawingTypes';
import '../../../i18n/i18n';

vi.mock('../../../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: {
  brand: '#9b0202', surface: '#fff', surfaceAlt: '#f2f2f2', border: '#ddd', borderSubtle: '#eee',
  textPrimary: '#111', textSecondary: '#555', textMuted: '#777', textInverse: '#fff',
} }) }));
vi.mock('../../../hooks/useReducedMotion', () => ({ useReducedMotion: () => false }));
vi.mock('../../../hooks/useHaptic', () => ({ useHaptic: () => ({ light: vi.fn(), selection: vi.fn() }) }));
vi.mock('../../controls', () => ({
  CreatorIconButton: (props: object) => React.createElement('iconButton', props),
  CreatorSlider: (props: object) => React.createElement('slider', props),
}));
vi.mock('./DrawingPaletteBar', () => ({ DrawingPaletteBar: () => null }));
vi.mock('./drawingEmojiPanel', () => ({ DrawingEmojiPanel: () => null }));
vi.mock('./drawingToolbar', () => ({ DrawingToolBar: () => null, DrawingBrushPills: () => null }));

function renderPanel(
  brushSize: number,
  setBrushSize = vi.fn(),
  onBrushSizeCommit = vi.fn(),
  brushType: BrushType = 'pen',
) {
  let view!: TestRenderer.ReactTestRenderer;
  act(() => {
    view = TestRenderer.create(<DrawingToolPanel
      busy={false} brushType={brushType} brushColor="#000000" brushSize={brushSize} brushOpacity={100}
      setBrushSize={setBrushSize} setBrushOpacity={vi.fn()} onBrushSizeCommit={onBrushSizeCommit}
      emojiBrush={{ emoji: '⭐', size: 32, spacing: 1, rotation: 0, jitter: 0 }} setEmojiBrush={vi.fn()}
      showColorPicker={false} bottomInset={0} panelStyle={undefined} toolbar={{} as never}
      palette={{} as never} handleSelectBrush={vi.fn()} onLayout={vi.fn()}
    />);
  });
  return { view, setBrushSize, onBrushSizeCommit };
}

it('offers precise one point brush size steps and commits them through the resize callback', () => {
  const setBrushSize = vi.fn();
  const onBrushSizeCommit = vi.fn();
  const { view } = renderPanel(8, setBrushSize, onBrushSizeCommit);
  const buttons = view.root.findAllByType(CreatorIconButton);
  const decrease = buttons.find(button => button.props.accessibilityLabel === 'Decrease brush size')!;
  const increase = buttons.find(button => button.props.accessibilityLabel === 'Increase brush size')!;

  expect(decrease.props.hitTarget).toBeGreaterThanOrEqual(44);
  expect(increase.props.hitTarget).toBeGreaterThanOrEqual(44);
  act(() => increase.props.onPress());
  expect(setBrushSize).toHaveBeenCalledWith(9);
  expect(onBrushSizeCommit).toHaveBeenCalledWith(9);
  act(() => view.unmount());
});

it('disables size steps at each brush bound', () => {
  const minimum = renderPanel(1);
  const minButtons = minimum.view.root.findAllByType(CreatorIconButton);
  expect(minButtons.find(button => button.props.accessibilityLabel === 'Decrease brush size')?.props.disabled).toBe(true);
  act(() => minimum.view.unmount());

  const maximum = renderPanel(50);
  const maxButtons = maximum.view.root.findAllByType(CreatorIconButton);
  expect(maxButtons.find(button => button.props.accessibilityLabel === 'Increase brush size')?.props.disabled).toBe(true);
  act(() => maximum.view.unmount());
});

it('keeps a valid size on brush change and clamps values outside the next brush range', () => {
  const pixelateSize = brushSizeForType(1, 'pixelate');
  expect(pixelateSize).toBe(4);
  expect(brushSizeForType(8, 'pixelate')).toBe(8);

  const pixelate = renderPanel(pixelateSize, vi.fn(), vi.fn(), 'pixelate');
  const pixelateValue = pixelate.view.root
    .findAll((node) => node.props.accessibilityLiveRegion === 'polite')[0];
  const pixelateSlider = pixelate.view.root.findAllByType(CreatorSlider)[0];
  expect(pixelateValue?.props.children).toEqual([4, 'pt']);
  expect(pixelateSlider.props).toMatchObject({ value: 4, min: 4, max: 60, accessibilityLabel: 'Brush size' });
  let accessiblePixelate!: TestRenderer.ReactTestRenderer;
  act(() => {
    accessiblePixelate = TestRenderer.create(
      <ActualCreatorSlider value={pixelateSlider.props.value} min={pixelateSlider.props.min} max={pixelateSlider.props.max}
        step={1} onValueChange={vi.fn()} accessibilityLabel="Brush size" />,
    );
  });
  const pixelateA11y = accessiblePixelate.root
    .findAll((node) => node.props.accessibilityRole === 'adjustable')[0];
  expect(pixelateA11y?.props.accessibilityValue).toMatchObject({ min: 4, max: 60, now: 4, text: '4' });
  act(() => accessiblePixelate.unmount());
  act(() => pixelate.view.unmount());

  const penSize = brushSizeForType(60, 'pen');
  expect(penSize).toBe(50);
  expect(brushSizeForType(40, 'pen')).toBe(40);

  const pen = renderPanel(penSize);
  const penValue = pen.view.root
    .findAll((node) => node.props.accessibilityLiveRegion === 'polite')[0];
  const penSlider = pen.view.root.findAllByType(CreatorSlider)[0];
  expect(penValue?.props.children).toEqual([50, 'pt']);
  expect(penSlider.props).toMatchObject({ value: 50, min: 1, max: 50, accessibilityLabel: 'Brush size' });
  let accessiblePen!: TestRenderer.ReactTestRenderer;
  act(() => {
    accessiblePen = TestRenderer.create(
      <ActualCreatorSlider value={penSlider.props.value} min={penSlider.props.min} max={penSlider.props.max}
        step={1} onValueChange={vi.fn()} accessibilityLabel="Brush size" />,
    );
  });
  const penA11y = accessiblePen.root
    .findAll((node) => node.props.accessibilityRole === 'adjustable')[0];
  expect(penA11y?.props.accessibilityValue).toMatchObject({ min: 1, max: 50, now: 50, text: '50' });
  act(() => accessiblePen.unmount());
  act(() => pen.view.unmount());
});

it('routes eraser and color-driven brush changes through the same size clamp owner', () => {
  const workspacePath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'DrawingWorkspace.tsx');
  const source = readFileSync(workspacePath, 'utf8');
  expect(source.match(/setBrushType\(/g)).toHaveLength(1);
  expect(source).toContain('const changeBrushType = useCallback((type: BrushType) => {');
  expect(source).toContain('if (brushType === \'eraser\') changeBrushType(\'pen\')');
  expect(source).toContain('changeBrushType(lastDrawBrushRef.current)');
  expect(source).toContain("changeBrushType('eraser')");
  expect(brushSizeForType(60, 'eraser')).toBe(50);
  expect(brushSizeForType(50, 'pixelate')).toBe(50);
});
