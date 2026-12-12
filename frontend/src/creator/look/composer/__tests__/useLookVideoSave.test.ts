/**
 * useLookVideoSave tests — the states a person can act on while an edited
 * clip is being written to their device, and the outcomes that are stated as
 * what actually happened.
 *
 * The export service and the media library are mocked: what is under test is
 * the session (offer, progress, stop, terminal state, copy), not whether this
 * machine has an encoder. The native side's own behaviour — verified output,
 * a cancelled job that discards its file — is tested in the Android module.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

// ── Mocks ───────────────────────────────────────────────────────────
const describeSupportMock = vi.fn();
const prepareSaveMock = vi.fn();
const startPreparedMock = vi.fn();
const startSaveMock = vi.fn();
const saveToLibraryMock = vi.fn();
const requestPermissionMock = vi.fn();

vi.mock('../../../export/mediaExportService', () => ({
  describeOnDeviceVideoSave: (...args: unknown[]) => describeSupportMock(...args),
  prepareOnDeviceVideoSave: (...args: unknown[]) => prepareSaveMock(...args),
  startPreparedVideoSave: (...args: unknown[]) => startPreparedMock(...args),
  startOnDeviceVideoSave: (...args: unknown[]) => startSaveMock(...args),
}));

vi.mock('expo-media-library/legacy', () => ({
  requestPermissionsAsync: (...args: unknown[]) => requestPermissionMock(...args),
  saveToLibraryAsync: (...args: unknown[]) => saveToLibraryMock(...args),
}));

import {
  useLookVideoSave,
  videoSaveFailureCopy,
  type LookVideoSaveResult,
} from '../useLookVideoSave';
import type { CreatorDocument, CreatorPage } from '../../../core/projectStore/composition';

/**
 * Render the hook under test.
 *
 * It takes the props as a closed-over value rather than as component props.
 * The house `renderHook` shape (props through `<TestComponent hookProps={…}>`)
 * was measured here against this hook and stalled: an async `act` scope that
 * started a save never resolved, so the states between the tap and the file
 * could not be observed at all. Closing over the props is the same render for
 * a hook that only reads its arguments, and it behaves.
 */
function renderSaveHook(props: Props) {
  const result = { current: undefined as unknown as LookVideoSaveResult };
  const renders: { state: { status: string; progress: number } }[] = [];
  function TestComponent() {
    result.current = useLookVideoSave(props);
    renders.push(result.current);
    return null;
  }
  let testRenderer: TestRenderer.ReactTestRenderer;
  act(() => {
    testRenderer = TestRenderer.create(React.createElement(TestComponent));
  });
  return {
    result,
    /** Every state the component actually rendered — what a screen would show. */
    renders,
    unmount: () => act(() => { testRenderer.unmount(); }),
    /** Unmount inside an act scope the test is already holding open. */
    detachInsideAct: () => { testRenderer.unmount(); },
  };
}

// ── Fixtures ────────────────────────────────────────────────────────
const document = {
  id: 'doc_1', type: 'look', version: 1,
  canvas: { aspectRatio: 9 / 16, background: { type: 'color', value: 'transparent' } },
  pages: [{ id: 'page_1', layers: [] }],
  metadata: {}, updatedAt: '2026-10-14T00:00:00.000Z',
} as unknown as CreatorDocument;

const page = { id: 'page_1', layers: [] } as CreatorPage;

/** The hook's own prop shape, so the fixture can't drift from what it tests. */
type Props = Parameters<typeof useLookVideoSave>[0];

function setup(overrides: Partial<Props> = {}, supported = true) {
  const haptic = { light: vi.fn(), medium: vi.fn(), heavy: vi.fn() };
  const showMock = vi.fn();
  const show = showMock as unknown as Props['show'];
  const settled = vi.fn();
  const props: Props = { document, page, haptic, show, onSettled: settled, ...overrides };
  describeSupportMock.mockReturnValue(supported
    ? { supported: true }
    : { supported: false, block: { kind: 'composition', cause: 'video_edit_unsupported' } });
  const view = renderSaveHook(props);
  // The mock, not the adapted prop, so assertions see the calls the hook made.
  return { view, haptic, show: showMock, settled };
}

