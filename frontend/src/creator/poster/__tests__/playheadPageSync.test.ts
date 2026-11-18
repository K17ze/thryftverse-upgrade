import { describe, expect, it } from 'vitest';
import { resolvePlayheadPageSync } from '../playheadPageSync';

describe('playhead page sync during inline text editing', () => {
  it('keeps a cross-frame sync pending until the edit ends, even at the same playhead time', () => {
    const duringEdit = resolvePlayheadPageSync(1200, 0, 'text-1');
    expect(duringEdit).toEqual({ shouldSync: false, nextSyncedTimeMs: 0 });

    const afterDone = resolvePlayheadPageSync(1200, duringEdit.nextSyncedTimeMs, null);
    expect(afterDone).toEqual({ shouldSync: true, nextSyncedTimeMs: 1200 });
  });
});
