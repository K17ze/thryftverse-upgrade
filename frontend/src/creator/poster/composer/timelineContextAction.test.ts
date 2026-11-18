import { describe, expect, it, vi } from 'vitest';
import { runTimelineContextAction } from './timelineContextAction';

describe('timeline context actions during inline text editing', () => {
  it('blocks selection and speed-editor side effects while explaining the block', () => {
    const action = vi.fn();
    const explain = vi.fn();
    expect(runTimelineContextAction(true, action, explain)).toBe(false);
    expect(action).not.toHaveBeenCalled();
    expect(explain).toHaveBeenCalledOnce();

    expect(runTimelineContextAction(false, action, explain)).toBe(true);
    expect(action).toHaveBeenCalledOnce();
    expect(explain).toHaveBeenCalledOnce();
  });
});
