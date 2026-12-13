import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, expect, it, vi } from 'vitest';
import { setAccountScope } from '../../../lib/accountScope';

const mocks = vi.hoisted(() => ({ schedule: vi.fn(), save: vi.fn(), update: vi.fn() }));
vi.mock('../../../services/creatorPublicationsApi', () => ({ schedulePublication: mocks.schedule }));
vi.mock('../publicationAttemptStore', () => ({
  PublicationAttemptPendingError: class PublicationAttemptPendingError extends Error {},
  savePublicationAttempt: mocks.save,
  updatePublicationAttemptState: mocks.update,
}));
vi.mock('../../shared/creatorAnalytics', () => ({ CreatorAnalytics: { publishSuccess: vi.fn(), publishError: vi.fn(), scheduleUnknown: vi.fn() } }));
vi.mock('../../../i18n/useAppTranslation', () => ({ useAppTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../publishWorkflowShared', () => ({
  generatePublicationAttemptId: () => 'attempt-a',
  buildPublishCommand: () => ({ revision: 1, destination: 'look', expectedMedia: [] }),
}));

import { useScheduleRetry } from '../useScheduleRetry';

beforeEach(() => {
  setAccountScope('owner-a');
  vi.clearAllMocks();
  mocks.save.mockResolvedValue(undefined);
  mocks.update.mockResolvedValue(undefined);
});

it('ignores a schedule receipt after the editor session changes', async () => {
  let current = true;
  const states: unknown[] = [];
  const updateMetadata = vi.fn();
  const result = { current: undefined as unknown as ReturnType<typeof useScheduleRetry> };
  function Probe() {
    result.current = useScheduleRetry({
      document: { id: 'document-a', type: 'look', metadata: { scheduledFor: '2030-01-01T00:00:00.000Z' } } as never,
      serverDocMetaRef: { current: { documentHash: 'hash' } } as never,
      haptic: { medium: vi.fn() } as never,
      reduceMotion: true, spring: {} as never, progressWidth: { value: 0 } as never,
      setPublishState: state => states.push(state), setScheduleAttemptId: vi.fn(), updateMetadataLive: updateMetadata,
      chromeTheme: 'light', currentUserId: 'owner-a', isCurrentEditor: () => current,
    });
    return null;
  }
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(<Probe />); });
  let finish!: (receipt: unknown) => void;
  mocks.schedule.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  let request!: Promise<void>;
  await act(async () => { request = result.current.handleRetrySchedule(); await Promise.resolve(); });
  current = false;
  await act(async () => { finish({ ok: true, documentId: 'document-a', scheduleId: 'schedule-a', dueAt: '2030-01-01T00:00:00.000Z' }); await request; });
  expect(states).toEqual([{ tag: 'publishing' }]);
  expect(mocks.update).not.toHaveBeenCalled();
  expect(updateMetadata).not.toHaveBeenCalled();
  act(() => renderer.unmount());
});

// ── Schedule receipt must match the server's idempotency contract ──
// The schedule POST's committed state is evidenced only by a receipt
// carrying scheduleId + dueAt (what GET /schedule/:key can later resolve
// by idempotency key). A receipt missing either field is an unknown
// outcome — never a committed 'scheduled' confirmation.
function mountRetry(scheduledFor = '2030-01-01T00:00:00.000Z') {
  const states: unknown[] = [];
  const updateMetadata = vi.fn();
  const result = { current: undefined as unknown as ReturnType<typeof useScheduleRetry> };
  function Probe() {
    result.current = useScheduleRetry({
      document: { id: 'document-a', type: 'look', metadata: { scheduledFor } } as never,
      serverDocMetaRef: { current: { documentHash: 'hash' } } as never,
      haptic: { medium: vi.fn() } as never,
      reduceMotion: true, spring: {} as never, progressWidth: { value: 0 } as never,
      setPublishState: state => states.push(state), setScheduleAttemptId: vi.fn(), updateMetadataLive: updateMetadata,
      chromeTheme: 'light', currentUserId: 'owner-a', isCurrentEditor: () => true,
    });
    return null;
  }
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(<Probe />); });
  return { states, updateMetadata, renderer, retry: () => result.current.handleRetrySchedule() };
}

it('refuses a schedule receipt without scheduleId or dueAt — unknown, never committed', async () => {
  const { states, updateMetadata, renderer, retry } = mountRetry();
  mocks.schedule.mockResolvedValue({ ok: true, documentId: 'document-a' });
  await act(async () => { await retry(); });
  expect(states).toContainEqual(
    expect.objectContaining({ tag: 'scheduleUnknown', reason: 'publication_pending' }),
  );
  expect(states).not.toContainEqual(expect.objectContaining({ tag: 'scheduled' }));
  expect(mocks.update).not.toHaveBeenCalledWith(
    'attempt-a', expect.objectContaining({ state: 'committed' }), expect.anything(),
  );
  expect(updateMetadata).not.toHaveBeenCalled();
  act(() => renderer.unmount());
});

it('commits the schedule only on a server receipt that carries scheduleId and dueAt', async () => {
  const { states, renderer, retry } = mountRetry();
  mocks.schedule.mockResolvedValue({
    ok: true, documentId: 'document-a', scheduleId: 'schedule-a', dueAt: '2030-01-01T00:00:00.000Z',
  });
  await act(async () => { await retry(); });
  expect(states).toContainEqual({ tag: 'scheduled', dueAt: '2030-01-01T00:00:00.000Z' });
  expect(mocks.update).toHaveBeenCalledWith(
    'attempt-a', expect.objectContaining({ state: 'committed' }), expect.anything(),
  );
  act(() => renderer.unmount());
});
