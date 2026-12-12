import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setAccountScope } from '../../../lib/accountScope';

const mocks = vi.hoisted(() => ({
  lookupPublicationByKey: vi.fn(),
  lookupScheduleByKey: vi.fn(),
  publishCreatorDocument: vi.fn(),
  getPendingAttemptForDocument: vi.fn(),
  getReplayablePublishAttempt: vi.fn(),
  updatePublicationAttemptState: vi.fn(),
}));

vi.mock('../../../services/creatorPublicationsApi', () => ({
  lookupPublicationByKey: mocks.lookupPublicationByKey,
  lookupScheduleByKey: mocks.lookupScheduleByKey,
  publishCreatorDocument: mocks.publishCreatorDocument,
}));
vi.mock('../publicationAttemptStore', () => ({
  getPendingAttemptForDocument: mocks.getPendingAttemptForDocument,
  getReplayablePublishAttempt: mocks.getReplayablePublishAttempt,
  subscribePublicationAttempts: () => () => {},
  updatePublicationAttemptState: mocks.updatePublicationAttemptState,
}));
vi.mock('../../shared/creatorAnalytics', () => ({ CreatorAnalytics: { publishSuccess: vi.fn() } }));
vi.mock('../publishWorkflowShared', () => ({
  invalidateCachesAfterPublish: vi.fn(),
}));
vi.mock('../../../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key }),
}));

import { usePublishReconciliation } from '../usePublishReconciliation';

function renderReconciliation(publicationAttemptId = 'publish-attempt-a', scheduleAttemptId = 'schedule-attempt-a', allowOriginalRetry = false, scheduledFor?: string) {
  const states: unknown[] = [];
  const updateMetadataLive = vi.fn();
  const result = { current: undefined as unknown as ReturnType<typeof usePublishReconciliation> };
  const document = {
    id: 'document-a',
    type: 'look',
    metadata: { scheduledFor },
  } as never;
  function Probe() {
    result.current = usePublishReconciliation({
      document,
      haptic: { medium: vi.fn() } as never,
      progressWidth: { value: 0 } as never,
      publishGuardRef: { current: { complete: vi.fn() } } as never,
      publicationAttemptId,
      scheduleAttemptId,
      currentUserId: 'owner-a',
      allowOriginalRetry,
      setPublishState: (state) => states.push(state),
      updateMetadataLive,
    });
    return null;
  }
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(<Probe />); });
  return { result, states, updateMetadataLive, unmount: () => act(() => renderer.unmount()) };
}

beforeEach(() => {
  setAccountScope('owner-a');
  vi.clearAllMocks();
  mocks.getReplayablePublishAttempt.mockReset();
  mocks.getPendingAttemptForDocument.mockReset().mockResolvedValue(null);
  mocks.publishCreatorDocument.mockReset();
});

