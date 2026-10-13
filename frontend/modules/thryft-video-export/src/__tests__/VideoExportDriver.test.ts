/**
 * exportVideo driver tests — progress polling + cancellation over a
 * mocked native HybridObject.
 *
 * The mock `NitroModules` reports the module as registered and returns a
 * controllable fake implementing the `VideoExportModule` surface, so the
 * driver's poll/cancel plumbing can be exercised without a device.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const fakeModule = {
  isAvailable: vi.fn(() => true),
  exportVideo: vi.fn(),
  cancelExport: vi.fn(),
  getExportProgress: vi.fn(() => 0),
};

vi.mock('react-native-nitro-modules', () => ({
  NitroModules: {
    hasHybridObject: vi.fn(() => true),
    createHybridObject: vi.fn(() => fakeModule),
  },
}));

import { exportVideo } from '../index';

describe('exportVideo driver (native module linked)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fakeModule.getExportProgress.mockReturnValue(0);
  });

  it('resolves with the native result and stops polling', async () => {
    const result = {
      uri: 'file:///tmp/out.mp4',
      width: 1080,
      height: 1920,
      durationMs: 5000,
      sizeBytes: 1024,
      mimeType: 'video/mp4',
    };
    fakeModule.exportVideo.mockResolvedValue(result);

    const onProgress = vi.fn();
    const handle = exportVideo(
      { sourceUri: 'file:///tmp/in.mp4', sessionId: 's1' },
      onProgress,
    );

    await expect(handle.promise).resolves.toEqual(result);
    expect(fakeModule.exportVideo).toHaveBeenCalledWith(
      expect.objectContaining({ sessionId: 's1' }),
    );
  });

  it('polls progress on the module while exporting', async () => {
    fakeModule.exportVideo.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve({}), 600)),
    );
    fakeModule.getExportProgress.mockReturnValue(0.5);

    const onProgress = vi.fn();
    vi.useFakeTimers();
    try {
      const handle = exportVideo(
        { sourceUri: 'file:///tmp/in.mp4', sessionId: 's2' },
        onProgress,
      );
      await vi.advanceTimersByTimeAsync(600);
      // Suppress the unhandled-finally path while timers are mocked.
      handle.promise.catch(() => {});
      expect(fakeModule.getExportProgress).toHaveBeenCalledWith('s2');
      expect(onProgress).toHaveBeenCalledWith(0.5);
    } finally {
      vi.useRealTimers();
    }
  });

  it('cancel() calls cancelExport with the session id', async () => {
    let rejectExport: (e: unknown) => void = () => {};
    fakeModule.exportVideo.mockImplementation(
      () => new Promise((_, reject) => { rejectExport = reject; }),
    );

    const handle = exportVideo({
      sourceUri: 'file:///tmp/in.mp4',
      sessionId: 's3',
    });
    handle.cancel();
    expect(fakeModule.cancelExport).toHaveBeenCalledWith('s3');

    // Simulate the native side rejecting with a tagged cancel error —
    // the JS driver must surface { type: 'cancelled' }.
    rejectExport(new Error('cancelled: Export was cancelled.'));
    await expect(handle.promise).rejects.toEqual({ type: 'cancelled' });
  });

  it('normalises tagged native error messages into the union', async () => {
    fakeModule.exportVideo.mockRejectedValue(
      new Error('render_failed: encoder crashed'),
    );
    const handle = exportVideo({
      sourceUri: 'file:///tmp/in.mp4',
      sessionId: 's4',
    });
    await expect(handle.promise).rejects.toEqual({
      type: 'render_failed',
      message: 'encoder crashed',
    });
  });

  /**
   * A device that declines an export says why, in a code and in prose. The code
   * is the part that survives this boundary: it is what a caller can map to copy
   * in the user's language, and what a log can be counted by. The prose is kept
   * beside it for diagnosis, never rendered.
   */
  it.each([
    [
      'unsupported:codec_unavailable:this device has no decoder for video/hevc',
      'codec_unavailable',
      'this device has no decoder for video/hevc',
    ],
    [
      'unsupported:decoder_resolution_unavailable:no decoder for video/avc will take 3840x2160 (2 components examined)',
      'decoder_resolution_unavailable',
      'no decoder for video/avc will take 3840x2160 (2 components examined)',
    ],
    [
      'unsupported:encoder_unavailable:no video encoder on this device will produce 1920x1080 (0 components examined)',
      'encoder_unavailable',
      'no video encoder on this device will produce 1920x1080 (0 components examined)',
    ],
  ])('keeps the capability reason from %s', async (message, reason, detail) => {
    fakeModule.exportVideo.mockRejectedValue(new Error(message));
    const handle = exportVideo({
      sourceUri: 'file:///tmp/in.mp4',
      sessionId: 's5',
    });
    await expect(handle.promise).rejects.toEqual({
      type: 'unsupported',
      reason,
      message: detail,
    });
  });

  it('does not invent a reason when the native side gives none', async () => {
    // The pre-existing shape must stay valid: an unlinked module, and any older
    // native message, still produce a bare `unsupported`.
    fakeModule.exportVideo.mockRejectedValue(
      new Error('unsupported: export is not supported on this platform'),
    );
    const handle = exportVideo({
      sourceUri: 'file:///tmp/in.mp4',
      sessionId: 's6',
    });
    await expect(handle.promise).rejects.toEqual({ type: 'unsupported' });
  });

  it('does not pass an unknown cause through as if a caller could map it', async () => {
    fakeModule.exportVideo.mockRejectedValue(
      new Error('unsupported:some_future_cause:added on the native side'),
    );
    const handle = exportVideo({
      sourceUri: 'file:///tmp/in.mp4',
      sessionId: 's7',
    });
    await expect(handle.promise).rejects.toEqual({ type: 'unsupported' });
  });

  /**
   * A cancelled export is not delivered.
   *
   * `cancel()` and the native completion race each other: the encode can finish
   * while the caller is pressing Stop, and the native call then resolves with a
   * file. The promise is owned here, so this is where the caller's intent is
   * honoured — the result is refused, and the progress stream never reports the
   * job as finished. The native module applies the same rule and removes the
   * file it produced.
   */
  it('refuses to deliver a result the caller cancelled', async () => {
    const result = {
      uri: 'file:///tmp/out.mp4',
      width: 1080,
      height: 1920,
      durationMs: 5000,
      sizeBytes: 1024,
      mimeType: 'video/mp4',
    };
    fakeModule.exportVideo.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve(result), 120)),
    );

    const onProgress = vi.fn();
    const handle = exportVideo(
      { sourceUri: 'file:///tmp/in.mp4', sessionId: 's8' },
      onProgress,
    );
    handle.cancel();

    await expect(handle.promise).rejects.toEqual({ type: 'cancelled' });
    expect(fakeModule.cancelExport).toHaveBeenCalledWith('s8');
    expect(onProgress).not.toHaveBeenCalledWith(1);
  });

  it('still delivers an export that was not cancelled', async () => {
    const result = {
      uri: 'file:///tmp/out.mp4',
      width: 1080,
      height: 1920,
      durationMs: 5000,
      sizeBytes: 1024,
      mimeType: 'video/mp4',
    };
    fakeModule.exportVideo.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve(result), 40)),
    );
    const handle = exportVideo({
      sourceUri: 'file:///tmp/in.mp4',
      sessionId: 's9',
    });
    await expect(handle.promise).resolves.toEqual(result);
  });
});
