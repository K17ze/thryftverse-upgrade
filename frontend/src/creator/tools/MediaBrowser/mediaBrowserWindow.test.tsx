/**
 * The media browser is the window onto the device library that every creator
 * surface opens, so its honesty about what it could not read is the whole
 * feature: a picker that silently stops at 60 photos is a picker that lost the
 * rest of someone's camera roll.
 *
 * This pins the two behaviours this sheet used to get wrong:
 *   1. A page the library would not hand over was recorded as the end of the
 *      library (`hasNextPage` was never asked again), so anyone with more
 *      photos than the pages that happened to succeed could not reach them, and
 *      with rows already on screen no failure was shown and nothing offered a
 *      way back.
 *   2. The load effect was keyed to the load callback, whose dependencies
 *      included the pagination flags, so every successful "load more" re-ran the
 *      effect and re-opened the window on page one — discarding the pages
 *      already on screen and asking the device library for the same 60 assets
 *      again.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getAssetsAsync: vi.fn(),
  getAlbumsAsync: vi.fn(),
  gridProps: [] as Record<string, unknown>[],
  loadErrorProps: [] as Record<string, unknown>[],
}));

vi.mock('expo-media-library/legacy', () => ({
  usePermissions: () => [{ granted: true, accessPrivileges: 'all' }, vi.fn()],
  getAssetsAsync: mocks.getAssetsAsync,
  getAlbumsAsync: mocks.getAlbumsAsync,
  presentPermissionsPickerAsync: vi.fn(),
}));
vi.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: vi.fn(),
  launchCameraAsync: vi.fn(),
  MediaTypeOptions: { Images: 'images' },
}));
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
vi.mock('./MediaBrowserChrome', () => ({
  ConfirmBottomBar: () => null,
  SheetHeader: () => null,
  LimitedAccessBanner: () => null,
}));
vi.mock('./MediaBrowserSkeleton', () => ({ MediaGridSkeleton: () => null }));
vi.mock('./MediaGridItem', () => ({ CameraTile: () => null, MediaGridItem: () => null }));
vi.mock('./MediaPreviewModal', () => ({ LargePreviewModal: () => null }));
vi.mock('./AlbumListView', () => ({ AlbumListView: () => null }));
vi.mock('./MediaTabBar', () => ({ MediaTabBar: () => null }));
vi.mock('./MediaBrowserStates', () => ({
  MediaEmptyState: () => null,
  MediaLoadErrorState: (props: Record<string, unknown>) => {
    mocks.loadErrorProps.push(props);
    return null;
  },
  PermissionDeniedState: () => null,
}));
// The grid is where the sheet's window decisions land: capturing the props it is
// handed is how the honesty of those decisions is observed here.
vi.mock('./MediaGrid', () => ({
  MediaGrid: (props: Record<string, unknown>) => {
    mocks.gridProps.push(props);
    return null;
  },
}));

import { MediaBrowserSheet } from './MediaBrowserSheet';

type PageSpec = { ids: string[]; hasNextPage: boolean; endCursor: string | null };

function page(spec: PageSpec) {
  return {
    assets: spec.ids.map((id) => ({
      id,
      uri: `file:///${id}`,
      mediaType: 'photo',
      width: 40,
      height: 40,
      duration: 0,
      filename: `${id}.jpg` })),
    hasNextPage: spec.hasNextPage,
    endCursor: spec.endCursor,
    offset: 0,
    type: 'Photo',
  };
}

async function openSheet() {
  await act(async () => {
    TestRenderer.create(
      React.createElement(MediaBrowserSheet, {
        visible: true,
        // The camera tile is a grid row of its own; without this the row counts
        // below would be counting a control instead of media.
        showCameraTile: false,
        onClose: vi.fn(),
        onConfirm: vi.fn(),
      }),
    );
  });
}

/** The library reads, in order, named by the cursor each one asked for. */
function readCursors() {
  return mocks.getAssetsAsync.mock.calls.map(
    (call) => (call[0] as { after?: string }).after ?? 'FIRST',
  );
}

