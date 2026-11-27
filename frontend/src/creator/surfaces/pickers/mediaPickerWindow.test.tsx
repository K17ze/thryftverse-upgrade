/**
 * The media picker is a window onto the device library, and a window has to
 * report honestly what it could not read.
 *
 * This pins the three behaviours the picker used to get wrong:
 *   1. A page that the library would not hand over used to set hasMore=false,
 *      which capped the picker at whatever had already loaded and never offered
 *      a way back — the user could not reach their own photos beyond that point.
 *   2. A failed page left no trace at all, so the first page failing rendered
 *      the "camera access needed" state: an unreadable library described as a
 *      library with nothing in it.
 *   3. The load effect was keyed to the load callback, whose dependencies
 *      included the pagination flags, so every successful "load more" re-ran the
 *      effect and re-opened the window on page one, discarding the pages already
 *      on screen and asking the device for the same assets again.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getAssetsAsync: vi.fn(),
  getAlbumsAsync: vi.fn(),
  presentPermissionsPickerAsync: vi.fn(),
  gridProps: [] as Record<string, unknown>[],
}));

vi.mock('expo-media-library/legacy', () => ({
  usePermissions: () => [{ granted: true, accessPrivileges: 'all' }, vi.fn()],
  getAssetsAsync: mocks.getAssetsAsync,
  getAlbumsAsync: mocks.getAlbumsAsync,
  presentPermissionsPickerAsync: mocks.presentPermissionsPickerAsync,
}));
vi.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: vi.fn(),
  launchCameraAsync: vi.fn(),
  MediaTypeOptions: { Images: 'images' },
}));
vi.mock('../../../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('../../../components/AnimatedPressable', () => ({ AnimatedPressable: 'Pressable' }));
vi.mock('../../../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: new Proxy({}, { get: (_t, key) => String(key) }) }),
}));
vi.mock('../../../hooks/useHaptic', () => ({
  useHaptic: () => ({ light: vi.fn(), medium: vi.fn(), selection: vi.fn(), success: vi.fn(), error: vi.fn() }),
}));
vi.mock('../../../context/ToastContext', () => ({ useToast: () => ({ show: vi.fn() }) }));
vi.mock('../../shared/CreatorAnimations', () => ({
  SheetContainer: ({ children }: { children?: React.ReactNode }) => children ?? null,
}));
vi.mock('./MediaPickerGridItem', () => ({ MediaGridItem: () => null }));
vi.mock('./MediaPickerTabs', () => ({ MediaPickerTabs: () => null }));
vi.mock('./MediaPickerAlbumList', () => ({ MediaPickerAlbumList: () => null }));
vi.mock('./MediaPickerPreview', () => ({ MediaPickerPreview: () => null }));
vi.mock('./MediaPickerStates', () => ({
  MediaPickerPermissionGate: ({ children }: { children?: React.ReactNode }) => children ?? null,
  MediaPickerSkeleton: () => null,
}));
// The grid is the surface the picker's window decisions land on: capturing the
// props it is handed is how the honesty of those decisions is observed here.
vi.mock('./MediaPickerGrid', () => ({
  MediaPickerGrid: (props: Record<string, unknown>) => {
    mocks.gridProps.push(props);
    return null;
  },
}));

import { MediaPicker } from './MediaPicker';

type PageSpec = { ids: string[]; hasNextPage: boolean; endCursor: string | null };

function page(spec: PageSpec) {
  return {
    assets: spec.ids.map((id) => ({
      id,
      uri: `file:///${id}`,
      mediaType: 'photo',
      width: 40,
      height: 40,
      duration: 0 })),
    hasNextPage: spec.hasNextPage,
    endCursor: spec.endCursor,
    offset: 0,
    type: 'Photo',
  };
}

/** The library reads, in order, named by the cursor each one asked for. */
function readCursors() {
  return mocks.getAssetsAsync.mock.calls.map(
    (call) => (call[0] as { after?: string }).after ?? 'FIRST',
  );
}

async function openPicker() {
  await act(async () => {
    TestRenderer.create(
      React.createElement(MediaPicker, { onClose: vi.fn(), onAddLayer: vi.fn() }),
    );
  });
}

/** The most recent props the picker handed its grid. */
function grid() {
  const props = mocks.gridProps[mocks.gridProps.length - 1];
  if (!props) throw new Error('the picker never rendered its grid');
  return props;
}

function assetCount() {
  return (grid().assets as unknown[]).length;
}

