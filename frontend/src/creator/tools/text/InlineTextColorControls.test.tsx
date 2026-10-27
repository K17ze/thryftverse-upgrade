import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../../../constants/colors';
import type { CreatorColor } from '../../color/ColorTypes';
// Real i18n — the controls read 'creator.text.*' strings for the color
// target pills, so a missing key fails here.
import '../../../i18n/i18n';
import { InlineTextColorControls } from './InlineTextColorControls';

vi.mock('../../../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: LIGHT_COLORS }) }));
vi.mock('../../color/SVPlane', () => ({ SVPlane: (props: Record<string, unknown>) => React.createElement('SVPlane', props) }));
vi.mock('../../color/HueSlider', () => ({ HueSlider: (props: Record<string, unknown>) => React.createElement('HueSlider', props) }));
vi.mock('../../color/AlphaSlider', () => ({ AlphaSlider: (props: Record<string, unknown>) => React.createElement('AlphaSlider', props) }));

const white: CreatorColor = { space: 'srgb', r: 1, g: 1, b: 1, a: 0.4 };

function mount(initialColor = white) {
  const commit = vi.fn();
  let tree!: TestRenderer.ReactTestRenderer;
  function Controlled() {
    const [color, setColor] = React.useState(initialColor);
    return <InlineTextColorControls color={color} onChange={setColor}
      onCommit={next => { setColor(next); commit(next); }} maxHeight={260} />;
  }
  act(() => { tree = TestRenderer.create(<Controlled />); });
  return { tree, commit,
    node: (name: string) => tree.root.findByType(name as React.ElementType),
    hex: () => tree.root.findByProps({ accessibilityLabel: 'Hex color value' }),
    color: () => tree.root.findByType(InlineTextColorControls).props.color as CreatorColor,
    close: () => act(() => tree.unmount()),
  };
}

describe('inline caption color controls', () => {
  it('retains a hue selected from white, then applies it when saturation increases', () => {
    const editor = mount();
    act(() => editor.node('HueSlider').props.onChange(240));
    expect(editor.node('SVPlane').props.hsv.h).toBe(240);
    expect(editor.color()).toEqual(white);
    act(() => editor.node('SVPlane').props.onChange({ ...editor.node('SVPlane').props.hsv, s: 1, v: 0.8 }));
    expect(editor.color()).toEqual({ space: 'srgb', r: 0, g: 0, b: 0.8, a: 0.4 });
    expect(editor.commit).not.toHaveBeenCalled();
    act(() => editor.node('AlphaSlider').props.onCommit(0.25));
    expect(editor.commit).toHaveBeenLastCalledWith({ space: 'srgb', r: 0, g: 0, b: 0.8, a: 0.25 });
    editor.close();
  });

  it('retains saturation and hue at black while value is raised again', () => {
    const editor = mount({ space: 'srgb', r: 0, g: 0.8, b: 0, a: 1 });
    act(() => editor.node('SVPlane').props.onChange({ h: 120, s: 1, v: 0 }));
    expect(editor.color()).toMatchObject({ r: 0, g: 0, b: 0 });
    expect(editor.node('SVPlane').props.hsv).toEqual({ h: 120, s: 1, v: 0 });
    act(() => editor.node('SVPlane').props.onCommit({ ...editor.node('SVPlane').props.hsv, v: 0.6 }));
    expect(editor.commit).toHaveBeenLastCalledWith({ space: 'srgb', r: 0, g: 0.6, b: 0, a: 1 });
    editor.close();
  });

  it('previews exact HEX alpha before blur and restores the starting color for incomplete entry', () => {
    const editor = mount();
    act(() => editor.hex().props.onFocus());
    act(() => editor.hex().props.onChangeText('#20408080'));
    expect(editor.color().a).toBeCloseTo(128 / 255, 5);
    expect(editor.node('AlphaSlider').props.alpha).toBe(editor.color().a);
    expect(editor.commit).not.toHaveBeenCalled();
    act(() => editor.hex().props.onChangeText('#20408'));
    expect(editor.color()).toEqual(white);
    act(() => editor.hex().props.onBlur());
    expect(editor.commit).not.toHaveBeenCalled();
    editor.close();
  });
});
