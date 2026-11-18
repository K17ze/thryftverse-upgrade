import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../../constants/colors';
import { parseHexToColor } from './ColorParser';
import { HexColorField } from './HexColorField';

vi.mock('react-native', () => ({
  StyleSheet: { create: (styles: unknown) => styles },
  Appearance: { getColorScheme: () => 'light' },
  Platform: { OS: 'ios', select: (o: Record<string, unknown>) => o.ios ?? o.default },
  I18nManager: { isRTL: false, forceRTL: () => {} },
  TextInput: 'TextInput',
  View: 'View',
  Text: 'Text',
}));
// Importing i18n runs its module-level initI18n(), so t() resolves real
// English strings under the mocked react-native surface.
import '../../i18n/i18n';
vi.mock('../../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: LIGHT_COLORS }) }));

function mount() {
  const onCommit = vi.fn();
  const onPreview = vi.fn();
  const color = parseHexToColor('#33669980')!;
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => { tree = TestRenderer.create(<HexColorField color={color} onCommit={onCommit} onPreview={onPreview} />); });
  return {
    onCommit,
    onPreview,
    color,
    input: () => tree.root.findByProps({ accessibilityLabel: 'Hex color value' }),
    unmount: () => act(() => tree.unmount()),
  };
}

describe('HexColorField draft preview and validation', () => {
  it('previews a valid alpha hex entry as the user types without committing before blur', () => {
    const field = mount();
    const input = field.input().props;
    const next = parseHexToColor('#E24A9180')!;
    act(() => {
      input.onFocus();
      input.onChangeText('#E24A9180');
    });

    expect(field.onPreview).toHaveBeenLastCalledWith(next);
    expect(field.onCommit).not.toHaveBeenCalled();
    act(() => input.onBlur());
    expect(field.onCommit).toHaveBeenCalledOnce();
    expect(field.onCommit).toHaveBeenLastCalledWith(next);
    field.unmount();
  });

  it('submits the latest valid text in the same turn and does not commit again on the following blur', () => {
    const field = mount();
    const input = field.input().props;
    const latest = parseHexToColor('#12AB34C0')!;
    act(() => {
      input.onFocus();
      input.onChangeText('#12AB34C0');
      input.onSubmitEditing();
      input.onBlur();
    });

    expect(field.onPreview).toHaveBeenLastCalledWith(latest);
    expect(field.onCommit).toHaveBeenCalledOnce();
    expect(field.onCommit).toHaveBeenLastCalledWith(latest);
    field.unmount();
  });

  it('restores the color captured at focus after valid then invalid input and never commits invalid text', () => {
    const field = mount();
    const input = field.input().props;
    act(() => {
      input.onFocus();
      input.onChangeText('#CC884480');
      input.onChangeText('#12GG');
    });

    expect(field.onPreview).toHaveBeenLastCalledWith(field.color);
    expect(field.input().props.value).toBe('#12');
    act(() => input.onBlur());
    expect(field.onPreview).toHaveBeenLastCalledWith(field.color);
    expect(field.onCommit).not.toHaveBeenCalled();
    expect(field.input().props.value).toBe('#33669980');
    field.unmount();
  });

  it('keeps existing submit and blur validation when no preview callback is supplied', () => {
    const color = parseHexToColor('#33669980')!;
    const onCommit = vi.fn();
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<HexColorField color={color} onCommit={onCommit} />); });
    const input = tree.root.findByProps({ accessibilityLabel: 'Hex color value' }).props;

    act(() => { input.onFocus(); input.onChangeText('#12GG'); input.onBlur(); });
    expect(onCommit).not.toHaveBeenCalled();
    act(() => { input.onFocus(); input.onChangeText('#ABCDEF'); input.onBlur(); });
    expect(onCommit).toHaveBeenCalledOnce();
    expect(onCommit).toHaveBeenLastCalledWith(parseHexToColor('#ABCDEF'));
    act(() => tree.unmount());
  });
});
