import { useTextEditorState } from './useTextEditorState';
import { TextEditorPreview } from './textEditorPreview';
import type { TextStyleConfig } from './textStylePresets';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../../../constants/colors';
import { toHexString, toRgbaString } from '../../color/ColorMath';
import { baseLayer } from '../../core/projectStore/composition/baseLayer';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { resolveTextTypography, TEXT_BOX_DEFAULTS } from '../../../../modules/thryft-media-export/src/textTypography';
// Real i18n — the assertions below pin the real 'creator.text.*' strings
// ('Caption box'), so a missing key fails here.
import '../../../i18n/i18n';
import { InlineTextEditor, type InlineTextEditorProps } from './InlineTextEditor';

const keyboard = vi.hoisted(() => ({ height: 0 }));
const textInputFocus = vi.hoisted(() => vi.fn());

vi.mock('react-native', () => ({ View: 'View', Text: 'Text', Pressable: 'Pressable', ScrollView: 'ScrollView',
  Animated: { Value: class { constructor(public value: number) {} setValue(value: number) { this.value = value; } } },
  Appearance: { getColorScheme: () => 'light' },
  Platform: { OS: 'ios', select: (selection: { ios?: unknown; default?: unknown }) => selection.ios ?? selection.default },
  I18nManager: { isRTL: false, forceRTL: vi.fn(), allowRTL: vi.fn(), swapLeftAndRightInRTL: vi.fn() },
  StyleSheet: { create: (styles: unknown) => styles, absoluteFill: {} } }));