beforeEach(() => {
  describeSupportMock.mockReset();
  prepareSaveMock.mockReset();
  startPreparedMock.mockReset();
  startSaveMock.mockReset();
  saveToLibraryMock.mockReset();
  requestPermissionMock.mockReset();
  requestPermissionMock.mockResolvedValue({ granted: true });
  saveToLibraryMock.mockResolvedValue(undefined);
});

afterEach(() => {
  // `restoreAllMocks` is not used here on purpose: it rewires the
  // implementations these module mocks close over, and a stub that resolves
  // into nothing makes a save hang. Each `beforeEach` resets what it owns.
});

describe('the offer', () => {
  it('is only present when the pipeline has already accepted this frame', () => {
    const { view } = setup({}, false);
    expect(view.result.current.canSaveVideo).toBe(false);
  });

  it('asks nothing of the device before it is shown', () => {
    const { view } = setup();
    expect(view.result.current.canSaveVideo).toBe(true);
    expect(startSaveMock).not.toHaveBeenCalled();
  });

  it('refuses to start a save it did not offer', async () => {
    const { view, show } = setup({}, false);
    await act(async () => { await view.result.current.start(); });
    expect(startSaveMock).not.toHaveBeenCalled();
    expect(show).not.toHaveBeenCalled();
    expect(view.result.current.state).toEqual({ status: 'idle', progress: 0 });
  });
});

/**
 * Each save below is driven through two `act` scopes, written out in the test.
 *
 * The first scope starts the save and closes while the job is still running.
 * React flushes what a scope scheduled when the scope ends, so the render list
 * and `result.current` show `idle → saving(progress)` — the sequence a screen
 * would actually show, which is the part an interface has to get right. The
 * second scope ends the job and lets the hook reach its terminal state.
 *
 * The scopes are inline rather than factored into a helper because of what
 * was measured here: the identical code as `await act(...)` inside an awaited
 * helper stalled until timeout in every case, and completed in a few
 * milliseconds written in the test body. Shape chosen by measurement.
 */
const nextTick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('a save that finishes', () => {
  const file = { uri: 'file:///out.mp4', width: 1080, height: 1920, sizeBytes: 2048 };

  function encodeThatReports(progress: number) {
    let resolveEncode: (r: unknown) => void = () => {};
    startSaveMock.mockImplementation((_doc: unknown, _page: unknown, options: { onProgress: (p: number) => void }) => {
      options.onProgress(progress);
      return {
        promise: new Promise((resolve) => { resolveEncode = resolve; }),
        cancel: vi.fn(),
        jobId: 'job',
      };
    });
    return () => resolveEncode(file);
  }

  it('holds the real progress while the save runs and saves the verified file', async () => {
    const finish = encodeThatReports(0.37);
    const { view, show, haptic } = setup();

    let inFlight: Promise<void> = Promise.resolve();
    await act(async () => {
      inFlight = view.result.current.start();
      await nextTick();
    });
    expect(view.result.current.state).toEqual({ status: 'saving', progress: 0.37 });
    expect(view.renders).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ state: { status: 'saving', progress: 0.37 } }),
      ]),
    );

    await act(async () => {
      finish();
      await inFlight;
    });

    expect(saveToLibraryMock).toHaveBeenCalledWith('file:///out.mp4');
    expect(show).toHaveBeenCalledWith('Saved to camera roll', 'success');
    expect(haptic.light).toHaveBeenCalled();
    expect(haptic.medium).toHaveBeenCalled();
    expect(view.result.current.state).toEqual({ status: 'idle', progress: 0 });
  });

  it('does not show progress that arrives after the save ended', async () => {
    let lateProgress: ((p: number) => void) | undefined;
    let resolveEncode: (r: unknown) => void = () => {};
    startSaveMock.mockImplementation((_doc: unknown, _page: unknown, options: { onProgress: (p: number) => void }) => {
      options.onProgress(0.3);
      lateProgress = options.onProgress;
      return {
        promise: new Promise((resolve) => { resolveEncode = resolve; }),
        cancel: vi.fn(),
        jobId: 'job',
      };
    });

    const { view } = setup();
    let inFlight: Promise<void> = Promise.resolve();
    await act(async () => {
      inFlight = view.result.current.start();
      await nextTick();
    });
    expect(view.result.current.state).toEqual({ status: 'saving', progress: 0.3 });

    await act(async () => {
      resolveEncode(file);
      await inFlight;
    });
    expect(view.result.current.state).toEqual({ status: 'idle', progress: 0 });

    // A straggling progress report from a finished job cannot put the save
    // back on screen: it would offer a Stop for work that is already done.
    const rendersBefore = view.renders.length;
    lateProgress?.(0.9);
    await act(async () => { await nextTick(); });
    expect(view.result.current.state).toEqual({ status: 'idle', progress: 0 });
    for (const render of view.renders.slice(rendersBefore)) {
      expect(render.state).toEqual({ status: 'idle', progress: 0 });
    }
  });

  it('shows the Photos handoff while a verified output is being saved', async () => {
    const finish = encodeThatReports(0.8);
    let finishPhotos: () => void = () => {};
    saveToLibraryMock.mockImplementation(() => new Promise<void>((resolve) => { finishPhotos = resolve; }));
    const { view, show } = setup();
    let inFlight: Promise<void> = Promise.resolve();
    await act(async () => {
      inFlight = view.result.current.start();
      await nextTick();
    });
    await act(async () => {
      finish();
      await nextTick();
    });
    expect(view.result.current.state).toEqual({ status: 'savingToPhotos', progress: 1 });
    expect(show).not.toHaveBeenCalled();
    await act(async () => {
      view.result.current.stop();
      finishPhotos();
      await inFlight;
    });
    expect(saveToLibraryMock).toHaveBeenCalledOnce();
    expect(show).toHaveBeenCalledWith('Saved to camera roll', 'success');
  });
});

