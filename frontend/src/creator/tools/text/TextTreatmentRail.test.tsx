import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { TextTreatmentRail } from './TextTreatmentRail';
import type { CreatorColor } from '../../color/ColorTypes';

// TextTreatmentRail takes the colour engine's own CreatorColor; this fixture
// is the flat grey (#111) the rail rendered when this test was written.
const TEST_FILL: CreatorColor = { space: 'srgb', r: 17 / 255, g: 17 / 255, b: 17 / 255, a: 1 };

const selection = vi.fn();
vi.mock('react-native', () => ({
  View: 'View', Text: 'Text', ScrollView: 'ScrollView',
  StyleSheet: { create: (styles: unknown) => styles },
}));
vi.mock('../../../theme/designTokens', () => ({
  Radius: { sm: 8 }, Control: { hit: 44 }, Space: { sm: 8, xs: 4, xxs: 2 }, Stroke: { standard: 1, emphasis: 2 },
}));
vi.mock('../../../theme/typography.v2', () => ({ TypographyV2: { bodyStrong: {}, caption: {} } }));
vi.mock('../../../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: {
  brand: '#111', borderSubtle: '#eee', surfaceAlt: '#f5f5f5', textMuted: '#888',
} }) }));
vi.mock('../../../../modules/thryft-media-export/src/textTreatments', () => ({
  treatmentCopies: () => [],
}));
vi.mock('./textEditorShared', () => ({
  colorToRgba: (color: string) => color,
  TREATMENTS: [
    { key: 'none', labelKey: 'text.treatmentNone' }, { key: 'extrude', labelKey: 'text.treatmentExtrude' },
    { key: 'block', labelKey: 'text.treatmentBlock' },
  ],
}));
vi.mock('../../../i18n/useAppTranslation', () => ({ useAppTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../../../hooks/useHaptic', () => ({ useHaptic: () => ({ selection }) }));
vi.mock('../../../components/AnimatedPressable', () => ({ AnimatedPressable: 'AnimatedPressable' }));

describe('TextTreatmentRail', () => {
  it('keeps effect choices in one open horizontal rail and outlines only the active choice', () => {
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(
      <TextTreatmentRail treatment="block" onSelect={vi.fn()} fillColor={TEST_FILL} colors={{
        brand: '#111', borderSubtle: '#eee', surfaceAlt: '#f5f5f5', textMuted: '#888',
      } as never} />,
    ); });

    const scroll = tree.root.findByType('ScrollView' as never);
    expect(scroll.props.horizontal).toBe(true);
    const radios = tree.root.findAllByProps({ accessibilityRole: 'radio' });
    expect(radios).toHaveLength(3);
    expect(radios.map((radio) => radio.props.accessibilityState.selected)).toEqual([false, false, true]);
    expect(radios.map((radio) => radio.props.style[1].borderColor)).toEqual(['transparent', 'transparent', '#111']);
    expect(scroll.props.showsHorizontalScrollIndicator).toBe(true);
    expect(radios.every((radio) => radio.props.onLayout)).toBe(true);
    expect(tree.root.findAllByType('Text' as never).filter((text) => text.props.children && typeof text.props.children === 'string')
      .every((text) => text.props.numberOfLines === undefined)).toBe(true);
    expect(radios[0].props.style[0].minWidth).toBeGreaterThan(0);
    expect(radios[0].props.style[0].width).toBeUndefined();
    act(() => tree.unmount());
  });

  it('selects the requested effect and gives selection feedback', () => {
    const onSelect = vi.fn();
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(
      <TextTreatmentRail treatment="none" onSelect={onSelect} fillColor={TEST_FILL} colors={{
        brand: '#111', borderSubtle: '#eee', surfaceAlt: '#f5f5f5', textMuted: '#888',
      } as never} />,
    ); });

    act(() => tree.root.findAllByProps({ accessibilityRole: 'radio' })[1].props.onPress());
    expect(onSelect).toHaveBeenCalledWith('extrude');
    expect(selection).toHaveBeenCalledOnce();
    act(() => tree.unmount());
  });
});
