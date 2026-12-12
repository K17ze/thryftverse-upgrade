import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CreatorDocument } from '../projectStore/composition';
import { setAccountScope } from '../../../lib/accountScope';
import { useDocumentBootstrap } from './useDocumentBootstrap';

const mocks = vi.hoisted(() => ({ resumeDraft: vi.fn(), loadDraft: vi.fn(), createStorage: vi.fn(), scopedResume: vi.fn() }));
vi.mock('../projectStore/drafts', () => ({ CreatorDraftService: mocks }));
vi.mock('../projectStore/draftStorage', () => ({ createCreatorDraftStorage: mocks.createStorage }));
vi.mock('../../shared/creatorAnalytics', () => ({ CreatorAnalytics: { sessionStart: vi.fn(), draftLoad: vi.fn() } }));
vi.mock('../../../i18n/useAppTranslation', () => ({ useAppTranslation: () => ({ t: (key: string) => key }) }));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const document = { id: 'private-draft', type: 'look', metadata: { allowRemix: true, title: 'Private' } } as CreatorDocument;
const resumed = { resumable: true, status: 'ready', reason: 'ready', document, droppedLayerCount: 0, droppedPageCount: 0 };

describe('useDocumentBootstrap account changes', () => {
  afterEach(() => {
    setAccountScope(null);
    mocks.resumeDraft.mockReset();
    mocks.loadDraft.mockReset();
    mocks.createStorage.mockReset();
    mocks.scopedResume.mockReset();
  });

  it('does not install a draft read started by the previous account', async () => {
    setAccountScope('owner-a');
    const pending = deferred<typeof resumed>();
    mocks.resumeDraft.mockReturnValue(pending.promise);
    const setDocument = vi.fn();
    let current!: ReturnType<typeof useDocumentBootstrap>;
    function ScopedHarness() {
      current = useDocumentBootstrap({ initialType: 'look', setDocument, draftId: 'private-draft' });
      return null;
    }
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<ScopedHarness />);
    });

    act(() => setAccountScope('owner-b'));
    await act(async () => { pending.resolve(resumed); await pending.promise; });

    expect(setDocument).not.toHaveBeenCalled();
    expect(current.draftError).toBe('bootstrap.openFailed');
    expect(current.isLoadingDraft).toBe(false);
    act(() => renderer.unmount());
  });

  it('opens a source-tagged draft only through its scoped storage', async () => {
    setAccountScope('owner-a');
    mocks.createStorage.mockReturnValue({ resumeDraft: mocks.scopedResume });
    mocks.scopedResume.mockResolvedValue(resumed);
    const setDocument = vi.fn();
    const origin = { kind: 'account', ownerId: 'owner-a' } as const;
    function Harness() {
      useDocumentBootstrap({ initialType: 'look', setDocument, draftId: 'private-draft', draftOrigin: origin });
      return null;
    }
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(<Harness />); await Promise.resolve(); });
    expect(mocks.createStorage).toHaveBeenCalledWith(expect.objectContaining({ ownerId: 'owner-a' }), origin);
    expect(mocks.scopedResume).toHaveBeenCalledWith('private-draft');
    expect(mocks.resumeDraft).not.toHaveBeenCalled();
    expect(setDocument).toHaveBeenCalledWith(document);
    act(() => renderer.unmount());
  });

  it('does not fall back to a device draft when the route origin is invalid', async () => {
    setAccountScope('owner-b');
    mocks.createStorage.mockImplementation(() => { throw new Error('owner mismatch'); });
    const setDocument = vi.fn();
    let current!: ReturnType<typeof useDocumentBootstrap>;
    const origin = { kind: 'account', ownerId: 'owner-a' } as const;
    function Harness() {
      current = useDocumentBootstrap({ initialType: 'look', setDocument, draftId: 'private-draft', draftOrigin: origin });
      return null;
    }
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(<Harness />); await Promise.resolve(); });
    expect(mocks.resumeDraft).not.toHaveBeenCalled();
    expect(setDocument).not.toHaveBeenCalled();
    expect(current.draftError).toBe('bootstrap.loadFailed');
    act(() => renderer.unmount());
  });

  it('rejects a stale retry and reports that it did not load', async () => {
    setAccountScope('owner-a');
    mocks.resumeDraft.mockResolvedValueOnce({ resumable: false, status: 'missing', reason: 'missing', droppedLayerCount: 0, droppedPageCount: 0 });
    const pending = deferred<typeof resumed>();
    mocks.resumeDraft.mockReturnValueOnce(pending.promise);
    const setDocument = vi.fn();
    let current!: ReturnType<typeof useDocumentBootstrap>;
    function RetryHarness() {
      current = useDocumentBootstrap({ initialType: 'look', setDocument, draftId: 'private-draft' });
      return null;
    }
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(<RetryHarness />); });
    act(() => current.retryDraftLoad('private-draft'));
    act(() => setAccountScope('owner-b'));
    await act(async () => { pending.resolve(resumed); await pending.promise; });

    expect(setDocument).not.toHaveBeenCalled();
    act(() => renderer.unmount());
  });

  it('returns false when a manual load finishes after account change', async () => {
    setAccountScope('owner-a');
    const pending = deferred<typeof resumed>();
    mocks.resumeDraft.mockReturnValue(pending.promise);
    const setDocument = vi.fn();
    let current!: ReturnType<typeof useDocumentBootstrap>;
    function LoadHarness() {
      current = useDocumentBootstrap({ initialType: 'look', setDocument });
      return null;
    }
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(<LoadHarness />); });
    let loaded!: boolean;
    const load = current.loadDraft('private-draft').then((value) => { loaded = value; });
    act(() => setAccountScope('owner-b'));
    await act(async () => { pending.resolve(resumed); await load; });

    expect(loaded).toBe(false);
    expect(setDocument).not.toHaveBeenCalled();
    act(() => renderer.unmount());
  });

  it('lets only the latest overlapping open request install its draft', async () => {
    setAccountScope('owner-a');
    const older = deferred<typeof resumed>();
    const newer = deferred<typeof resumed>();
    mocks.resumeDraft.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
    const setDocument = vi.fn();
    let current!: ReturnType<typeof useDocumentBootstrap>;
    function LoadHarness() {
      current = useDocumentBootstrap({ initialType: 'look', setDocument });
      return null;
    }
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(<LoadHarness />); });
    let olderResult!: boolean;
    let newerResult!: boolean;
    const olderLoad = current.loadDraft('older').then((value) => { olderResult = value; });
    const newerLoad = current.loadDraft('newer').then((value) => { newerResult = value; });

    await act(async () => { older.resolve(resumed); await olderLoad; });
    expect(setDocument).not.toHaveBeenCalled();
    await act(async () => { newer.resolve(resumed); await newerLoad; });

    expect(olderResult).toBe(false);
    expect(newerResult).toBe(true);
    expect(setDocument).toHaveBeenCalledOnce();
    act(() => renderer.unmount());
  });

  it('does not install a pending manual load after the editor unmounts', async () => {
    setAccountScope('owner-a');
    const pending = deferred<typeof resumed>();
    mocks.resumeDraft.mockReturnValue(pending.promise);
    const setDocument = vi.fn();
    let current!: ReturnType<typeof useDocumentBootstrap>;
    function LoadHarness() {
      current = useDocumentBootstrap({ initialType: 'look', setDocument });
      return null;
    }
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(<LoadHarness />); });
    const load = current.loadDraft('private-draft');
    act(() => renderer.unmount());
    await act(async () => { pending.resolve(resumed); await load; });

    expect(setDocument).not.toHaveBeenCalled();
  });

  it('offers a working retry when a remix source load is interrupted by account change', async () => {
    setAccountScope('owner-a');
    const pending = deferred<CreatorDocument | null>();
    mocks.loadDraft.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(document);
    const setDocument = vi.fn();
    let current!: ReturnType<typeof useDocumentBootstrap>;
    function SourceHarness() {
      current = useDocumentBootstrap({ initialType: 'look', setDocument, sourceDocumentId: 'private-draft' });
      return null;
    }
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(<SourceHarness />); });
    act(() => setAccountScope('owner-b'));
    expect(current.draftError).toBe('bootstrap.openFailed');

    await act(async () => {
      current.retryDraftLoad('private-draft');
      await Promise.resolve();
    });
    await act(async () => { pending.resolve(document); await pending.promise; });

    expect(setDocument).toHaveBeenCalledOnce();
    expect(setDocument.mock.calls[0][0]).toMatchObject({
      metadata: { sourceDocumentId: 'private-draft', allowRemix: false },
    });
    act(() => renderer.unmount());
  });
});