describe('a save that is stopped', () => {
  /** Models the pipeline's own rule: cancelling rejects the job with
   *  `cancelled`, and its output file is discarded. */
  function cancellableEncode() {
    let rejectEncode: (e: unknown) => void = () => {};
    const cancel = vi.fn(() => rejectEncode({ type: 'cancelled' }));
    startSaveMock.mockImplementation(() => ({
      promise: new Promise((_resolve, reject) => { rejectEncode = reject; }),
      cancel,
      jobId: 'job',
    }));
    return cancel;
  }

  it('reaches the running encode and does not deliver the file', async () => {
    const cancel = cancellableEncode();
    const { view, show } = setup();

    let inFlight: Promise<void> = Promise.resolve();
    await act(async () => {
      inFlight = view.result.current.start();
      await nextTick();
    });
    expect(view.result.current.state.status).toBe('saving');

    await act(async () => {
      view.result.current.stop();
      await inFlight;
    });

    expect(cancel).toHaveBeenCalled();
    expect(saveToLibraryMock).not.toHaveBeenCalled();
    // The pipeline reports the stop back; the button never declares the outcome.
    expect(show).toHaveBeenCalledWith('Video save stopped', 'info');
    expect(view.result.current.state).toEqual({ status: 'idle', progress: 0 });
  });

  it('stops a save the person left the screen for', async () => {
    const cancel = cancellableEncode();
    const { view } = setup();

    let inFlight: Promise<void> = Promise.resolve();
    await act(async () => {
      inFlight = view.result.current.start();
      await nextTick();
    });
    expect(view.result.current.state.status).toBe('saving');

    act(() => { view.unmount(); });
    await act(async () => { await inFlight; });

    expect(cancel).toHaveBeenCalled();
    expect(saveToLibraryMock).not.toHaveBeenCalled();
  });

  it('does not add a verified file to Photos when Stop beats the encoder response', async () => {
    let finishEncode: (file: unknown) => void = () => {};
    const cancel = vi.fn();
    startSaveMock.mockImplementation(() => ({
      promise: new Promise((resolve) => { finishEncode = resolve; }),
      cancel,
      jobId: 'job',
    }));
    const { view, show } = setup();
    let inFlight: Promise<void> = Promise.resolve();
    await act(async () => {
      inFlight = view.result.current.start();
      await nextTick();
    });
    act(() => { view.result.current.stop(); });
    expect(view.result.current.state.status).toBe('stopping');
    await act(async () => {
      finishEncode({ uri: 'file:///late.mp4', width: 1080, height: 1920, sizeBytes: 2048 });
      await inFlight;
    });
    expect(cancel).toHaveBeenCalledOnce();
    expect(saveToLibraryMock).not.toHaveBeenCalled();
    expect(show).toHaveBeenCalledWith('Video save stopped', 'info');
  });
});

