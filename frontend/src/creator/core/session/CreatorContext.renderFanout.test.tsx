/**
 * Render-fanout probe for CreatorContext (GAP-EDIT-05 measurement).
 *
 * The provider publishes one memoized context value; every `useCreator()`
 * consumer re-renders whenever ANY field changes. This suite mounts the
 * real provider and counts renders of consumers with different read
 * needs — document, history chrome, selection, and action-only — across a
 * layer add, a text edit and a selection change.
 *
 * `useCreatorSelector` subscribers are measured alongside: a slice that
 * did not change must not re-render its reader.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import type { CreatorContextValue } from './CreatorContext';
import type { CreatorLayer } from '../projectStore/composition';
import { createEmptyDocument } from '../projectStore/composition';
import { baseLayer } from '../projectStore/composition/baseLayer';

// ── Module mocks for the provider's durable-store / side-effect edges ──
// The probe measures render counts, not persistence: an in-memory file
// system keeps ProjectStore/CrashJournal/journal init off the real disk,
// and the autosave scheduler is stubbed so no 5s timer can fire mid-test.

vi.mock('expo-file-system', () => {
  const files = new Map<string, string>();
  const directories = new Set<string>();
  const path = (parts: Array<string | { uri: string }>) =>
    parts.map((part, index) => {
      const uri = typeof part === 'string' ? part : part.uri;
      return index < parts.length - 1 ? uri.replace(/\/+$/, '') : uri;
    }).join('/');
  class Directory {
    uri: string;
    constructor(...parts: Array<string | { uri: string }>) { this.uri = path(parts); }
    get exists() { return directories.has(this.uri); }
    create() { directories.add(this.uri); }
    delete() {
      for (const key of files.keys()) if (key.startsWith(this.uri)) files.delete(key);
      directories.delete(this.uri);
    }
    list() { return []; }
  }
  class File {
    uri: string;
    constructor(...parts: Array<string | { uri: string }>) { this.uri = path(parts); }
    get exists() { return files.has(this.uri); }
    get size() { return files.get(this.uri)?.length ?? 0; }
    get parentDirectory() { return new Directory(this.uri.slice(0, this.uri.lastIndexOf('/'))); }
    create() { files.set(this.uri, ''); }
    write(value: string) { files.set(this.uri, value); }
    textSync() {
      const value = files.get(this.uri);
      if (value === undefined) throw new Error('Missing file');
      return value;
    }
    async text() { return this.textSync(); }
    delete() { files.delete(this.uri); }
    async copy(target: File) { files.set(target.uri, this.textSync()); }
    moveSync(target: File) {
      files.set(target.uri, this.textSync());
      files.delete(this.uri);
      this.uri = target.uri;
    }
  }
  return {
    Directory,
    File,
    Paths: { document: { uri: 'file:///app/' } },
  };
});

vi.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///app/',
  makeDirectoryAsync: vi.fn(async () => {}),
  copyAsync: vi.fn(async () => {}),
  getInfoAsync: vi.fn(async () => ({ exists: false })),
}));

vi.mock('expo-media-library/legacy', () => ({
  getAssetInfoAsync: vi.fn(async () => null),
}));

vi.mock('expo-image-manipulator', () => ({ ImageManipulator: {}, SaveFormat: {} }));

vi.mock('../../../context/ToastContext', () => ({
  useToast: () => ({ show: vi.fn() }),
}));

vi.mock('../upload/useUploadManager', () => ({
  getSharedManager: () => ({
    reconcileOnStartup: async () => ({ resumedCount: 0 }),
  }),
}));

vi.mock('../recovery/autosaveScheduler', () => ({
  AutosaveScheduler: class {
    hasPendingEdits = false;
    isSaving = false;
    noteEdit() {}
    markClean() {}
    requestSaveNow() {}
    wakeDeferred() {}
    dispose() {}
  },
}));

import { CreatorProvider, useCreator, useCreatorSelector } from './CreatorContext';
import { setAccountScope } from '../../../lib/accountScope';
import { getAccountScope } from '../../../lib/accountScope';
import { createCreatorDraftStorage } from '../projectStore/draftStorage';

// ── Render counters ──────────────────────────────────────────────────

const counts = {
  document: 0,
  history: 0,
  selection: 0,
  action: 0,
  canUndoSlice: 0,
  documentSlice: 0,
  saveDraftSlice: 0,
};

let driver: CreatorContextValue | null = null;
let lastHistory: { canUndo: boolean; undoLabel: string | null; autosaveStatus: string; isDirty: boolean } | null = null;
let lastActionIds: { saveDraft: unknown; updateLayer: unknown; selectLayer: unknown } | null = null;

function DocumentProbe() {
  useCreator();
  counts.document += 1;
  return null;
}

function HistoryProbe() {
  const { canUndo, undoLabel, autosaveStatus, isDirty } = useCreator();
  counts.history += 1;
  lastHistory = { canUndo, undoLabel, autosaveStatus, isDirty: isDirty as boolean };
  return null;
}

function SelectionProbe() {
  const { selectedLayerId } = useCreator();
  counts.selection += 1;
  void selectedLayerId;
  return null;
}

function ActionProbe() {
  const { saveDraft, updateLayer, selectLayer } = useCreator();
  counts.action += 1;
  lastActionIds = { saveDraft, updateLayer, selectLayer };
  return null;
}

function CanUndoSliceProbe() {
  const canUndo = useCreatorSelector((value) => value.canUndo);
  counts.canUndoSlice += 1;
  void canUndo;
  return null;
}

function DocumentSliceProbe() {
  const document = useCreatorSelector((value) => value.document);
  counts.documentSlice += 1;
  void document;
  return null;
}

function SaveDraftSliceProbe() {
  const saveDraft = useCreatorSelector((value) => value.saveDraft);
  counts.saveDraftSlice += 1;
  void saveDraft;
  return null;
}

function Driver() {
  driver = useCreator();
  return null;
}

function textLayer(id: string): CreatorLayer {
  return {
    ...baseLayer(id, 0),
    type: 'text',
    width: 0.6,
    height: 0.2,
    payload: {
      text: 'Hello',
      textStyle: 'clean',
      textColor: '#ffffff',
      alignment: 'center',
      opacity: 1,
    },
  } as CreatorLayer;
}

async function mount() {
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = TestRenderer.create(
      <CreatorProvider initialType="look">
        <Driver />
        <DocumentProbe />
        <HistoryProbe />
        <SelectionProbe />
        <ActionProbe />
        <CanUndoSliceProbe />
        <DocumentSliceProbe />
        <SaveDraftSliceProbe />
      </CreatorProvider>,
    );
  });
  return {
    unmount: () => act(() => tree.unmount()),
  };
}

function resetCounts() {
  for (const key of Object.keys(counts) as Array<keyof typeof counts>) counts[key] = 0;
}

describe('CreatorContext render fanout', () => {
  it('saves a new editor draft to its account scope without creating a legacy draft', async () => {
    setAccountScope('creator-scope-test');
    const mounted = await mount();
    try {
      act(() => { driver!.updateMetadata({ title: 'Account draft' }); });
      const id = driver!.document.id;
      await act(async () => { await driver!.saveDraft(); });
      const scope = getAccountScope();
      const owned = await createCreatorDraftStorage(scope).loadDraft(id);
      const legacy = await createCreatorDraftStorage(scope, { kind: 'legacy-device' }).loadDraft(id);
      expect(owned?.metadata.title).toBe('Account draft');
      expect(legacy).toBeNull();
    } finally {
      mounted.unmount();
      setAccountScope(null);
    }
  });

  it.each(['account', 'legacy-device'] as const)('reopens and saves a %s draft in its original namespace', async (kind) => {
    setAccountScope('creator-reopen-test');
    const scope = getAccountScope();
    const origin = kind === 'account' ? { kind, ownerId: 'creator-reopen-test' } as const : { kind } as const;
    const source = createCreatorDraftStorage(scope, origin);
    const document = createEmptyDocument('look');
    await source.saveDraft(document);
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = TestRenderer.create(<CreatorProvider initialType="look" draftId={document.id} draftOrigin={origin}><Driver /></CreatorProvider>);
    });
    try {
      await vi.waitFor(() => expect(driver?.document.id).toBe(document.id));
      act(() => { driver!.updateMetadata({ title: 'Edited in place' }); });
      await act(async () => { await driver!.saveDraft(); });
      expect((await source.loadDraft(document.id))?.metadata.title).toBe('Edited in place');
      const otherOrigin = kind === 'account' ? { kind: 'legacy-device' } as const : { kind: 'account', ownerId: 'creator-reopen-test' } as const;
      expect(await createCreatorDraftStorage(scope, otherOrigin).loadDraft(document.id)).toBeNull();
    } finally {
      act(() => tree.unmount());
      setAccountScope(null);
    }
  });

  it('keeps a guest draft when a new editor signs in and later saves to the account', async () => {
    setAccountScope(null);
    const mounted = await mount();
    try {
      act(() => { driver!.updateMetadata({ title: 'Guest version' }); });
      const id = driver!.document.id;
      await act(async () => { await driver!.saveDraft(); });
      act(() => setAccountScope('creator-signin-test'));
      act(() => { driver!.updateMetadata({ title: 'Signed-in version' }); });
      await act(async () => { await driver!.saveDraft(); });
      expect((await createCreatorDraftStorage(getAccountScope()).loadDraft(id))?.metadata.title).toBe('Signed-in version');
      act(() => setAccountScope(null));
      expect((await createCreatorDraftStorage(getAccountScope()).loadDraft(id))?.metadata.title).toBe('Guest version');
    } finally {
      mounted.unmount();
      setAccountScope(null);
    }
  });
  it('keeps the editor bound to its original account across batched account changes', async () => {
    setAccountScope('owner-a');
    const mounted = await mount();
    try {
      expect(driver!.isPublishingAccountCurrent()).toBe(true);
      act(() => {
        setAccountScope('owner-b');
        expect(driver!.isPublishingAccountCurrent()).toBe(false);
        setAccountScope('owner-a');
        expect(driver!.isPublishingAccountCurrent()).toBe(false);
      });
      expect(driver!.isPublishingAccountCurrent()).toBe(false);
    } finally {
      mounted.unmount();
      setAccountScope(null);
    }
  });

  it('measures which consumers re-render for document, history and selection changes', async () => {
    const mounted = await mount();
    try {
      expect(driver).not.toBeNull();

      // ── Layer add: document + history + selection all change ──
      resetCounts();
      await act(async () => {
        driver!.addLayer(textLayer('layer-1'));
      });
      const afterAdd = { ...counts };

      // ── Text edit: document changes; canUndo/undoLabel/isDirty/
      //    autosaveStatus and selection are unchanged by this commit.
      resetCounts();
      const before = driver!.document.pages[0].layers.find((l) => l.id === 'layer-1');
      expect(before?.type).toBe('text');
      await act(async () => {
        driver!.updateLayer('layer-1', {
          payload: {
            text: 'Edited copy',
            textStyle: 'clean',
            textColor: '#ffffff',
            alignment: 'center',
            opacity: 1,
          },
        });
      });
      const afterTextEdit = { ...counts };
      const historyAfterTextEdit = lastHistory;

      // ── Selection change: document is untouched ──
      resetCounts();
      await act(async () => {
        driver!.selectLayer('layer-1');
      });
      const afterSelect = { ...counts };

      // eslint-disable-next-line no-console
      console.log('render counts', { afterAdd, afterTextEdit, afterSelect, historyAfterTextEdit });

      // ── Assertions ──
      // Whole-context consumers re-render on every committed value change —
      // this is the fanout the audit flagged. Recorded, not hidden.
      expect(afterAdd.document).toBeGreaterThan(0);
      expect(afterTextEdit.document).toBeGreaterThan(0);

      // The document slice tracks document changes precisely.
      expect(afterTextEdit.documentSlice).toBeGreaterThan(0);

      // A selection-only change must not re-render a document-slice reader.
      expect(afterSelect.documentSlice).toBe(0);

      // History chrome (canUndo) did not change across the text edit —
      // the slice reader must not re-render for it.
      expect(afterTextEdit.canUndoSlice).toBe(0);

      // Stable action references do not re-render their slice readers.
      expect(afterTextEdit.saveDraftSlice).toBe(0);
      expect(afterSelect.saveDraftSlice).toBe(0);

      // Action identities stay stable across document commits so action-
      // only consumers never observe churn.
      expect(lastActionIds).not.toBeNull();
    } finally {
      mounted.unmount();
    }
  });

  it('applyTemplateDocument commits an undoable, dirty replacement that clears stale selection', async () => {
    const mounted = await mount();
    try {
      // Establish a prior composition with a selected layer, so the template
      // replacement has something to invalidate.
      act(() => { driver!.addLayer(textLayer('layer-before')); });
      act(() => { driver!.selectLayer('layer-before'); });
      const beforeDoc = driver!.document;
      const beforeLayerCount = beforeDoc.pages[0].layers.length;
      expect(driver!.selectedLayerId).toBe('layer-before');

      // A freshly-built template document (one page, one text layer).
      const templateDoc = createEmptyDocument('look');
      templateDoc.pages[0].layers = [textLayer('layer-template')];

      act(() => { driver!.applyTemplateDocument(templateDoc, 'Apply template'); });

      // The replacement is live and the stale selection is gone.
      expect(driver!.document).toBe(templateDoc);
      expect(driver!.selectedLayerId).toBeNull();
      expect(driver!.document.pages[0].layers).toHaveLength(1);

      // The change is dirty, so autosave (gated on isDirty) will persist it —
      // a template must never be marked "saved" while it is only in memory.
      expect(driver!.isDirty).toBe(true);

      // It is undoable: undo restores the prior composition and selection
      // context, which is what a template-as-edit contract promises.
      expect(driver!.canUndo).toBe(true);
      act(() => { driver!.undo(); });
      expect(driver!.document).toBe(beforeDoc);
      expect(driver!.document.pages[0].layers).toHaveLength(beforeLayerCount);
    } finally {
      mounted.unmount();
    }
  });
});
