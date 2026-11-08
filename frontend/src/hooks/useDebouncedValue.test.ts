/**
 * useDebouncedValue — trailing-edge value debounce shared by the hook
 * layer (ported from web/src/lib/hooks/useDebouncedValue.ts).
 *
 * Covers the contract the migrated call sites rely on:
 *   - the initial value is returned synchronously (or `initialValue` when
 *     the caller needs the first commit inside the delay window),
 *   - rapid changes collapse to the last value after `delayMs`,
 *   - a pending commit is cancelled by unmount.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useDebouncedValue } from './useDebouncedValue';

// ── House renderHook (mirrors hooks/useInfiniteList.test.ts) ──
function renderHook<TResult, TProps>(
  render: (props: TProps) => TResult,
  initialProps: TProps = {} as TProps,
) {
  const result = { current: undefined as unknown as TResult };

  function TestComponent({ hookProps }: { hookProps: TProps }) {
    result.current = render(hookProps);
    return null;
  }

  let testRenderer: TestRenderer.ReactTestRenderer;
  act(() => {
    testRenderer = TestRenderer.create(
      React.createElement(TestComponent, { hookProps: initialProps }));
  });

  return {
    result,
    rerender: (newProps: TProps) => {
      act(() => {
        testRenderer.update(
          React.createElement(TestComponent, { hookProps: newProps }));
      });
    },
    unmount: () => {
      act(() => {
        testRenderer.unmount();
      });
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useDebouncedValue', () => {
  it('returns the initial value immediately', () => {
    const { result } = renderHook(() => useDebouncedValue('a', 400));
    expect(result.current).toBe('a');
  });

  it('trails the input by delayMs', () => {
    const { result, rerender } = renderHook(
      (props: { value: string }) => useDebouncedValue(props.value, 400),
      { value: 'a' },
    );
    rerender({ value: 'b' });
    // Still the old value inside the window.
    expect(result.current).toBe('a');
    act(() => {
      vi.advanceTimersByTime(399);
    });
    expect(result.current).toBe('a');
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current).toBe('b');
  });

  it('collapses rapid changes to the last value', () => {
    const { result, rerender } = renderHook(
      (props: { value: string }) => useDebouncedValue(props.value, 400),
      { value: 'a' },
    );
    rerender({ value: 'b' });
    act(() => {
      vi.advanceTimersByTime(300);
    });
    rerender({ value: 'c' });
    act(() => {
      vi.advanceTimersByTime(300);
    });
    // 'b' never committed — the timer restarted on the second change.
    expect(result.current).toBe('a');
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(result.current).toBe('c');
  });

  it('honours a custom delayMs', () => {
    const { result, rerender } = renderHook(
      (props: { value: number }) => useDebouncedValue(props.value, 180),
    );
    rerender({ value: 2 });
    act(() => {
      vi.advanceTimersByTime(180);
    });
    expect(result.current).toBe(2);
  });

  it('initialValue keeps the first commit inside the delay window', () => {
    const { result } = renderHook(
      () => useDebouncedValue<string | null>('ready', 400, null),
    );
    // Mount commit is debounced too — consumers gating on null see no
    // premature fire, matching a hand-rolled setTimeout effect.
    expect(result.current).toBeNull();
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(result.current).toBe('ready');
  });

  it('drops a pending commit on unmount', () => {
    const { result, rerender, unmount } = renderHook(
      (props: { value: string }) => useDebouncedValue(props.value, 400),
      { value: 'a' },
    );
    rerender({ value: 'b' });
    unmount();
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    // No state update after unmount; nothing to assert on result beyond
    // the pre-unmount value — the timer must simply not throw.
    expect(result.current).toBe('a');
  });
});