describe('a save that could not happen', () => {
  it('asks for photo access before it starts the encode', async () => {
    requestPermissionMock.mockResolvedValue({ granted: false });
    const { view, show } = setup();
    await act(async () => { await view.result.current.start(); });
    expect(startSaveMock).not.toHaveBeenCalled();
    expect(saveToLibraryMock).not.toHaveBeenCalled();
    expect(show).toHaveBeenCalledWith('Allow photo access to save', 'info');
  });

  it('reports a device refusal as a device refusal', async () => {
    startSaveMock.mockImplementation(() => ({
      promise: Promise.reject({ type: 'unsupported', reason: 'codec_unavailable', message: 'no decoder' }),
      cancel: vi.fn(),
      jobId: 'job',
    }));
    const { view, show } = setup();
    await act(async () => { await view.result.current.start(); });
    expect(show).toHaveBeenCalledWith('This device has no decoder for that video format.', 'info');
    expect(view.result.current.state).toEqual({ status: 'idle', progress: 0 });
  });

  it('points an edit it cannot express at the render that can', async () => {
    startSaveMock.mockImplementation(() => ({
      promise: Promise.reject({ type: 'not_supported', cause: 'video_edit_unsupported' }),
      cancel: vi.fn(),
      jobId: 'job',
    }));
    const { view, show } = setup();
    await act(async () => { await view.result.current.start(); });
    const [message, tone] = show.mock.calls[0]!;
    expect(tone).toBe('info');
    expect(String(message)).toContain('publish');
  });
});

describe('what each refusal says', () => {
  // Resolves defaultValue so the copy assertions still see English.
  const translate = ((key: string, opts?: { defaultValue?: string }) => opts?.defaultValue ?? key) as never;

  const cases = [
    [{ type: 'cancelled' }, 'Video save stopped'],
    [{ type: 'unsupported' }, 'not available in this build'],
    [{ type: 'unsupported', reason: 'codec_unavailable' }, 'no decoder for that video format'],
    [{ type: 'unsupported', reason: 'decoder_resolution_unavailable' }, 'cannot decode a clip at that size'],
    [{ type: 'unsupported', reason: 'encoder_unavailable' }, 'no encoder for that video format'],
    [{ type: 'not_supported', cause: 'audio_edit_unsupported' }, 'full render'],
    [{ type: 'not_supported', cause: 'video_edit_unsupported' }, 'full render'],
    [{ type: 'not_supported', cause: 'media_source_remote' }, 'not stored on this device'],
    [{ type: 'not_supported', cause: 'overlay_render_failed' }, 'cannot burn in'],
    [{ type: 'not_supported', cause: 'media_masked' }, 'masked clip'],
    [{ type: 'render_failed', message: 'ffmpeg said no' }, 'Could not save this video'],
    [{ type: 'invalid_input', message: 'bad trim' }, 'Could not save this video'],
  ] as const;

  it.each(cases)('names %o as %s', (error, expected) => {
    const copy = videoSaveFailureCopy(error as never, translate);
    expect(copy.message).toContain(expected);
    expect(copy.message.length).toBeGreaterThan(10);
  });

  it('does not use one message for two different refusals', () => {
    const messages = new Set([
      videoSaveFailureCopy({ type: 'unsupported', reason: 'codec_unavailable' }, translate).message,
      videoSaveFailureCopy({ type: 'unsupported', reason: 'encoder_unavailable' }, translate).message,
      videoSaveFailureCopy({ type: 'not_supported', cause: 'media_source_remote' }, translate).message,
      videoSaveFailureCopy({ type: 'not_supported', cause: 'video_edit_unsupported' }, translate).message,
    ]);
    expect(messages.size).toBe(4);
  });
});

