/**
 * The look action domain, wired end to end: the offer a person is shown, the
 * work the row does, and where the sheet is when either happens.
 *
 * The plan (`publishedVideoSave`) and the device service
 * (`services/publishedMediaSave`) run for real here; only the native primitives
 * are replaced. That is deliberate — the point of this file is that the row and
 * the action are decided by the same rules, which only holds if both are the
 * ones the app uses.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

const hoisted = vi.hoisted(() => {
  const navigate = vi.fn();
  const goBack = vi.fn();
  return {
    navigate,
    goBack,
    haptic: { light: vi.fn(), medium: vi.fn(), selection: vi.fn() },
    show: vi.fn(),
    analytics: { share: vi.fn(), profileVisit: vi.fn() },
    deleteLookOnApi: vi.fn(),
    repostLookOnApi: vi.fn(),
    captureException: vi.fn(),
    device: {
      cacheDirectory: 'file:///cache/' as string | null,
      downloadAsync: vi.fn(),
      requestPermissionsAsync: vi.fn(),
      saveToLibraryAsync: vi.fn(),
    },
  };
});

vi.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: hoisted.navigate, goBack: hoisted.goBack }),
}));
vi.mock('../useHaptic', () => ({ useHaptic: () => hoisted.haptic }));
vi.mock('../../context/ToastContext', () => ({ useToast: () => ({ show: hoisted.show }) }));
vi.mock('../useAnalyticsEvent', () => ({ useAnalyticsEvent: () => hoisted.analytics }));
vi.mock('../../services/looksApi', () => ({
  deleteLookOnApi: (...args: unknown[]) => hoisted.deleteLookOnApi(...args),
  repostLookOnApi: (...args: unknown[]) => hoisted.repostLookOnApi(...args),
}));
vi.mock('../../platform/monitoring', () => ({ Sentry: { captureException: hoisted.captureException } }));
vi.mock('expo-file-system/legacy', () => ({
  get cacheDirectory() { return hoisted.device.cacheDirectory; },
  downloadAsync: (...args: unknown[]) => hoisted.device.downloadAsync(...args),
}));
vi.mock('expo-media-library/legacy', () => ({
  requestPermissionsAsync: (...args: unknown[]) => hoisted.device.requestPermissionsAsync(...args),
  saveToLibraryAsync: (...args: unknown[]) => hoisted.device.saveToLibraryAsync(...args),
}));
// The messages this file asserts on are the ones the app shows, so they are read
// from the English bundle rather than expected from memory. A toast whose key is
// not in the bundle would reach a person as a key, and fails here.
vi.mock('../../i18n/useAppTranslation', async () => {
  const { appTranslationWithEnglish } = await import('../../__tests__/helpers/englishCopy');
  return appTranslationWithEnglish();
});

import { useLookDetailActions } from './useLookDetailActions';
import type { LookApiItem } from '../../services/looksApi';

const PLAYLIST = 'https://cdn.example.com/renders/look-1/index.m3u8';
const PROGRESSIVE = 'https://cdn.example.com/renders/look-1/progressive.mp4';

function look(overrides: Partial<LookApiItem> = {}): LookApiItem {
  return {
    id: 'look-1', creatorId: 'user-1',
    creator: { id: 'user-1', username: null, avatar: null },
    title: '', caption: '',
    mediaUrl: PLAYLIST, mediaType: 'video', downloadUrl: PROGRESSIVE,
    visibility: 'public', status: 'published',
    createdAt: '2026-10-14T00:00:00.000Z',
    tags: [], likeCount: 0, commentCount: 0, saveCount: 0,
    likedByViewer: false, savedByViewer: false,
    ...overrides,
  } as LookApiItem;
}

type Props = Parameters<typeof useLookDetailActions>[0];
type Result = ReturnType<typeof useLookDetailActions>;

/** Props are closed over, not passed as component props — the shape measured to
 *  behave against these hooks in this harness. */
function renderActions(props: Props) {
  const result = { current: undefined as unknown as Result };
  function TestComponent() {
    result.current = useLookDetailActions(props);
    return null;
  }
  let renderer: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(React.createElement(TestComponent)); });
  return { result, unmount: () => act(() => { renderer.unmount(); }) };
}

function allowDevice() {
  hoisted.device.cacheDirectory = 'file:///cache/';
  hoisted.device.requestPermissionsAsync.mockResolvedValue({ granted: true });
  hoisted.device.saveToLibraryAsync.mockResolvedValue(undefined);
}

/** A download the test decides when to end. */
function controllableDownload() {
  let finish: (value: { uri: string }) => void = () => {};
  hoisted.device.downloadAsync.mockImplementation(
    (_uri: string, destination: string) => new Promise((resolve) => {
      finish = () => resolve({ uri: destination });
    }),
  );
  return () => finish({ uri: 'file:///cache/done' });
}