/** The most recent props the sheet handed its grid. */
function grid() {
  const props = mocks.gridProps[mocks.gridProps.length - 1];
  if (!props) throw new Error('the sheet never rendered its grid');
  return props;
}

/** The words the sheet told its footer to use. */
function paginationLabels() {
  return grid().paginationLabels as Record<string, string>;
}

function rowCount() {
  return (grid().gridData as unknown[]).length;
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
  mocks.loadErrorProps.length = 0;
  mocks.getAlbumsAsync.mockResolvedValue([]);
});

describe('media browser window', () => {
  it('keeps a page the library refused open, and re-issues it only on an explicit retry', async () => {
    mocks.getAssetsAsync
      .mockResolvedValueOnce(page({ ids: ['a1', 'a2', 'a3'], hasNextPage: true, endCursor: 'CURSOR_1' }))
      .mockRejectedValueOnce(new Error('library read failed'));

    await openSheet();
    expect(readCursors()).toEqual(['FIRST']);
    expect(rowCount()).toBe(3);
    // Idle is not a state the footer is allowed to claim.
    expect(grid().paginationState).toBeNull();
    expect(typeof grid().onEndReached).toBe('function');

    await scrollToEnd();
    expect(readCursors()).toEqual(['FIRST', 'CURSOR_1']);

    // The failure is about that page and nothing else: the thumbnails already on
    // screen are still the user's photos, and the window is still open.
    expect(rowCount()).toBe(3);
    expect(grid().paginationState).toBe('error');
    // The footer is promised all four states' words by the sheet that owns it.
    for (const key of ['loading', 'failed', 'retry', 'end']) {
      expect(paginationLabels()[key]).toBeTruthy();
    }
    expect(typeof grid().onRetryPage).toBe('function');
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

    // The deliberate retry asks for the same cursor, not for page one.
    expect(readCursors()).toEqual(['FIRST', 'CURSOR_1', 'CURSOR_1']);
    expect(rowCount()).toBe(5);
    expect(grid().paginationState).toBeNull();
  });

  it('does not re-open the window on page one after a page loads', async () => {
    mocks.getAssetsAsync
      .mockResolvedValueOnce(page({ ids: ['a1', 'a2', 'a3'], hasNextPage: true, endCursor: 'CURSOR_1' }))
      .mockResolvedValueOnce(page({ ids: ['a3', 'b1', 'b2'], hasNextPage: true, endCursor: 'CURSOR_2' }));

    await openSheet();
    await scrollToEnd();
    // Two pages means two reads. A third read is the effect re-opening the
    // window and asking the device for the first page again.
    await letTheLibrarySettle();

    expect(readCursors()).toEqual(['FIRST', 'CURSOR_1']);
    // The asset the library handed back twice is not shown twice.
    expect(rowCount()).toBe(5);
    expect(grid().paginationState).toBeNull();
    expect(typeof grid().onEndReached).toBe('function');
  });

  it('calls a library it cannot read a failure, and lets the user ask again', async () => {
    mocks.getAssetsAsync.mockRejectedValue(new Error('library read failed'));

    await openSheet();

    // Not the empty-library state: the library exists, this read failed.
    expect(mocks.loadErrorProps).toHaveLength(1);
    expect(mocks.gridProps).toHaveLength(0);
    expect(typeof mocks.loadErrorProps[0].onRetry).toBe('function');

    await act(async () => {
      mocks.getAssetsAsync.mockResolvedValueOnce(
        page({ ids: ['a1'], hasNextPage: false, endCursor: null }),
      );
      (mocks.loadErrorProps[0].onRetry as () => void)();
    });

    expect(readCursors()).toEqual(['FIRST', 'FIRST']);
    // The library itself said there is nothing past this page, so the sheet may
    // say so.
    expect(rowCount()).toBe(1);
    expect(grid().paginationState).toBe('end');
  });
});
