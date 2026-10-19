import { describe, it, expect, vi } from 'vitest';
import {
  beginTimelineGesture,
  endTimelineGesture,
  isTimelineGestureActive,
  subscribeTimelineGestures,
} from '../timeline/TimelineGestureRegistry';

// The registry is module-level state shared across the timeline — each
// test uses a unique gesture id so ordering never matters.
describe('TimelineGestureRegistry', () => {
  it('reports inactive with no in-flight gestures', () => {
    expect(isTimelineGestureActive()).toBe(false);
  });

  it('activates on begin and clears on end', () => {
    beginTimelineGesture('t1');
    expect(isTimelineGestureActive()).toBe(true);
    endTimelineGesture('t1');
    expect(isTimelineGestureActive()).toBe(false);
  });

  it('stays active until every registered gesture ends', () => {
    // Simultaneous touches: a trim on one clip plus a reorder on another
    // must not clear the flag when only the first finishes.
    beginTimelineGesture('trim-start:a');
    beginTimelineGesture('reorder:b');
    endTimelineGesture('trim-start:a');
    expect(isTimelineGestureActive()).toBe(true);
    endTimelineGesture('reorder:b');
    expect(isTimelineGestureActive()).toBe(false);
  });

  it('end for an id that never began is a no-op (cancel-before-activate)', () => {
    // RNGH calls onFinalize even when the gesture never activated — the
    // matching end must not corrupt the flag.
    beginTimelineGesture('t2');
    endTimelineGesture('never-began');
    expect(isTimelineGestureActive()).toBe(true);
    endTimelineGesture('t2');
    expect(isTimelineGestureActive()).toBe(false);
  });

  it('double-begin on the same id collapses to one entry', () => {
    beginTimelineGesture('t3');
    beginTimelineGesture('t3');
    endTimelineGesture('t3');
    expect(isTimelineGestureActive()).toBe(false);
  });

  it('notifies subscribers on activation and final deactivation only', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeTimelineGestures(listener);

    beginTimelineGesture('t4');
    expect(listener).toHaveBeenLastCalledWith(true);
    beginTimelineGesture('t5');
    // Already active — no extra notification.
    expect(listener).toHaveBeenCalledTimes(1);

    endTimelineGesture('t4');
    // Still active — no notification.
    expect(listener).toHaveBeenCalledTimes(1);
    endTimelineGesture('t5');
    expect(listener).toHaveBeenLastCalledWith(false);
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
    beginTimelineGesture('t6');
    expect(listener).toHaveBeenCalledTimes(2);
    endTimelineGesture('t6');
  });
});