async function scrollToEnd() {
  await act(async () => {
    const onEndReached = grid().onEndReached as (() => void) | undefined;
    onEndReached?.();
  });
}

async function letTheLibrarySettle() {
  for (let turn = 0; turn < 3; turn += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

beforeEach(() => {
  // Reset, not clear: a queued one-shot implementation left over from an
  // earlier test would be handed to the next one's first read.
  mocks.getAssetsAsync.mockReset();
  mocks.getAlbumsAsync.mockReset();
  mocks.gridProps.length = 0;
  mocks.getAlbumsAsync.mockResolvedValue([]);
});

describe('media picker window', () => {
  it('keeps a page the library refused open, and re-issues it only on an explicit retry', async () => {
    mocks.getAssetsAsync
      .mockResolvedValueOnce(page({ ids: ['a1', 'a2', 'a3'], hasNextPage: true, endCursor: 'CURSOR_1' }))
      .mockRejectedValueOnce(new Error('library read failed'));

    await openPicker();
    expect(readCursors()).toEqual(['FIRST']);
    expect(assetCount()).toBe(3);
    // Idle is not a state the footer is allowed to claim.
    expect(grid().paginationState).toBeNull();
    expect(typeof grid().onEndReached).toBe('function');

    await scrollToEnd();
    expect(readCursors()).toEqual(['FIRST', 'CURSOR_1']);

    // The failure is about that page and nothing else: the thumbnails already
    // in the grid are still the user's photos, and the window is still open.
    expect(assetCount()).toBe(3);
    expect(grid().paginationState).toBe('error');
    expect(grid().loadError).toBe(false);
    // Passive scrolling must not re-fire a page that already failed.
    expect(grid().onEndReached).toBeUndefined();

    await scrollToEnd();
    expect(readCursors()).toEqual(['FIRST', 'CURSOR_1']);

    await act(async () => {
      mocks.getAssetsAsync.mockResolvedValueOnce(
        page({ ids: ['b1', 'b2'], hasNextPage: true, endCursor: 'CURSOR_2' }),
      );
      (grid().onRetryPage as () => void)();
    });

    // The deliberate retry re-asks for the same cursor, not for page one.
    expect(readCursors()).toEqual(['FIRST', 'CURSOR_1', 'CURSOR_1']);
    expect(assetCount()).toBe(5);
    expect(grid().paginationState).toBeNull();
  });

  it('does not re-open the window on page one after a page loads', async () => {
    mocks.getAssetsAsync
      .mockResolvedValueOnce(page({ ids: ['a1', 'a2', 'a3'], hasNextPage: true, endCursor: 'CURSOR_1' }))
      .mockResolvedValueOnce(page({ ids: ['a3', 'b1', 'b2'], hasNextPage: true, endCursor: 'CURSOR_2' }));

    await openPicker();
    await scrollToEnd();
    // A second page means two reads. Any third read is the effect re-opening
    // the window and re-asking the device for the first page again.
    await letTheLibrarySettle();

    expect(mocks.getAssetsAsync).toHaveBeenCalledTimes(2);
    expect(mocks.getAssetsAsync.mock.calls[0][0]).not.toHaveProperty('after');
    expect(mocks.getAssetsAsync.mock.calls[1][0]).toMatchObject({ after: 'CURSOR_1', first: 60 });
    // The overlapping asset the library handed back is not shown twice.
    expect(assetCount()).toBe(5);
    expect(grid().paginationState).toBeNull();
    expect(typeof grid().onEndReached).toBe('function');
  });

  it('calls a library it cannot read a failure, not an empty camera', async () => {
    mocks.getAssetsAsync.mockRejectedValue(new Error('library read failed'));

    await openPicker();

    expect(grid().loadError).toBe(true);
    expect(typeof grid().onRetryLoad).toBe('function');
    expect(grid().paginationState).toBeNull();

    // And it recovers: the retry is a fresh window, not the failed cursor.
    await act(async () => {
      mocks.getAssetsAsync.mockResolvedValueOnce(
        page({ ids: ['a1'], hasNextPage: false, endCursor: null }),
      );
      (grid().onRetryLoad as () => void)();
    });

    expect(mocks.getAssetsAsync).toHaveBeenCalledTimes(2);
    expect(mocks.getAssetsAsync.mock.calls[1][0]).not.toHaveProperty('after');
    expect(grid().loadError).toBe(false);
    // The library itself said there is nothing past this page, so the picker
    // may say so.
    expect(assetCount()).toBe(1);
    expect(grid().paginationState).toBe('end');
  });
});
