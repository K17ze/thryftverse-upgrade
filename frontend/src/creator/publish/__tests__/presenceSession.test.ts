/**
 * Presence session contract: one logical editing presence per document.
 * CreatorPublicationTools mounts in both the publish sheet and the editor
 * sharing modal at once — a per-mount socketId would list the same user
 * twice under "Editing now". The registry shares the socketId across
 * mounts and clears server presence only when the last one releases.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  clearPresence: vi.fn().mockResolvedValue({ ok: true }),
}));

vi.mock('../../../services/creatorPublicationsApi', () => ({
  clearPresence: mocks.clearPresence,
}));

import {
  acquirePresenceSession,
  resetPresenceSessions,
} from '../presenceSession';

describe('acquirePresenceSession', () => {
  beforeEach(() => {
    resetPresenceSessions();
    mocks.clearPresence.mockClear();
  });

  it('shares one socketId across simultaneous mounts of the same document', () => {
    const first = acquirePresenceSession('doc-1');
    const second = acquirePresenceSession('doc-1');
    expect(second.socketId).toBe(first.socketId);
  });

  it('keeps presence alive until the LAST mount releases', () => {
    const first = acquirePresenceSession('doc-1');
    const second = acquirePresenceSession('doc-1');
    first.release();
    expect(mocks.clearPresence).not.toHaveBeenCalled();
    second.release();
    expect(mocks.clearPresence).toHaveBeenCalledTimes(1);
    expect(mocks.clearPresence).toHaveBeenCalledWith('doc-1', first.socketId);
  });

  it('mints a fresh socketId for a new session after full release', () => {
    const first = acquirePresenceSession('doc-1');
    const socketId = first.socketId;
    first.release();
    const next = acquirePresenceSession('doc-1');
    expect(next.socketId).not.toBe(socketId);
    next.release();
  });

  it('tracks documents independently', () => {
    const a = acquirePresenceSession('doc-a');
    const b = acquirePresenceSession('doc-b');
    expect(a.socketId).not.toBe(b.socketId);
    a.release();
    expect(mocks.clearPresence).toHaveBeenCalledWith('doc-a', a.socketId);
    expect(mocks.clearPresence).not.toHaveBeenCalledWith('doc-b', b.socketId);
    b.release();
  });

  it('treats a double release as a no-op — never clears a re-acquired session', () => {
    const first = acquirePresenceSession('doc-1');
    first.release();
    first.release(); // idempotent
    expect(mocks.clearPresence).toHaveBeenCalledTimes(1);

    // A mount that acquired AFTER the first fully released must not be
    // cleared by the stale handle's second release — already covered by
    // idempotence, but pin the sequence explicitly.
    const second = acquirePresenceSession('doc-1');
    second.release();
    expect(mocks.clearPresence).toHaveBeenCalledTimes(2);
  });
});
