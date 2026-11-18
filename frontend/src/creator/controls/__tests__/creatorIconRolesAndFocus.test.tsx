import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CreatorSlider } from '../CreatorSlider';
import { CreatorToggle } from '../CreatorToggle';
import { IconColorRoleMap } from '../../../theme/iconTokens';
import { Radius, Stroke } from '../../../theme/designTokens';

vi.mock('../../../theme/ThemeContext', () => ({
  useAppTheme: () => ({
    colors: {
      brand: '#2D68FF',
      border: '#E5E5E5',
      surfaceAlt: '#F5F5F5',
      surfaceElevated: 'surfaceElevated',
      textPrimary: '#111111',
      textSecondary: '#666666',
    },
  }),
}));

vi.mock('../../../hooks/useReducedMotion', () => ({
  useReducedMotion: () => false,
}));

vi.mock('../../../hooks/useHaptic', () => ({
  useHaptic: () => ({
    light: vi.fn(),
    selection: vi.fn(),
  }),
}));

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (relativePath: string) => readFileSync(path.join(SRC, relativePath), 'utf8');

function flattenStyle(style: unknown): Record<string, unknown> {
  if (!Array.isArray(style)) return (style as Record<string, unknown>) ?? {};
  return style.reduce<Record<string, unknown>>(
    (merged, entry) => Object.assign(merged, flattenStyle(entry)),
    {},
  );
}

function render(element: React.ReactElement) {
  let renderer: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(element);
  });
  return renderer!.root;
}

describe('creator icon roles', () => {
  it('uses semantic roles where the creator surface previously used literal white/black', () => {
    const freezeFrame = read('creator/poster/tools/FreezeFramePicker.tsx');
    const glyph = read('creator/controls/CreatorGlyph.tsx');
    const segment = read('creator/controls/CreatorSegmentControl.tsx');
    const primary = read('creator/controls/CreatorPrimaryButton.tsx');
    const tool = read('creator/controls/CreatorToolButton.tsx');

    expect(IconColorRoleMap.inverse).toBe('textInverse');
    expect(freezeFrame).toContain('colorRole="inverse"');
    expect(freezeFrame).toContain('colors[IconColorRoleMap.inverse]');
    expect(freezeFrame).not.toContain('#FFFFFF');
    expect(glyph).not.toContain("color = '#000000'");
    expect(glyph).toContain("colorRole = 'default'");
    expect(segment).toContain("colorRole={isActive ? 'default' : 'subtle'}");
    expect(primary).toContain('colorRole="inverse"');
    expect(tool).toContain('colorRole={glyphColorRole}');
  });
});

describe('creator authored focus', () => {
  it('reaches the accessible slider and toggle surfaces without hover handlers', () => {
    const sliderRoot = render(
      <CreatorSlider value={0.5} onValueChange={vi.fn()} accessibilityLabel="Opacity" />,
    );
    // Host-component lookups are cast `as never` throughout this repo's tests;
    // react-test-renderer types that parameter as a component ElementType.
    const slider = sliderRoot
      .findAllByType('View' as never)
      .find((node) => node.props.accessibilityRole === 'adjustable');
    if (!slider) throw new Error('CreatorSlider rendered no adjustable host surface');

    act(() => slider.props.onFocus());
    expect(flattenStyle(slider.props.style)).toMatchObject({
      borderColor: '#2D68FF',
      borderWidth: Stroke.emphasis,
      borderRadius: Radius.sm,
    });
    act(() => slider.props.onBlur());
    expect(flattenStyle(slider.props.style).borderWidth).toBeUndefined();

    const toggleRoot = render(
      <CreatorToggle value={false} onChange={vi.fn()} accessibilityLabel="Enable" />,
    );
    const toggle = toggleRoot.findByType('Pressable' as never);
    act(() => toggle.props.onFocus());
    expect(flattenStyle(toggle.props.style)).toMatchObject({
      borderColor: '#2D68FF',
      borderWidth: Stroke.emphasis,
      borderRadius: Radius.md,
    });
    act(() => toggle.props.onBlur());
    expect(flattenStyle(toggle.props.style).borderWidth).toBeUndefined();

    expect(read('creator/controls/CreatorSlider.tsx')).not.toContain('onMouseEnter');
    expect(read('creator/controls/CreatorToggle.tsx')).not.toContain('onMouseEnter');
  });
});
