/**
 * Moodboard Photos-tab import — the add step goes through the canonical
 * operation path (wave 95).
 *
 * Wave 83 routed the editor's picker/look adds, deletes and reorders through
 * submitBoardOps (op-log row + post-COMMIT realtime + offline outbox), but
 * the Photos-tab import pipeline still added each uploaded photo through the
 * legacy POST /moodboards/:id/items route — no op-log row, no realtime
 * event, no offline queue. Collaborators' editors never saw imported photos
 * and the op log/version machinery missed them.
 *
 * What is locked here:
 *   - source scan: the import service and the import hook contain no legacy
 *     board-write REST call — the add is an injected commit callback;
 *   - the service hands the commit the finalized receipt facts (receipt id,
 *     resolved URL, mediaType, title, aspectRatio) and reports 'added' only
 *     on an applied outcome — a queued op reports 'pendingSync', a rejected
 *     add throws (the job fails; queued/rejected is never success);
 *   - the mutations handler submits ONE `item.add` op carrying the
 *     client-minted item id + the finalized receipt as the verified source
 *     key (the endpoint re-verifies it and auto-sets a coverless board's
 *     cover exactly like the REST route did — locked backend-side in
 *     moodboardItemSources.test.ts); the optimistic mirror lands under the
 *     same id; a non-persisted outcome reconciles and returns null;
 *   - the tray hook never renders a queued-not-applied add as 'added': the
 *     job ends at 'pendingSync' and the onItemAdded callback carries the
 *     outcome so the screen reconciles only applied adds.
 *
 * Batch semantics: the op endpoint takes one op per request — N photos are N
 * independent job cycles with per-job outcomes, which is what this file
 * asserts (each commit is one op; no batch is fabricated).
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  submitBoardOps: vi.fn(),
  reconcileBoard: vi.fn(),
  setMoodboard: vi.fn(),
  hapticError: vi.fn(),
  presignUpload: vi.fn(),
  uploadToPresignedUrl: vi.fn(),
  finalizePresignedMedia: vi.fn(),
  getInfoAsync: vi.fn(),
}));

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: new Proxy({}, { get: () => '#222' }) }),
}));
vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({
    light: vi.fn(), selection: vi.fn(), medium: vi.fn(), success: vi.fn(),
    warning: vi.fn(), error: mocks.hapticError,
  }),
}));
vi.mock('../context/ToastContext', () => ({ useToast: () => ({ show: vi.fn() }) }));
vi.mock('../hooks/useConnectivity', () => ({
  useConnectivity: () => ({ isOffline: false }),
}));
// The upload transport is the seam: presign/PUT/finalize are mocked so the
// test observes the commit step, not the network. The file-system probe is
// mocked for the same reason (the harness has no device storage).
vi.mock('../services/mediaUpload', () => ({
  presignUpload: mocks.presignUpload,
  uploadToPresignedUrl: mocks.uploadToPresignedUrl,
  finalizePresignedMedia: mocks.finalizePresignedMedia,
}));
vi.mock('expo-file-system/legacy', () => ({
  getInfoAsync: mocks.getInfoAsync,
  default: { getInfoAsync: mocks.getInfoAsync },
}));
// The mutations module imports the storage layer at module scope; the native
// op-sqlite binding cannot load in the unit harness (same boundary as
// moodboardEditorOps.test.tsx).
vi.mock('../storage/db', () => ({
  isDbAvailable: () => false,
  getDb: async () => null,
}));

import {
  importMoodboardAsset,
  type MoodboardImportCommitResult } from '../services/moodboardImportService';
import { useMoodboardImport } from '../components/moodboard/useMoodboardImport';
import { useMoodboardMutations } from '../components/moodboard/useMoodboardMutations';
import type { MoodboardItem, Moodboard } from '../services/moodboardApi';
import type { SelectedAsset } from '../creator/tools/MediaBrowser/mediaBrowserTypes';

// ── Fixtures ──────────────────────────────────────────────────────────

const IMAGE_ASSET: SelectedAsset = {
  uri: 'ph://asset-1',
  mediaType: 'image',
  width: 1080,
  height: 1350,
  filename: 'jacket.jpg',
};

const PRESIGN = {
  uploadIntentId: 'ui-1',
  bucket: 'bucket-1',
  key: 'moodboards/u1/jacket.jpg',
  url: 'https://put.example/jacket.jpg',
  publicUrl: 'https://cdn.example/jacket.jpg',
  contentType: 'image/jpeg',
  sizeBytes: 2048,
  maxSizeBytes: 20 * 1024 * 1024,
  expiresInSeconds: 900,
  expiresAt: '2026-01-01T00:15:00.000Z',
};

const UPLOADED = {
  publicUrl: 'https://cdn.example/jacket.jpg',
  objectKey: PRESIGN.key,
  finalizationId: 'fin-1',
  mediaAssetId: 'ma-1',
  sizeBytes: 2048,
  contentType: 'image/jpeg',
};

const ITEM: MoodboardItem = {
  id: 'item-1',
  sourceType: 'media',
  listingId: '',
  sourceLookId: null,
  mediaAssetId: null,
  imageUri: UPLOADED.publicUrl,
  videoUri: '',
  mediaType: 'image',
  title: 'jacket.jpg',
  caption: '',
  price: 0,
  aspectRatio: 0.8,
  position: { x: 0.5, y: 0.5, scale: 1, rotation: 0 },
  addedAt: '2026-01-01T00:00:00.000Z',
  isDemo: false,
  revision: 0,
};

function boardFixture(items: MoodboardItem[]): Moodboard {
  return {
    id: 'board-1',
    title: 'Board',
    description: '',
    curator: 'curator',
    curatorAvatar: '',
    items,
    coverImage: '',
    isPublic: false,
    theme: 'theme-linen',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    creatorId: 'user-1',
    viewerRole: 'owner',
    isDemo: false,
    revision: 3,
    deletedAt: null,
  };
}

// ── Stateful fake board (moodboardEditorOps grammar) ──────────────────

let boardState: Moodboard | null;

function fakeBoard(canEdit: boolean) {
  return {
    get moodboard() {
      return boardState;
    },
    canEdit,
    isOwner: canEdit,
    setMoodboard: (updater: Moodboard | null | ((prev: Moodboard | null) => Moodboard | null)) => {
      boardState = typeof updater === 'function' ? updater(boardState) : updater;
    },
    setSyncStatus: vi.fn(),
    setConflictDetail: vi.fn(),
    setActiveThemeId: vi.fn(),
    boardRevisionRef: { current: boardState?.revision ?? 0 },
    submitBoardOps: mocks.submitBoardOps,
    loadAll: vi.fn(),
    reconcileBoard: mocks.reconcileBoard,
  };
}

function fakeSelection() {
  return {
    selectedItemId: null,
    selectedItemIds: new Set<string>(),
    setSelectedItemId: vi.fn(),
    setSelectedItemIds: vi.fn(),
    setMultiSelectMode: vi.fn(),
  };
}

function mountMutations(canEdit: boolean) {
  const result = {
    current: undefined as unknown as ReturnType<typeof useMoodboardMutations>,
  };
  function Probe() {
    result.current = useMoodboardMutations({
      board: fakeBoard(canEdit) as never,
      selection: fakeSelection() as never,
    });
    return null;
  }
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(<Probe />); });
  return {
    mutations: result,
    unmount: () => act(() => { renderer.unmount(); }),
  };
}

/** Flush the mock-resolved promise chain inside act so state updates land. */
async function flush(rounds = 12) {
  await act(async () => {
    for (let i = 0; i < rounds; i++) await Promise.resolve();
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  boardState = boardFixture([]);
  mocks.submitBoardOps.mockResolvedValue('applied');
  mocks.reconcileBoard.mockResolvedValue(true);
  mocks.getInfoAsync.mockResolvedValue({ exists: true, size: 2048 });
  mocks.presignUpload.mockResolvedValue(PRESIGN);
  mocks.uploadToPresignedUrl.mockResolvedValue(undefined);
  mocks.finalizePresignedMedia.mockResolvedValue(UPLOADED);
});

// ── Source-scan lock — no legacy REST write remains in the import flow ──

describe('source scan — the import flow has no legacy board-write route', () => {
  it('the import service never references the legacy item-add REST call', () => {
    const source = readFileSync(
      new URL('../services/moodboardImportService.ts', import.meta.url), 'utf8');
    // No legacy board-write route remains: no add/remove call, no raw
    // request helper, no value import from the moodboard API module (the
    // header prose may NAME the retired route — only calls are the defect).
    expect(source).not.toMatch(/addItemToMoodboard\(|removeItemFromMoodboard\(|fetchJson/);
    expect(source).not.toMatch(/^import \{[^}]*\} from '\.\/moodboardApi'/m);
    // The add is an injected canonical-path commit, not a route call.
    expect(source).toMatch(/commitItem/);
  });

  it('the import hook never references the legacy item-add REST call', () => {
    const source = readFileSync(
      new URL('../components/moodboard/useMoodboardImport.ts', import.meta.url), 'utf8');
    expect(source).not.toMatch(/addItemToMoodboard/);
    expect(source).toMatch(/commitImportedItem/);
  });
});

// ── Service — the commit seam and honest stage reporting ──────────────

describe('import service — upload, then commit through the injected op path', () => {
  it('hands the commit the finalized receipt facts and reports added on applied', async () => {
    const commitItem = vi.fn().mockResolvedValue({ item: ITEM, outcome: 'applied' as const });
    const stages: string[] = [];
    let result!: Awaited<ReturnType<typeof importMoodboardAsset>>;
    await act(async () => {
      result = await importMoodboardAsset('board-1', IMAGE_ASSET, {
        onStage: (stage) => { stages.push(stage); },
        commitItem,
      });
    });

    expect(commitItem).toHaveBeenCalledTimes(1);
    expect(commitItem.mock.calls[0][0]).toEqual({
      finalizationId: 'fin-1',
      publicUrl: 'https://cdn.example/jacket.jpg',
      mediaType: 'image',
      title: 'jacket.jpg',
      aspectRatio: 1080 / 1350,
    });
    expect(result).toEqual({ item: ITEM, outcome: 'applied' });
    // 'added' only after the applied outcome — never before finalization.
    expect(stages).toEqual(['preparing', 'uploading', 'finalizing', 'added']);
  });

  it('a queued commit reports pendingSync — never added', async () => {
    const commitItem = vi.fn().mockResolvedValue({ item: ITEM, outcome: 'queued' as const });
    const stages: string[] = [];
    let result!: Awaited<ReturnType<typeof importMoodboardAsset>>;
    await act(async () => {
      result = await importMoodboardAsset('board-1', IMAGE_ASSET, {
        onStage: (stage) => { stages.push(stage); },
        commitItem,
      });
    });
    expect(result.outcome).toBe('queued');
    expect(stages).toContain('pendingSync');
    expect(stages).not.toContain('added');
  });

  it('a rejected add (commit returns null) throws — the job fails, not succeeds', async () => {
    const commitItem = vi.fn().mockResolvedValue(null);
    await expect(
      importMoodboardAsset('board-1', IMAGE_ASSET, { commitItem }),
    ).rejects.toThrow();
  });

  it('an upload failure never reaches the commit', async () => {
    mocks.uploadToPresignedUrl.mockRejectedValue(new Error('PUT failed'));
    const commitItem = vi.fn();
    await expect(
      importMoodboardAsset('board-1', IMAGE_ASSET, { commitItem }),
    ).rejects.toThrow('PUT failed');
    expect(commitItem).not.toHaveBeenCalled();
  });
});

// ── Mutations — the canonical item.add op for a finalized upload ──────

describe('handleAddImportedMedia — one item.add op carrying the receipt', () => {
  const COMMIT_INPUT = {
    finalizationId: 'fin-1',
    publicUrl: 'https://cdn.example/jacket.jpg',
    mediaType: 'image' as const,
    title: 'jacket.jpg',
    aspectRatio: 0.8,
  };

  it('submits item.add with the client-minted id and the finalized receipt as source key', async () => {
    const { mutations, unmount } = mountMutations(true);
    let result: { item: MoodboardItem; outcome: string } | null = null;
    await act(async () => {
      result = await mutations.current.handleAddImportedMedia(COMMIT_INPUT);
    });

    expect(mocks.submitBoardOps).toHaveBeenCalledTimes(1);
    const ops = mocks.submitBoardOps.mock.calls[0][0];
    expect(ops).toHaveLength(1);
    expect(ops[0].operation).toBe('item.add');
    expect(ops[0].operationId).toBeTruthy();
    const payload = ops[0].payload;
    expect(typeof payload.itemId).toBe('string');
    expect(payload.itemId).toBeTruthy();
    // The verified source key — the endpoint re-verifies the receipt through
    // the same trust boundary the REST route used (and auto-sets the cover).
    expect(payload.mediaFinalizationId).toBe('fin-1');
    // Display fields are hints; mediaUrl matches the resolved public URL.
    expect(payload.mediaUrl).toBe('https://cdn.example/jacket.jpg');
    expect(payload.mediaType).toBe('image');
    expect(payload.positionX).toBe(0.5);
    expect(payload.positionY).toBe(0.5);
    expect(payload.aspectRatio).toBe(0.8);

    // The optimistic mirror lands under the SAME id the op carries.
    const mirrored = boardState?.items.find((it) => it.id === payload.itemId);
    expect(mirrored).toBeDefined();
    expect(mirrored?.imageUri).toBe('https://cdn.example/jacket.jpg');
    expect(mirrored?.sourceType).toBe('media');
    expect(result).toEqual({ item: mirrored, outcome: 'applied' });
    unmount();
  });

  it('a queued outcome is returned as queued — durable intent, not applied', async () => {
    mocks.submitBoardOps.mockResolvedValue('queued');
    const { mutations, unmount } = mountMutations(true);
    let result: MoodboardImportCommitResult | null | undefined;
    await act(async () => {
      result = await mutations.current.handleAddImportedMedia(COMMIT_INPUT);
    });
    expect(result?.outcome).toBe('queued');
    expect(result?.item).toBeDefined();
    unmount();
  });

  it('a failed add reconciles the mirror and returns null — no phantom item', async () => {
    mocks.submitBoardOps.mockResolvedValue('failed');
    const { mutations, unmount } = mountMutations(true);
    let result: unknown = { item: ITEM };
    await act(async () => {
      result = await mutations.current.handleAddImportedMedia(COMMIT_INPUT);
    });
    expect(result).toBeNull();
    expect(mocks.reconcileBoard).toHaveBeenCalledTimes(1);
    unmount();
  });

  it('a viewer without edit rights is refused without touching the op path', async () => {
    const { mutations, unmount } = mountMutations(false);
    let result: unknown = { item: ITEM };
    await act(async () => {
      result = await mutations.current.handleAddImportedMedia(COMMIT_INPUT);
    });
    expect(result).toBeNull();
    expect(mocks.submitBoardOps).not.toHaveBeenCalled();
    unmount();
  });
});

// ── Hook — the tray states queued intent honestly ─────────────────────

describe('useMoodboardImport — queued is pendingSync, never added', () => {
  function mountImport(commitItem: ReturnType<typeof vi.fn>, onItemAdded: ReturnType<typeof vi.fn>) {
    const result = {
      current: undefined as unknown as ReturnType<typeof useMoodboardImport>,
    };
    function Probe() {
      result.current = useMoodboardImport({
        moodboardId: 'board-1',
        enabled: true,
        commitImportedItem: commitItem as never,
        onItemAdded: onItemAdded as never,
      });
      return null;
    }
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => { renderer = TestRenderer.create(<Probe />); });
    return {
      controller: result,
      unmount: () => act(() => { renderer.unmount(); }),
    };
  }

  it('an applied commit ends the job at added and reports applied', async () => {
    const commitItem = vi.fn().mockResolvedValue({ item: ITEM, outcome: 'applied' as const });
    const onItemAdded = vi.fn();
    const { controller, unmount } = mountImport(commitItem, onItemAdded);
    await act(async () => { controller.current.enqueue([IMAGE_ASSET]); });
    await flush();

    const job = controller.current.jobs[0];
    expect(job.stage).toBe('added');
    expect(onItemAdded).toHaveBeenCalledTimes(1);
    expect(onItemAdded.mock.calls[0][1]).toBe('applied');
    unmount();
  });

  it('a queued commit ends the job at pendingSync — the tray never claims added', async () => {
    const commitItem = vi.fn().mockResolvedValue({ item: ITEM, outcome: 'queued' as const });
    const onItemAdded = vi.fn();
    const { controller, unmount } = mountImport(commitItem, onItemAdded);
    await act(async () => { controller.current.enqueue([IMAGE_ASSET]); });
    await flush();

    const job = controller.current.jobs[0];
    expect(job.stage).toBe('pendingSync');
    expect(onItemAdded).toHaveBeenCalledTimes(1);
    expect(onItemAdded.mock.calls[0][1]).toBe('queued');
    unmount();
  });

  it('a rejected add fails the job and never reports an add', async () => {
    const commitItem = vi.fn().mockResolvedValue(null);
    const onItemAdded = vi.fn();
    const { controller, unmount } = mountImport(commitItem, onItemAdded);
    await act(async () => { controller.current.enqueue([IMAGE_ASSET]); });
    await flush();

    const job = controller.current.jobs[0];
    expect(job.stage).toBe('failed');
    expect(onItemAdded).not.toHaveBeenCalled();
    unmount();
  });
});