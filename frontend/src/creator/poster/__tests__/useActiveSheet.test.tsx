import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it } from 'vitest';
import { useActiveSheet, type ActiveSheet } from '../useActiveSheet';

/**
 * The sheet union exists so that a sheet's visibility has one owner. The
 * regression these tests pin is about *ordering inside a handler*: an
 * "open X, then close the sheet I am inside" row is the natural way to write a
 * drill-down, and with a plain reducer the close dispatches last and wins, so
 * the row does nothing at all. That is exactly how the poster overflow's
 * Move precisely / Arrange precisely / Resize·rotate / Help rows were dead.
 */

type SheetApi = {
  activeSheet: ActiveSheet;
  open: (sheet: Exclude<ActiveSheet, null>) => void;
  close: () => void;
};

function renderHook() {
  const api = { current: null as unknown as SheetApi };
  function Probe() {
    api.current = useActiveSheet();
    return null;
  }
  act(() => {
    TestRenderer.create(<Probe />);
  });
  return {
    sheet: () => api.current.activeSheet,
    open: (sheet: Exclude<ActiveSheet, null>) => api.current.open(sheet),
    close: () => api.current.close(),
  };
}

describe('useActiveSheet', () => {
  it('keeps the sheet opened in the same handler despite a trailing close', () => {
    const hook = renderHook();

    act(() => {
      // The overflow row's shape: open the target, dismiss the sheet we are in.
      hook.open('a11yMove');
      hook.close();
    });

    expect(hook.sheet()).toBe('a11yMove');
  });

  it('still closes on a dismissal that is not part of an open', async () => {
    const hook = renderHook();
    act(() => { hook.open('layers'); });
    expect(hook.sheet()).toBe('layers');

    // Let the in-flight guard from the open expire, the way a user's next tap
    // arrives in a later task rather than in the same handler.
    await new Promise((resolve) => setTimeout(resolve, 0));
    act(() => { hook.close(); });

    expect(hook.sheet()).toBeNull();
  });

  it('lets the last open win when two sheets are opened in sequence', () => {
    const hook = renderHook();

    act(() => {
      hook.open('layers');
      hook.open('publish');
    });

    expect(hook.sheet()).toBe('publish');
  });

  it('closes when nothing was opened in the same interaction', () => {
    const hook = renderHook();

    act(() => { hook.close(); });

    expect(hook.sheet()).toBeNull();
  });
});
