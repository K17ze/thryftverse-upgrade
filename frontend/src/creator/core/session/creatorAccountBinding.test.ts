import { describe, expect, it } from 'vitest';
import { advanceCreatorAccountBinding, canPublishForCreatorBinding } from './creatorAccountBinding';
import type { AccountScope } from '../../../lib/accountScope';

const scope = (ownerId: string | null, generation: number): AccountScope => ({ ownerId, generation });

describe('creator account binding', () => {
  it('allows a guest editor to bind to the first signed-in owner', () => {
    const guest = { ownerId: null, invalidated: false };
    const claimed = advanceCreatorAccountBinding(guest, scope('account-b', 1));
    expect(claimed).toEqual({ ownerId: 'account-b', invalidated: false });
    expect(canPublishForCreatorBinding(claimed, scope('account-b', 1))).toBe(true);
  });

  it('permanently vetoes a document after its owner changes, including A→B→A', () => {
    const ownerA = { ownerId: 'account-a', invalidated: false };
    const switched = advanceCreatorAccountBinding(ownerA, scope('account-b', 2));
    const returned = advanceCreatorAccountBinding(switched, scope('account-a', 3));
    expect(returned.invalidated).toBe(true);
    expect(canPublishForCreatorBinding(returned, scope('account-a', 3))).toBe(false);
  });

  it('keeps a session valid through a same-owner generation refresh', () => {
    const ownerA = { ownerId: 'account-a', invalidated: false };
    const refreshed = advanceCreatorAccountBinding(ownerA, scope('account-a', 9));
    expect(refreshed).toBe(ownerA);
    expect(canPublishForCreatorBinding(refreshed, scope('account-a', 9))).toBe(true);
  });
});
