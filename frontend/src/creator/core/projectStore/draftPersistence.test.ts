import { beforeEach, describe, expect, it, vi } from 'vitest';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createEmptyDocument, updateLayerInPage, moveLayerToIndex, getVisibleLayersSorted, type CreatorLayer } from './composition';
import { CreatorDraftService } from './drafts';
import { ProjectStore } from './ProjectStore';
import { AssetRegistry } from './AssetRegistry';
import { CrashJournal } from './CrashJournal';
import { DrawingEditSession } from './DrawingEditSession';
import { CreatorLayerSchema } from './composition';
import { HistoryStack } from './history';
import { resolveInlineTextAppearance } from '../../tools/text/inlineTextAppearance';
import { commitTextEdit } from '../../studio/layers/textLayerFit';
import { authorTextTypography } from '../../../../modules/thryft-media-export/src/textTypography';

const disk = vi.hoisted(() => ({
  files: new Map<string, string>(),
  directories: new Set<string>(),
  corruptTemp: false,
}));
vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));
vi.mock('expo-image-manipulator', () => ({ ImageManipulator: {}, SaveFormat: {} }));
vi.mock('expo-file-system/legacy', () => ({}));
vi.mock('expo-file-system', () => {
  const path = (parts: Array<string | { uri: string }>) => parts.map((part, index) => {
    const uri = typeof part === 'string' ? part : part.uri;
    return index < parts.length - 1 ? uri.replace(/\/+$/, '') : uri;
  }).join('/');
  class Directory {
    uri: string;
    constructor(...parts: Array<string | { uri: string }>) { this.uri = path(parts); }
    get exists() { return disk.directories.has(this.uri); }
    create() { disk.directories.add(this.uri); }
    delete() {
      for (const key of disk.files.keys()) if (key.startsWith(this.uri)) disk.files.delete(key);
      disk.directories.delete(this.uri);
    }
  }
  class File {
    uri: string;
    constructor(...parts: Array<string | { uri: string }>) { this.uri = path(parts); }
    get exists() { return disk.files.has(this.uri); }
    get size() { return disk.files.get(this.uri)?.length ?? 0; }
    get parentDirectory() { return new Directory(this.uri.slice(0, this.uri.lastIndexOf('/'))); }
    create() { disk.files.set(this.uri, ''); }
    write(value: string) {
      // Simulates a torn project.json.tmp — the crash journal has its own
      // verified tmp→rename path and is not part of this fault injection.
      disk.files.set(this.uri, disk.corruptTemp && this.uri.endsWith('project.json.tmp') ? '{broken' : value);
    }
    textSync() {
      const value = disk.files.get(this.uri);
      if (value === undefined) throw new Error('Missing file');
      return value;
    }
    async text() { return this.textSync(); }
    delete() { disk.files.delete(this.uri); }
    async copy(target: File) { disk.files.set(target.uri, this.textSync()); }
    moveSync(target: File) {
      disk.files.set(target.uri, this.textSync());
      disk.files.delete(this.uri);
      this.uri = target.uri;
    }
  }
  return { Directory, File, Paths: { document: { uri: 'file:///documents/' } } };
});

