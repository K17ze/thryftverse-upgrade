import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

const h = vi.hoisted(() => ({ upsert: vi.fn(), list: vi.fn() }));
vi.mock('../services/savedSearchesApi', () => ({
  listSavedSearches: h.list,
  upsertSavedSearch: h.upsert,
  deleteSavedSearch: vi.fn(),
  setSavedSearchAlertsEnabled: vi.fn(),
}));

import { ApiRequestError } from '../lib/apiClient';
import { OFFLINE_WRITE_QUEUED_CODE } from '../lib/offlineQueue';
import { setAccountScope } from '../lib/accountScope';
import { useOfflineQueue } from '../lib/offlineQueue';
import { useStore } from '../store/useStore';

const input = { query: 'boots', filters: { brands: [], sizes: [], condition: 'Any' as const, sort: 'Recommended' as const }, alertsEnabled: true };
const remote = (id = 'server-id') => ({ ...input, id, lastNotifiedAt: null, createdAt: '2026-11-15T00:00:00Z', updatedAt: '2026-11-15T00:00:00Z' });

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

describe('saved search confirmation truth', () => {
  beforeEach(() => {
    h.upsert.mockReset().mockResolvedValue(remote());
    h.list.mockReset().mockResolvedValue([]);
    setAccountScope('saved-search-account-a');
    useOfflineQueue.setState({ queue: [], deadLetterQueue: [], isProcessing: false, activeOwnerId: 'saved-search-account-a' });
    useStore.setState({ savedSearches: [] });
  });

  it('marks a save confirmed only after the server returns the canonical row', async () => {
    const pending = deferred<ReturnType<typeof remote>>();
    h.upsert.mockReturnValueOnce(pending.promise);
    const operation = useStore.getState().addSavedSearch(input);
    expect(useStore.getState().savedSearches[0].syncStatus).toBe('pending');
    pending.resolve(remote());
    await expect(operation).resolves.toEqual({ status: 'confirmed' });
    expect(useStore.getState().savedSearches[0]).toMatchObject({ id: 'server-id', syncStatus: 'confirmed' });
  });

  it('does not let an older same-identity response confirm a newer pending intent', async () => {
    const older = deferred<ReturnType<typeof remote>>();
    const newer = deferred<ReturnType<typeof remote>>();
    h.upsert.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
    const firstSave = useStore.getState().addSavedSearch(input);
    const secondSave = useStore.getState().addSavedSearch({ ...input, alertsEnabled: false });
    older.resolve(remote());
    await firstSave;
    expect(useStore.getState().savedSearches[0].syncStatus).toBe('pending');
    newer.resolve(remote());
    await secondSave;
    expect(useStore.getState().savedSearches[0]).toMatchObject({ syncStatus: 'confirmed', alertsEnabled: false });
  });

  it('keeps an offline queued local save distinct from server confirmation', async () => {
    h.upsert.mockRejectedValueOnce(new ApiRequestError('queued', undefined, { code: OFFLINE_WRITE_QUEUED_CODE, status: 'queued' }));
    await expect(useStore.getState().addSavedSearch(input)).resolves.toMatchObject({ status: 'queued' });
    expect(useStore.getState().savedSearches[0].syncStatus).toBe('queued');
  });

  it('preserves queued local values when an older remote snapshot disagrees', async () => {
    useStore.setState({ savedSearches: [{ ...input, id: 'local-id', createdAt: '2026-11-15T00:00:00Z', syncStatus: 'queued', pendingAction: 'alerts' }] });
    useOfflineQueue.setState({
      queue: [{
        id: 'saved-search-write', ownerId: 'saved-search-account-a',
        url: 'https://api.example/users/me/saved-searches',
        options: { method: 'POST', body: JSON.stringify({ ...input, id: 'local-id', alertsEnabled: true }) },
        timestamp: Date.now(), retryCount: 0,
      }],
      deadLetterQueue: [], isProcessing: false, activeOwnerId: 'saved-search-account-a',
    });
    h.list.mockResolvedValueOnce([remote()]);

    await useStore.getState().hydrateSavedSearches();

    expect(useStore.getState().savedSearches[0]).toMatchObject({
      id: 'local-id', alertsEnabled: true, syncStatus: 'queued', pendingAction: 'alerts',
    });
    expect(h.upsert).not.toHaveBeenCalled();
  });

  it('does not remove or confirm over a matching request already in the queue flush', async () => {
    useStore.setState({ savedSearches: [{ ...input, id: 'local-id', createdAt: '2026-11-15T00:00:00Z', syncStatus: 'queued', pendingAction: 'save' }] });
    const queuedRequest = {
      id: 'in-flight-saved-search', ownerId: 'saved-search-account-a',
      url: 'https://api.example/users/me/saved-searches',
      options: { method: 'POST', body: JSON.stringify({ ...input, id: 'local-id' }) },
      timestamp: Date.now(), retryCount: 0,
    };
    useOfflineQueue.setState({ queue: [queuedRequest], deadLetterQueue: [], isProcessing: true, activeOwnerId: 'saved-search-account-a' });

    await expect(useStore.getState().addSavedSearch(input)).resolves.toMatchObject({ status: 'queued' });

    expect(useOfflineQueue.getState().queue).toContainEqual(queuedRequest);
    expect(useStore.getState().savedSearches[0]).toMatchObject({ syncStatus: 'queued', pendingAction: 'save' });
  });

  it('keeps queued and unknown alert toggles visibly unconfirmed', async () => {
    useStore.setState({ savedSearches: [{ ...input, id: 'server-id', createdAt: '2026-11-15T00:00:00Z', syncStatus: 'confirmed' }] });
    h.upsert.mockReset();
    const { setSavedSearchAlertsEnabled } = await import('../services/savedSearchesApi');
    vi.mocked(setSavedSearchAlertsEnabled).mockRejectedValueOnce(new ApiRequestError('queued', undefined, {
      code: OFFLINE_WRITE_QUEUED_CODE, status: 'queued',
    }));
    await expect(useStore.getState().toggleSavedSearchAlerts('server-id')).resolves.toMatchObject({ status: 'queued' });
    expect(useStore.getState().savedSearches[0]).toMatchObject({ alertsEnabled: false, syncStatus: 'queued', pendingAction: 'alerts' });

    vi.mocked(setSavedSearchAlertsEnabled).mockRejectedValueOnce(new ApiRequestError('uncertain', undefined, {
      code: 'OFFLINE_UNREACHABLE', status: 'unknown',
    }));
    await expect(useStore.getState().toggleSavedSearchAlerts('server-id')).resolves.toMatchObject({ status: 'unknown' });
    expect(useStore.getState().savedSearches[0]).toMatchObject({ alertsEnabled: true, syncStatus: 'unknown', pendingAction: 'alerts' });
  });

  it('keeps queued and unknown deletes visible as pending removal', async () => {
    useStore.setState({ savedSearches: [{ ...input, id: 'server-id', createdAt: '2026-11-15T00:00:00Z', syncStatus: 'confirmed' }] });
    const { deleteSavedSearch } = await import('../services/savedSearchesApi');
    vi.mocked(deleteSavedSearch).mockRejectedValueOnce(new ApiRequestError('queued', undefined, {
      code: OFFLINE_WRITE_QUEUED_CODE, status: 'queued',
    }));
    await expect(useStore.getState().removeSavedSearch('server-id')).resolves.toMatchObject({ status: 'queued' });
    expect(useStore.getState().savedSearches[0]).toMatchObject({ syncStatus: 'queued', pendingAction: 'delete' });

    vi.mocked(deleteSavedSearch).mockRejectedValueOnce(new ApiRequestError('uncertain', undefined, {
      code: 'OFFLINE_UNREACHABLE', status: 'unknown',
    }));
    await expect(useStore.getState().removeSavedSearch('server-id')).resolves.toMatchObject({ status: 'unknown' });
    expect(useStore.getState().savedSearches[0]).toMatchObject({ syncStatus: 'unknown', pendingAction: 'delete' });
  });

  it('confirms a queued local row only after a later canonical hydrate finds it', async () => {
    h.upsert.mockRejectedValueOnce(new ApiRequestError('queued', undefined, { code: OFFLINE_WRITE_QUEUED_CODE, status: 'queued' }));
    await useStore.getState().addSavedSearch(input);
    expect(useStore.getState().savedSearches[0].syncStatus).toBe('queued');
    h.list.mockResolvedValueOnce([remote()]);
    await useStore.getState().hydrateSavedSearches();
    expect(useStore.getState().savedSearches[0]).toMatchObject({ id: 'server-id', syncStatus: 'confirmed' });
  });

  it('turns an interrupted pending row into unknown when reconciliation cannot reach the server', async () => {
    useStore.setState({ savedSearches: [{ ...input, id: 'local-id', createdAt: '2026-11-15T00:00:00Z', syncStatus: 'pending' }] });
    h.list.mockRejectedValueOnce(new Error('offline'));
    await useStore.getState().hydrateSavedSearches();
    expect(useStore.getState().savedSearches[0].syncStatus).toBe('unknown');
  });

  it('does not let a deferred local backfill confirm a newer same-identity save', async () => {
    useStore.setState({ savedSearches: [{ ...input, id: 'local-id', createdAt: '2026-11-15T00:00:00Z', syncStatus: 'unknown' }] });
    const backfill = deferred<ReturnType<typeof remote>>();
    const newerWrite = deferred<ReturnType<typeof remote>>();
    h.list.mockResolvedValueOnce([]);
    h.upsert.mockReturnValueOnce(backfill.promise).mockReturnValueOnce(newerWrite.promise);

    const hydration = useStore.getState().hydrateSavedSearches();
    await vi.waitFor(() => expect(h.upsert).toHaveBeenCalledTimes(1));
    const newerSave = useStore.getState().addSavedSearch({ ...input, alertsEnabled: false });

    backfill.resolve(remote());
    await hydration;
    await vi.waitFor(() => expect(h.upsert).toHaveBeenCalledTimes(2));
    expect(useStore.getState().savedSearches[0]).toMatchObject({
      id: 'local-id',
      alertsEnabled: false,
      syncStatus: 'pending',
    });

    newerWrite.reject(new Error('leave the newer request unresolved until after the stale-response assertion'));
    await newerSave;
  });

  it('represents an unqueued unknown outcome as unknown and offers a safe idempotent retry', async () => {
    h.upsert.mockRejectedValueOnce(new ApiRequestError('connection dropped', undefined, { code: 'OFFLINE_UNREACHABLE', status: 'unknown' }));
    await expect(useStore.getState().addSavedSearch(input)).resolves.toMatchObject({ status: 'unknown' });
    expect(useStore.getState().savedSearches[0].syncStatus).toBe('unknown');
    await useStore.getState().addSavedSearch(input);
    expect(useStore.getState().savedSearches[0].syncStatus).toBe('confirmed');
    expect(h.upsert).toHaveBeenCalledTimes(2);
  });

  it('classifies HTTP 408 and 5xx mutation responses as unknown across save, toggle, and delete', async () => {
    const api = await import('../services/savedSearchesApi');
    h.upsert.mockRejectedValueOnce(new ApiRequestError('server error', 500));
    await expect(useStore.getState().addSavedSearch(input)).resolves.toMatchObject({ status: 'unknown' });
    expect(useStore.getState().savedSearches[0]).toMatchObject({ syncStatus: 'unknown', pendingAction: 'save' });

    vi.mocked(api.setSavedSearchAlertsEnabled).mockRejectedValueOnce(new ApiRequestError('request timed out', 408));
    await expect(useStore.getState().toggleSavedSearchAlerts(useStore.getState().savedSearches[0].id))
      .resolves.toMatchObject({ status: 'unknown' });
    expect(useStore.getState().savedSearches[0]).toMatchObject({ syncStatus: 'unknown', pendingAction: 'alerts' });

    vi.mocked(api.deleteSavedSearch).mockRejectedValueOnce(new ApiRequestError('server error', 503));
    await expect(useStore.getState().removeSavedSearch(useStore.getState().savedSearches[0].id))
      .resolves.toMatchObject({ status: 'unknown' });
    expect(useStore.getState().savedSearches[0]).toMatchObject({ syncStatus: 'unknown', pendingAction: 'delete' });
  });

  it('retains a failed local save with a retryable state instead of claiming it synced', async () => {
    h.upsert.mockRejectedValueOnce(new Error('server refused the write'));
    await expect(useStore.getState().addSavedSearch(input)).resolves.toMatchObject({ status: 'failed' });
    expect(useStore.getState().savedSearches[0].syncStatus).toBe('failed');
    await useStore.getState().addSavedSearch(input);
    expect(useStore.getState().savedSearches[0].syncStatus).toBe('confirmed');
    expect(h.upsert).toHaveBeenCalledTimes(2);
  });

  it('does not publish an old account response into the new account state', async () => {
    const pending = deferred<ReturnType<typeof remote>>();
    h.upsert.mockReturnValueOnce(pending.promise);
    const operation = useStore.getState().addSavedSearch(input);
    setAccountScope('saved-search-account-b');
    useStore.setState({ savedSearches: [] });
    pending.resolve(remote());
    await operation;
    expect(useStore.getState().savedSearches).toEqual([]);
  });

  it('keeps nonconfirmed rows actionable from Saved Searches after the toast is gone', () => {
    const screen = readFileSync(resolve(__dirname, '../screens/SavedSearchesScreen.tsx'), 'utf8');
    expect(screen).toContain('search.syncStatus');
    expect(screen).toContain('handleRetrySave(search)');
    expect(screen).toContain("entry.url.includes('/users/me/saved-searches')");
    expect(screen).toContain('void hydrateSavedSearches().catch');
  });
});
