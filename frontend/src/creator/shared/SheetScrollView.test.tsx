import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { Gesture } from 'react-native-gesture-handler';

/**
 * SheetScrollView is the one-line bridge that gives a sheet's content arbitration
 * against the sheet's own dismiss pan. These tests pin the two things that would
 * silently regress it: the content must still render inside a sheet, and it must
 * still render when there is no sheet (the degraded path).
 */
vi.mock('react-native-gesture-handler', () => import('../../__tests__/harness/reactNativeGestureHandler'));
vi.mock('../../platform/keyboard/KeyboardProvider', () => ({
  KeyboardAwareScrollView: (props: { children?: React.ReactNode }) =>
    React.createElement('KeyboardAwareScrollView', { testID: 'scroll' }, props.children),
}));

import { SheetGestureContext, SheetScrollView, useSheetScrollGesture } from './SheetScrollView';

function render(ui: React.ReactElement) {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => { tree = TestRenderer.create(ui); });
  return tree;
}

const rows = <>{'row'}</>;

describe('SheetScrollView', () => {
  it('renders the content through a plain scroll view outside a sheet', () => {
    const tree = render(<SheetScrollView>{rows}</SheetScrollView>);
    expect(tree.root.findAll((n) => String(n.type) === 'KeyboardAwareScrollView')).toHaveLength(1);
    tree.unmount();
  });

  it('renders the content inside a sheet, wrapped by the sheet gesture', () => {
    const gesture = Gesture.Native();
    const tree = render(
      <SheetGestureContext.Provider value={gesture}>
        <SheetScrollView>{rows}</SheetScrollView>
      </SheetGestureContext.Provider>,
    );
    expect(tree.root.findAll((n) => String(n.type) === 'KeyboardAwareScrollView')).toHaveLength(1);
    tree.unmount();
  });

  it('exposes the sheet gesture to the content, and null outside a sheet', () => {
    const gesture = Gesture.Native();
    const seen: unknown[] = [];
    function Probe() {
      seen.push(useSheetScrollGesture());
      return null;
    }
    act(() => { TestRenderer.create(<Probe />); });
    expect(seen[0]).toBeNull();

    seen.length = 0;
    act(() => {
      TestRenderer.create(
        <SheetGestureContext.Provider value={gesture}><Probe /></SheetGestureContext.Provider>,
      );
    });
    expect(seen[0]).toBe(gesture);
  });
});
