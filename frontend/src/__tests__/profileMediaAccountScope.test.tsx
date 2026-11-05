import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { pickerMock, uploadMock, patchProfileMock, avatarUserWriteMock, coverUserWriteMock, globalAvatarWriteMock, globalCoverWriteMock, stableIdMock } = vi.hoisted(() => ({
  pickerMock: vi.fn(),
  uploadMock: vi.fn(),
  patchProfileMock: vi.fn(),
  avatarUserWriteMock: vi.fn(),
  coverUserWriteMock: vi.fn(),
  globalAvatarWriteMock: vi.fn(),
  globalCoverWriteMock: vi.fn(),
  stableIdMock: vi.fn(() => 'asset-stable-id'),
}));

vi.mock('expo-image-picker', () => ({ launchImageLibraryAsync: (...args: unknown[]) => pickerMock(...args) }));
vi.mock('expo-file-system/legacy', () => ({ documentDirectory: 'file:///documents/' }));
vi.mock('../hooks/useHaptic', () => ({ useHaptic: () => ({ medium: vi.fn() }) }));
vi.mock('../services/mediaUpload', () => ({ uploadMedia: (...args: unknown[]) => uploadMock(...args) }));
vi.mock('../services/profileApi', () => ({ updateMyProfile: (...args: unknown[]) => patchProfileMock(...args) }));
vi.mock('../utils/profileMediaAsset', () => ({ persistProfileMediaUri: async (uri: string) => `file:///documents/profile-media/${uri.split('/').pop()}` }));
vi.mock('../lib/apiClient', () => ({ parseApiError: (error: unknown) => ({ message: String(error), isNetworkError: false, status: 500 }) }));
vi.mock('../preferences/profileMediaPreferences', () => ({
  setStoredUserAvatar: (...args: unknown[]) => globalAvatarWriteMock(...args),
  setStoredUserCover: (...args: unknown[]) => globalCoverWriteMock(...args),
  setStoredUserAvatarForUser: (...args: unknown[]) => avatarUserWriteMock(...args),
  setStoredUserCoverForUser: (...args: unknown[]) => coverUserWriteMock(...args),
}));
vi.mock('../utils/createStableId', () => ({ makeStableId: stableIdMock }));

import { useProfileMediaUpload } from '../hooks/useProfileMediaUpload';
import { setAccountScope } from '../lib/accountScope';

let result!: ReturnType<typeof useProfileMediaUpload>;
function Harness({ userId }: { userId: string }) {
  result = useProfileMediaUpload(userId, `https://cdn/${userId}-avatar.jpg`, null, vi.fn());
  return null;
}

const pickedImage = {
  uri: 'file:///cache/avatar.jpg',
  fileName: 'avatar.jpg',
  mimeType: 'image/jpeg',
  width: 200,
  height: 200,
  fileSize: 1024,
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

async function waitFor(predicate: () => boolean) {
  for (let i = 0; i < 20 && !predicate(); i++) await Promise.resolve();
}

describe('profile media account scope', () => {
  let renderer: TestRenderer.ReactTestRenderer | undefined;
  beforeEach(() => {
    renderer?.unmount();
    renderer = undefined;
    vi.clearAllMocks();
    setAccountScope('user-a');
    pickerMock.mockResolvedValue({ canceled: false, assets: [pickedImage] });
    patchProfileMock.mockResolvedValue(undefined);
  });

  it('ignores a picker result that returns after switching accounts', async () => {
    const picker = deferred<{ canceled: false; assets: typeof pickedImage[] }>();
    pickerMock.mockReturnValueOnce(picker.promise);
    await act(async () => { renderer = TestRenderer.create(<Harness userId="user-a" />); });

    let picking!: Promise<void>;
    act(() => { picking = result.pickAvatar(); });
    await waitFor(() => pickerMock.mock.calls.length > 0);
    await act(async () => {
      setAccountScope('user-b');
      renderer!.update(<Harness userId="user-b" />);
    });
    picker.resolve({ canceled: false, assets: [pickedImage] });
    await act(async () => { await picking; });

    expect(uploadMock).not.toHaveBeenCalled();
    expect(patchProfileMock).not.toHaveBeenCalled();
    expect(avatarUserWriteMock).not.toHaveBeenCalled();
    expect(globalAvatarWriteMock).not.toHaveBeenCalled();
    expect(result.avatar.pendingLocal).toBeNull();
    expect(result.avatar.confirmedRemote).toBe('https://cdn/user-b-avatar.jpg');
  });

  it('does not patch or callback with an upload result received after the owner changes', async () => {
    const upload = deferred<{ mediaAssetId: string; publicUrl: string }>();
    uploadMock.mockReturnValueOnce(upload.promise);
    const confirmed = vi.fn();
    function LegacyHarness({ userId }: { userId: string }) {
      result = useProfileMediaUpload(userId, `https://cdn/${userId}-avatar.jpg`, null, confirmed);
      return null;
    }
    await act(async () => { renderer = TestRenderer.create(<LegacyHarness userId="user-a" />); });

    let picking!: Promise<void>;
    act(() => { picking = result.pickAvatar(); });
    await waitFor(() => uploadMock.mock.calls.length > 0);
    await act(async () => {
      setAccountScope('user-b');
      renderer!.update(<LegacyHarness userId="user-b" />);
    });
    upload.resolve({ mediaAssetId: 'asset-from-a', publicUrl: 'https://cdn/a-avatar.jpg' });
    await act(async () => { await picking; });

    expect(patchProfileMock).not.toHaveBeenCalled();
    expect(confirmed).not.toHaveBeenCalled();
    expect(avatarUserWriteMock).not.toHaveBeenCalled();
    expect(globalAvatarWriteMock).not.toHaveBeenCalled();
    expect(result.avatar.confirmedRemote).toBe('https://cdn/user-b-avatar.jpg');
  });

});
