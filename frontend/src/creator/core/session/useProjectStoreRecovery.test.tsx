import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { JournalEntry } from '../projectStore/projectTypes';
import { useProjectStore, type UseProjectStore } from './useProjectStore';
import { CrashJournal } from '../projectStore/CrashJournal';
import { setAccountScope } from '../../../lib/accountScope';

const state = vi.hoisted(() => ({ files: new Map<string, string>(), dirs: new Set<string>(), loadProject: vi.fn() }));
vi.mock('expo-file-system', () => {
  class Directory {
    constructor(public uri: string) {}
    get exists() { return state.dirs.has(this.uri); }
    create() { state.dirs.add(this.uri); }
  }
  class File {
    constructor(public uri: string) {}
    get exists() { return state.files.has(this.uri); }
    create() { state.files.set(this.uri, ''); }
    write(value: string) { state.files.set(this.uri, value); }
    textSync() {
      const value = state.files.get(this.uri);
      if (value === undefined) throw new Error('missing file');
      return value;
    }
    async text() { return this.textSync(); }
    moveSync(target: File) { state.files.set(target.uri, this.textSync()); state.files.delete(this.uri); }
    delete() { state.files.delete(this.uri); }
  }
  return { Directory, File };
});
vi.mock('../projectStore', async () => {
  const { CrashJournal: Journal } = await import('../projectStore/CrashJournal');
  return {
    CrashJournal: Journal,
    ProjectStore: class {
      async init() {}
      getBaseDir() { return 'file:///projects/'; }
      loadProject = state.loadProject;
    },
    AssetRegistry: class {},
  };
});
vi.mock('../projectStore/drafts', () => ({
  CreatorDraftService: { flushPendingRecoveryWrites: vi.fn().mockResolvedValue(undefined) },
}));
vi.mock('../projectStore/composition', () => ({
  parseCreatorDocument: () => ({ document: undefined }),
  safeValidateDocument: () => ({ success: false }),
}));
vi.mock('../projectStore/mediaReferenceWalker', () => ({ recoveryMediaMatches: () => true }));

const entry = (projectId: string): JournalEntry => ({
  projectId, action: 'save-draft', timestamp: Date.now(), hasUserEdit: true, data: { id: projectId },
});

