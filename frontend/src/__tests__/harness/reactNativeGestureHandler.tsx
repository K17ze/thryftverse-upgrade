import React from 'react';

/**
 * Test harness surface for `react-native-gesture-handler`.
 *
 * The library builds gesture handlers and hands them to a native gesture
 * system. Node has no gesture system, so no gesture can be performed against
 * this surface - what the tests exercise instead is the app's own reaction to a
 * gesture callback, which is the part that is genuinely testable here and what
 * the drawing and chat interactions are actually written against.
 *
 * `GestureDetector` renders its children unchanged so a component test can reach
 * the elements behind the gesture, including their accessibility attributes.
 * A gesture builder accepts any chaining the app performs and returns itself,
 * and `handler()` produces a plain object rather than a native handler.
 */

const invoke = (event: unknown) =>
  typeof event === 'function' ? event() : undefined;

export interface HarnessGesture {
  kind: string;
  handler: () => Record<string, unknown>;
  [chained: string]: unknown;
}

const createGesture = (kind: string): HarnessGesture => {
  const handlers: Record<string, unknown> = {};
  const gesture: HarnessGesture = new Proxy(
    {
      kind,
      handler: () => ({ ...handlers, harness: true }),
    } as Record<string, unknown>,
    {
      get: (target, property: string) => {
        if (property in target) return target[property as keyof typeof target];
        return (callback?: unknown) => {
          handlers[property] = callback;
          return gesture;
        };
      },
      set: (target, property: string, value: unknown) => {
        target[property] = value;
        return true;
      },
    },
  ) as HarnessGesture;
  return gesture;
};

const combine = (kind: string) => (...gestures: HarnessGesture[]) => ({
  kind,
  gestures,
  handler: () => ({ kind, harness: true }),
});

export const Gesture = {
  Pan: () => createGesture('pan'),
  Tap: () => createGesture('tap'),
  LongPress: () => createGesture('longPress'),
  Pinch: () => createGesture('pinch'),
  Fling: () => createGesture('fling'),
  Rotation: () => createGesture('rotation'),
  Manual: () => createGesture('manual'),
  Native: () => createGesture('native'),
  Race: combine('race'),
  Simultaneous: combine('simultaneous'),
  Exclusive: combine('exclusive'),
  Sequential: combine('sequential'),
};

export const GestureDetector = ({
  gestures: _gestures,
  children,
}: {
  gestures?: unknown;
  children?: React.ReactNode;
}) => children ?? null;

export const GestureHandlerRootView = ({
  children,
}: {
  children?: React.ReactNode;
}) => children ?? null;

export const State = {
  UNDETERMINED: 'undetermined',
  BEGAN: 'began',
  ACTIVE: 'active',
  END: 'end',
  CANCEL: 'cancel',
  FAILED: 'failed',
};

export const Directions = {
  RIGHT: 'right',
  LEFT: 'left',
  UP: 'up',
  DOWN: 'down',
};

export const activate = (_handlerId?: unknown) => undefined;
export const activateAll = () => undefined;
export const meet = (...args: unknown[]) => args.at(-1);
export const fail = (...args: unknown[]) => args.at(-0) ?? undefined;
export const gestureHandlerRootHOC = <T,>(Component: T) => Component;
export const useGestureHandlerRootView = () => undefined;
export const dispatchCommand = (...args: unknown[]) => invoke(args.at(-1));
