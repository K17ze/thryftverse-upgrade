import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getAccountScope, setAccountScope } from '../../../lib/accountScope';

const mocks = vi.hoisted(() => ({
  storage: new Map<string, string>(),
  getItem: vi.fn(async (key: string) => mocks.storage.get(key) ?? null),
  setItem: vi.fn(async (key: string, value: string) => { mocks.storage.set(key, value); }),
  lookupPublicationByKey: vi.fn(),
  lookupScheduleByKey: vi.fn(),
}));

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: mocks.getItem, setItem: mocks.setItem },
}));
vi.mock('../../../services/creatorPublicationsApi', () => ({
  lookupPublicationByKey: mocks.lookupPublicationByKey,
  lookupScheduleByKey: mocks.lookupScheduleByKey,
}));

import AsyncStorage from '@react-native-async-storage/async-storage';
import { createEmptyDocument } from '../../core/projectStore/composition';
import { buildPublishCommand } from '../publishWorkflowShared';
import {
  getPendingAttemptForDocument,
  getPendingAttemptForSend,
  getPendingAttempts,
  getReplayablePublishAttempt,
  getSettledAttemptsSince,
  PublicationAttemptPendingError,
  reconcilePublicationAttempts,
  savePublicationAttempt,
  subscribePublicationAttempts,
  updatePublicationAttemptState,
} from '../publicationAttemptStore';

const STORAGE_KEY = '@thryftverse/creator/publication_attempts';

function attempt(
  attemptId: string,
  commandType: 'publish' | 'schedule' = 'publish',
  state: 'sending' | 'unknown' | 'committed' | 'failed' = 'unknown',
) {
  return {
    ownerId: getAccountScope().ownerId ?? undefined,
    attemptId,
    documentId: 'doc-1',
    expectedHash: 'hash',
    destination: commandType === 'schedule' ? 'poster' : 'look',
    state,
    requestStartedAt: new Date().toISOString(),
    lastCheckedAt: null,
    targetId: null,
    failureCode: null,
    commandType,
  } as const;
}

function stored(): Array<Record<string, unknown>> {
  return JSON.parse(mocks.storage.get(STORAGE_KEY) ?? '[]');
}

beforeEach(() => {
  setAccountScope('owner-test');
  mocks.storage.clear();
  vi.clearAllMocks();
  mocks.getItem.mockImplementation(async (key) => mocks.storage.get(key) ?? null);
  mocks.setItem.mockImplementation(async (key, value) => { mocks.storage.set(key, value); });
  mocks.lookupPublicationByKey.mockResolvedValue({ ok: true, documentId: 'doc-1', targetId: 'post-1' });
  mocks.lookupScheduleByKey.mockResolvedValue({ ok: true, documentId: 'doc-1', state: 'published', scheduleId: 'schedule-1', targetId: 'scheduled-post-1' });
});