/**
 * `onSettled` is how the surface carrying the progress gets out of the way.
 * The row inside the overflow sheet is where progress is visible, so the sheet
 * has to stay open while the encode runs — and a toast lives in the app tree
 * while a native Modal presents above it, so the sheet must close once the
 * work has an outcome or nobody reads that outcome. Both halves are the hook's
 * to guarantee, because it is the only thing that knows when a save ended.
 */
describe('the surface showing the save is told when it ends', () => {
  it('settles a save that produced a file', async () => {
    const file = { uri: 'file:///out.mp4' };
    startSaveMock.mockImplementation(() => ({
      promise: Promise.resolve(file), cancel: vi.fn(), jobId: 'job',
    }));
    const { view, settled } = setup();
    await act(async () => { await view.result.current.start(); });

    expect(settled).toHaveBeenCalledTimes(1);
  });

  it('settles a save that was stopped', async () => {
    let rejectEncode: (e: unknown) => void = () => {};
    startSaveMock.mockImplementation(() => ({
      promise: new Promise((_resolve, reject) => { rejectEncode = reject; }),
      cancel: vi.fn(() => rejectEncode({ type: 'cancelled' })),
      jobId: 'job',
    }));
    const { view, settled } = setup();

    let inFlight: Promise<void> = Promise.resolve();
    await act(async () => {
      inFlight = view.result.current.start();
      await nextTick();
    });
    expect(settled).not.toHaveBeenCalled(); // still running: the sheet still shows it

    await act(async () => {
      view.result.current.stop();
      await inFlight;
    });
    expect(settled).toHaveBeenCalledTimes(1);
  });

  it('settles a save the device refused', async () => {
    startSaveMock.mockImplementation(() => ({
      promise: Promise.reject({ type: 'unsupported', reason: 'encoder_unavailable' }),
      cancel: vi.fn(),
      jobId: 'job',
    }));
    const { view, settled } = setup();
    await act(async () => { await view.result.current.start(); });
    expect(settled).toHaveBeenCalledTimes(1);
  });

  it('settles a save that never got photo access', async () => {
    requestPermissionMock.mockResolvedValue({ granted: false });
    const { view, settled } = setup();
    await act(async () => { await view.result.current.start(); });
    expect(settled).toHaveBeenCalledTimes(1);
  });

  it('settles a save the person left the screen for', async () => {
    let rejectEncode: (e: unknown) => void = () => {};
    startSaveMock.mockImplementation(() => ({
      promise: new Promise((_resolve, reject) => { rejectEncode = reject; }),
      cancel: vi.fn(() => rejectEncode({ type: 'cancelled' })),
      jobId: 'job',
    }));
    const { view, settled } = setup();

    let inFlight: Promise<void> = Promise.resolve();
    await act(async () => {
      inFlight = view.result.current.start();
      await nextTick();
    });
    act(() => { view.unmount(); });
    await act(async () => { await inFlight; });

    expect(settled).toHaveBeenCalledTimes(1);
  });

  it('settles exactly once per save', async () => {
    startSaveMock.mockImplementation(() => ({
      promise: Promise.resolve({ uri: 'file:///out.mp4' }), cancel: vi.fn(), jobId: 'job',
    }));
    const { view, settled } = setup();
    await act(async () => { await view.result.current.start(); });
    expect(settled).toHaveBeenCalledTimes(1);
  });

  it('says nothing when no save happened', async () => {
    const { view, settled } = setup({}, false);
    await act(async () => { await view.result.current.start(); });
    expect(settled).not.toHaveBeenCalled();
  });
});


// ── G7 export quality ────────────────────────────────────────────────
// The 'feed' | 'hd' tier is a real contract: it selects a different
// intent in mediaExportService. These tests pin the two places it can
// silently go wrong — a warm-up prepared at one tier being spent on a
// save at another, and a start closure holding a stale tier.

/** Same render as renderSaveHook, but props live in a box the test can
 *  swap — a quality change is a prop change, and the hook must see it. */