vi.mock('react-native-gesture-handler', async () => {
  const ReactModule = await import('react');
  return { TextInput: ReactModule.forwardRef((props: Record<string, unknown>, ref: React.ForwardedRef<unknown>) => {
    ReactModule.useImperativeHandle(ref, () => ({ focus: textInputFocus, blur: vi.fn() }), []);
    return ReactModule.createElement('TextInput', props);
  }) };
});
// `useTextEditorState` pulls `CreatorColorPicker` → `CreatorAnimations` → `components/AnimatedPressable`,
// which builds its pressable with `Animated.createAnimatedComponent` at module scope. A stand-in that
// omits that function stops this file from loading at all; the identity mapping is the same one
// `creator/capture/composer/CameraLensStrip.test.tsx` and `creator/shared/sheetBehaviour.test.tsx` use.
vi.mock('react-native-reanimated', () => ({ default: { createAnimatedComponent: (c: unknown) => c, View: 'AnimatedView' },
  createAnimatedComponent: (c: unknown) => c, useAnimatedStyle: (fn: () => unknown) => fn(),
  useSharedValue: (value: number) => React.useRef({ value }).current, withTiming: (value: number) => value,
  // AnimatedPressable cancels its press animations in its unmount cleanup and springs the
  // scale on press; without these the control's teardown and presses threw (same stand-ins
  // as creator/capture/composer/CameraLensStrip.test.tsx).
  cancelAnimation: (_value: unknown) => {}, withSpring: (value: number) => value,
  Easing: { ease: (value: number) => value, cubic: (value: number) => value, quad: (value: number) => value,
    in: (fn: unknown) => fn, out: (fn: unknown) => fn, inOut: (fn: unknown) => fn } }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.mock('react-native-keyboard-controller', () => ({ useReanimatedKeyboardAnimation: () => ({ height: { value: keyboard.height } }),
  useKeyboardState: (selector: (state: { height: number }) => number) => selector({ height: Math.max(0, -keyboard.height) }) }));
vi.mock('../../../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: LIGHT_COLORS }) }));
vi.mock('../../../hooks/useReducedMotion', () => ({ useReducedMotion: () => true }));
vi.mock('../../../hooks/useHaptic', () => ({ useHaptic: () => ({ light: () => {}, selection: () => {} }) }));
vi.mock('../../controls/CreatorGlyph', () => ({ CreatorGlyph: () => null }));
vi.mock('./InlineTextColorControls', () => ({ InlineTextColorControls: 'InlineTextColorControls' }));

type TextLayer = Extract<CreatorLayer, { type: 'text' }>;

function layer(id = 'a', payloadOverrides: Partial<TextLayer['payload']> = {}): TextLayer {
  return { ...baseLayer(id, 0), type: 'text', payload: { text: id === 'a' ? 'Alpha' : 'Beta',
    textStyle: 'clean', textColor: '#ffffff', alignment: 'center', opacity: 1, ...payloadOverrides } };
}

function mount(layerOverride = layer()) {
  const onCommit = vi.fn<InlineTextEditorProps['onCommit']>(); const onDismiss = vi.fn();
  const props = { canvasWidth: 320, canvasHeight: 400, canvasTopOffset: 0, screenWidth: 360, screenHeight: 800, onCommit, onDismiss };
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => { tree = TestRenderer.create(<InlineTextEditor key="a" layer={layerOverride} {...props} />); });
  return { onCommit, onDismiss,
    input: () => tree.root.findByProps({ testID: 'inline-text-input' }),
    button: (label: string) => tree.root.findByProps({ accessibilityLabel: label }),
    buttonStartingWith: (prefix: string) => tree.root.findAll(node => typeof node.props.accessibilityLabel === 'string'
      && node.props.accessibilityLabel.startsWith(prefix))[0],
    colorControls: () => tree.root.findByType('InlineTextColorControls' as unknown as React.ElementType),
    ghost: () => tree.root.findAll(node => typeof node.props.onTextLayout === 'function')[0],
    find: (testID: string) => tree.root.findByProps({ testID }),
    switchTarget: () => act(() => tree.update(<InlineTextEditor key="b" layer={layer('b')} {...props} />)),
    unmount: () => act(() => tree.unmount()),
  };
}

describe('inline text completion lifecycle', () => {
  it('places the font rail above a negative keyboard translation and shifts text clear of its measured height', () => {
    keyboard.height = -500;
    const editor = mount();
    expect(editor.find('inline-text-toolbar').props.style[1].bottom).toBe(508);
    const initialShift = editor.find('inline-text-input-position').props.style[1].transform[0].translateY;
    expect(initialShift).toBeLessThan(0);
    act(() => {
      editor.find('inline-text-toolbar').props.onLayout({ nativeEvent: { layout: { height: 60 } } });
      editor.input().props.onChangeText('Trigger a text layout');
    });
    const measuredShift = editor.find('inline-text-input-position').props.style[1].transform[0].translateY;
    expect(measuredShift).toBeLessThan(initialShift);
    expect(measuredShift).toBeGreaterThan(-120);
    editor.unmount(); keyboard.height = 0;
  });

  it('commits the latest text and style changes even before React renders them, only once', () => {
    const editor = mount(); const input = editor.input().props;
    const done = editor.button('Done editing text').props.onPress;
    const align = editor.button('Text alignment: center. Tap to toggle.').props.onPress;
    const highlight = editor.button('Text highlight: none. Tap to cycle.').props.onPress;
    act(() => {
      input.onChangeText(' Latest words '); align(); highlight(); done();
      input.onEndEditing({ nativeEvent: { text: 'duplicate' } });
    });
    expect(editor.onCommit).toHaveBeenCalledOnce();
    expect(editor.onCommit.mock.calls[0][0]).toBe('Latest words');
    expect(editor.onCommit.mock.calls[0][1]).toMatchObject({ alignment: 'left', background: { color: { a: 0.72 } } });
    expect(editor.onDismiss).toHaveBeenCalledOnce();
    editor.unmount();
  });

  it('cancels changes and ignores subsequent native completion events', () => {
    const editor = mount(); const input = editor.input().props;
    act(() => input.onChangeText('Discard me'));
    act(() => editor.button('Cancel editing text').props.onPress());
    act(() => {
      input.onEndEditing({ nativeEvent: { text: 'Discard me' } });
      input.onSubmitEditing({ nativeEvent: { text: 'Discard me' } });
    });
    expect(editor.onCommit).not.toHaveBeenCalled(); expect(editor.onDismiss).toHaveBeenCalledOnce();
    editor.unmount();
  });

  it('starts a clean target session and suppresses late events from the unmounted target', () => {
    const editor = mount(); const oldInput = editor.input().props;
    act(() => oldInput.onChangeText('Unfinished Alpha'));
    editor.switchTarget();
    expect(editor.input().props.value).toBe('Beta');
    act(() => oldInput.onEndEditing({ nativeEvent: { text: 'Late Alpha' } }));
    expect(editor.onCommit).not.toHaveBeenCalled(); expect(editor.onDismiss).not.toHaveBeenCalled();
    act(() => editor.button('Done editing text').props.onPress());
    expect(editor.onCommit.mock.calls[0][0]).toBe('Beta');
    editor.unmount();
  });

  it('uses authoritative native completion text, including an empty caption', () => {
    const editor = mount(); const input = editor.input().props;
    act(() => input.onEndEditing({ nativeEvent: { text: '  ' } }));
    expect(editor.onCommit.mock.calls[0][0]).toBe('');
    editor.unmount();
    const second = mount(); const late = second.input().props;
    second.unmount();
    act(() => late.onSubmitEditing({ nativeEvent: { text: 'After unmount' } }));
    expect(second.onCommit).not.toHaveBeenCalled(); expect(second.onDismiss).not.toHaveBeenCalled();
  });

  it('uses matching text measurements and rejects measurements from a previous draft value', () => {
    const editor = mount();
    act(() => editor.ghost().props.onTextLayout({ nativeEvent: { lines: [{ width: 120, height: 35 }] } }));
    act(() => editor.button('Done editing text').props.onPress());
    expect(editor.onCommit.mock.calls[0][2]).toMatchObject({ width: expect.any(Number), height: expect.any(Number) });
    editor.unmount();
    const second = mount();
    act(() => second.ghost().props.onTextLayout({ nativeEvent: { lines: [{ width: 120, height: 35 }] } }));
    const input = second.input().props; const done = second.button('Done editing text').props.onPress;
    act(() => { input.onChangeText('A much longer caption'); done(); });
    expect(second.onCommit.mock.calls[0][2]).toBeNull();
    second.unmount();
  });

  it('commits a font and highlight picked in the same turn as Done without reusing the old measurement', () => {
    const editor = mount();
    act(() => editor.ghost().props.onTextLayout({ nativeEvent: { lines: [{ width: 120, height: 35 }] } }));
    const done = editor.button('Done editing text').props.onPress;
    const highlight = editor.button('Text highlight: none. Tap to cycle.').props.onPress;
    const headline = editor.button('Font style Headline').props.onPress;

    act(() => { headline(); highlight(); done(); });

    expect(editor.onCommit).toHaveBeenCalledOnce();
    expect(editor.onCommit.mock.calls[0][1]).toMatchObject({ textStyle: 'headline', background: { color: { a: 0.72 } } });
    expect(editor.onCommit.mock.calls[0][2]).toBeNull();
    editor.unmount();
  });

  it('does not accept a late measurement callback from the previous text draft', () => {
    const editor = mount();
    const oldGhostLayout = editor.ghost().props.onTextLayout;
    act(() => oldGhostLayout({ nativeEvent: { lines: [{ width: 120, height: 35 }] } }));
    const input = editor.input().props;
    act(() => input.onChangeText('A new text draft'));
    // Native can deliver an already queued layout event after the text changes.
    act(() => oldGhostLayout({ nativeEvent: { lines: [{ width: 260, height: 90 }] } }));
    act(() => editor.button('Done editing text').props.onPress());

    expect(editor.onCommit.mock.calls[0][0]).toBe('A new text draft');
    expect(editor.onCommit.mock.calls[0][2]).toBeNull();
    editor.unmount();
  });

  it('keeps repeated cancel and completion events exactly once', () => {
    const cancelled = mount();
    const cancel = cancelled.button('Cancel editing text').props.onPress;
    const done = cancelled.button('Done editing text').props.onPress;
    const input = cancelled.input().props;
    act(() => { cancel(); cancel(); done(); input.onEndEditing({ nativeEvent: { text: 'ignored' } }); });
    expect(cancelled.onCommit).not.toHaveBeenCalled();
    expect(cancelled.onDismiss).toHaveBeenCalledOnce();
    cancelled.unmount();

    const completed = mount();
    const finish = completed.button('Done editing text').props.onPress;
    const completedInput = completed.input().props;
    act(() => {
      finish(); finish();
      completedInput.onEndEditing({ nativeEvent: { text: 'duplicate' } });
      completedInput.onSubmitEditing({ nativeEvent: { text: 'duplicate' } });
    });
    expect(completed.onCommit).toHaveBeenCalledOnce();
    expect(completed.onDismiss).toHaveBeenCalledOnce();
    completed.unmount();
  });

  it('previews and preserves canonical structured fill alpha when legacy textColor is stale', () => {
    const fill = { space: 'srgb' as const, r: 0.4, g: 0.2, b: 0.8, a: 0.42 };
    const editor = mount(layer('a', { fill, textColor: '#ffffff' }));
    const inputStyle = editor.input().props.style.at(-1);

    expect(inputStyle.color).toBe('rgba(102,51,204,0.42)');
    act(() => editor.button('Done editing text').props.onPress());
    expect(editor.onCommit.mock.calls[0][1]).toMatchObject({ fill });
    editor.unmount();
  });

  it('previews custom background color, radius, and padding at the scaled text geometry', () => {
    const background = {
      color: { space: 'srgb' as const, r: 0.18, g: 0.31, b: 0.46, a: 0.64 },
      radius: 13,
      paddingX: 17,
      paddingY: 9,
    };
    const fixture = { ...layer('a', { background }), scale: 1.5 };
    const editor = mount(fixture);
    const scale = resolveTextTypography(fixture.payload, 320).unitScale * fixture.scale;
    const parentStyle = editor.input().parent?.props.style.at(-1);
    const inputStyle = editor.input().props.style.at(-1);

    expect(parentStyle).toMatchObject({
      backgroundColor: toRgbaString(background.color),
      borderRadius: background.radius * scale,
      paddingHorizontal: background.paddingX * scale,
      paddingVertical: background.paddingY * scale,
    });
    expect(inputStyle.fontSize).toBe(resolveTextTypography(fixture.payload, 320).fontSize * fixture.scale);

    act(() => editor.input().props.onChangeText('Updated caption'));
    act(() => editor.button('Done editing text').props.onPress());

    expect(editor.onCommit.mock.calls[0][0]).toBe('Updated caption');
    expect(editor.onCommit.mock.calls[0][1]).toMatchObject({ background });
    editor.unmount();
  });

  it('treats legacy backgroundColor as solid, clears it on one cycle to none, and preserves it after three cycles', () => {
    const preserved = mount(layer('a', { backgroundColor: '#335577' }));
    expect(preserved.button('Text highlight: solid. Tap to cycle.')).toBeDefined();
    act(() => preserved.button('Done editing text').props.onPress());
    expect(preserved.onCommit.mock.calls[0][1]).toMatchObject({ backgroundColor: '#335577' });
    preserved.unmount();

    const cleared = mount(layer('a', { backgroundColor: '#335577' }));
    const cycleToNone = cleared.button('Text highlight: solid. Tap to cycle.').props.onPress;
    act(() => cycleToNone());
    act(() => cleared.button('Done editing text').props.onPress());
    expect(cleared.onCommit.mock.calls[0][1]?.backgroundColor).toBeUndefined();
    cleared.unmount();

    const cycledBack = mount(layer('a', { backgroundColor: '#335577' }));
    const cycle = cycledBack.button('Text highlight: solid. Tap to cycle.').props.onPress;
    act(() => { cycle(); cycle(); cycle(); });
    expect(cycledBack.button('Text highlight: solid. Tap to cycle.')).toBeDefined();
    act(() => cycledBack.button('Done editing text').props.onPress());
    expect(cycledBack.onCommit.mock.calls[0][1]).toMatchObject({ backgroundColor: '#335577' });
    cycledBack.unmount();
  });

  it('converts a scaled input content-size fallback back to base canvas pixels before fitting', () => {
    const fixture = { ...layer(), scale: 2 };
    const editor = mount(fixture);
    const metrics = resolveTextTypography(fixture.payload, 320);
    act(() => editor.input().props.onContentSizeChange({
      nativeEvent: { contentSize: { width: 200, height: 80 } },
    }));
    act(() => editor.button('Done editing text').props.onPress());

    const paddingX = TEXT_BOX_DEFAULTS.paddingX * metrics.unitScale;
    const paddingY = TEXT_BOX_DEFAULTS.paddingY * metrics.unitScale;
    expect(editor.onCommit.mock.calls[0][2]?.width).toBeCloseTo((100 + paddingX * 2) / 320);
    expect(editor.onCommit.mock.calls[0][2]?.height).toBeCloseTo((40 + paddingY * 2) / 400);
    editor.unmount();
  });

  it('leaves authored structured appearance untouched when cancelled', () => {
    const fill = { space: 'srgb' as const, r: 0.12, g: 0.34, b: 0.56, a: 0.48 };
    const background = {
      color: { space: 'srgb' as const, r: 0.7, g: 0.3, b: 0.2, a: 0.7 },
      radius: 11,
      paddingX: 15,
      paddingY: 7,
    };
    const editor = mount(layer('a', { fill, textColor: '#ffffff', background }));
    act(() => {
      editor.input().props.onChangeText('Discarded');
      editor.button('Cancel editing text').props.onPress();
    });

    expect(editor.onCommit).not.toHaveBeenCalled();
    expect(editor.onDismiss).toHaveBeenCalledOnce();
    editor.unmount();
  });

  it('previews and commits the latest color synchronously while preserving authored alpha and background', () => {
    const fill = { space: 'srgb' as const, r: 0.2, g: 0.4, b: 0.6, a: 0.37 };
    const background = { color: { space: 'srgb' as const, r: 0.1, g: 0.15, b: 0.2, a: 0.66 }, radius: 12, paddingX: 14, paddingY: 8 };
    const editor = mount(layer('a', { fill, background }));
    act(() => editor.button('Text color').props.onPress());
    const controls = editor.colorControls();
    const latest = { space: 'srgb' as const, r: 0.9, g: 0.25, b: 0.1, a: fill.a };
    act(() => { controls.props.onChange(latest); editor.button('Done editing text').props.onPress(); });

    expect(editor.onCommit).toHaveBeenCalledOnce();
    expect(editor.onCommit.mock.calls[0][1]).toMatchObject({ fill: latest, background });
    expect(editor.onDismiss).toHaveBeenCalledOnce();
    editor.unmount();
  });

  it('keeps text editing open when color controls end the native input, then returns focus to the caption', () => {
    const fill = { space: 'srgb' as const, r: 0.3, g: 0.4, b: 0.5, a: 0.6 };
    const editor = mount(layer('a', { fill }));
    const input = editor.input().props;
    act(() => editor.button('Text color').props.onPress());
    act(() => {
      editor.colorControls().props.onCommit({ space: 'srgb', r: 0.8, g: 0.2, b: 0.4, a: fill.a });
      input.onEndEditing({ nativeEvent: { text: 'Latest native caption' } });
    });
    expect(editor.onCommit).not.toHaveBeenCalled();
    expect(editor.onDismiss).not.toHaveBeenCalled();

    act(() => editor.button('Return to text').props.onPress());
    expect(textInputFocus).toHaveBeenCalled();
    expect(editor.button('Font style Headline')).toBeDefined();
    expect(editor.input().props.value).toBe('Latest native caption');
    act(() => editor.button('Done editing text').props.onPress());
    expect(editor.onCommit).toHaveBeenCalledOnce();
    expect(editor.onCommit.mock.calls[0][0]).toBe('Latest native caption');
    expect(editor.onCommit.mock.calls[0][1]).toMatchObject({ fill: { r: 0.8, g: 0.2, b: 0.4, a: fill.a } });
    editor.unmount();
  });

  it('retains a chosen color through highlight, font, and alignment changes; Cancel never commits it', () => {
    const fill = { space: 'srgb' as const, r: 0.15, g: 0.25, b: 0.35, a: 0.55 };
    const background = { color: { space: 'srgb' as const, r: 0.3, g: 0.2, b: 0.1, a: 0.7 }, radius: 10, paddingX: 13, paddingY: 6 };
    const editor = mount(layer('a', { fill, background }));
    act(() => editor.button('Text color').props.onPress());
    const latest = { space: 'srgb' as const, r: 0.7, g: 0.55, b: 0.12, a: fill.a };
    act(() => editor.colorControls().props.onChange(latest));
    act(() => editor.button('Return to text').props.onPress());
    const highlight = editor.buttonStartingWith('Text highlight:').props.onPress;
    const headline = editor.button('Font style Headline').props.onPress;
    const alignment = editor.button('Text alignment: center. Tap to toggle.').props.onPress;
    const done = editor.button('Done editing text').props.onPress;
    act(() => {
      highlight(); headline(); alignment(); done();
    });
    expect(editor.onCommit.mock.calls[0][1]).toMatchObject({ fill: latest, textStyle: 'headline', alignment: 'left' });
    editor.unmount();

    const cancelled = mount(layer('a', { fill, background }));
    act(() => cancelled.button('Text color').props.onPress());
    act(() => {
      cancelled.colorControls().props.onCommit(latest);
      cancelled.button('Cancel editing text').props.onPress();
    });
    expect(cancelled.onCommit).not.toHaveBeenCalled();
    expect(cancelled.onDismiss).toHaveBeenCalledOnce();
    cancelled.unmount();
  });

  it('applies an alpha color only to the frozen selected range and uses that range color in the picker', () => {
    const base = { space: 'srgb' as const, r: 0.9, g: 0.9, b: 0.9, a: 1 };
    const existing = [
      { start: 0, end: 2, fill: { space: 'srgb' as const, r: 0.9, g: 0.1, b: 0.1, a: 1 } },
      { start: 4, end: 6, fill: { space: 'srgb' as const, r: 0.1, g: 0.8, b: 0.2, a: 1 } },
    ];
    const editor = mount(layer('a', { text: 'abcdef', fill: base, colorRanges: existing }));
    expect(editor.input().props.value).toBeUndefined();
    act(() => editor.input().props.onSelectionChange({ nativeEvent: { selection: { start: 2, end: 4 } } }));
    act(() => editor.button('Text color').props.onPress());
    expect(editor.colorControls().props.scopeLabel).toBe('Selected text');
    expect(editor.colorControls().props.color).toEqual(base);
    const chosen = { space: 'srgb' as const, r: 0.2, g: 0.6, b: 0.95, a: 0.38 };
    act(() => editor.colorControls().props.onCommit(chosen));
    act(() => editor.button('Done editing text').props.onPress());

    expect(editor.onCommit.mock.calls[0][1]).toMatchObject({ fill: base, colorRanges: [
      existing[0], { start: 2, end: 4, fill: chosen }, existing[1],
    ] });
    editor.unmount();
  });

  it('replaces repeated color previews on the same frozen selection instead of layering them', () => {
    const editor = mount(layer('a', { text: 'abcdef' }));
    act(() => editor.input().props.onSelectionChange({ nativeEvent: { selection: { start: 1, end: 4 } } }));
    act(() => editor.button('Text color').props.onPress());
    const controls = editor.colorControls().props;
    const first = { space: 'srgb' as const, r: 0.95, g: 0.1, b: 0.2, a: 0.7 };
    const latest = { space: 'srgb' as const, r: 0.1, g: 0.4, b: 0.95, a: 0.42 };
    act(() => { controls.onChange(first); controls.onChange(latest); editor.button('Done editing text').props.onPress(); });
    expect(editor.onCommit.mock.calls[0][1]).toMatchObject({ colorRanges: [{ start: 1, end: 4, fill: latest }] });
    editor.unmount();
  });

  it('ignores selection changes from native blur or the color field while the picker is open', () => {
    const editor = mount(layer('a', { text: 'abcdef' }));
    const input = editor.input().props;
    act(() => input.onSelectionChange({ nativeEvent: { selection: { start: 1, end: 3 } } }));
    act(() => editor.button('Text color').props.onPress());
    act(() => {
      input.onSelectionChange({ nativeEvent: { selection: { start: 4, end: 6 } } });
      input.onEndEditing({ nativeEvent: { text: 'abcdef' } });
    });
    const chosen = { space: 'srgb' as const, r: 0.8, g: 0.35, b: 0.1, a: 0.55 };
    act(() => editor.colorControls().props.onChange(chosen));
    act(() => editor.button('Done editing text').props.onPress());
    expect(editor.onCommit.mock.calls[0][1]).toMatchObject({ colorRanges: [{ start: 1, end: 3, fill: chosen }] });
    editor.unmount();
  });

  it('rebases existing range annotations when text changes, including native completion text', () => {
    const blue = { space: 'srgb' as const, r: 0.1, g: 0.3, b: 0.9, a: 0.45 };
    const editor = mount(layer('a', { text: 'Color me', colorRanges: [{ start: 6, end: 8, fill: blue }] }));
    act(() => editor.input().props.onChangeText('New Color me'));
    act(() => editor.button('Done editing text').props.onPress());
    expect(editor.onCommit.mock.calls[0][0]).toBe('New Color me');
    expect(editor.onCommit.mock.calls[0][1]).toMatchObject({ colorRanges: [{ start: 10, end: 12, fill: blue }] });
    editor.unmount();

    const native = mount(layer('a', { text: 'Color me', colorRanges: [{ start: 6, end: 8, fill: blue }] }));
    act(() => native.button('Text color').props.onPress());
    act(() => native.input().props.onEndEditing({ nativeEvent: { text: 'New Color me' } }));
    act(() => native.button('Done editing text').props.onPress());
    expect(native.onCommit.mock.calls[0][1]).toMatchObject({ colorRanges: [{ start: 10, end: 12, fill: blue }] });
    native.unmount();
  });

  it('shifts picked range offsets when Done trims leading and trailing whitespace', () => {
    const editor = mount(layer('a', { text: '  Color me  ' }));
    act(() => editor.input().props.onSelectionChange({ nativeEvent: { selection: { start: 8, end: 10 } } }));
    act(() => editor.button('Text color').props.onPress());
    const chosen = { space: 'srgb' as const, r: 0.6, g: 0.25, b: 0.8, a: 0.63 };
    act(() => editor.colorControls().props.onChange(chosen));
    act(() => editor.button('Done editing text').props.onPress());
    expect(editor.onCommit.mock.calls[0][0]).toBe('Color me');
    expect(editor.onCommit.mock.calls[0][1]).toMatchObject({ colorRanges: [{ start: 6, end: 8, fill: chosen }] });
    editor.unmount();
  });

  it('uses a collapsed selection to change the whole text color and clear all ranges', () => {
    const ranges = [
      { start: 0, end: 2, fill: { space: 'srgb' as const, r: 0.9, g: 0.1, b: 0.1, a: 1 } },
      { start: 4, end: 6, fill: { space: 'srgb' as const, r: 0.1, g: 0.8, b: 0.2, a: 1 } },
    ];
    const editor = mount(layer('a', { text: 'abcdef', colorRanges: ranges }));
    act(() => editor.input().props.onSelectionChange({ nativeEvent: { selection: { start: 3, end: 3 } } }));
    act(() => editor.button('Text color').props.onPress());
    expect(editor.colorControls().props.scopeLabel).toBe('All text');
    const chosen = { space: 'srgb' as const, r: 0.1, g: 0.65, b: 0.8, a: 0.52 };
    act(() => editor.colorControls().props.onCommit(chosen));
    act(() => editor.button('Done editing text').props.onPress());
    expect(editor.onCommit.mock.calls[0][1]).toMatchObject({ fill: chosen, colorRanges: [] });
    editor.unmount();
  });

  it('does not commit selected text colors when the edit is cancelled', () => {
    const editor = mount(layer('a', { text: 'abcdef' }));
    act(() => editor.input().props.onSelectionChange({ nativeEvent: { selection: { start: 1, end: 3 } } }));
    act(() => editor.button('Text color').props.onPress());
    act(() => editor.colorControls().props.onChange({ space: 'srgb', r: 0.7, g: 0.2, b: 0.4, a: 0.8 }));
    act(() => editor.button('Cancel editing text').props.onPress());
    expect(editor.onCommit).not.toHaveBeenCalled();
    expect(editor.onDismiss).toHaveBeenCalledOnce();
    editor.unmount();
  });

  it('offers no color targets without a caption box, and paints the box color while keeping text fill when one exists', () => {
    const plain = mount();
    act(() => plain.button('Text color').props.onPress());
    expect(plain.colorControls().props.targets).toBeUndefined();
    plain.unmount();

    const background = {
      color: { space: 'srgb' as const, r: 0.08, g: 0.08, b: 0.1, a: 0.72 },
      radius: 6, paddingX: 10, paddingY: 6, style: 'highlight' as const,
    };
    const fill = { space: 'srgb' as const, r: 0.95, g: 0.9, b: 0.85, a: 1 };
    const editor = mount(layer('a', { background, fill }));
    act(() => editor.button('Text color').props.onPress());
    expect(editor.colorControls().props.targets.map((t: { key: string }) => t.key)).toEqual(['text', 'box']);
    expect(editor.colorControls().props.scopeLabel).toBe('All text');
    expect(editor.colorControls().props.color).toEqual(fill);

    act(() => editor.colorControls().props.onSelectTarget('box'));
    expect(editor.colorControls().props.target).toBe('box');
    expect(editor.colorControls().props.scopeLabel).toBe('Caption box');
    expect(editor.colorControls().props.color).toEqual(background.color);
    const chosen = { space: 'srgb' as const, r: 0.2, g: 0.5, b: 0.9, a: 0.8 };
    act(() => editor.colorControls().props.onChange(chosen));
    expect(editor.colorControls().props.color).toEqual(chosen);
    act(() => editor.button('Done editing text').props.onPress());

    expect(editor.onCommit.mock.calls[0][1]).toMatchObject({
      fill,
      background: { ...background, color: chosen },
      backgroundColor: toHexString(chosen),
    });
    editor.unmount();
  });

  it('returns the color action to the text when the box is cycled away, and never commits a box color on cancel', () => {
    const background = {
      color: { space: 'srgb' as const, r: 0.08, g: 0.08, b: 0.1, a: 0.72 },
      radius: 6, paddingX: 10, paddingY: 6,
    };
    const editor = mount(layer('a', { background }));
    act(() => editor.button('Text color').props.onPress());
    act(() => editor.colorControls().props.onSelectTarget('box'));
    act(() => editor.colorControls().props.onChange({ space: 'srgb', r: 0.9, g: 0.2, b: 0.3, a: 0.9 }));
    // Cycling the highlight to none removes the surface the scope pointed at.
    act(() => editor.button('Return to text').props.onPress());
    act(() => { editor.buttonStartingWith('Text highlight:').props.onPress(); editor.buttonStartingWith('Text highlight:').props.onPress(); });
    act(() => editor.button('Text color').props.onPress());
    expect(editor.colorControls().props.targets).toBeUndefined();
    expect(editor.colorControls().props.target).toBe('text');
    act(() => editor.button('Done editing text').props.onPress());
    expect(editor.onCommit.mock.calls[0][1]?.background).toBeUndefined();
    editor.unmount();

    const cancelled = mount(layer('a', { background }));
    act(() => cancelled.button('Text color').props.onPress());
    act(() => cancelled.colorControls().props.onSelectTarget('box'));
    act(() => cancelled.colorControls().props.onCommit({ space: 'srgb', r: 0.9, g: 0.2, b: 0.3, a: 0.9 }));
    act(() => cancelled.button('Cancel editing text').props.onPress());
    expect(cancelled.onCommit).not.toHaveBeenCalled();
    cancelled.unmount();
  });
});


vi.mock('../../color', async () => {
  const actual = await vi.importActual<typeof import('../../color')>('../../color');
  return { ...actual, useCreatorColorHistory: () => ({ recents: [], commitColor: () => {} }) };
});

describe('advanced text revision preservation', () => {
  it('waits for the revised caption measurement instead of painting the previous highlight', () => {
    const preview = (text: string) => <TextEditorPreview previewText={text}
      previewTextBase={{ fontSize: 24, textAlign: 'left' }} previewShadow={{}}
      strokeEnabled={false} strokeColor={{ space: 'srgb', r: 0, g: 0, b: 0, a: 1 }} strokeOffsets={[]}
      fillColor={{ space: 'srgb', r: 1, g: 1, b: 1, a: 1 }}
      bgEnabled bgStyle="highlight" bgColor={{ space: 'srgb', r: 0, g: 0, b: 0, a: 1 }}
      bgRadius={4} bgPaddingX={8} bgPaddingY={4} colors={LIGHT_COLORS} />;
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(preview('A long caption')); });
    const textNode = () => tree.root.findAll(node => String(node.type) === 'Text' && !!node.props.onTextLayout)[0];
    const oldLayout = textNode().props.onTextLayout;
    const measurement = { nativeEvent: { lines: [{ x: 0, y: 0, width: 180, height: 30 }] } };
    act(() => oldLayout(measurement));
    expect(tree.root.findAll(node => !!node.props.viewBox).length).toBeGreaterThan(0);
    act(() => tree.update(preview('Short')));
    expect(tree.root.findAll(node => !!node.props.viewBox)).toHaveLength(0);
    act(() => oldLayout(measurement));
    expect(tree.root.findAll(node => !!node.props.viewBox)).toHaveLength(0);
    act(() => textNode().props.onTextLayout({ nativeEvent: { lines: [{ x: 0, y: 0, width: 50, height: 30 }] } }));
    expect(tree.root.findAll(node => !!node.props.viewBox).length).toBeGreaterThan(0);
    act(() => tree.unmount());
  });
  it('renders coloured ranges in the full caption and gives stroked text a real layout node', () => {
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<TextEditorPreview previewText={'Red\nTwo\nThree\nFour'}
      colorRanges={[{ start: 0, end: 3, fill: { space: 'srgb', r: 1, g: 0, b: 0, a: 1 } }]}
      previewTextBase={{ fontSize: 24, textAlign: 'left', color: '#fff' }} previewShadow={{}}
      strokeEnabled strokeColor={{ space: 'srgb', r: 0, g: 0, b: 0, a: 1 }}
      strokeOffsets={[{ width: 2, height: 0 }, { width: -2, height: 0 }]}
      fillColor={{ space: 'srgb', r: 1, g: 1, b: 1, a: 1 }}
      bgEnabled={false} bgColor={{ space: 'srgb', r: 0, g: 0, b: 0, a: 1 }}
      bgRadius={4} bgPaddingX={8} bgPaddingY={4} colors={LIGHT_COLORS} />); });
    const fill = tree.root.findAll(node => node.type === ('Text' as unknown) && !!node.props.onTextLayout)[0];
    expect(fill.props.numberOfLines).toBeUndefined();
    expect(Object.assign({}, ...fill.props.style).position).toBeUndefined();
    const spans = fill.findAll(node => node.type === ('Text' as unknown) && node !== fill);
    expect(spans[0].children).toEqual(['Red']);
    expect(spans[0].props.style.color).toBe(toRgbaString({ space: 'srgb', r: 1, g: 0, b: 0, a: 1 }));
    expect(spans[1].children).toEqual(['\nTwo\nThree\nFour']);
    const outlines = tree.root.findAll(node => node.type === ('Text' as unknown) && node.props.importantForAccessibility === 'no-hide-descendants');
    expect(outlines).toHaveLength(2);
    expect(outlines.every(node => node.props.numberOfLines === undefined && node.props.accessible === false)).toBe(true);
    act(() => tree.unmount());
  });
  it('retains authored typography, animation, opacity and whitespace while rebasing coloured text', () => {
    const initialStyle: Partial<TextStyleConfig> = {
      textStyle: 'clean', textAnimation: 'typewriter', opacity: 0.45, fontSize: 37,
      fontReferenceWidth: 420, lineHeight: 1.4, letterSpacing: 2, underline: true,
      colorRanges: [{ start: 1, end: 3, fill: { space: 'srgb', r: 1, g: 0, b: 0, a: 1 } }],
    };
    const onConfirm = vi.fn();
    let state!: ReturnType<typeof useTextEditorState>;
    function Editor() {
      state = useTextEditorState({ visible: true, initialText: 'abcd', initialStyle, onConfirm });
      return null;
    }
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<Editor />); });
    expect(state.animation).toBe('type');
    act(() => state.setText(' abcd'));
    // Completion in the same event turn must include the latest native text.
    act(() => { state.setText(' abcd '); state.handleConfirm(); });
    expect(onConfirm).toHaveBeenCalledWith(' abcd ', expect.objectContaining({
      text: ' abcd ', textAnimation: 'typewriter', opacity: 0.45, fontSize: 37,
      fontReferenceWidth: 420, lineHeight: 1.4, letterSpacing: 2, underline: true,
      colorRanges: [{ start: 2, end: 4, fill: { space: 'srgb', r: 1, g: 0, b: 0, a: 1 } }],
    }));
    act(() => state.handleConfirm());
    expect(onConfirm).toHaveBeenCalledOnce();
    act(() => tree.unmount());
  });
});

