/**
 * Wave 81 — the BottomSheetPicker's free-text escape hatch.
 *
 * The picker converges brand/size/category/condition edits on the taxonomy
 * vocabulary, but brand and size are the vocabulary's OPEN fields — the
 * write path accepts off-taxonomy values (the marketplace is open). The
 * optional `customEntryLabel` prop keeps those values enterable: once the
 * typed search matches no option exactly, a row offers the typed value
 * itself. Omitted (the composer's grammar), the picker stays a pure
 * vocabulary picker and renders exactly as before.
 *
 * Rendered through the RN mock surface (the suite's standard harness) — the
 * assertions are on what the sheet SHOWS and what a press sends back.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';
import { TextInput } from 'react-native';

import type { ThemeColors } from '../theme/ThemeContext';

const themeColors = {
  overlay: 'rgba(0,0,0,0.5)',
  surfaceElevated: '#FFFFFF',
  border: '#DDDDDD',
  borderSubtle: '#EEEEEE',
  textPrimary: '#111111',
  textMuted: '#666666',
  input: '#F4F4F4',
  inputText: '#111111',
  brand: '#0A84FF',
} as unknown as ThemeColors;

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({
    colors: themeColors,
    isDark: false,
    colorScheme: 'light',
  }),
}));

vi.mock('../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key }),
}));

// The haptic boundary is an external observer — the press assertions are
// about what onSelect receives, not about vibration.
vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({ trigger: vi.fn() }),
}));

// File-level reanimated mock with a STABLE useSharedValue. The global mock
// returns a fresh { value } per call, and this sheet's open/reset effect
// lists its shared values as deps — under the global mock the effect re-runs
// after every render and clears the search query mid-assertion. The real
// library returns the same shared-value object across renders; this mock
// models that so the search state survives a type.
vi.mock('react-native-reanimated', () => {
  const React = require('react');
  const createMock = (name: string) =>
    React.forwardRef((props: any, ref: any) =>
      React.createElement(name, { ref, ...props }),
    );
  return {
    default: {
      View: createMock('ReanimatedView'),
      ScrollView: createMock('ReanimatedScrollView'),
      Text: createMock('ReanimatedText'),
      createAnimatedComponent: (Comp: any) => Comp,
    },
    useSharedValue: (v: any) => {
      const ref = React.useRef({ value: v });
      return ref.current;
    },
    useAnimatedStyle: () => ({}),
    withTiming: (v: any) => v,
    withSpring: (v: any) => v,
    cancelAnimation: () => {},
    runOnJS: (fn: any) => fn,
    // motionTokens.ts probes the Easing builder family at module scope —
    // the same totality the global mock models (see its Easing comment).
    Easing: {
      inOut: (f: any) => f,
      out: (f: any) => f,
      in: (f: any) => f,
      ease: (t: any) => t,
      cubic: (t: any) => t,
      bezier: () => (t: any) => t,
      bezierFn: (_x1: number, _y1: number, _x2: number, _y2: number) => (t: any) => t,
      quad: (t: any) => t,
      linear: (t: any) => t,
      poly: (_n: number) => (t: any) => t,
      sin: (t: any) => t,
      circle: (t: any) => t,
      exp: (t: any) => t,
      bounce: (t: any) => t,
      elastic: (_n: number) => (t: any) => t,
      back: (_n: number) => (t: any) => t,
    },
  };
});

import { BottomSheetPicker } from '../components/BottomSheetPicker';

const OPTIONS = ['Nike', 'Adidas', 'Stussy'];

function renderPicker(props: Partial<React.ComponentProps<typeof BottomSheetPicker>> = {}) {
  const onSelect = vi.fn();
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(
      <BottomSheetPicker
        visible
        onClose={vi.fn()}
        title="Brand"
        options={OPTIONS}
        onSelect={onSelect}
        searchable
        {...props}
      />,
    );
  });
  return { renderer, onSelect };
}

function searchInput(renderer: TestRenderer.ReactTestRenderer): TextInput {
  const inputs = renderer.root.findAllByType(TextInput);
  expect(inputs.length).toBeGreaterThan(0);
  // findAllByType narrows to ReactTestInstance; the instance's own type is
  // the TextInput class — the cast is the test-renderer's shape, not a guess.
  return inputs[0] as unknown as TextInput;
}

function typeQuery(renderer: TestRenderer.ReactTestRenderer, query: string) {
  act(() => {
    (searchInput(renderer).props.onChangeText as (q: string) => void)(query);
  });
}

function sheetTexts(renderer: TestRenderer.ReactTestRenderer): string[] {
  return renderer.root
    .findAll((node) => {
      // node.type is ElementType here; the string comparison is how this
      // repo's test surface identifies Text nodes (cast through unknown).
      const t = node.type as unknown;
      return t === 'Text' || t === 'RCTText';
    })
    .map((node) => node.children.join(''));
}

describe('BottomSheetPicker custom entry (open-marketplace escape hatch)', () => {
  it('offers the typed value when no option matches it', () => {
    const { renderer, onSelect } = renderPicker({
      customEntryLabel: (query) => `Use "${query}"`,
    });

    typeQuery(renderer, 'carhartt wip');
    const texts = sheetTexts(renderer);
    expect(texts).toContain('Use "carhartt wip"');

    // Pressing the row sends the typed value back through the same select
    // path an option uses.
    const row = renderer.root.findAll(
      (node) =>
        node.children.length > 0 &&
        node.children.join('').includes('Use "carhartt wip"'),
    );
    expect(row.length).toBeGreaterThan(0);
    // The pressable is the row's ancestor — walk up from the text.
    let pressable: TestRenderer.ReactTestRenderer | any = row[0]!.parent;
    while (pressable && typeof pressable.props?.onPress !== 'function') {
      pressable = pressable.parent;
    }
    expect(pressable).toBeTruthy();
    act(() => {
      pressable.props.onPress();
    });
    expect(onSelect).toHaveBeenCalledWith('carhartt wip');
  });

  it('stays hidden when an option already IS the query', () => {
    const { renderer } = renderPicker({
      customEntryLabel: (query) => `Use "${query}"`,
    });

    typeQuery(renderer, 'nike');
    // 'Nike' is an option — the escape row would duplicate it.
    expect(sheetTexts(renderer).some((t) => t.startsWith('Use "'))).toBe(false);
    expect(sheetTexts(renderer)).toContain('Nike');
  });

  it('renders nothing extra when the prop is omitted (the composer grammar)', () => {
    const { renderer } = renderPicker();

    typeQuery(renderer, 'carhartt wip');
    expect(sheetTexts(renderer).some((t) => t.startsWith('Use "'))).toBe(false);
    // No matching option → the honest empty state, unchanged.
    expect(sheetTexts(renderer)).toContain('noResults');
  });

  it('answers an unmatched query with the row instead of the empty state', () => {
    const { renderer } = renderPicker({
      customEntryLabel: (query) => `Use "${query}"`,
    });

    typeQuery(renderer, 'zzzznotabrand');
    const texts = sheetTexts(renderer);
    expect(texts).toContain('Use "zzzznotabrand"');
    expect(texts).not.toContain('noResults');
  });
});