function renderSaveHookMutable(props0: Props) {
  const box = { current: props0 };
  const result = { current: undefined as unknown as LookVideoSaveResult };
  function TestComponent() {
    result.current = useLookVideoSave(box.current);
    return null;
  }
  let testRenderer: TestRenderer.ReactTestRenderer;
  act(() => {
    testRenderer = TestRenderer.create(React.createElement(TestComponent));
  });
  return {
    result,
    update: (next: Props) =>
      act(() => { box.current = next; testRenderer.update(React.createElement(TestComponent)); }),
  };
}

describe('export quality', () => {
  const file = { uri: 'file:///out.mp4', width: 1920, height: 1080, sizeBytes: 4096 };
  const preparedOk = { ok: true as const, prepared: { jobId: 'job', request: {} } };

  function qualityProps(overrides: Partial<Props> = {}): Props {
    return {
      document, page,
      haptic: { light: vi.fn(), medium: vi.fn() },
      show: vi.fn() as unknown as Props['show'],
      onSettled: vi.fn(),
      ...overrides,
    };
  }

  beforeEach(() => {
    describeSupportMock.mockReturnValue({ supported: true });
    prepareSaveMock.mockResolvedValue(preparedOk);
    startPreparedMock.mockReturnValue({
      promise: Promise.resolve(file), cancel: vi.fn(), jobId: 'job',
    });
    startSaveMock.mockReturnValue({
      promise: Promise.resolve(file), cancel: vi.fn(), jobId: 'job',
    });
  });

  it('prepares the warm-up at the chosen tier', async () => {
    const { view } = setup({ quality: 'hd' });
    await act(async () => {
      view.result.current.warmUp();
      await nextTick();
    });
    expect(prepareSaveMock).toHaveBeenCalledWith(
      document, 'page_1',
      expect.objectContaining({ quality: 'hd' }),
    );
  });

  it('does not re-prepare while the same tier stays selected', async () => {
    const { view } = setup({ quality: 'hd' });
    await act(async () => {
      view.result.current.warmUp();
      view.result.current.warmUp();
      await nextTick();
    });
    expect(prepareSaveMock).toHaveBeenCalledTimes(1);
  });

  it('re-prepares when the tier changes under an open surface', async () => {
    const props = qualityProps({ quality: 'feed' });
    const { result, update } = renderSaveHookMutable(props);
    await act(async () => {
      result.current.warmUp();
      await nextTick();
    });
    expect(prepareSaveMock).toHaveBeenCalledTimes(1);
    expect(prepareSaveMock).toHaveBeenLastCalledWith(
      document, 'page_1',
      expect.objectContaining({ quality: 'feed' }),
    );

    update(qualityProps({ quality: 'hd' }));
    await act(async () => {
      result.current.warmUp();
      await nextTick();
    });
    expect(prepareSaveMock).toHaveBeenCalledTimes(2);
    expect(prepareSaveMock).toHaveBeenLastCalledWith(
      document, 'page_1',
      expect.objectContaining({ quality: 'hd' }),
    );
  });

  it('commits a warmed prepare when the tier still matches', async () => {
    const { view } = setup({ quality: 'hd' });
    await act(async () => {
      view.result.current.warmUp();
      await nextTick();
      await nextTick();
    });
    await act(async () => {
      await view.result.current.start();
    });
    expect(startPreparedMock).toHaveBeenCalledTimes(1);
    expect(startSaveMock).not.toHaveBeenCalled();
    expect(saveToLibraryMock).toHaveBeenCalledWith('file:///out.mp4');
  });

  it('never spends a feed-tier warm-up on an hd save', async () => {
    const props = qualityProps({ quality: 'feed' });
    const { result, update } = renderSaveHookMutable(props);
    await act(async () => {
      result.current.warmUp();
      await nextTick();
      await nextTick();
    });
    expect(prepareSaveMock).toHaveBeenCalledTimes(1);

    update(qualityProps({ quality: 'hd' }));
    await act(async () => {
      await result.current.start();
    });
    // The stale 'feed' prepare is not consumed: the save composes its own
    // prepare+start at 'hd' rather than silently encoding the old tier.
    expect(startPreparedMock).not.toHaveBeenCalled();
    expect(startSaveMock).toHaveBeenCalledWith(
      document, 'page_1',
      expect.objectContaining({ quality: 'hd' }),
    );
  });
});