describe('emphasis and spacing authoring', () => {
  function mountState(initialStyle: Partial<TextStyleConfig> = { textStyle: 'clean' }) {
    const onConfirm = vi.fn();
    let state!: ReturnType<typeof useTextEditorState>;
    function Editor() {
      state = useTextEditorState({ visible: true, initialText: 'abcd', initialStyle, onConfirm });
      return null;
    }
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<Editor />); });
    return { onConfirm, state: () => state, unmount: () => act(() => tree.unmount()) };
  }

  it('resolves bold and italic into a real bundled face, and underline onto the preview style', () => {
    const editor = mountState();
    expect(editor.state().boldAvailable).toBe(true);
    expect(editor.state().italicAvailable).toBe(true);
    act(() => { editor.state().setBold(true); editor.state().setItalic(true); editor.state().setUnderline(true); });
    expect(editor.state().previewTextBase.fontFamily).toBe('Inter_700Bold_Italic');
    expect(editor.state().previewTextBase.textDecorationLine).toBe('underline');
    act(() => editor.state().handleConfirm());
    expect(editor.onConfirm).toHaveBeenCalledWith('abcd', expect.objectContaining({
      bold: true, italic: true, underline: true, fontFamilyId: 'Inter_700Bold_Italic',
    }));
    editor.unmount();
  });

  it('gates emphasis by the active face so a flag that renders nothing is never authored', () => {
    const editor = mountState({ textStyle: 'headline' });
    expect(editor.state().boldAvailable).toBe(false);
    expect(editor.state().italicAvailable).toBe(false);
    act(() => { editor.state().setBold(true); editor.state().setItalic(true); editor.state().setUnderline(true); });
    expect(editor.state().previewTextBase.fontFamily).toBe('Anton_400Regular');
    expect(editor.state().previewTextBase.textDecorationLine).toBe('underline');
    act(() => editor.state().handleConfirm());
    const written = editor.onConfirm.mock.calls[0][1];
    expect(written.bold).toBeUndefined();
    expect(written.italic).toBeUndefined();
    expect(written.underline).toBe(true);
    editor.unmount();
  });

  it('preserves authored emphasis across a face that cannot draw it, without writing dead flags', () => {
    const editor = mountState({ textStyle: 'editorial', bold: true, italic: true });
    expect(editor.state().previewTextBase.fontFamily).toBe('PlayfairDisplay_700Bold_Italic');
    act(() => editor.state().setFontId('headline'));
    expect(editor.state().previewTextBase.fontFamily).toBe('Anton_400Regular');
    act(() => editor.state().setFontId('editorial'));
    expect(editor.state().previewTextBase.fontFamily).toBe('PlayfairDisplay_700Bold_Italic');
    editor.unmount();
  });

  it('authors tracking and line height on top of the preset defaults', () => {
    const editor = mountState();
    expect(editor.state().letterSpacingValue).toBe(0);
    expect(editor.state().lineHeightValue).toBe(1.35);
    act(() => { editor.state().setLetterSpacing(2.4); editor.state().setLineHeight(1.6); });
    expect(editor.state().previewTextBase.letterSpacing).toBe(2.4);
    expect(editor.state().previewTextBase.lineHeight).toBeCloseTo(15 * 1.6);
    act(() => editor.state().handleConfirm());
    expect(editor.onConfirm).toHaveBeenCalledWith('abcd', expect.objectContaining({
      letterSpacing: 2.4, lineHeight: 1.6,
    }));
    editor.unmount();
  });
});