describe('publication attempt persistence and recovery', () => {
  it('stores a defensive publish-command snapshot and preserves it on duplicate metadata saves', async () => {
    const command = {
      revision: 3,
      destination: 'look' as const,
      expectedDocumentHash: 'hash',
      expectedMedia: [{
        layerId: 'layer-1',
        finalizationId: 'final-1',
        mediaType: 'image' as const,
        suppliedUrl: 'https://cdn.example/item.jpg',
      }],
    };
    await savePublicationAttempt({
      ...attempt('immutable-publish', 'publish', 'sending'),
      replayRequest: { kind: 'publish', command },
    });
    command.expectedMedia[0].suppliedUrl = 'https://cdn.example/changed.jpg';

    await savePublicationAttempt(attempt('immutable-publish', 'publish', 'unknown'));

    expect(stored()[0].replayRequest).toEqual({
      kind: 'publish',
      command: {
        revision: 3,
        destination: 'look',
        expectedDocumentHash: 'hash',
        expectedMedia: [{
          layerId: 'layer-1', finalizationId: 'final-1', mediaType: 'image',
          suppliedUrl: 'https://cdn.example/item.jpg',
        }],
      },
    });
  });

  it('stores the exact JSON wire payload including optional undefined fields and audio media', async () => {
    const command = {
      revision: 5,
      destination: 'look' as const,
      expectedDocumentHash: 'hash',
      audience: undefined,
      expiresInHours: undefined,
      expectedMedia: [{
        layerId: 'audio-layer', finalizationId: 'audio-final', mediaType: 'audio' as const,
        suppliedUrl: 'https://cdn.example/voice.m4a', role: undefined,
      }],
      compositionDocument: { layers: [], optionalField: undefined },
      expectedLockVersion: undefined,
    };
    await savePublicationAttempt({
      ...attempt('wire-payload', 'publish', 'sending'),
      replayRequest: { kind: 'publish', command },
    });

    expect(stored()[0].replayRequest).toEqual(JSON.parse(JSON.stringify({
      kind: 'publish', command,
    })));
  });

  it('accepts the real publish builder payload when its hash and destination bind to the attempt', async () => {
    const document = createEmptyDocument('look');
    const command = buildPublishCommand(document, {
      documentId: document.id,
      lockVersion: 3,
      documentHash: 'hash',
      headRevision: 4,
      updatedAt: new Date(0).toISOString(),
    }, 'light');
    await savePublicationAttempt({
      ...attempt('builder-payload', 'publish', 'sending'),
      replayRequest: { kind: 'publish', command },
    });
    expect(stored()[0].replayRequest).toEqual(JSON.parse(JSON.stringify({ kind: 'publish', command })));
    const replay = await getReplayablePublishAttempt('doc-1');
    expect(replay?.attemptId).toBe('builder-payload');
    expect(replay?.replayRequest).toEqual(JSON.parse(JSON.stringify({ kind: 'publish', command })));
  });

  it('rejects replay bodies whose hash or destination does not match the attempt', async () => {
    const command = { revision: 1, destination: 'poster' as const, expectedDocumentHash: 'other-hash', expectedMedia: [] };
    await expect(savePublicationAttempt({
      ...attempt('unbound-payload', 'publish', 'sending'),
      replayRequest: { kind: 'publish', command },
    })).rejects.toThrow('does not match its attempt');
    expect(stored()).toEqual([]);

    mocks.storage.set(STORAGE_KEY, JSON.stringify([{
      ...attempt('legacy-unbound'),
      replayRequest: { kind: 'publish', command: { revision: 1, destination: 'look', expectedMedia: [] } },
    }]));
    expect(await getReplayablePublishAttempt('doc-1')).toBeNull();
    expect(stored()[0].attemptId).toBe('legacy-unbound');
  });

  it('returns a validated detached replay payload and hides malformed or legacy payloads', async () => {
    await savePublicationAttempt({
      ...attempt('replayable', 'publish', 'unknown'),
      replayRequest: {
        kind: 'publish',
        command: { revision: 1, destination: 'look', expectedDocumentHash: 'hash', expectedMedia: [] },
      },
    });
    const replay = await getReplayablePublishAttempt('doc-1');
    expect(replay?.replayRequest).toEqual({
      kind: 'publish', command: { revision: 1, destination: 'look', expectedDocumentHash: 'hash', expectedMedia: [] },
    });
    (replay!.replayRequest as { command: { expectedMedia: unknown[] } }).command.expectedMedia.push('local mutation');
    expect(stored()[0].replayRequest).toEqual({
      kind: 'publish', command: { revision: 1, destination: 'look', expectedDocumentHash: 'hash', expectedMedia: [] },
    });

    mocks.storage.set(STORAGE_KEY, JSON.stringify([attempt('legacy-no-replay')]));
    expect(await getReplayablePublishAttempt('doc-1')).toBeNull();
    mocks.storage.set(STORAGE_KEY, JSON.stringify([{
      ...attempt('malformed-replay'),
      replayRequest: { kind: 'publish', command: { revision: -1 } },
    }]));
    expect(await getReplayablePublishAttempt('doc-1')).toBeNull();
    expect(stored()[0].replayRequest).toEqual({ kind: 'publish', command: { revision: -1 } });
  });

  it('stores complete schedule request details and refuses an immutable-payload overwrite', async () => {
    const replayRequest = {
      kind: 'schedule' as const,
      dueAt: '2027-01-03T09:00:00.000Z',
      timezone: 'Europe/London',
      immediate: true,
      publishCommand: {
        revision: 4, destination: 'poster' as const, expectedDocumentHash: 'hash', expectedMedia: [],
      },
    };
    await savePublicationAttempt({
      ...attempt('immutable-schedule', 'schedule', 'sending'),
      replayRequest,
    });

    await expect(savePublicationAttempt({
      ...attempt('immutable-schedule', 'schedule', 'unknown'),
      replayRequest: { ...replayRequest, dueAt: '2027-01-04T09:00:00.000Z' },
    })).rejects.toThrow('immutable');
    expect(stored()[0].replayRequest).toEqual(replayRequest);
  });

  it('rejects malformed or local-media replay payloads before writing', async () => {
    await expect(savePublicationAttempt({
      ...attempt('bad-command'),
      replayRequest: { kind: 'publish', command: { revision: 1, destination: 'look' } },
    } as never)).rejects.toThrow('invalid');
    await expect(savePublicationAttempt({
      ...attempt('local-media'),
      replayRequest: {
        kind: 'publish',
        command: {
          revision: 1,
          destination: 'look',
          expectedMedia: [{
            layerId: 'layer-1', finalizationId: 'final-1', mediaType: 'image', suppliedUrl: 'file:///photo.jpg',
          }],
        },
      },
    } as never)).rejects.toThrow('invalid');
    expect(stored()).toEqual([]);
    expect(mocks.setItem).not.toHaveBeenCalled();
  });

  it('keeps legacy rows readable without inventing replay requests', async () => {
    mocks.storage.set(STORAGE_KEY, JSON.stringify([attempt('legacy-row')]));
    expect(await getPendingAttemptForDocument('doc-1')).toMatchObject({ attemptId: 'legacy-row' });
    expect(stored()[0]).not.toHaveProperty('replayRequest');
  });

  it('serializes concurrent read/modify/write saves without dropping a logical attempt', async () => {
    await Promise.all([
      savePublicationAttempt(attempt('publish-1')),
      savePublicationAttempt({ ...attempt('schedule-1', 'schedule'), documentId: 'doc-2' }),
    ]);

    expect(stored().map((row) => row.attemptId).sort()).toEqual(['publish-1', 'schedule-1']);
  });

  it('prevents a second key for a document with an unresolved attempt', async () => {
    const results = await Promise.allSettled([
      savePublicationAttempt(attempt('first')),
      savePublicationAttempt(attempt('second', 'schedule')),
    ]);
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find(result => result.status === 'rejected');
    expect(rejected?.status === 'rejected' && rejected.reason).toBeInstanceOf(PublicationAttemptPendingError);
    expect(stored()).toHaveLength(1);
  });

  it('refuses a new-send preflight when stored attempt history is unreadable', async () => {
    mocks.storage.set(STORAGE_KEY, '{broken');
    await expect(getPendingAttemptForSend('doc-1')).rejects.toThrow();
    expect(mocks.storage.get(STORAGE_KEY)).toBe('{broken');
  });

  it.each(['publish', 'schedule'] as const)('keeps a missing %s receipt unresolved until it appears', async commandType => {
    mocks.storage.set(STORAGE_KEY, JSON.stringify([attempt('pending-key', commandType)]));
    const lookup = commandType === 'schedule' ? mocks.lookupScheduleByKey : mocks.lookupPublicationByKey;
    lookup.mockResolvedValueOnce(null);
    await reconcilePublicationAttempts();
    expect(stored()[0]).toMatchObject({ attemptId: 'pending-key', state: 'unknown' });
    await expect(savePublicationAttempt(attempt('new-key'))).rejects.toBeInstanceOf(PublicationAttemptPendingError);
    await reconcilePublicationAttempts();
    expect(stored()[0]).toMatchObject({ attemptId: 'pending-key', state: 'committed' });
  });

  it('reopens legacy NOT_FOUND outcomes as unresolved before allowing another send', async () => {
    mocks.storage.set(STORAGE_KEY, JSON.stringify([{ ...attempt('old-key', 'publish', 'failed'), failureCode: 'NOT_FOUND' }]));
    expect(await getPendingAttempts()).toMatchObject([{ attemptId: 'old-key', state: 'unknown' }]);
    await expect(savePublicationAttempt(attempt('new-key'))).rejects.toBeInstanceOf(PublicationAttemptPendingError);
    mocks.lookupPublicationByKey.mockResolvedValueOnce(null);
    await reconcilePublicationAttempts();
    expect(stored()[0]).toMatchObject({ attemptId: 'old-key', state: 'unknown' });
    await reconcilePublicationAttempts();
    expect(stored()[0]).toMatchObject({ attemptId: 'old-key', state: 'committed', targetId: 'post-1' });
  });

  it('does not overwrite history when a storage read temporarily fails', async () => {
    mocks.storage.set(STORAGE_KEY, JSON.stringify([attempt('keep-me')]));
    vi.mocked(AsyncStorage.getItem).mockRejectedValueOnce(new Error('temporary storage outage'));

    await expect(savePublicationAttempt(attempt('new-attempt'))).rejects.toThrow('temporary storage outage');
    expect(stored().map((row) => row.attemptId)).toEqual(['keep-me']);
  });

  it.each([
    '{broken',
    JSON.stringify({ attempts: [] }),
    JSON.stringify([{ attemptId: 'unreadable-old-row' }]),
  ])('preserves unreadable attempt history before a new send', async (raw) => {
    mocks.storage.set(STORAGE_KEY, raw);
    await expect(savePublicationAttempt(attempt('new-attempt'))).rejects.toThrow();
    expect(mocks.storage.get(STORAGE_KEY)).toBe(raw);
    expect(mocks.setItem).not.toHaveBeenCalled();
  });

  it('keeps terminal idempotency receipt evidence from being demoted by a duplicate save', async () => {
    await savePublicationAttempt(attempt('same-key', 'publish', 'committed'));
    await savePublicationAttempt(attempt('same-key', 'publish', 'sending'));

    expect(stored()).toHaveLength(1);
    expect(stored()[0]).toMatchObject({ state: 'committed', attemptId: 'same-key' });
  });

  it('ignores a late failure transition after a confirmed publication receipt', async () => {
    await savePublicationAttempt(attempt('same-key', 'publish', 'committed'));
    await updatePublicationAttemptState('same-key', {
      state: 'failed',
      failureCode: 'NETWORK_TIMEOUT',
      lastCheckedAt: new Date().toISOString(),
    });

    expect(stored()[0]).toMatchObject({ state: 'committed', attemptId: 'same-key' });
  });

  it('lets a confirmed receipt correct a tentative keyed-lookup 404', async () => {
    await savePublicationAttempt({
      ...attempt('same-key', 'publish', 'failed'),
      failureCode: 'NOT_FOUND',
    });
    await updatePublicationAttemptState('same-key', {
      state: 'committed',
      targetId: 'confirmed-post',
      lastCheckedAt: new Date().toISOString(),
    });

    expect(stored()[0]).toMatchObject({ state: 'committed', targetId: 'confirmed-post' });
  });

  it('selects pending attempts by command type while preserving legacy schedule rows', async () => {
    const legacySchedule = { ...attempt('scheduled', 'schedule'), scheduledFor: undefined };
    const legacyPublish = { ...attempt('legacy-publish'), commandType: undefined };
    mocks.storage.set(STORAGE_KEY, JSON.stringify([
      attempt('newer-publish', 'publish'),
      legacySchedule,
      legacyPublish,
    ]));

    expect(await getPendingAttemptForDocument('doc-1', 'schedule')).toMatchObject({ attemptId: 'scheduled' });
    expect(await getPendingAttemptForDocument('doc-1', 'publish')).toMatchObject({ attemptId: 'newer-publish' });
    mocks.storage.set(STORAGE_KEY, JSON.stringify([legacyPublish]));
    expect(await getPendingAttemptForDocument('doc-1', 'publish')).toMatchObject({ attemptId: 'legacy-publish' });
  });

  it('coalesces concurrent recovery checks and commits through the matching receipt endpoint', async () => {
    mocks.storage.set(STORAGE_KEY, JSON.stringify([
      attempt('publish-key', 'publish'),
      attempt('schedule-key', 'schedule'),
    ]));

    await Promise.all([reconcilePublicationAttempts(), reconcilePublicationAttempts()]);

    expect(mocks.lookupPublicationByKey).toHaveBeenCalledTimes(1);
    expect(mocks.lookupScheduleByKey).toHaveBeenCalledTimes(1);
    expect(mocks.lookupPublicationByKey).toHaveBeenCalledWith('doc-1', 'publish-key');
    expect(mocks.lookupScheduleByKey).toHaveBeenCalledWith('doc-1', 'schedule-key');
    expect(stored()).toEqual(expect.arrayContaining([
      expect.objectContaining({ attemptId: 'publish-key', state: 'committed', targetId: 'post-1' }),
      expect.objectContaining({ attemptId: 'schedule-key', state: 'committed', targetId: 'scheduled-post-1' }),
    ]));
  });

  it('keeps a published schedule unknown until its publication target is available', async () => {
    mocks.storage.set(STORAGE_KEY, JSON.stringify([attempt('schedule-key', 'schedule')]));
    mocks.lookupScheduleByKey.mockResolvedValueOnce({ ok: true, documentId: 'doc-1', state: 'published', scheduleId: 'schedule-1', targetId: null });
    await reconcilePublicationAttempts();
    expect(stored()[0]).toMatchObject({ attemptId: 'schedule-key', state: 'unknown', targetId: null });
  });

  it('does not commit a receipt for a different document', async () => {
    mocks.storage.set(STORAGE_KEY, JSON.stringify([attempt('publish-key')]));
    mocks.lookupPublicationByKey.mockResolvedValueOnce({ ok: true, documentId: 'other-doc', targetId: 'post-1' });
    await reconcilePublicationAttempts();
    expect(stored()[0]).toMatchObject({ attemptId: 'publish-key', state: 'unknown' });
  });

  it('turns a stale sending attempt into unknown before consulting the receipt endpoint', async () => {
    mocks.storage.set(STORAGE_KEY, JSON.stringify([{
      ...attempt('stale-send', 'publish', 'sending'),
      requestStartedAt: new Date(Date.now() - 31_000).toISOString(),
    }]));
    mocks.lookupPublicationByKey.mockRejectedValueOnce(new Error('offline'));

    await reconcilePublicationAttempts();

    expect(stored()[0]).toMatchObject({ attemptId: 'stale-send', state: 'unknown' });
    expect(await getPendingAttemptForDocument('doc-1', 'publish')).toMatchObject({ attemptId: 'stale-send' });
  });

  it('does not apply a delayed receipt over a newer explicit terminal outcome', async () => {
    mocks.storage.set(STORAGE_KEY, JSON.stringify([attempt('publish-key')]));
    let finishLookup!: (value: { ok: true; targetId: string }) => void;
    mocks.lookupPublicationByKey.mockReturnValueOnce(new Promise((resolve) => { finishLookup = resolve; }));

    const reconciliation = reconcilePublicationAttempts();
    await Promise.resolve();
    await updatePublicationAttemptState('publish-key', { state: 'failed', failureCode: 'EXPLICIT_FAILURE' });
    finishLookup({ ok: true, targetId: 'late-post' });
    await reconciliation;

    expect(stored()[0]).toMatchObject({ state: 'failed', failureCode: 'EXPLICIT_FAILURE' });
  });

  it('notifies active posting surfaces for persisted transitions and still reads settled history', async () => {
    const listener = vi.fn();
    const unsubscribe = subscribePublicationAttempts(listener);
    await savePublicationAttempt(attempt('publish-key'));
    await updatePublicationAttemptState('publish-key', {
      state: 'committed',
      targetId: 'post-1',
      lastCheckedAt: new Date().toISOString(),
    });
    unsubscribe();

    expect(listener).toHaveBeenCalledTimes(2);
    await expect(getSettledAttemptsSince(60_000)).resolves.toMatchObject([
      { attemptId: 'publish-key', state: 'committed', targetId: 'post-1' },
    ]);
    await expect(getPendingAttempts()).resolves.toEqual([]);
  });

  it('keeps receipt history owner-scoped and preserves ownerless legacy rows', async () => {
    const legacy = { ...attempt('legacy-row'), ownerId: undefined };
    mocks.storage.set(STORAGE_KEY, JSON.stringify([legacy]));

    setAccountScope('owner-a');
    const scopeA = getAccountScope();
    await savePublicationAttempt(attempt('owner-a-attempt'), scopeA);
    expect(await getPendingAttempts(scopeA)).toMatchObject([{ attemptId: 'owner-a-attempt', ownerId: 'owner-a' }]);

    setAccountScope('owner-b');
    const scopeB = getAccountScope();
    expect(await getPendingAttempts(scopeB)).toEqual([]);
    await savePublicationAttempt(attempt('owner-b-attempt'), scopeB);
    expect(stored()).toEqual(expect.arrayContaining([
      expect.objectContaining({ attemptId: 'owner-a-attempt', ownerId: 'owner-a' }),
      expect.objectContaining({ attemptId: 'owner-b-attempt', ownerId: 'owner-b' }),
    ]));
    expect(stored()[0]).not.toHaveProperty('ownerId');
    expect((await getPendingAttempts(scopeB)).map((row) => row.attemptId)).toEqual(['owner-b-attempt']);
  });

  it('keeps ownerless legacy rows hidden from a signed-out session', async () => {
    mocks.storage.set(STORAGE_KEY, JSON.stringify([{ ...attempt('legacy-row'), ownerId: undefined }]));
    setAccountScope(null);

    expect(await getPendingAttempts()).toEqual([]);
    expect(await getPendingAttemptForDocument('doc-1', 'publish')).toBeNull();
    await reconcilePublicationAttempts();
    expect(mocks.lookupPublicationByKey).not.toHaveBeenCalled();
    expect(stored()[0]).not.toHaveProperty('ownerId');
  });

  it('vetoes delayed reads and receipt results captured by an older account generation', async () => {
    setAccountScope('owner-a');
    const scopeA = getAccountScope();
    await savePublicationAttempt(attempt('shared-document-a'), scopeA);

    let finishRead!: (value: string | null) => void;
    mocks.getItem.mockClear();
    mocks.getItem.mockReturnValueOnce(new Promise((resolve) => { finishRead = resolve; }));
    const delayedRead = getPendingAttempts(scopeA);
    await vi.waitFor(() => expect(mocks.getItem).toHaveBeenCalled());
    setAccountScope('owner-b');
    finishRead(JSON.stringify([attempt('shared-document-a')]));
    await expect(delayedRead).resolves.toEqual([]);

    setAccountScope('owner-a');
    const reconciliationScope = getAccountScope();
    let finishLookup!: (value: { ok: true; targetId: string } | null) => void;
    mocks.lookupPublicationByKey.mockReturnValueOnce(new Promise((resolve) => { finishLookup = resolve; }));
    const reconciliation = reconcilePublicationAttempts(reconciliationScope);
    await vi.waitFor(() => expect(mocks.lookupPublicationByKey).toHaveBeenCalled());

    setAccountScope('owner-b');
    const scopeB = getAccountScope();
    await savePublicationAttempt(attempt('shared-document-b'), scopeB);
    finishLookup(null);
    await reconciliation;

    expect(await getPendingAttempts(scopeB)).toMatchObject([{ attemptId: 'shared-document-b', ownerId: 'owner-b' }]);
    expect(stored()).toEqual(expect.arrayContaining([
      expect.objectContaining({ attemptId: 'shared-document-a', ownerId: 'owner-a', state: 'unknown' }),
      expect.objectContaining({ attemptId: 'shared-document-b', ownerId: 'owner-b', state: 'unknown' }),
    ]));
  });
});