describe('usePublishReconciliation account ownership', () => {
  it('retries the stored command with the original idempotency key', async () => {
    const command = { revision: 7, destination: 'look', expectedMedia: [] };
    mocks.getReplayablePublishAttempt.mockResolvedValue({ attemptId: 'publish-attempt-a', replayRequest: { kind: 'publish', command } });
    mocks.publishCreatorDocument.mockResolvedValue({ ok: true, documentId: 'document-a', targetId: 'published-post' });
    mocks.updatePublicationAttemptState.mockResolvedValue(undefined);
    const { result, states, unmount } = renderReconciliation('publish-attempt-a', 'schedule-attempt-a', true);
    await act(async () => { await Promise.resolve(); });
    expect(result.current.canRetryOriginal).toBe(true);
    await act(async () => { await result.current.handleRetryOriginal(); });
    expect(mocks.publishCreatorDocument).toHaveBeenCalledWith('document-a', command, 'publish-attempt-a');
    expect(states).toEqual([{ tag: 'success', publishedId: 'published-post' }]);
    expect(mocks.updatePublicationAttemptState).toHaveBeenCalledWith('publish-attempt-a', expect.objectContaining({ state: 'committed' }), expect.anything());
    unmount();
  });

  it('keeps an interrupted retry unknown and does not commit it', async () => {
    const command = { revision: 7, destination: 'look', expectedMedia: [] };
    mocks.getReplayablePublishAttempt.mockResolvedValue({ attemptId: 'publish-attempt-a', replayRequest: { kind: 'publish', command } });
    mocks.publishCreatorDocument.mockRejectedValue(new Error('offline'));
    const { result, states, unmount } = renderReconciliation('publish-attempt-a', 'schedule-attempt-a', true);
    await act(async () => { await result.current.handleRetryOriginal(); });
    expect(states).toEqual([{ tag: 'unknown', reason: 'publication_pending', detail: 'publish.retryUnconfirmed' }]);
    expect(mocks.updatePublicationAttemptState).not.toHaveBeenCalled();
    unmount();
  });

  it('ignores a retry receipt after the account changes', async () => {
    const command = { revision: 7, destination: 'look', expectedMedia: [] };
    mocks.getReplayablePublishAttempt.mockResolvedValue({ attemptId: 'publish-attempt-a', replayRequest: { kind: 'publish', command } });
    let finish!: (value: { ok: true; targetId: string }) => void;
    mocks.publishCreatorDocument.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    const { result, states, unmount } = renderReconciliation('publish-attempt-a', 'schedule-attempt-a', true);
    let retry!: Promise<void>;
    await act(async () => { retry = result.current.handleRetryOriginal(); await Promise.resolve(); });
    expect(mocks.publishCreatorDocument).toHaveBeenCalledOnce();
    act(() => setAccountScope('owner-b'));
    await act(async () => { finish({ ok: true, targetId: 'old-owner-post' }); await retry; });
    expect(states).toEqual([]);
    expect(mocks.updatePublicationAttemptState).not.toHaveBeenCalled();
    unmount();
  });

  it('does not offer a retry for a legacy attempt without an original request', async () => {
    mocks.getReplayablePublishAttempt.mockResolvedValue(null);
    const { result, unmount } = renderReconciliation('', 'schedule-attempt-a', true);
    await act(async () => { await Promise.resolve(); });
    expect(result.current.canRetryOriginal).toBe(false);
    unmount();
  });

  it('keeps a missing publication receipt unknown', async () => {
    const { result, states, unmount } = renderReconciliation();
    mocks.lookupPublicationByKey.mockResolvedValueOnce(null);
    await act(async () => { await result.current.handleCheckPublishResult(); });
    expect(states).toEqual([{ tag: 'unknown', reason: 'publication_not_found', detail: 'publish.noResultYet' }]);
    expect(mocks.updatePublicationAttemptState).toHaveBeenCalledWith('publish-attempt-a', expect.objectContaining({ state: 'unknown' }), expect.anything());
    unmount();
  });

  it('keeps a missing schedule receipt unknown', async () => {
    const { result, states, unmount } = renderReconciliation();
    mocks.lookupScheduleByKey.mockResolvedValueOnce(null);
    await act(async () => { await result.current.handleCheckSchedule(); });
    expect(states).toEqual([{ tag: 'scheduleUnknown', reason: 'publication_not_found', detail: 'publish.noScheduleYet' }]);
    expect(mocks.updatePublicationAttemptState).toHaveBeenCalledWith('schedule-attempt-a', expect.objectContaining({ state: 'unknown' }), expect.anything());
    unmount();
  });

  it('does not treat a published schedule without a target as success', async () => {
    mocks.lookupScheduleByKey.mockResolvedValueOnce({ ok: true, documentId: 'document-a', state: 'published', targetId: null, publicationId: 'publication-a' });
    const { result, states, unmount } = renderReconciliation();
    await act(async () => { await result.current.handleCheckSchedule(); });
    expect(states).toEqual([{ tag: 'scheduleUnknown', reason: 'publication_pending', detail: 'publish.retryUnconfirmed' }]);
    expect(mocks.updatePublicationAttemptState).not.toHaveBeenCalled();
    unmount();
  });

  it('uses the saved schedule intent and server due time without clearing a later edit', async () => {
    mocks.getPendingAttemptForDocument.mockResolvedValueOnce({ attemptId: 'schedule-attempt-a', scheduledFor: 'original-time' });
    mocks.lookupScheduleByKey.mockResolvedValueOnce({ ok: true, documentId: 'document-a', state: 'pending', scheduleId: 'schedule-a', dueAt: 'server-time' });
    const { result, states, updateMetadataLive, unmount } = renderReconciliation('publish-attempt-a', 'schedule-attempt-a', false, 'later-edit');
    await act(async () => { await result.current.handleCheckSchedule(); });
    expect(states).toEqual([{ tag: 'scheduled', dueAt: 'server-time' }]);
    expect(updateMetadataLive).toHaveBeenCalledOnce();
    const conditionalUpdate = updateMetadataLive.mock.calls[0][0];
    expect(conditionalUpdate({ scheduledFor: 'later-edit' })).toBeNull();
    expect(conditionalUpdate({ scheduledFor: 'original-time' })).toEqual({ scheduledFor: undefined });
    unmount();
  });

  it('does not mistake a later schedule edit for the original immediate request', async () => {
    mocks.getPendingAttemptForDocument.mockResolvedValueOnce({ attemptId: 'schedule-attempt-a', scheduledFor: null });
    mocks.lookupScheduleByKey.mockResolvedValueOnce({ ok: true, documentId: 'document-a', state: 'pending', scheduleId: 'schedule-a', dueAt: 'server-time' });
    const { result, states, unmount } = renderReconciliation('publish-attempt-a', 'schedule-attempt-a', false, 'later-edit');
    await act(async () => { await result.current.handleCheckSchedule(); });
    expect(states).toEqual([{ tag: 'scheduleUnknown', reason: 'publication_pending', detail: 'publish.stillProcessingCheckAgain' }]);
    unmount();
  });

  it('does not confirm a publication receipt for another document', async () => {
    mocks.lookupPublicationByKey.mockResolvedValueOnce({ ok: true, documentId: 'other-document', targetId: 'target-a' });
    const { result, states, unmount } = renderReconciliation();
    await act(async () => { await result.current.handleCheckPublishResult(); });
    expect(states).toEqual([{ tag: 'unknown', reason: 'publication_not_found', detail: 'publish.noResultYet' }]);
    expect(mocks.updatePublicationAttemptState).not.toHaveBeenCalledWith('publish-attempt-a', expect.objectContaining({ state: 'committed' }), expect.anything());
    unmount();
  });
  it('does not invent a publication key when its saved attempt is unavailable', async () => {
    const { result, states, unmount } = renderReconciliation('');
    mocks.getPendingAttemptForDocument.mockResolvedValueOnce(null);
    await act(async () => { await result.current.handleCheckPublishResult(); });
    expect(mocks.lookupPublicationByKey).not.toHaveBeenCalled();
    expect(states).toEqual([{ tag: 'unknown', reason: 'attempt_unavailable', detail: 'publish.attemptUnavailable' }]);
    unmount();
  });

  it('does not call a missing schedule attempt a confirmed failure', async () => {
    const { result, states, unmount } = renderReconciliation('publish-attempt-a', '');
    mocks.getPendingAttemptForDocument.mockResolvedValueOnce(null);
    await act(async () => { await result.current.handleCheckSchedule(); });
    expect(mocks.lookupScheduleByKey).not.toHaveBeenCalled();
    expect(states).toEqual([{ tag: 'scheduleUnknown', reason: 'attempt_unavailable', detail: 'publish.attemptUnavailable' }]);
    unmount();
  });

  it('ignores an old publish NOT_FOUND after switching accounts', async () => {
    const { result, states, unmount } = renderReconciliation();
    let finishLookup!: (value: null) => void;
    mocks.lookupPublicationByKey.mockReturnValueOnce(new Promise((resolve) => { finishLookup = resolve; }));

    let request!: Promise<void>;
    act(() => { request = result.current.handleCheckPublishResult(); });
    act(() => setAccountScope('owner-b'));
    await act(async () => {
      finishLookup(null);
      await request;
    });

    expect(states).toEqual([]);
    expect(mocks.updatePublicationAttemptState).not.toHaveBeenCalled();
    unmount();
  });

  it('ignores a receipt for a document replaced while its check was running', async () => {
    const states: unknown[] = [];
    const result = { current: undefined as unknown as ReturnType<typeof usePublishReconciliation> };
    function Probe({ documentId }: { documentId: string }) {
      result.current = usePublishReconciliation({
        document: { id: documentId, type: 'look', metadata: {} } as never,
        haptic: { medium: vi.fn() } as never,
        progressWidth: { value: 0 } as never,
        publishGuardRef: { current: { complete: vi.fn() } } as never,
        publicationAttemptId: 'publish-attempt-a', scheduleAttemptId: '', currentUserId: 'owner-a',
        setPublishState: state => states.push(state), updateMetadataLive: vi.fn(),
      });
      return null;
    }
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => { renderer = TestRenderer.create(<Probe documentId="document-a" />); });
    let finish!: (value: { ok: true; documentId: string; targetId: string }) => void;
    mocks.lookupPublicationByKey.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    let request!: Promise<void>;
    act(() => { request = result.current.handleCheckPublishResult(); });
    act(() => { renderer.update(<Probe documentId="document-b" />); });
    act(() => { renderer.update(<Probe documentId="document-a" />); });
    await act(async () => { finish({ ok: true, documentId: 'document-a', targetId: 'old-post' }); await request; });
    expect(states).toEqual([]);
    expect(mocks.updatePublicationAttemptState).not.toHaveBeenCalled();
    act(() => renderer.unmount());
  });

  it('ignores an old schedule NOT_FOUND after switching accounts', async () => {
    const { result, states, unmount } = renderReconciliation();
    let finishLookup!: (value: null) => void;
    mocks.lookupScheduleByKey.mockReturnValueOnce(new Promise((resolve) => { finishLookup = resolve; }));

    let request!: Promise<void>;
    await act(async () => { request = result.current.handleCheckSchedule(); await Promise.resolve(); });
    act(() => setAccountScope('owner-b'));
    await act(async () => {
      finishLookup(null);
      await request;
    });

    expect(states).toEqual([]);
    expect(mocks.updatePublicationAttemptState).not.toHaveBeenCalled();
    unmount();
  });
});
