import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { AppButton } from '../components/ui/AppButton';
import { AnimatedPressable } from '../components/AnimatedPressable';

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: { brand: '#111', background: '#fff' } }),
}));
vi.mock('../components/AnimatedPressable', () => ({
  AnimatedPressable: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

function control(props: React.ComponentProps<typeof AppButton>) {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(<AppButton {...props} />); });
  return { renderer, button: renderer.root.findByType(AnimatedPressable) };
}

describe('AppButton accessibility', () => {
  it('includes a visible price subtitle in the default accessible name', () => {
    const { renderer, button } = control({ title: 'Review offer', subtitle: '£120.00' });
    expect(button.props.accessibilityLabel).toBe('Review offer, £120.00');
    act(() => renderer.unmount());
  });

  it('preserves an explicit name and state while exposing loading as busy', () => {
    const { renderer, button } = control({
      title: 'Send', subtitle: '£120.00', accessibilityLabel: 'Confirm your offer',
      loading: true, accessibilityState: { selected: true, busy: false },
    });
    expect(button.props.accessibilityLabel).toBe('Confirm your offer');
    expect(button.props.disabled).toBe(true);
    expect(button.props.accessibilityState).toMatchObject({ selected: true, busy: true });
    act(() => renderer.unmount());
  });
});
