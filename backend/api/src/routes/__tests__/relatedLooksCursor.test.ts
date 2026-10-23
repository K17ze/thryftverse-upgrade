import { describe, expect, it } from 'vitest';
import { decodeRelatedLooksCursor, encodeRelatedLooksCursor } from '../looks.js';

describe('related looks keyset cursor', () => {
  it('round-trips the full rank key, keeping microsecond precision', () => {
    const key = { overlap: 3, createdAt: '2026-10-21T22:01:02.123456Z', id: 'look_abc' };
    expect(decodeRelatedLooksCursor(encodeRelatedLooksCursor(key))).toEqual(key);
  });

  it('restarts from the first page for a pre-upgrade timestamp cursor or a forged value', () => {
    expect(decodeRelatedLooksCursor('2026-10-21T22:01:02.123Z')).toBeNull();
    expect(decodeRelatedLooksCursor(Buffer.from('-1|2026-10-21T00:00:00Z|x').toString('base64url'))).toBeNull();
    expect(decodeRelatedLooksCursor(Buffer.from('2|not-a-date|x').toString('base64url'))).toBeNull();
    expect(decodeRelatedLooksCursor(undefined)).toBeNull();
  });
});
