/**
 * Listing-view idempotency key convention + honest response contract.
 *
 * The view beacon's key must follow the like-path convention
 * (`like_${id}` — useStore.setWishlisted, the repo's stable-key pattern):
 * stable within a session so a double-fired beacon collapses on the
 * server's interactions unique index, but NOT a permanent per-listing key
 * — a fresh seed per session keeps cross-session re-opens countable. The
 * server-side 24h dedupe window is the anti-inflation guarantee; this key
 * is only the session retry guard.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../lib/apiClient', () => ({
  fetchJson: vi.fn(),
}));

import { fetchJson } from '../lib/apiClient';
import {
  createListingViewIdempotencyKey,
  trackListingView,
} from './listingsApi';

const fetchJsonMock = vi.mocked(fetchJson);

beforeEach(() => {
  fetchJsonMock.mockReset();
  fetchJsonMock.mockResolvedValue({ ok: true, recorded: true });
});

describe('createListingViewIdempotencyKey — like-path convention', () => {
  it('is stable within a session so retries collapse server-side', () => {
    const seed = 'mz4k1x2';
    const first = createListingViewIdempotencyKey('listing-9', seed);
    const second = createListingViewIdempotencyKey('listing-9', seed);
    expect(first).toBe(second);
  });

  it('differs across sessions so re-opens remain countable', () => {
    // Unlike the like key (`like_${id}`, permanent by design — a like is
    // membership), a view is a demand event: the key must NOT collapse
    // two sessions' worth of opens on the same listing.
    const sessionA = createListingViewIdempotencyKey('listing-9', 'seed-a');
    const sessionB = createListingViewIdempotencyKey('listing-9', 'seed-b');
    expect(sessionA).not.toBe(sessionB);
  });

  it('namespaces by verb and carries the listing id, like `like_${id}` does', () => {
    const key = createListingViewIdempotencyKey('listing-9', 'seed-a');
    expect(key.startsWith('view_listing-9_')).toBe(true);
  });
});

describe('trackListingView — wire contract', () => {
  it('sends the client idempotency key through to the endpoint', async () => {
    await trackListingView('listing-9', {
      qualified: true,
      idempotencyKey: createListingViewIdempotencyKey('listing-9', 'seed-a'),
    });
    const [, init] = fetchJsonMock.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(init.body as string);
    expect(body.qualified).toBe(true);
    expect(body.idempotencyKey).toBe('view_listing-9_seed-a');
  });

  it('omits the key when the caller has none — the server window is the guarantee', async () => {
    await trackListingView('listing-9');
    const [, init] = fetchJsonMock.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(init.body as string);
    expect(body.idempotencyKey).toBeUndefined();
  });

  it('surfaces the honest deduped contract (recorded:false + reason)', async () => {
    fetchJsonMock.mockResolvedValue({ ok: true, recorded: false, reason: 'deduped' });
    const result = await trackListingView('listing-9', {
      idempotencyKey: 'view_listing-9_seed-a',
    });
    expect(result).toEqual({ ok: true, recorded: false, reason: 'deduped' });
  });

  it('sends the traffic source through when the caller knows it', async () => {
    await trackListingView('listing-9', { source: 'search' });
    const [, init] = fetchJsonMock.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(init.body as string);
    expect(body.source).toBe('search');
  });

  it('omits the source entirely when unknown — NULL is the honest origin, never a default', async () => {
    await trackListingView('listing-9', { qualified: true });
    const [, init] = fetchJsonMock.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(init.body as string);
    // The key must be absent on the wire, not serialized as null/undefined —
    // the server's NULL (origin unknown) is the truthful state and must not
    // be overwritten by a client default.
    expect('source' in body).toBe(false);
  });
});