const nextTick = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  for (const mock of [
    hoisted.navigate, hoisted.goBack, hoisted.haptic.light, hoisted.haptic.medium,
    hoisted.show, hoisted.analytics.share, hoisted.deleteLookOnApi, hoisted.repostLookOnApi,
    hoisted.captureException, hoisted.device.downloadAsync, hoisted.device.requestPermissionsAsync,
    hoisted.device.saveToLibraryAsync,
  ]) mock.mockReset();
  allowDevice();
  hoisted.device.downloadAsync.mockImplementation(async (_uri: string, destination: string) => ({ uri: destination }));
});

function ownerActions(overrides: Partial<LookApiItem> = {}) {
  return renderActions({ look: look(overrides), isOwner: true, currentUserId: 'user-1' });
}

describe('the offer', () => {
  it('is present for the owner of a video whose published file exists', () => {
    const { result } = ownerActions();
    expect(result.current.canSaveVideo).toBe(true);
  });

  it('is absent when only a playlist was published, for a still, or for someone else’s Look', () => {
    expect(ownerActions({ downloadUrl: null }).result.current.canSaveVideo).toBe(false);
    expect(ownerActions({ downloadUrl: PLAYLIST }).result.current.canSaveVideo).toBe(false);
    expect(ownerActions({ mediaType: 'image' }).result.current.canSaveVideo).toBe(false);
    expect(renderActions({ look: look(), isOwner: false, currentUserId: 'user-2' }).result.current.canSaveVideo).toBe(false);
  });

  it('asks nothing of the device before the row is pressed', () => {
    ownerActions();
    expect(hoisted.device.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(hoisted.device.downloadAsync).not.toHaveBeenCalled();
  });
});

describe('saving the creator’s own video', () => {
  it('keeps the sheet open while the file is fetched and closes it with the outcome', async () => {
    const finishDownload = controllableDownload();
    const { result } = ownerActions();

    act(() => { result.current.openOverflow(); });
    expect(result.current.overflowVisible).toBe(true);

    let inFlight: Promise<void> = Promise.resolve();
    await act(async () => {
      inFlight = result.current.handleSaveVideo();
      await nextTick();
    });
    // The download is still in the air. The row carrying "Saving…" is on screen.
    expect(result.current.saveVideoBusy).toBe(true);
    expect(result.current.overflowVisible).toBe(true);
    expect(hoisted.show).not.toHaveBeenCalled();

    await act(async () => {
      finishDownload();
      await inFlight;
    });

    expect(result.current.saveVideoBusy).toBe(false);
    // The sheet is gone when the work settles: the toast lives below a native
    // Modal, so announcing the outcome behind the sheet would announce nothing.
    expect(result.current.overflowVisible).toBe(false);
    expect(hoisted.show).toHaveBeenCalledWith('Saved to camera roll', 'success');
    expect(hoisted.haptic.light).toHaveBeenCalled();
    expect(hoisted.haptic.medium).toHaveBeenCalled();
  });

  it('downloads the file the backend published for downloads, not the ladder it published for playback', async () => {
    const { result } = ownerActions({ mediaUrl: `${PLAYLIST}?token=abc`, downloadUrl: PROGRESSIVE });
    await act(async () => { await result.current.handleSaveVideo(); });

    expect(hoisted.device.downloadAsync.mock.calls[0][0]).toBe(PROGRESSIVE);
    expect(hoisted.device.downloadAsync.mock.calls[0][1]).toBe('file:///cache/thryft-look-look-1.mp4');
    expect(hoisted.device.saveToLibraryAsync).toHaveBeenCalledWith('file:///cache/thryft-look-look-1.mp4');
  });

  it('names the cache file after the container that was published', async () => {
    const { result } = ownerActions({ downloadUrl: 'https://cdn.example.com/uploads/original.mov' });
    await act(async () => { await result.current.handleSaveVideo(); });
    expect(String(hoisted.device.downloadAsync.mock.calls[0][1])).toMatch(/\.mov$/);
  });

  it('does not start a second save while one is running', async () => {
    const finishDownload = controllableDownload();
    const { result } = ownerActions();

    let inFlight: Promise<void> = Promise.resolve();
    await act(async () => {
      inFlight = result.current.handleSaveVideo();
      result.current.handleSaveVideo(); // pressed again while "Saving…" is showing
      await nextTick();
    });
    await act(async () => {
      finishDownload();
      await inFlight;
    });

    expect(hoisted.device.downloadAsync).toHaveBeenCalledTimes(1);
    expect(hoisted.show).toHaveBeenCalledTimes(1);
  });

  it('says what happened when photo access was refused', async () => {
    hoisted.device.requestPermissionsAsync.mockResolvedValue({ granted: false });
    const { result } = ownerActions();
    await act(async () => { await result.current.handleSaveVideo(); });

    expect(hoisted.show).toHaveBeenCalledWith('Allow photo access to save', 'info');
    expect(hoisted.device.saveToLibraryAsync).not.toHaveBeenCalled();
    expect(result.current.saveVideoBusy).toBe(false);
  });

  it('reports a failed download as a failure and tells the monitor what it saw', async () => {
    hoisted.device.downloadAsync.mockRejectedValue(new Error('404 from cdn'));
    const { result } = ownerActions();
    await act(async () => { await result.current.handleSaveVideo(); });

    expect(hoisted.show).toHaveBeenCalledWith('Could not save this video', 'error');
    expect(hoisted.captureException).toHaveBeenCalled();
    expect(String(hoisted.captureException.mock.calls[0][0])).toContain('download_failed');
    expect(result.current.saveVideoBusy).toBe(false);
  });

  it('does nothing, and says nothing, for a save it never offered', async () => {
    const { result } = ownerActions({ downloadUrl: null });
    act(() => { result.current.openOverflow(); });
    await act(async () => { await result.current.handleSaveVideo(); });

    expect(hoisted.device.downloadAsync).not.toHaveBeenCalled();
    expect(hoisted.show).not.toHaveBeenCalled();
    // Nothing happened, so nothing was taken away: the sheet is as it was.
    expect(result.current.overflowVisible).toBe(true);
  });
});

describe('the sheet that carries these rows', () => {
  it('stays open while a repost runs and closes when its result is known', async () => {
    let finishRepost: (value: { ok: boolean }) => void = () => {};
    hoisted.repostLookOnApi.mockImplementation(() => new Promise((resolve) => {
      finishRepost = resolve;
    }));
    const { result } = renderActions({
      look: look({ creatorId: 'other-user' }), isOwner: false, currentUserId: 'user-2' });

    act(() => { result.current.openOverflow(); });
    let inFlight: Promise<void> = Promise.resolve();
    await act(async () => {
      inFlight = result.current.handleRepost();
      result.current.handleRepost(); // pressed again while "Reposting…" is showing
      await nextTick();
    });
    // The row in the sheet reads "Reposting…" — that has to be visible to mean
    // anything, so the sheet stays open while the request is in flight.
    expect(result.current.repostBusy).toBe(true);
    expect(result.current.overflowVisible).toBe(true);

    await act(async () => {
      finishRepost({ ok: true });
      await inFlight;
    });
    expect(result.current.repostBusy).toBe(false);
    expect(result.current.overflowVisible).toBe(false);
    expect(hoisted.show).toHaveBeenCalledWith('Reposted to your profile', 'success');
    // Only one request went out for two presses: the gate is a ref, not the
    // busy state, which two presses in one batch would both read as false.
    expect(hoisted.repostLookOnApi).toHaveBeenCalledTimes(1);
  });
});

describe('the offer follows the media on screen', () => {
  const SLIDE_PLAYLIST = 'https://cdn.example.com/renders/look-1/slide-2/index.m3u8';
  const SLIDE_FILE = 'https://cdn.example.com/renders/look-1/slide-2/progressive.mp4';
  const SLIDE_STILL = 'https://cdn.example.com/uploads/look-1/slide-3.jpg';
  const onSlide = (mediaType: 'video' | 'image', mediaUrl: string, downloadUrl: string | null) => ({
    activeMediaSource: { mediaType, mediaUrl, downloadUrl },
  });

  it('offers a save for the video being watched even when the Look itself is a still', () => {
    const { result } = renderActions({
      look: look({ mediaType: 'image', mediaUrl: SLIDE_STILL, downloadUrl: null }),
      isOwner: true,
      currentUserId: 'user-1',
      ...onSlide('video', SLIDE_PLAYLIST, SLIDE_FILE),
    });
    expect(result.current.canSaveVideo).toBe(true);
  });

  it('offers nothing when the media on screen is a still, whatever the Look was', () => {
    const { result } = renderActions({
      look: look(),
      isOwner: true,
      currentUserId: 'user-1',
      ...onSlide('image', SLIDE_STILL, null),
    });
    expect(result.current.canSaveVideo).toBe(false);
  });

  it('saves the file of the slide being watched, not the file of slide one', async () => {
    const { result } = renderActions({
      look: look(),
      isOwner: true,
      currentUserId: 'user-1',
      ...onSlide('video', SLIDE_PLAYLIST, SLIDE_FILE),
    });
    await act(async () => { await result.current.handleSaveVideo(); });
    expect(hoisted.device.downloadAsync.mock.calls[0]?.[0]).toBe(SLIDE_FILE);
    expect(hoisted.show).toHaveBeenCalledWith('Saved to camera roll', 'success');
  });

  it('refuses a slide that has no published file for the named reason', () => {
    const { result } = renderActions({
      look: look(),
      isOwner: true,
      currentUserId: 'user-1',
      // A slide whose only rendition is the HLS ladder: nothing to keep.
      ...onSlide('video', SLIDE_PLAYLIST, SLIDE_PLAYLIST),
    });
    expect(result.current.canSaveVideo).toBe(false);
  });

  it('still plans for the Look when the hero is an authored composition', () => {
    const composed = renderActions({ look: look(), isOwner: true, currentUserId: 'user-1' });
    expect(composed.result.current.canSaveVideo).toBe(true);
    const playlistOnly = renderActions({
      look: look({ downloadUrl: null }),
      isOwner: true,
      currentUserId: 'user-1',
      activeMediaSource: null,
    });
    expect(playlistOnly.result.current.canSaveVideo).toBe(false);
  });
});
