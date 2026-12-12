import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  cameraPermission: vi.fn(),
  camera: vi.fn(),
  gallery: vi.fn(),
  upload: vi.fn(),
  validate: vi.fn(),
}));
vi.mock('expo-image-picker', () => ({
  MediaTypeOptions: { Images: 'images' },
  requestCameraPermissionsAsync: mocks.cameraPermission,
  launchCameraAsync: mocks.camera,
  launchImageLibraryAsync: mocks.gallery,
}));
vi.mock('./useHaptic', () => ({
  useHaptic: () => ({ light: vi.fn(), medium: vi.fn(), success: vi.fn(), selection: vi.fn() }),
}));
vi.mock('../utils/mediaUploadAsset', () => ({
  convertPickerAsset: () => ({ id: 'picked', uri: 'file://picked.jpg', fileName: 'picked.jpg', mimeType: 'image/jpeg', kind: 'image' }),
  validateMediaAssets: mocks.validate,
}));
vi.mock('../platform/media/mediaTransforms', () => ({ resizeForUpload: async () => ({ uri: 'file://resized.jpg' }) }));
vi.mock('../services/mediaUpload', () => ({ uploadMedia: mocks.upload }));

import { useGroupMediaUpload } from './useGroupMediaUpload';

describe('useGroupMediaUpload retry state', () => {
  beforeEach(() => {
    mocks.cameraPermission.mockReset();
    mocks.camera.mockReset();
    mocks.gallery.mockReset();
    mocks.upload.mockReset();
    mocks.validate.mockReset().mockReturnValue({ valid: true, errors: [], assets: [] });
  });

  it('retains a retryable failed selection, preserves it on picker cancellation, and clears it on permission denial', async () => {
    mocks.gallery.mockResolvedValue({ canceled: false, assets: [{ uri: 'file://picked.jpg' }] });
    mocks.upload.mockRejectedValue(new Error('offline'));
    mocks.cameraPermission.mockResolvedValue({ granted: false });

    const result = { current: undefined as ReturnType<typeof useGroupMediaUpload> | undefined };
    function Probe() {
      result.current = useGroupMediaUpload('https://cdn.example/group.jpg', null);
      return null;
    }
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(<Probe />); });

    await act(async () => { await result.current?.pickAvatar('gallery'); });
    expect(result.current?.avatar.status).toBe('failed');
    expect(result.current?.avatarDisplayUri).toBe('file://picked.jpg');
    expect(result.current?.avatar.confirmedRemote).toBe('https://cdn.example/group.jpg');
    expect(result.current?.canRetryAvatar).toBe(true);

    mocks.gallery.mockResolvedValueOnce({ canceled: true, assets: [] });
    await act(async () => { await result.current?.pickAvatar('gallery'); });
    expect(result.current?.avatarDisplayUri).toBe('file://picked.jpg');
    expect(result.current?.canRetryAvatar).toBe(true);

    await act(async () => { await result.current?.pickAvatar('camera'); });
    expect(result.current?.avatar.error).toBe('Camera permission denied');
    expect(result.current?.avatarDisplayUri).toBe('https://cdn.example/group.jpg');
    expect(result.current?.canRetryAvatar).toBe(false);
    expect(mocks.upload).toHaveBeenCalledTimes(1);
    act(() => renderer.unmount());
  });

  it('does not expose a retry action when permission is denied before an asset exists', async () => {
    mocks.cameraPermission.mockResolvedValue({ granted: false });
    const result = { current: undefined as ReturnType<typeof useGroupMediaUpload> | undefined };
    function Probe() {
      result.current = useGroupMediaUpload(null, null);
      return null;
    }
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(<Probe />); });
    await act(async () => { await result.current?.pickCover('camera'); });
    expect(result.current?.cover.error).toBe('Camera permission denied');
    expect(result.current?.canRetryCover).toBe(false);
    act(() => renderer.unmount());
  });

  it('routes invalid selections to source selection instead of retrying an older asset', async () => {
    mocks.gallery.mockResolvedValue({ canceled: false, assets: [{ uri: 'file://picked.jpg' }] });
    mocks.upload.mockRejectedValue(new Error('offline'));
    const result = { current: undefined as ReturnType<typeof useGroupMediaUpload> | undefined };
    function Probe() {
      result.current = useGroupMediaUpload(null, null);
      return null;
    }
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(<Probe />); });
    await act(async () => { await result.current?.pickCover('gallery'); });
    expect(result.current?.canRetryCover).toBe(true);

    mocks.gallery.mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'file://invalid.jpg' }] });
    mocks.validate.mockReturnValueOnce({ valid: false, errors: [{ message: 'Image is too large' }], assets: [] });
    await act(async () => { await result.current?.pickCover('gallery'); });
    expect(result.current?.cover.error).toBe('Image is too large');
    expect(result.current?.canRetryCover).toBe(false);
    expect(result.current?.coverDisplayUri).toBeNull();
    expect(mocks.upload).toHaveBeenCalledTimes(1);
    act(() => renderer.unmount());
  });
});
