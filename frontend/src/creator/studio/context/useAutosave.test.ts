import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { createEmptyDocument, type CreatorDocument } from '../../core/projectStore/composition';
import { useAutosave } from './useAutosave';

const mocks = vi.hoisted(() => ({
  save: vi.fn(),
  onChange: null as null | ((state: string) => void),
  remove: vi.fn(),
}));
vi.mock('../../core/projectStore/drafts', () => ({
  CreatorDraftService: { saveDraft: mocks.save },
  DraftPendingDeletionError: class DraftPendingDeletionError extends Error {},
}));
vi.mock('../../shared/creatorAnalytics', () => ({ CreatorAnalytics: { draftSave: vi.fn() } }));
vi.mock('react-native', () => ({
  AppState: { addEventListener: (_event: string, callback: (state: string) => void) => {
    mocks.onChange = callback;
    return { remove: mocks.remove };
  } },
}));

function mount(document: CreatorDocument) {
  const documentRef = { current: document };
  const lastSavedDocRef = { current: '' };
  const setIsDirty = vi.fn();
  const result = { current: null as ReturnType<typeof useAutosave> | null };
  function Harness() {
    result.current = useAutosave({ document: documentRef.current, documentRef,
      isDirty: true, setIsDirty, lastSavedDocRef });
    return null;
  }
  let renderer: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(React.createElement(Harness)); });
  return { result, documentRef, lastSavedDocRef, setIsDirty,
    rerender: () => act(() => renderer.update(React.createElement(Harness))),
    unmount: () => act(() => renderer.unmount()) };
}

describe('creator persistence coordination', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mocks.save.mockReset().mockResolvedValue(undefined);
    mocks.remove.mockReset();
  });
  afterEach(() => vi.useRealTimers());

  it('rejects failed explicit saves, retains dirty state and permits retry', async () => {
    const hook = mount(createEmptyDocument('look'));
    mocks.save.mockRejectedValueOnce(new Error('Storage full'));
    await act(async () => {
      await expect(hook.result.current!.saveDraft()).rejects.toThrow('Storage full');
    });
    expect(hook.result.current!.autosaveStatus).toBe('failed');
    expect(hook.setIsDirty).not.toHaveBeenCalledWith(false);
    await act(async () => { await hook.result.current!.retryAutosave(); });
    expect(hook.result.current!.autosaveStatus).toBe('saved');
    expect(hook.setIsDirty).toHaveBeenCalledWith(false);
    hook.unmount();
  });

  it('persists an edit arriving in flight before resolving Save & Close', async () => {
    const hook = mount(createEmptyDocument('poster'));
    let release: () => void = () => {};
    mocks.save.mockImplementationOnce(() => new Promise<void>((resolve) => { release = resolve; }));
    let pending: Promise<void>;
    await act(async () => { pending = hook.result.current!.saveDraft(); await Promise.resolve(); });
    const latest = { ...hook.documentRef.current, metadata: {
      ...hook.documentRef.current.metadata, caption: 'Edited while saving',
    } };
    hook.documentRef.current = latest;
    hook.rerender();
    expect(hook.setIsDirty).not.toHaveBeenCalledWith(false);
    await act(async () => { release(); await pending!; });
    expect(mocks.save).toHaveBeenLastCalledWith(latest);
    expect(hook.lastSavedDocRef.current).toBe(JSON.stringify(latest));
    expect(hook.setIsDirty).toHaveBeenCalledTimes(1);
    hook.unmount();
  });

  it('uses the live no-history revision for explicit saves', async () => {
    const hook = mount(createEmptyDocument('poster'));
    const latest = { ...hook.documentRef.current, metadata: {
      ...hook.documentRef.current.metadata, caption: 'Live edit',
    } };
    hook.documentRef.current = latest;
    await act(async () => { await hook.result.current!.saveDraft(); });
    expect(mocks.save).toHaveBeenCalledWith(latest);
    hook.unmount();
  });

  it('flushes on background, removes the listener and cancels delayed saves on exit', async () => {
    const hook = mount(createEmptyDocument('look'));
    await act(async () => { mocks.onChange?.('background'); await Promise.resolve(); });
    expect(mocks.save).toHaveBeenCalledTimes(1);
    hook.unmount();
    await act(async () => { await vi.advanceTimersByTimeAsync(6000); });
    expect(mocks.remove).toHaveBeenCalledOnce();
    expect(mocks.save).toHaveBeenCalledTimes(1);
  });
});
