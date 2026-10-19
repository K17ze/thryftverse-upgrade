/**
 * liveShoppingApi contract tests — the backend→viewer lot projection.
 *
 * `backend/api/src/routes/liveLotEngine.ts` is the contract truth: the wire
 * status set is scheduled | open | closing | sold | passed | cancelled.
 * Anything outside that set (a new status the client hasn't been taught, a
 * null, a corrupt payload) must degrade to 'upcoming' — never 'active'.
 * Mapping unknown → active would render bid and buy-now affordances on a lot
 * whose auction state the client does not actually know.
 */
import { describe, it, expect, vi } from 'vitest';

// Module boundary — the mapper under test is pure, but the service pulls in
// the HTTP/realtime stack at import time.
vi.mock('../lib/apiClient', () => ({
  fetchJson: vi.fn(),
  ApiRequestError: class extends Error {},
  parseApiError: (error: unknown, fallback = 'Request failed') => ({
    message: error instanceof Error ? error.message : fallback,
  }),
}));
vi.mock('../platform/realtime', () => ({
  getRealtimeClient: () => null,
}));
vi.mock('../components/live/liveBroadcastApi', () => ({
  loadLocalReminderIds: () => Promise.resolve(new Set<string>()),
}));

import { backendLotStatusToLive } from './liveShoppingApi';

describe('backendLotStatusToLive — wire status → viewer lot status', () => {
  it('maps every liveLotEngine status onto the viewer enum', () => {
    // scheduled → upcoming: pinned ahead of open, no affordances.
    expect(backendLotStatusToLive('scheduled')).toBe('upcoming');
    // open + closing are the two biddable states.
    expect(backendLotStatusToLive('open')).toBe('active');
    expect(backendLotStatusToLive('closing')).toBe('active');
    // Terminal states.
    expect(backendLotStatusToLive('sold')).toBe('sold');
    expect(backendLotStatusToLive('passed')).toBe('passed');
    expect(backendLotStatusToLive('cancelled')).toBe('passed');
  });

  it('an unknown status degrades to upcoming — never to a biddable state', () => {
    for (const status of ['in_progress', 'LIVE', 'settling', 'removed', 'ENDED']) {
      expect(backendLotStatusToLive(status)).toBe('upcoming');
    }
  });

  it('absent or null status degrades to upcoming', () => {
    expect(backendLotStatusToLive(undefined)).toBe('upcoming');
    expect(backendLotStatusToLive(null)).toBe('upcoming');
    expect(backendLotStatusToLive('')).toBe('upcoming');
  });
});