describe('native draft durability', () => {
  const createLayer = (_type: 'media', payload: { mediaUri: string; mediaType: 'image' | 'video' }): CreatorLayer => ({
    id: 'media_1', type: 'media', x: 0.5, y: 0.5, width: 1, height: 1,
    scale: 1, rotation: 0, zIndex: 0, locked: false, hidden: false, opacity: 1,
    payload: { ...payload, contentFit: 'contain', opacity: 1 },
  });
  const index = new Map<string, string>();
  beforeEach(() => {
    disk.files.clear(); disk.directories.clear(); index.clear(); disk.corruptTemp = false;
    vi.mocked(AsyncStorage.getItem).mockImplementation(async (key) => index.get(key) ?? null);
    vi.mocked(AsyncStorage.setItem).mockImplementation(async (key, value) => { index.set(key, value); });
    vi.mocked(AsyncStorage.removeItem).mockImplementation(async (key) => { index.delete(key); });
  });

  it('reopens completed in-tool strokes and owned media before Done is pressed', async () => {
    let document = createEmptyDocument('look');
    const source = 'file:///cache/drawing-photo.jpg'; disk.files.set(source, 'original-photo');
    document.pages[0].layers = [createLayer('media', { mediaUri: source, mediaType: 'image' })];
    const layer = CreatorLayerSchema.parse({ id: 'ink', type: 'draw', width: 1, height: 1,
      payload: { strokes: [{ points: [{ x: 0.2, y: 0.6 }], width: 8, color: '#ffffff', tool: 'pen', sourceWidth: 360 }] } });
    if (layer.type !== 'draw') throw new Error('Expected drawing');
    const commit = vi.fn();
    const session = new DrawingEditSession({ read: () => document, preview: next => { document = next; },
      persist: () => CreatorDraftService.saveDraft(document), commit }, document.pages[0].id, { ...layer, payload: { ...layer.payload, strokes: [] } }, false);
    session.preview(layer); await session.checkpoint();
    disk.files.delete(source);
    const reopened = (await CreatorDraftService.loadDraft(document.id))!;
    const media = reopened.pages[0].layers.find(item => item.type === 'media');
    if (media?.type !== 'media') throw new Error('Expected owned media');
    expect(disk.files.get(media.payload.mediaUri)).toBe('original-photo');
    expect(reopened.pages[0].layers.find(item => item.type === 'draw')).toEqual(layer);
    expect(commit).not.toHaveBeenCalled();
    await session.discard();
    expect((await CreatorDraftService.loadDraft(document.id))!.pages[0].layers.some(item => item.type === 'draw')).toBe(false);
  });

  it('reopens the committed layer stack without flattening editable objects', async () => {
    const doc = createEmptyDocument('look');
    doc.pages[0].layers = ['background', 'caption', 'foreground'].map((id, zIndex) => CreatorLayerSchema.parse({
      id, type: 'text', zIndex, payload: { text: id, textColor: '#ffffff', textStyle: 'clean', alignment: 'center', opacity: 1 },
    }));
    const reordered = moveLayerToIndex(doc, 0, 'foreground', 0);
    await CreatorDraftService.saveDraft(reordered);
    const reopened = await CreatorDraftService.loadDraft(doc.id);
    expect(reopened).not.toBeNull();
    expect(getVisibleLayersSorted(reopened!.pages[0]).map(layer => layer.id)).toEqual(['foreground', 'background', 'caption']);
    expect(reopened!.pages[0].layers.map(layer => layer.type)).toEqual(['text', 'text', 'text']);
    const project = await new ProjectStore().loadProject(doc.id);
    expect(project?.composition.pages[0].layers.map(layer => [layer.id, layer.zIndex]))
      .toEqual([['foreground', 0], ['background', 1], ['caption', 2]]);
  });

  it('reopens editable media after its source cache and legacy JSON are removed', async () => {
    const doc = createEmptyDocument('look');
    const source = 'file:///cache/camera.jpg';
    disk.files.set(source, 'original-image-bytes');
    const media = createLayer('media', { mediaUri: source, mediaType: 'image' });
    doc.pages[0].layers.push({ ...media, rotation: 17, scale: 1.3 });
    await CreatorDraftService.saveDraft(doc);
    disk.files.delete(source);
    index.delete(`creator_draft_${doc.id}`);
    const loaded = await CreatorDraftService.loadDraft(doc.id);
    expect(loaded).not.toBeNull();
    const layer = loaded!.pages[0].layers[0];
    expect(layer.rotation).toBe(17);
    expect(layer.scale).toBe(1.3);
    expect(layer.type).toBe('media');
    if (layer.type !== 'media') throw new Error('Expected media');
    expect(layer.payload.mediaUri).toContain('/creator_projects/');
    expect(disk.files.get(layer.payload.mediaUri)).toBe('original-image-bytes');
    expect(doc.pages[0].layers[0]).toEqual({ ...media, rotation: 17, scale: 1.3 });
  });

  it('commits and reopens a picked RGBA text fill as one undoable edit without changing its custom background', async () => {
    const doc = createEmptyDocument('look');
    const layer = CreatorLayerSchema.parse({
      id: 'caption_1', type: 'text', x: 0.5, y: 0.5, width: 0.6, height: 0.2,
      payload: {
        text: 'Original caption', textStyle: 'clean',
        fill: { space: 'srgb', r: 0.08, g: 0.08, b: 0.08, a: 1 },
        textColor: '#141414',
        background: { color: { space: 'srgb', r: 0.2, g: 0.3, b: 0.4, a: 0.42 }, radius: 9, paddingX: 13, paddingY: 7 },
      },
    });
    if (layer.type !== 'text') throw new Error('Expected text layer');
    doc.pages[0].layers = [layer];
    const previousFill = layer.payload.fill;
    const authoredBackground = layer.payload.background;
    const chosenFill = { space: 'srgb' as const, r: 0.12, g: 0.48, b: 0.9, a: 0.36 };
    const resolvedAppearance = resolveInlineTextAppearance(layer.payload, 'semi', '#ffffff', chosenFill);
    const styleUpdates = authorTextTypography({
      ...layer.payload,
      text: 'Updated caption',
      ...resolvedAppearance,
    });
    const history = new HistoryStack(doc);
    let current = doc;
    let committedLabel: string | undefined;
    const replaceLayer = (id: string, updates: Partial<CreatorLayer>, label?: string) => {
      const next = updateLayerInPage(current, 0, id, updates);
      current = next;
      committedLabel = label;
      history.push(next, label ?? 'Edit text', false);
    };

    expect(commitTextEdit({
      isDraft: false,
      layer,
      text: 'Updated caption',
      styleUpdates,
      addLayer: () => { throw new Error('Existing caption must update'); },
      updateLayer: replaceLayer,
      removeLayer: () => { throw new Error('Nonempty caption must remain'); },
    })).toBe('updated');
    expect(committedLabel).toBe('Edit text');
    const updated = current.pages[0].layers[0];
    if (updated.type !== 'text') throw new Error('Expected updated text layer');
    expect(updated.payload.fill).toEqual(chosenFill);
    expect(updated.payload.fill?.a).toBe(0.36);
    expect(updated.payload.textColor).toBe(resolvedAppearance.textColor);
    expect(updated.payload.background).toEqual(authoredBackground);

    await CreatorDraftService.saveDraft(current);
    const reopened = (await CreatorDraftService.loadDraft(doc.id))!;
    const persistedProject = await new ProjectStore().loadProject(doc.id);
    const persisted = reopened.pages[0].layers[0];
    if (persisted.type !== 'text') throw new Error('Expected reopened text layer');
    expect(persisted.payload.fill).toEqual(chosenFill);
    expect(persisted.payload.fill?.a).toBe(0.36);
    expect(persisted.payload.textColor).toBe(resolvedAppearance.textColor);
    expect(persisted.payload.background).toEqual(authoredBackground);
    expect(persistedProject?.composition.pages[0].layers[0]).toEqual(persisted);

    const undone = history.undo();
    expect(undone?.document.pages[0].layers[0]).toEqual(layer);
    if (!undone || undone.document.pages[0].layers[0].type !== 'text') throw new Error('Expected original text layer after undo');
    expect(undone.document.pages[0].layers[0].payload.fill).toEqual(previousFill);
    expect(history.undo()).toBeNull();
    const redone = history.redo();
    expect(redone?.document.pages[0].layers[0]).toEqual(updated);
    if (!redone || redone.document.pages[0].layers[0].type !== 'text') throw new Error('Expected committed text layer after redo');
    expect(redone.document.pages[0].layers[0].payload.fill).toEqual(chosenFill);
  });

  it('persists a picked text-range color through reopen, undo, and redo', async () => {
    const doc = createEmptyDocument('look');
    const parsed = CreatorLayerSchema.parse({
      id: 'caption_range', type: 'text', x: 0.5, y: 0.5, width: 0.6, height: 0.2,
      payload: { text: 'Color me', textStyle: 'clean', fill: { space: 'srgb', r: 1, g: 1, b: 1, a: 1 } },
    });
    if (parsed.type !== 'text') throw new Error('Expected text layer');
    const layer = parsed;
    doc.pages[0].layers = [layer];
    const pickedRange = [{ start: 6, end: 8, fill: { space: 'srgb' as const, r: 0.2, g: 0.65, b: 0.92, a: 0.42 } }];
    const history = new HistoryStack(doc);
    let current = doc;
    const updateLayer = (id: string, updates: Partial<CreatorLayer>, label?: string) => {
      current = updateLayerInPage(current, 0, id, updates);
      history.push(current, label ?? 'Edit text', false);
    };

    expect(commitTextEdit({
      isDraft: false,
      layer,
      text: 'Color me',
      styleUpdates: { colorRanges: pickedRange },
      addLayer: () => { throw new Error('Existing caption must update'); },
      updateLayer,
      removeLayer: () => { throw new Error('Nonempty caption must remain'); },
    })).toBe('updated');
    const updated = current.pages[0].layers[0];
    if (updated.type !== 'text') throw new Error('Expected updated text layer');
    expect(updated.payload.colorRanges).toEqual(pickedRange);

    await CreatorDraftService.saveDraft(current);
    const reopened = (await CreatorDraftService.loadDraft(doc.id))!;
    const persisted = reopened.pages[0].layers[0];
    if (persisted.type !== 'text') throw new Error('Expected reopened text layer');
    expect(persisted.payload.colorRanges).toEqual(pickedRange);
    expect((await new ProjectStore().loadProject(doc.id))?.composition.pages[0].layers[0]).toEqual(persisted);

    const undone = history.undo();
    if (!undone || undone.document.pages[0].layers[0].type !== 'text') throw new Error('Expected original caption after undo');
    expect(undone.document.pages[0].layers[0].payload.colorRanges).toBeUndefined();
    const redone = history.redo();
    if (!redone || redone.document.pages[0].layers[0].type !== 'text') throw new Error('Expected colored caption after redo');
    expect(redone.document.pages[0].layers[0].payload.colorRanges).toEqual(pickedRange);
  });

  it('reuses owned media and preserves assets across later edits', async () => {
    const doc = createEmptyDocument('poster');
    const uri = 'file:///cache/clip.mp4';
    disk.files.set(uri, 'video-bytes');
    doc.pages[0].layers.push(createLayer('media', { mediaUri: uri, mediaType: 'video' }));
    await CreatorDraftService.saveDraft(doc);
    disk.files.delete(uri);
    await CreatorDraftService.saveDraft({ ...doc, metadata: { ...doc.metadata, caption: 'New caption' } });
    const pkg = await new ProjectStore().loadProject(doc.id);
    expect(Object.keys(pkg!.assets)).toHaveLength(1);
    expect(pkg!.composition.metadata.caption).toBe('New caption');
  });

  it('rejects a failed first media copy without publishing a draft index entry', async () => {
    const doc = createEmptyDocument('look');
    doc.pages[0].layers.push(createLayer('media', { mediaUri: 'file:///missing.jpg', mediaType: 'image' }));
    await expect(CreatorDraftService.saveDraft(doc)).rejects.toThrow('preserve draft media');
    expect(await CreatorDraftService.listDrafts()).toEqual([]);
    expect(await CreatorDraftService.loadDraft(doc.id)).toBeNull();
  });

  it('preserves an unreadable stored payload as a .salvage sidecar before overwriting', async () => {
    const doc = createEmptyDocument('look');
    const key = `creator_draft_${doc.id}`;
    index.set(key, '{broken payload that cannot be parsed');
    await CreatorDraftService.saveDraft(doc);
    // The original bytes survive the overwrite; the repaired draft lands
    // in the primary slot.
    expect(index.get(`${key}.salvage`)).toBe('{broken payload that cannot be parsed');
    expect(JSON.parse(index.get(key)!)).toMatchObject({ id: doc.id });
  });

  it('does not sidecar a healthy stored payload on re-save', async () => {
    const doc = createEmptyDocument('look');
    await CreatorDraftService.saveDraft(doc);
    await CreatorDraftService.saveDraft({ ...doc, metadata: { ...doc.metadata, caption: 'Later' } });
    expect(index.get(`creator_draft_${doc.id}.salvage`)).toBeUndefined();
  });

  it('does not claim a failed checkpoint or return an unregistered asset ID', async () => {
    const doc = createEmptyDocument('look');
    await CreatorDraftService.saveDraft(doc);
    disk.files.set('file:///new.jpg', 'bytes');
    disk.corruptTemp = true;
    const asset = await new AssetRegistry(new ProjectStore()).importAsset(doc.id, 'file:///new.jpg', {
      type: 'image', source: 'gallery',
    });
    expect(asset).toBeNull();
    await expect(CreatorDraftService.saveDraft({ ...doc, metadata: { ...doc.metadata, caption: 'Unsaved' } }))
      .rejects.toThrow('persist draft');
    disk.corruptTemp = false;
    expect((await CreatorDraftService.loadDraft(doc.id))!.metadata.caption).not.toBe('Unsaved');
    const journal = new CrashJournal(new ProjectStore().getBaseDir());
    expect(await journal.read()).toMatchObject({ projectId: doc.id, data: { metadata: { caption: 'Unsaved' } } });
    await CreatorDraftService.saveDraft(doc);
    expect(await journal.hasPending()).toBe(false);
  });

  it('recovers a corrupted primary from the previous checkpoint', async () => {
    const doc = createEmptyDocument('look');
    await CreatorDraftService.saveDraft(doc);
    await CreatorDraftService.saveDraft({ ...doc, metadata: { ...doc.metadata, caption: 'Later' } });
    disk.files.set(new ProjectStore().getProjectJsonPath(doc.id), '{broken');
    const recovered = await CreatorDraftService.loadDraft(doc.id);
    expect(recovered!.metadata.caption).toBe(doc.metadata.caption);
    disk.files.set(new ProjectStore().getProjectJsonPath(doc.id), '{broken-again');
    expect((await CreatorDraftService.loadDraft(doc.id))!.metadata.caption).toBe(doc.metadata.caption);
  });

  it('serializes concurrent drafts without losing either listing entry', async () => {
    const a = createEmptyDocument('look');
    const b = createEmptyDocument('poster');
    await Promise.all([CreatorDraftService.saveDraft(a), CreatorDraftService.saveDraft(b)]);
    expect((await CreatorDraftService.listDrafts()).map((draft) => draft.id).sort()).toEqual([a.id, b.id].sort());
  });

  it('deletes the owned project and legacy document together', async () => {
    const doc = createEmptyDocument('look');
    await CreatorDraftService.saveDraft(doc);
    await CreatorDraftService.deleteDraft(doc.id);
    expect(await CreatorDraftService.loadDraft(doc.id)).toBeNull();
    expect(await CreatorDraftService.listDrafts()).toEqual([]);
  });

  it('preserves folder moves queued alongside an autosave', async () => {
    const doc = createEmptyDocument('look');
    await CreatorDraftService.saveDraft(doc);
    const folder = await CreatorDraftService.createFolder('Campaign');
    await Promise.all([
      CreatorDraftService.moveDraftToFolder(doc.id, folder.id),
      CreatorDraftService.saveDraft({ ...doc, metadata: { ...doc.metadata, title: 'New title' } }),
    ]);
    expect((await CreatorDraftService.listDrafts())[0]).toMatchObject({ folderId: folder.id, title: 'New title' });
  });

  it('does not persist a malformed editable document', async () => {
    const doc = createEmptyDocument('look');
    await expect(CreatorDraftService.saveDraft({ ...doc, pages: [] })).rejects.toThrow('Invalid draft document');
    expect(await CreatorDraftService.listDrafts()).toEqual([]);
  });

  it('rejects traversal outside project storage', () => {
    expect(() => new ProjectStore().getProjectDir('../other')).toThrow('Invalid project ID');
  });

  it('preserves a background, thumbnail and cutout mask with their editable references', async () => {
    const doc = createEmptyDocument('look');
    const image = 'file:///cache/photo.jpg';
    const mask = 'file:///cache/mask.png';
    disk.files.set(image, 'photo'); disk.files.set(mask, 'alpha-mask');
    doc.canvas.background = { type: 'image', value: image };
    doc.assetRegistry = { cutout: { type: 'image', uri: mask } };
    const layer = createLayer('media', { mediaUri: image, mediaType: 'image' });
    if (layer.type !== 'media') throw new Error('Expected media');
    doc.pages[0].layers.push({ ...layer, maskRef: 'cutout', payload: { ...layer.payload, thumbnailUri: image } });
    await CreatorDraftService.saveDraft(doc);
    disk.files.delete(image); disk.files.delete(mask);
    const reopened = (await CreatorDraftService.loadDraft(doc.id))!;
    expect(disk.files.get(reopened.canvas.background.value as string)).toBe('photo');
    expect(disk.files.get(reopened.assetRegistry!.cutout.uri)).toBe('alpha-mask');
    const savedLayer = reopened.pages[0].layers[0];
    if (savedLayer.type !== 'media') throw new Error('Expected media');
    expect(savedLayer.maskRef).toBe('cutout');
    expect(savedLayer.payload.thumbnailUri).toBe(savedLayer.payload.mediaUri);
  });

  it('recovers when the envelope is valid but the editable composition is corrupt', async () => {
    const doc = createEmptyDocument('look');
    await CreatorDraftService.saveDraft(doc);
    await CreatorDraftService.saveDraft({ ...doc, metadata: { ...doc.metadata, caption: 'Later' } });
    const file = new ProjectStore().getProjectJsonPath(doc.id);
    const pkg = JSON.parse(disk.files.get(file)!);
    disk.files.set(file, JSON.stringify({ ...pkg, composition: {} }));
    expect((await CreatorDraftService.loadDraft(doc.id))!.metadata.caption).toBe(doc.metadata.caption);
  });

  it('clears an interrupted-save journal when its draft is explicitly deleted', async () => {
    const doc = createEmptyDocument('look');
    await CreatorDraftService.saveDraft(doc);
    disk.corruptTemp = true;
    await expect(CreatorDraftService.saveDraft(doc)).rejects.toThrow();
    const journal = new CrashJournal(new ProjectStore().getBaseDir());
    expect(await journal.hasPending()).toBe(true);
    await CreatorDraftService.deleteDraft(doc.id);
    expect(await journal.hasPending()).toBe(false);
  });

  // ── Recovery model fields (snap_editor_recovery) ──────────────────
  // The journaled entry doubles as the recovery model: `hasUserEdit`
  // gates the restore offer and `lastEditTime` feeds the 24h expiry.
  // An interrupted save is the only way to observe the model — a
  // successful save checkpoints it away.

  it('journals the recovery model with lastEditTime and hasUserEdit for an edited session', async () => {
    const doc = createEmptyDocument('look');
    disk.files.set('file:///cache/photo.jpg', 'photo');
    doc.pages[0].layers.push(
      createLayer('media', { mediaUri: 'file:///cache/photo.jpg', mediaType: 'image' }),
    );
    await CreatorDraftService.saveDraft(doc);
    disk.corruptTemp = true;
    // Recent enough to stay inside the 24h recovery window.
    const updatedAt = new Date(Date.now() - 60_000).toISOString();
    const edited = {
      ...doc,
      updatedAt,
      metadata: { ...doc.metadata, caption: 'Interrupted' },
    };
    await expect(CreatorDraftService.saveDraft(edited)).rejects.toThrow();
    disk.corruptTemp = false;
    const journal = new CrashJournal(new ProjectStore().getBaseDir());
    const pending = await journal.readRecoverable();
    expect(pending).toMatchObject({
      projectId: doc.id,
      action: 'save-draft',
      hasUserEdit: true,
      lastEditTime: Date.parse(updatedAt),
    });
    expect(pending?.recoveryAttempts ?? 0).toBe(0);
    expect(pending?.data).toMatchObject({ metadata: { caption: 'Interrupted' } });
  });

  it('marks a pristine journaled session ineligible for recovery', async () => {
    const doc = createEmptyDocument('look');
    disk.corruptTemp = true;
    await expect(CreatorDraftService.saveDraft(doc)).rejects.toThrow();
    disk.corruptTemp = false;
    const journal = new CrashJournal(new ProjectStore().getBaseDir());
    // The marker exists — crash detection is about the write, not the
    // content — but readRecoverable clears it instead of offering it.
    expect(await journal.read()).toMatchObject({ hasUserEdit: false });
    expect(await journal.readRecoverable()).toBeNull();
    expect(await journal.read()).toBeNull();
  });
});
