import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { RadioButton } from '../components/settings/RadioButton';
import { AnimatedPressable } from '../components/AnimatedPressable';

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: { textMuted: '#777', brand: '#111' } }),
}));
vi.mock('../components/AnimatedPressable', () => ({
  AnimatedPressable: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

describe('radio button accessibility', () => {
  it('hides the decorative mark when the parent row owns selection', () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => { renderer = TestRenderer.create(<RadioButton selected />); });
    expect(renderer.root.findAllByType(AnimatedPressable)).toHaveLength(0);
    const mark = renderer.root.findAll((node) => node.props.importantForAccessibility === 'no-hide-descendants')[0];
    expect(mark.props.accessible).toBe(false);
    act(() => renderer.unmount());
  });

  it('exposes checked state when independently interactive', () => {
    const onPress = vi.fn();
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => { renderer = TestRenderer.create(<RadioButton selected onPress={onPress} />); });
    const radio = renderer.root.findByType(AnimatedPressable);
    expect(radio.props.accessibilityRole).toBe('radio');
    expect(radio.props.accessibilityState).toEqual({ checked: true });
    act(() => radio.props.onPress());
    expect(onPress).toHaveBeenCalledOnce();
    act(() => renderer.unmount());
  });
});
