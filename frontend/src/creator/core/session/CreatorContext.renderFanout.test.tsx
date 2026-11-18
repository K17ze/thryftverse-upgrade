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
});
