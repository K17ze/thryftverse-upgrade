/**
 * Prepared-temp reclamation when terminal jobs are cleared.
 *
 * The prepare phase re-encodes an image into a cache-dir temp so a resumed or
 * retried upload can pick up the exact bytes it already prepared. That file is
 * load-bearing while the job record lives — deleting it early would silently
 * break resume, which is far worse than the disk it saves. So the only safe
 * moment to reclaim is when the job is terminal AND its record is being
 * removed: nothing can reference it again.
 *
 * These tests pin both halves of that boundary, because the failure mode is
 * asymmetric: leaking a temp file is invisible, deleting a live one is data
 * loss the user only discovers as a failed upload.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { UploadManager } from '../UploadManager';
import type { UploadJob, UploadJobStatus } from '../UploadTypes';

vi.mock('expo-media-library/legacy', () => ({
  getAssetInfoAsync: vi.fn(async () => { throw new Error('not a library asset'); }),
}));

const fs = vi.hoisted(() => ({ deleted: [] as string[] }));
vi.mock('expo-file-system/legacy', () => ({
  getInfoAsync: vi.fn(async () => ({ exists: false })),
  deleteAsync: vi.fn(async (uri: string) => { fs.deleted.push(uri); }),
  makeDirectoryAsync: vi.fn(async () => undefined),
  readDirectoryAsync: vi.fn(async () => []),
}));

type JobRecord = { job: UploadJob; updates: Partial<UploadJob>[] };

function createMockStore(initialJobs: UploadJob[]) {
  const jobs = new Map<string, JobRecord>();
  for (const job of initialJobs) {
    jobs.set(job.id, { job: { ...job }, updates: [] });
  }
  return {
    loadJobs: vi.fn(async (): Promise<UploadJob[]> =>
      Array.from(jobs.values()).map((r) => ({ ...r.job }))),
    updateJob: vi.fn(async (jobId: string, updates: Partial<UploadJob>) => {
      const record = jobs.get(jobId);
      if (!record) return;
      record.job = { ...record.job, ...updates, updatedAt: Date.now() };
      record.updates.push(updates);
    }),
    addJob: vi.fn(async (job: UploadJob) => {
      jobs.set(job.id, { job: { ...job }, updates: [] });
    }),
    removeJob: vi.fn(async (jobId: string) => { jobs.delete(jobId); }),
    saveJobs: vi.fn(async () => {}),
    getJobsByProject: vi.fn(async () => []),
    getPendingJobs: vi.fn(async () => []),
    records: jobs,
  };
}

function makeJob(id: string, status: UploadJobStatus, preparedUri?: string): UploadJob {
  const now = Date.now();
  return {
    id,
    projectId: 'proj_1',
    assetId: `asset_${id}`,
    // The user's original — never ours to delete.
    localPath: `file:///tmp/${id}.jpg`,
    fileName: `${id}.jpg`,
    mimeType: 'image/jpeg',
    sizeBytes: 1024,
    status,
    progress: 0,
    retries: 0,
    maxRetries: 5,
    folder: 'looks',
    createdAt: now,
    updatedAt: now,
    ...(preparedUri
      ? { preparedSource: { uri: preparedUri, mimeType: 'image/jpeg', sizeBytes: 900, fileName: `${id}.jpg` } }
      : {}),
  } as UploadJob;
}

describe('UploadManager.clearProjectJobs — prepared temp reclamation', () => {
  beforeEach(() => {
    fs.deleted.length = 0;
    vi.useFakeTimers();
  });

  it('frees the prepared temp of a terminal job whose record is removed', async () => {
    const store = createMockStore([
      makeJob('done_1', 'completed', 'file:///cache/done_1.jpg'),
      makeJob('dead_1', 'failed', 'file:///cache/dead_1.jpg'),
    ]);
    const manager = new UploadManager(store as unknown as never, { multipartEnabled: false });

    await manager.clearProjectJobs('proj_1');

    expect(fs.deleted).toEqual(
      expect.arrayContaining(['file:///cache/done_1.jpg', 'file:///cache/dead_1.jpg']),
    );
  });

  it('never frees the temp of a job that could still resume', async () => {
    const store = createMockStore([
      makeJob('live_1', 'uploading', 'file:///cache/live_1.jpg'),
      makeJob('queued_1', 'queued', 'file:///cache/queued_1.jpg'),
      makeJob('paused_1', 'paused', 'file:///cache/paused_1.jpg'),
      makeJob('stalled_1', 'stalled', 'file:///cache/stalled_1.jpg'),
    ]);
    const manager = new UploadManager(store as unknown as never, { multipartEnabled: false });

    await manager.clearProjectJobs('proj_1');

    // Deleting any of these would break resume — the whole point of the guard.
    expect(fs.deleted).toHaveLength(0);
  });

  it('leaves a non-file prepared source alone', async () => {
    const store = createMockStore([
      makeJob('remote_1', 'completed', 'https://cdn.example.com/remote_1.jpg'),
    ]);
    const manager = new UploadManager(store as unknown as never, { multipartEnabled: false });

    await manager.clearProjectJobs('proj_1');

    expect(fs.deleted).toHaveLength(0);
  });

  it('never deletes the source the user picked', async () => {
    const store = createMockStore([
      makeJob('orig_1', 'completed', 'file:///cache/orig_1.jpg'),
    ]);
    const manager = new UploadManager(store as unknown as never, { multipartEnabled: false });

    await manager.clearProjectJobs('proj_1');

    // localPath is the user's photo. Only the manipulator's temp is ours.
    expect(fs.deleted).not.toContain('file:///tmp/orig_1.jpg');
  });

  it('still clears the job records when the temp cannot be deleted', async () => {
    const { deleteAsync } = await import('expo-file-system/legacy');
    (deleteAsync as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('EPERM'));
    const store = createMockStore([makeJob('locked_1', 'completed', 'file:///cache/locked_1.jpg')]);
    const manager = new UploadManager(store as unknown as never, { multipartEnabled: false });

    await expect(manager.clearProjectJobs('proj_1')).resolves.toBeUndefined();
    // A failed reclaim is best-effort — it must not surface as a job error.
    expect(store.records.has('locked_1')).toBe(false);
  });
});