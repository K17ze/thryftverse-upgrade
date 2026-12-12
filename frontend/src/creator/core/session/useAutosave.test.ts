import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { createEmptyDocument, type CreatorDocument } from '../projectStore/composition';
import { DraftAccountChangedDuringSaveError, DraftDocumentChangedDuringSaveError, useAutosave } from './useAutosave';
import { setAccountScope } from '../../../lib/accountScope';

const mocks = vi.hoisted(() => ({
  save: vi.fn(),
  undoListener: null as null | (() => void),
  subscribedId: null as null | string,
  PendingDeletionError: class DraftPendingDeletionError extends Error {},
  onChange: null as null | ((state: string) => void),
  remove: vi.fn(),
}));
vi.mock('../projectStore/drafts', () => ({
  CreatorDraftService: { saveDraft: mocks.save },
  DraftPendingDeletionError: mocks.PendingDeletionError,
  subscribeDraftRemovalUndo: (id: string, listener: () => void) => {
    mocks.subscribedId = id;
    mocks.undoListener = listener;
    return () => { mocks.undoListener = null; mocks.subscribedId = null; };
  },
}));
vi.mock('../../shared/creatorAnalytics', () => ({ CreatorAnalytics: { draftSave: vi.fn() } }));
vi.mock('react-native', () => ({
  Platform: { OS: 'ios', select: (o: Record<string, unknown>) => o.ios ?? o.default },
  I18nManager: { isRTL: false, forceRTL: () => {} },
  AppState: { addEventListener: (_event: string, callback: (state: string) => void) => {
    mocks.onChange = callback;
    return { remove: mocks.remove };
  } },
}));

