import AsyncStorage from '@react-native-async-storage/async-storage';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAccountScope } from '../../../../lib/accountScope';
import { useUploadManager } from '../useUploadManager';
import type { UploadJob } from '../UploadTypes';

vi.mock('@react-native-community/netinfo', () => ({
  default: { fetch: vi.fn(async () => ({ isConnected: true, isInternetReachable: true })), addEventListener: vi.fn(() => () => {}) },
}));
vi.mock('expo-file-system/legacy', () => ({ getInfoAsync: vi.fn(), readAsStringAsync: vi.fn(), EncodingType: { Base64: 'base64' } }));
vi.mock('expo-media-library/legacy', () => ({ getAssetInfoAsync: vi.fn(async () => { throw new Error('not a library asset'); }) }));
vi.mock('../../../../platform/media/nativeUploadTransport', () => ({ putFile: vi.fn() }));
vi.mock('../../../../lib/apiClient', () => ({ fetchJson: vi.fn(), ApiRequestError: class extends Error {} }));
vi.mock('../../../../services/mediaUpload', () => ({
  finalizePresignedMedia: vi.fn(), waitForPublishableMedia: vi.fn(), publishedMediaUrl: vi.fn(),
  MediaPollTimeoutError: class extends Error {}, MediaProcessingError: class extends Error {},
}));

const pausedJob: UploadJob = {
  id: 'owner-a-job', projectId: 'project-a', assetId: 'asset-a',
  localPath: 'file:///asset.jpg', fileName: 'asset.jpg', mimeType: 'image/jpeg', folder: 'looks',
  sizeBytes: 10, status: 'paused', progress: 0, retries: 0, maxRetries: 3,
  createdAt: 1, updatedAt: 1,
};

describe('useUploadManager account scope', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(AsyncStorage.getItem).mockImplementation(async (key) =>
      key === 'creator_upload_jobs_v2:owner-a' ? JSON.stringify([pausedJob]) : null,
    );
  });

  afterEach(() => setAccountScope(null));

  it('switches mounted subscribers and hides prior-owner jobs synchronously', async () => {
    setAccountScope('owner-a');
    let current: ReturnType<typeof useUploadManager>;
    function Probe() {
      current = useUploadManager('project-a');
      return null;
    }
    let renderer: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(Probe));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(current!.jobs.map(({ id }) => id)).toEqual(['owner-a-job']);

    act(() => setAccountScope('owner-b'));
    expect(current!.jobs).toEqual([]);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(current!.jobs).toEqual([]);
    expect(AsyncStorage.getItem).toHaveBeenCalledWith('creator_upload_jobs_v2:owner-b');
    act(() => renderer!.unmount());
  });
});