describe('useProjectStore recovery prompt', () => {
  let journal: CrashJournal;
  let current: UseProjectStore;
  let renderer: TestRenderer.ReactTestRenderer;
  const setDocument = vi.fn();
  const setIsDirty = vi.fn();

  beforeEach(() => {
    state.files.clear(); state.dirs.clear(); state.loadProject.mockReset();
    setDocument.mockReset(); setIsDirty.mockReset();
    journal = new CrashJournal('file:///projects/');
  });

  async function mount() {
    function Harness() {
      current = useProjectStore({ initialType: 'look', setDocument, setIsDirty });
      return null;
    }
    await act(async () => { renderer = TestRenderer.create(<Harness />); });
    expect(current.hasPendingRecovery).toBe(true);
  }

  it('uses the selected draft storage journal rather than the legacy journal', async () => {
    await journal.begin(entry('legacy'));
    const scopedJournal = new CrashJournal('file:///account-projects/');
    await scopedJournal.begin(entry('scoped'));
    const scopedStore = { init: vi.fn().mockResolvedValue(undefined), getBaseDir: () => 'file:///account-projects/', loadProject: state.loadProject };
    const flushPendingRecoveryWrites = vi.fn().mockResolvedValue(undefined);
    const draftStorage = { projectStore: scopedStore, crashJournal: scopedJournal, flushPendingRecoveryWrites } as never;
    function Harness() {
      current = useProjectStore({ initialType: 'look', setDocument, setIsDirty,
        draftStorage });
      return null;
    }
    await act(async () => { renderer = TestRenderer.create(<Harness />); });
    expect(current.hasPendingRecovery).toBe(true);
    expect(flushPendingRecoveryWrites).toHaveBeenCalledOnce();
    await act(async () => { await current.dismissRecovery(); });
    expect(await scopedJournal.read()).toBeNull();
    expect((await journal.read())?.projectId).toBe('legacy');
    act(() => renderer.unmount());
  });

  it('does not apply a replacement journal entry when an old prompt is accepted', async () => {
    await journal.begin(entry('old'));
    await mount();
    const replacement = entry('new');
    await journal.begin(replacement);
    await act(async () => { await current.recoverCrashedProject(); });
    expect(setDocument).not.toHaveBeenCalled();
    expect(state.loadProject).not.toHaveBeenCalled();
    expect(await journal.read()).toEqual(replacement);
    act(() => renderer.unmount());
  });

  it('dismisses the stamped entry after a failed restore', async () => {
    await journal.begin(entry('old'));
    state.loadProject.mockRejectedValue(new Error('disk unavailable'));
    await mount();
    await act(async () => { await current.recoverCrashedProject(); });
    expect(current.hasPendingRecovery).toBe(true);
    expect(await journal.read()).toMatchObject({ projectId: 'old', recoveryAttempts: 1 });
    await act(async () => { await current.dismissRecovery(); });
    expect(current.hasPendingRecovery).toBe(false);
    expect(await journal.read()).toBeNull();
    act(() => renderer.unmount());
  });

  it('does not apply an old project when the journal changes during project loading', async () => {
    await journal.begin(entry('old'));
    let resolveLoad!: (value: { composition: { id: string } }) => void;
    const loading = new Promise<{ composition: { id: string } }>((resolve) => { resolveLoad = resolve; });
    state.loadProject.mockReturnValue(loading);
    await mount();
    const replacement = entry('new');
    await act(async () => {
      const recovery = current.recoverCrashedProject();
      // Let recovery reach the asynchronous project load before replacement.
      for (let i = 0; i < 10 && !state.loadProject.mock.calls.length; i++) await Promise.resolve();
      expect(state.loadProject).toHaveBeenCalledWith('old');
      await journal.begin(replacement);
      resolveLoad({ composition: { id: 'old-document' } });
      await recovery;
    });
    expect(setDocument).not.toHaveBeenCalled();
    expect(setIsDirty).not.toHaveBeenCalled();
    expect(await journal.read()).toEqual(replacement);
    act(() => renderer.unmount());
  });

  it('does not restore or discard a recovery after the account changes during loading', async () => {
    setAccountScope('owner-a');
    await journal.begin(entry('old'));
    let resolveLoad!: (value: { composition: { id: string } }) => void;
    state.loadProject.mockReturnValue(new Promise(resolve => { resolveLoad = resolve; }));
    await mount();
    await act(async () => {
      const recovery = current.recoverCrashedProject();
      for (let i = 0; i < 10 && !state.loadProject.mock.calls.length; i++) await Promise.resolve();
      expect(state.loadProject).toHaveBeenCalledWith('old');
      setAccountScope('owner-b');
      resolveLoad({ composition: { id: 'old-document' } });
      await recovery;
      await current.dismissRecovery();
    });
    expect(setDocument).not.toHaveBeenCalled();
    expect(setIsDirty).not.toHaveBeenCalled();
    expect(current.hasPendingRecovery).toBe(false);
    expect(await journal.read()).toMatchObject({ projectId: 'old', recoveryAttempts: 1 });
    act(() => renderer.unmount());
    setAccountScope(null);
  });

  it('does not show an offer whose journal read finishes after an account change', async () => {
    setAccountScope('owner-a');
    const oldEntry = entry('old');
    await journal.begin(oldEntry);
    let resolveRead!: (value: JournalEntry | null) => void;
    const spy = vi.spyOn(CrashJournal.prototype, 'readRecoverable')
      .mockImplementationOnce(() => new Promise(resolve => { resolveRead = resolve; }));
    function Harness() {
      current = useProjectStore({ initialType: 'look', setDocument, setIsDirty });
      return null;
    }
    await act(async () => { renderer = TestRenderer.create(<Harness />); });
    expect(resolveRead).toBeTypeOf('function');
    await act(async () => {
      setAccountScope('owner-b');
      resolveRead(oldEntry);
    });
    expect(current.hasPendingRecovery).toBe(false);
    expect(await journal.read()).toEqual(oldEntry);
    act(() => renderer.unmount());
    spy.mockRestore();
    setAccountScope(null);
  });

  it('offers a replacement after dismissing a stale prompt, then dismisses the replacement', async () => {
    await journal.begin(entry('old'));
    await mount();
    const replacement = entry('new');
    await journal.begin(replacement);
    await act(async () => { await current.dismissRecovery(); });
    expect(current.hasPendingRecovery).toBe(true);
    expect(await journal.read()).toEqual(replacement);
    await act(async () => { await current.dismissRecovery(); });
    expect(current.hasPendingRecovery).toBe(false);
    expect(await journal.read()).toBeNull();
    act(() => renderer.unmount());
  });
});