function mount(document: CreatorDocument, isDraftSessionCurrent?: () => boolean, draftStorage?: Parameters<typeof useAutosave>[0]['draftStorage']) {
  const documentRef = { current: document };
  const lastSavedDocRef = { current: '' };
  const setIsDirty = vi.fn();
  const result = { current: null as ReturnType<typeof useAutosave> | null };
  function Harness() {
    result.current = useAutosave({ document: documentRef.current, documentRef,
      isDirty: true, setIsDirty, lastSavedDocRef, isDraftSessionCurrent, draftStorage });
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
    setAccountScope('owner-a');
    mocks.save.mockReset().mockResolvedValue(undefined);
    mocks.remove.mockReset();
    mocks.undoListener = null;
    mocks.subscribedId = null;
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

  it('rejects an explicit save while deletion is pending instead of reporting success', async () => {
    const hook = mount(createEmptyDocument('look'));
    mocks.save.mockRejectedValueOnce(new mocks.PendingDeletionError('pending deletion'));
    await act(async () => {
      await expect(hook.result.current!.saveDraft()).rejects.toBeInstanceOf(mocks.PendingDeletionError);
    });
    expect(hook.result.current!.autosaveStatus).toBe('idle');
    expect(hook.setIsDirty).not.toHaveBeenCalledWith(false);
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

  it('rejects Save & Close if the active document changes during persistence', async () => {
    const hook = mount(createEmptyDocument('poster'));
    let release: () => void = () => {};
    mocks.save.mockImplementationOnce(() => new Promise<void>((resolve) => { release = resolve; }));
    let pending!: Promise<void>;
    await act(async () => { pending = hook.result.current!.saveDraft(); await Promise.resolve(); });
    const next = { ...hook.documentRef.current, id: `${hook.documentRef.current.id}_next` };
    hook.documentRef.current = next;
    hook.rerender();
    await act(async () => {
      release();
      await expect(pending).rejects.toBeInstanceOf(DraftDocumentChangedDuringSaveError);
    });
    expect(hook.setIsDirty).not.toHaveBeenCalledWith(false);
    expect(hook.lastSavedDocRef.current).not.toBe(JSON.stringify(next));
    // Avoid the normal unmount flush retrying this intentionally superseded test fixture.
    hook.lastSavedDocRef.current = JSON.stringify(next);
    hook.unmount();
  });

  it('does not mark a save complete after the account changes away and back', async () => {
    let bindingCurrent = true;
    const hook = mount(createEmptyDocument('poster'), () => bindingCurrent);
    let release!: () => void;
    mocks.save.mockImplementationOnce(() => new Promise<void>((resolve) => { release = resolve; }));
    let pending!: Promise<void>;
    await act(async () => { pending = hook.result.current!.saveDraft(); await Promise.resolve(); });
    setAccountScope('owner-b');
    bindingCurrent = false;
    setAccountScope('owner-a');
    await act(async () => {
      release();
      await expect(pending).rejects.toBeInstanceOf(DraftAccountChangedDuringSaveError);
    });
    expect(hook.setIsDirty).not.toHaveBeenCalledWith(false);
    expect(hook.lastSavedDocRef.current).toBe('');
    hook.unmount();
  });

  it('does not start a queued save after the editor account is invalidated', async () => {
    let bindingCurrent = true;
    const hook = mount(createEmptyDocument('poster'), () => bindingCurrent);
    let release!: () => void;
    mocks.save.mockImplementationOnce(() => new Promise<void>((resolve) => { release = resolve; }));
    let first!: Promise<void>;
    let queued!: Promise<void>;
    await act(async () => {
      first = hook.result.current!.saveDraft();
      await Promise.resolve();
      queued = hook.result.current!.saveDraft();
    });
    setAccountScope('owner-b');
    bindingCurrent = false;
    await act(async () => {
      release();
      await expect(first).rejects.toBeInstanceOf(DraftAccountChangedDuringSaveError);
      await expect(queued).rejects.toBeInstanceOf(DraftAccountChangedDuringSaveError);
    });
    expect(mocks.save).toHaveBeenCalledTimes(1);
    hook.unmount();
  });

  it('explicitly saves a separate device recovery copy without marking the editor clean', async () => {
    const document = createEmptyDocument('poster');
    const hook = mount(document, () => false);
    let release!: () => void;
    mocks.save.mockImplementationOnce(() => new Promise<void>((resolve) => { release = resolve; }));
    let first!: Promise<void>;
    let second!: Promise<void>;
    await act(async () => {
      first = hook.result.current!.saveDeviceRecoveryCopy();
      second = hook.result.current!.saveDeviceRecoveryCopy();
    });
    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(mocks.save.mock.calls[0][0].id).not.toBe(document.id);
    await act(async () => { release(); await Promise.all([first, second]); });
    expect(hook.setIsDirty).not.toHaveBeenCalledWith(false);
    expect(hook.lastSavedDocRef.current).toBe('');
    hook.unmount();
  });

  it('saves through the selected draft origin and subscribes to its undo notifications', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const subscribe = vi.fn().mockReturnValue(() => {});
    const document = createEmptyDocument('look');
    const hook = mount(document, () => true, { saveDraft: save, subscribeDraftRemovalUndo: subscribe } as never);
    await act(async () => { await hook.result.current!.saveDraft(); });
    expect(save).toHaveBeenCalledWith(document);
    expect(mocks.save).not.toHaveBeenCalled();
    expect(subscribe).toHaveBeenCalledWith(document.id, expect.any(Function));
    hook.unmount();
  });

  it('does not fall back to the shared store when the editor scope is unavailable', async () => {
    const hook = mount(createEmptyDocument('look'), () => true, null);
    await act(async () => {
      await expect(hook.result.current!.saveDraft()).rejects.toBeInstanceOf(DraftAccountChangedDuringSaveError);
    });
    expect(mocks.save).not.toHaveBeenCalled();
    hook.unmount();
  });

  it('binds a queued explicit save to the ID present when it was requested', async () => {
    const hook = mount(createEmptyDocument('poster'));
    let releaseFirst: () => void = () => {};
    mocks.save.mockImplementationOnce(() => new Promise<void>((resolve) => { releaseFirst = resolve; }));
    let first!: Promise<void>;
    let queued!: Promise<void>;
    await act(async () => {
      first = hook.result.current!.saveDraft();
      await Promise.resolve();
      queued = hook.result.current!.saveDraft();
    });
    const requestedId = hook.documentRef.current.id;
    hook.documentRef.current = { ...hook.documentRef.current, id: `${requestedId}_next` };
    hook.rerender();
    await act(async () => {
      releaseFirst();
      await expect(first).rejects.toBeInstanceOf(DraftDocumentChangedDuringSaveError);
      await expect(queued).rejects.toBeInstanceOf(DraftDocumentChangedDuringSaveError);
    });
    // The queued call never starts a write against the replacement document.
    expect(mocks.save).toHaveBeenCalledTimes(1);
    hook.lastSavedDocRef.current = JSON.stringify(hook.documentRef.current);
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

  it('retries a failed autosave with backoff instead of stalling (F4)', async () => {
    const hook = mount(createEmptyDocument('look'));
    mocks.save.mockRejectedValueOnce(new Error('Storage full'));
    // Idle debounce fires the scheduled autosave at 5s.
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(hook.result.current!.autosaveStatus).toBe('failed');
    // The scheduler's retry timer (1.5s base backoff) fires the second
    // attempt without any further edit — the old single-shot timer
    // left the draft dirty with nothing pending.
    await act(async () => { await vi.advanceTimersByTimeAsync(1600); });
    expect(mocks.save).toHaveBeenCalledTimes(2);
    expect(hook.result.current!.autosaveStatus).toBe('saved');
    hook.unmount();
  });

  it('exhausts bounded retries and stays dirty for the next edit', async () => {
    const hook = mount(createEmptyDocument('look'));
    mocks.save.mockRejectedValue(new Error('Storage full'));
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(mocks.save).toHaveBeenCalledTimes(1);
    // Retry 1 at +1.5s, retry 2 at +3s — then the budget (maxRetries=2)
    // is exhausted and no further automatic attempt is armed.
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(mocks.save).toHaveBeenCalledTimes(3);
    await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
    expect(mocks.save).toHaveBeenCalledTimes(3);
    expect(hook.result.current!.autosaveStatus).toBe('failed');
    // Dirty state is retained — an explicit retry still works.
    mocks.save.mockResolvedValue(undefined);
    await act(async () => { await hook.result.current!.retryAutosave(); });
    expect(hook.result.current!.autosaveStatus).toBe('saved');
    hook.unmount();
  });

  it('parks deletion-window autosave without success or retries, then saves when undo restores the draft', async () => {
    const hook = mount(createEmptyDocument('look'));
    mocks.save.mockRejectedValueOnce(new mocks.PendingDeletionError('pending deletion'));
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(hook.result.current!.autosaveStatus).toBe('idle');
    expect(hook.setIsDirty).not.toHaveBeenCalledWith(false);

    // No backoff polling while deletion is pending; those retries could run
    // after expiry and recreate the deleted draft.
    await act(async () => { await vi.advanceTimersByTimeAsync(20000); });
    expect(mocks.save).toHaveBeenCalledTimes(1);

    mocks.save.mockResolvedValue(undefined);
    await act(async () => { mocks.undoListener?.(); await Promise.resolve(); });
    expect(mocks.save).toHaveBeenCalledTimes(2);
    expect(hook.result.current!.autosaveStatus).toBe('saved');
    expect(hook.setIsDirty).toHaveBeenCalledWith(false);
    hook.unmount();
  });

  it('does not lose an undo wake that arrives before the in-flight save reports its veto', async () => {
    const hook = mount(createEmptyDocument('look'));
    let rejectSave: () => void = () => {};
    mocks.save.mockImplementationOnce(() => new Promise<void>((_resolve, reject) => {
      rejectSave = () => reject(new mocks.PendingDeletionError('pending deletion'));
    }));
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); await Promise.resolve(); });
    expect(mocks.save).toHaveBeenCalledTimes(1);

    // Undo wins the race with the async rejection continuation. It records a
    // rerun while the scheduler is saving, which resumes after the veto.
    act(() => mocks.undoListener?.());
    await act(async () => { rejectSave(); await Promise.resolve(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(mocks.save).toHaveBeenCalledTimes(2);
    expect(hook.result.current!.autosaveStatus).toBe('saved');
    hook.unmount();
  });

  it('rebinds the undo wake when the document ID changes', async () => {
    const hook = mount(createEmptyDocument('look'));
    const previousId = hook.documentRef.current.id;
    const next = { ...hook.documentRef.current, id: `${previousId}_next` };
    hook.documentRef.current = next;
    hook.rerender();
    expect(mocks.undoListener).toBeTypeOf('function');
    expect(mocks.subscribedId).toBe(next.id);
    hook.unmount();
    expect(mocks.undoListener).toBeNull();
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
