import { beforeEach, describe, expect, it, vi } from 'vitest';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { File } from 'expo-file-system';
import { commitTextEdit, createEmptyDocument, getVisibleLayersSorted, moveLayerToIndex, resolveInlineTextAppearance, updateLayerInPage, type CreatorLayer } from './composition';
import { CreatorDraftService, DRAFT_UNDO_WINDOW_MS } from './drafts';
import { ProjectStore } from './ProjectStore';
import { AssetRegistry } from './AssetRegistry';
import { CrashJournal } from './CrashJournal';
import { DrawingEditSession } from './DrawingEditSession';
import { CreatorLayerSchema } from './composition';
import { HistoryStack } from './history';
import { authorTextTypography } from '../../../../modules/thryft-media-export/src/textTypography';
import { duplicateDocument } from './composition/duplicateDocument';
import { buildReplacedMediaLayer } from './composition/replaceMediaLayer';

const disk = vi.hoisted(() => ({
  files: new Map<string, string>(),
  directories: new Set<string>(),
  corruptTemp: false,
}));
vi.mock('react-native', () => ({ Platform: { OS: 'android' }, I18nManager: { isRTL: false, forceRTL: () => {} } }));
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
  const createLayer = (_type: 'media', payload: { mediaUri: string; mediaType: 'image' | 'video' }): Extract<CreatorLayer, { type: 'media' }> => ({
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

  it('reports unreadable indexes instead of presenting an empty library', async () => {
    index.set('creator_draft_index', '{broken');
    await expect(CreatorDraftService.listDrafts()).rejects.toThrow();
    index.delete('creator_draft_index');
    index.set('@thryftverse/creator/folders', '{broken');
    await expect(CreatorDraftService.getFolders()).rejects.toThrow();
  });

  it('preserves unreadable folder bytes when a folder mutation is attempted', async () => {
    const folderKey = '@thryftverse/creator/folders';
    index.set(folderKey, '{broken');
    await expect(CreatorDraftService.createFolder('New')).rejects.toThrow();
    await expect(CreatorDraftService.renameFolder('folder', 'Name')).rejects.toThrow();
    await expect(CreatorDraftService.deleteFolder('folder')).rejects.toThrow();
    expect(index.get(folderKey)).toBe('{broken');
  });

  it('duplicates the editable graph and owns its media after deleting the original', async () => {
    const document = createEmptyDocument('poster');
    const source = 'file:///cache/duplicate-photo.jpg';
    disk.files.set(source, 'photo-bytes');
    const media = createLayer('media', { mediaUri: source, mediaType: 'image' });
    media.keyframes = [{ id: 'key', layerId: media.id, property: 'scale', timeMs: 0, value: 1.5, easing: 'linear' }];
    const caption = CreatorLayerSchema.parse({ id: 'caption', type: 'text', clipId: media.id,
      pin: { layerId: media.id, anchor: { x: 0.5, y: 0.5 } }, payload: { text: 'Editable caption' } });
    const adjustment = CreatorLayerSchema.parse({ id: 'grade', type: 'adjustment', payload: { effects: [], scope: { clipIds: [media.id] } } });
    document.pages[0].layers = [media, caption, adjustment];
    const persisted = await CreatorDraftService.saveDraft(document);
    const original = (await CreatorDraftService.loadDraft(document.id))!;
    expect(original.pages[0].layers[0].payload).toEqual(persisted.pages[0].layers[0].payload);
    const snapshot = JSON.stringify(original);
    const copy = duplicateDocument(original, 'A'.repeat(120));
    expect(copy.metadata.title).toHaveLength(120);
    expect(JSON.stringify(original)).toBe(snapshot);
    expect(copy.id).not.toBe(original.id);
    expect(copy.pages[0].id).not.toBe(original.pages[0].id);
    const [copiedMedia, copiedCaption, copiedAdjustment] = copy.pages[0].layers;
    expect(copiedMedia.id).not.toBe(media.id);
    expect(copiedMedia.keyframes?.[0]).toMatchObject({ layerId: copiedMedia.id, value: 1.5 });
    expect(copiedMedia.keyframes?.[0].id).not.toBe('key');
    expect(copiedCaption.clipId).toBe(copiedMedia.id);
    expect(copiedCaption.pin?.layerId).toBe(copiedMedia.id);
    if (copiedAdjustment.type !== 'adjustment') throw new Error('Expected adjustment');
    expect(copiedAdjustment.payload.scope).toEqual({ clipIds: [copiedMedia.id] });
    await CreatorDraftService.saveDraft(copy);
    await CreatorDraftService.deleteDraft(original.id);
    disk.files.delete(source);
    const reopened = (await CreatorDraftService.loadDraft(copy.id))!;
    const reopenedMedia = reopened.pages[0].layers[0];
    if (reopenedMedia.type !== 'media') throw new Error('Expected media');
    expect(reopenedMedia.payload.mediaUri).toContain(copy.id);
    expect(disk.files.get(reopenedMedia.payload.mediaUri)).toBe('photo-bytes');
    expect(reopened.pages[0].layers[1].clipId).toBe(reopenedMedia.id);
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
      persist: async () => { await CreatorDraftService.saveDraft(document); }, commit }, document.pages[0].id, { ...layer, payload: { ...layer.payload, strokes: [] } }, false);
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

  it('replaces media while preserving composition, clearing stale source data, and restoring the old source on undo', async () => {
    const doc = createEmptyDocument('poster');
    const oldUri = 'file:///cache/original.mp4';
    const newUri = 'file:///cache/replacement.jpg';
    disk.files.set(oldUri, 'original-video-bytes');
    disk.files.set(newUri, 'replacement-image-bytes');
    const original = createLayer('media', { mediaUri: oldUri, mediaType: 'video' });
    Object.assign(original, {
      x: 0.31, y: 0.68, scale: 1.4, rotation: 17, zIndex: 4, manuallyPositioned: true,
      maskRef: 'file:///cache/old-mask.png', maskFinalizationId: 'old-mask-receipt', maskMediaAssetId: 'old-mask-asset',
      keyframes: [{ id: 'position-key', layerId: original.id, property: 'position' as const, timeMs: 300, value: 0.7, easing: 'linear' as const }],
    });
    original.payload = {
      ...original.payload,
      mediaFinalizationId: 'old-media-receipt', mediaAssetId: 'old-media-asset',
      thumbnailUri: 'file:///cache/old-thumbnail.jpg', thumbnailFinalizationId: 'old-thumb-receipt', thumbnailMediaAssetId: 'old-thumb-asset',
      focalPoint: { x: 0.8, y: 0.2 }, filterId: 'warm', trimStartMs: 900, trimEndMs: 2400,
      speed: 1.5, reversed: true, volume: 0.6, fadeInMs: 120, fadeOutMs: 240,
    };
    const overlay = CreatorLayerSchema.parse({ id: 'caption', type: 'text', clipId: original.id,
      pin: { layerId: original.id, anchor: { x: 0.5, y: 0.4 } }, payload: { text: 'Keep me' } });
    doc.pages[0].layers = [original, overlay];
    const history = new HistoryStack(doc);
    const replacement = createLayer('media', { mediaUri: newUri, mediaType: 'image' });
    replacement.payload.focalPoint = { x: 0.2, y: 0.7 };
    const replacedMedia = buildReplacedMediaLayer(original, replacement);
    const replaced = updateLayerInPage(doc, 0, original.id, replacedMedia);
    history.push(replaced, 'Replace media', false);

    const media = replaced.pages[0].layers[0];
    if (media.type !== 'media') throw new Error('Expected replaced media layer');
    expect(media).toMatchObject({ id: original.id, x: 0.31, y: 0.68, scale: 1.4, rotation: 17, zIndex: 4,
      manuallyPositioned: true, keyframes: original.keyframes });
    expect(media.payload).toMatchObject({ mediaUri: newUri, mediaType: 'image', focalPoint: { x: 0.2, y: 0.7 }, filterId: 'warm' });
    expect(media.maskRef).toBeUndefined();
    expect(media.maskFinalizationId).toBeUndefined();
    expect(media.maskMediaAssetId).toBeUndefined();
    expect(media.payload.mediaFinalizationId).toBeUndefined();
    expect(media.payload.mediaAssetId).toBeUndefined();
    expect(media.payload.thumbnailUri).toBeUndefined();
    expect(media.payload.thumbnailFinalizationId).toBeUndefined();
    expect(media.payload.thumbnailMediaAssetId).toBeUndefined();
    expect(media.payload.trimStartMs).toBeUndefined();
    expect(media.payload.trimEndMs).toBeUndefined();
    expect(media.payload.speed).toBeUndefined();
    expect(media.payload.reversed).toBeUndefined();
    expect(media.payload.volume).toBeUndefined();
    expect(media.payload.fadeInMs).toBeUndefined();
    expect(media.payload.fadeOutMs).toBeUndefined();
    expect(replaced.pages[0].layers[1]).toEqual(overlay);

    await CreatorDraftService.saveDraft(replaced);
    const reopened = (await CreatorDraftService.loadDraft(doc.id))!;
    const reopenedMedia = reopened.pages[0].layers[0];
    if (reopenedMedia.type !== 'media') throw new Error('Expected reopened media layer');
    expect(reopenedMedia.payload.mediaUri).not.toBe(newUri);
    expect(new File(reopenedMedia.payload.mediaUri).exists).toBe(true);
    expect(reopened.pages[0].layers[1]).toEqual(overlay);

    const undone = history.undo();
    expect(undone?.document.pages[0].layers[0]).toEqual(original);
    expect(undone?.document.pages[0].layers[1]).toEqual(overlay);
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

  it('does not overwrite either copy when the salvage write fails', async () => {
    const doc = createEmptyDocument('look');
    await CreatorDraftService.saveDraft(doc);
    const key = `creator_draft_${doc.id}`;
    index.set(key, '{unreadable');
    vi.mocked(AsyncStorage.setItem).mockImplementation(async (target, value) => {
      if (target === `${key}.salvage`) throw new Error('Storage full');
      index.set(target, value);
    });
    const changed = { ...doc, metadata: { ...doc.metadata, caption: 'New edit' } };
    await expect(CreatorDraftService.saveDraft(changed)).rejects.toThrow('Storage full');
    expect(index.get(key)).toBe('{unreadable');
    expect((await CreatorDraftService.loadDraft(doc.id))?.metadata.caption).toBe(doc.metadata.caption);
  });

  it('retains an earlier salvage when another unreadable revision is replaced', async () => {
    const doc = createEmptyDocument('look');
    const key = `creator_draft_${doc.id}`;
    index.set(`${key}.salvage`, '{earlier');
    index.set(key, '{later');
    await CreatorDraftService.saveDraft(doc);
    expect(index.get(`${key}.salvage`)).toBe('{earlier');
    expect([...index.entries()].some(([name, value]) => name.startsWith(`${key}.salvage.revision`) && value === '{later')).toBe(true);
  });

  it('does not let a delayed legacy migration overwrite a newer save', async () => {
    const doc = createEmptyDocument('poster');
    const key = `creator_draft_${doc.id}`;
    const legacy = { ...doc, canvas: { ...doc.canvas, aspectRatio: 16 / 9 } };
    const legacyRaw = JSON.stringify(legacy);
    index.set(key, legacyRaw);
    let releaseRead!: () => void;
    let readStarted!: () => void;
    const started = new Promise<void>(resolve => { readStarted = resolve; });
    let held = false;
    vi.mocked(AsyncStorage.getItem).mockImplementation(async target => {
      if (target === key && !held) {
        held = true;
        readStarted();
        await new Promise<void>(resolve => { releaseRead = resolve; });
        return legacyRaw;
      }
      return index.get(target) ?? null;
    });
    const loading = CreatorDraftService.loadDraft(doc.id);
    await started;
    const newer = { ...doc, metadata: { ...doc.metadata, caption: 'Newer edit' } };
    await CreatorDraftService.saveDraft(newer);
    releaseRead();
    await loading;
    expect(JSON.parse(index.get(key)!).metadata.caption).toBe('Newer edit');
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

  it('does not report or index a project whose initial checkpoint fails', async () => {
    const store = new ProjectStore();
    disk.corruptTemp = true;
    await expect(store.createProject('look')).rejects.toThrow('Could not persist the new project');
    expect(await store.listProjects()).toEqual([]);
  });

  it('keeps registered media when its removal checkpoint fails', async () => {
    const store = new ProjectStore();
    const project = await store.createProject('look');
    const registry = new AssetRegistry(store);
    disk.files.set('file:///remove-test.jpg', 'photo-bytes');
    const assetId = await registry.importAsset(project.projectId, 'file:///remove-test.jpg', {
      type: 'image', source: 'gallery',
    });
    expect(assetId).not.toBeNull();
    const asset = await registry.getAssetAsync(project.projectId, assetId!);
    expect(asset).not.toBeNull();
    const mediaPath = registry.getAssetUri(project.projectId, asset!.localPath);
    disk.corruptTemp = true;
    await expect(registry.removeAsset(project.projectId, assetId!)).rejects.toThrow('Could not persist asset removal');
    disk.corruptTemp = false;
    expect(disk.files.get(mediaPath)).toBe('photo-bytes');
    expect(await registry.getAssetAsync(project.projectId, assetId!)).not.toBeNull();
  });

  it('retains media needed to restore the previous checkpoint after removal', async () => {
    const store = new ProjectStore();
    const project = await store.createProject('look');
    const registry = new AssetRegistry(store);
    disk.files.set('file:///backup-test.jpg', 'photo-bytes');
    const assetId = await registry.importAsset(project.projectId, 'file:///backup-test.jpg', {
      type: 'image', source: 'gallery',
    });
    const asset = await registry.getAssetAsync(project.projectId, assetId!);
    const mediaPath = registry.getAssetUri(project.projectId, asset!.localPath);
    await registry.removeAsset(project.projectId, assetId!);
    expect(await registry.getAssetAsync(project.projectId, assetId!)).toBeNull();
    disk.files.set(store.getProjectJsonPath(project.projectId), '{broken');
    const recovered = await store.loadProject(project.projectId);
    expect(recovered?.assets[assetId!]).toBeDefined();
    expect(disk.files.get(mediaPath)).toBe('photo-bytes');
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

  it('undoes removal without losing owned media or folder membership after source cache eviction', async () => {
    const doc = createEmptyDocument('look');
    const source = 'file:///cache/undo-photo.jpg';
    disk.files.set(source, 'original-photo');
    doc.pages[0].layers = [createLayer('media', { mediaUri: source, mediaType: 'image' })];
    await CreatorDraftService.saveDraft(doc);
    const folder = await CreatorDraftService.createFolder('Keep');
    await CreatorDraftService.moveDraftToFolder(doc.id, folder.id);
    disk.files.delete(source);
    const token = await CreatorDraftService.removeDraftWithUndo(doc.id);
    expect(await CreatorDraftService.listDrafts()).toEqual([]);
    expect(await CreatorDraftService.undoDraftRemoval(doc.id, token)).toBe(true);
    // A stale expiration callback must not erase a restored draft.
    await CreatorDraftService.deleteDraft(doc.id, token);
    const reopened = await CreatorDraftService.loadDraft(doc.id);
    const media = reopened?.pages[0].layers[0];
    if (media?.type !== 'media') throw new Error('Expected restored media');
    expect(disk.files.get(media.payload.mediaUri)).toBe('original-photo');
    expect((await CreatorDraftService.listDrafts())[0]).toMatchObject({ id: doc.id, folderId: folder.id });
  });

  it('preserves a draft hidden for undo when its folder is deleted', async () => {
    const doc = createEmptyDocument('look');
    await CreatorDraftService.saveDraft(doc);
    const folder = await CreatorDraftService.createFolder('Temporary');
    await CreatorDraftService.moveDraftToFolder(doc.id, folder.id);
    const token = await CreatorDraftService.removeDraftWithUndo(doc.id);
    await CreatorDraftService.deleteFolder(folder.id);
    expect(await CreatorDraftService.undoDraftRemoval(doc.id, token)).toBe(true);
    expect((await CreatorDraftService.listDrafts())[0]).toMatchObject({ id: doc.id });
    expect((await CreatorDraftService.listDrafts())[0].folderId).toBeUndefined();
    expect(await CreatorDraftService.loadDraft(doc.id)).not.toBeNull();
  });

  it('does not delete a folder when the draft index is unreadable', async () => {
    const folder = await CreatorDraftService.createFolder('Keep');
    index.set('creator_draft_index', '{broken');
    await expect(CreatorDraftService.deleteFolder(folder.id)).rejects.toThrow();
    expect(JSON.parse(index.get('@thryftverse/creator/folders')!)).toContainEqual(expect.objectContaining({ id: folder.id }));
    expect(index.get('creator_draft_index')).toBe('{broken');
  });

  it('expires removal and rejects autosaves that would resurrect the removed draft', async () => {
    vi.useFakeTimers();
    try {
      const doc = createEmptyDocument('look');
      await CreatorDraftService.saveDraft(doc);
      const token = await CreatorDraftService.removeDraftWithUndo(doc.id);
      await expect(CreatorDraftService.saveDraft(doc)).rejects.toThrow('pending deletion');
      await vi.advanceTimersByTimeAsync(DRAFT_UNDO_WINDOW_MS + 1);
      expect(await CreatorDraftService.undoDraftRemoval(doc.id, token)).toBe(false);
      expect(await CreatorDraftService.loadDraft(doc.id)).toBeNull();
      expect(await CreatorDraftService.listDrafts()).toEqual([]);
    } finally { vi.useRealTimers(); }
  });

  it('keeps the draft visible when the removal marker cannot be persisted', async () => {
    const doc = createEmptyDocument('look');
    await CreatorDraftService.saveDraft(doc);
    vi.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error('Storage full'));
    await expect(CreatorDraftService.removeDraftWithUndo(doc.id)).rejects.toThrow('Storage full');
    expect((await CreatorDraftService.listDrafts()).map(item => item.id)).toContain(doc.id);
    expect(await CreatorDraftService.loadDraft(doc.id)).not.toBeNull();
  });

  it('resumes expired removal from its durable marker when the list is reopened', async () => {
    vi.useFakeTimers();
    try {
      const doc = createEmptyDocument('look');
      await CreatorDraftService.saveDraft(doc);
      await CreatorDraftService.removeDraftWithUndo(doc.id);
      // Model process suspension: no in-memory timeout fires before reopening.
      vi.clearAllTimers();
      vi.setSystemTime(Date.now() + DRAFT_UNDO_WINDOW_MS + 100);
      expect(await CreatorDraftService.listDrafts()).toEqual([]);
      await vi.advanceTimersByTimeAsync(1);
      expect(await CreatorDraftService.loadDraft(doc.id)).toBeNull();
    } finally { vi.useRealTimers(); }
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

  it('promotes a look-snapshot image into project storage like every other media field', async () => {
    // The `look` layer's snapshotImageUrl is walked by mediaReferenceWalker
    // (role 'look-snapshot') and gated by validateForPublish. Before the
    // ownership switch carried a `look` case, a local snapshot URI survived
    // persistence untouched — the draft reopened with a dead picker grant
    // and publication rejected it as a local URI. This pins the promotion.
    const doc = createEmptyDocument('look');
    const snapshot = 'file:///cache/look-snapshot.jpg';
    disk.files.set(snapshot, 'snapshot-bytes');
    const lookLayer = CreatorLayerSchema.parse({
      id: 'look_tag', type: 'look', x: 0.5, y: 0.5, width: 0.2, height: 0.2,
      payload: { lookId: 'look-1', snapshotTitle: 'Tagged item', snapshotImageUrl: snapshot },
    });
    doc.pages[0].layers = [lookLayer];
    await CreatorDraftService.saveDraft(doc);
    disk.files.delete(snapshot);
    const reopened = (await CreatorDraftService.loadDraft(doc.id))!;
    const saved = reopened.pages[0].layers[0];
    if (saved.type !== 'look') throw new Error('Expected look layer');
    const promoted = saved.payload.snapshotImageUrl;
    expect(promoted).toContain('/creator_projects/');
    expect(disk.files.get(promoted!)).toBe('snapshot-bytes');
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

  // ── Resume eligibility & quarantine (spotlight_drafts parity) ─────
  // `resumeDraft` resolves a typed verdict: a corrupt payload is flagged
  // quarantined in the index (bytes preserved) instead of surfacing a
  // `null` the editor could not distinguish from "missing".

  it('resumes a healthy draft as ready and stamps last-opened ordering', async () => {
    const old = { ...createEmptyDocument('look'), updatedAt: '2020-01-01T00:00:00.000Z' };
    const fresh = { ...createEmptyDocument('look'), updatedAt: '2020-01-02T00:00:00.000Z' };
    await CreatorDraftService.saveDraft(old);
    await CreatorDraftService.saveDraft(fresh);
    expect((await CreatorDraftService.listDrafts()).map(d => d.id)).toEqual([fresh.id, old.id]);
    const result = await CreatorDraftService.resumeDraft(old.id);
    expect(result).toMatchObject({ status: 'ready', reason: 'ok', resumable: true });
    expect(result.document?.id).toBe(old.id);
    // The resume stamp floats the older draft to the top — previews via
    // loadDraft never reorder the list.
    expect((await CreatorDraftService.listDrafts()).map(d => d.id)).toEqual([old.id, fresh.id]);
    // The stamp survives a re-save; quarantine flags would not.
    await CreatorDraftService.saveDraft(old);
    expect((await CreatorDraftService.listDrafts())[0]).toMatchObject({ id: old.id, lastOpenedAt: expect.any(String) });
  });

  it('previews do not stamp last-opened', async () => {
    const a = { ...createEmptyDocument('look'), updatedAt: '2020-01-01T00:00:00.000Z' };
    const b = { ...createEmptyDocument('look'), updatedAt: '2020-01-02T00:00:00.000Z' };
    await CreatorDraftService.saveDraft(a);
    await CreatorDraftService.saveDraft(b);
    await CreatorDraftService.loadDraft(a.id);
    expect((await CreatorDraftService.listDrafts()).map(d => d.id)).toEqual([b.id, a.id]);
  });


  it('quarantines an unreadable stored payload instead of returning a silent null', async () => {
    const doc = createEmptyDocument('look');
    await CreatorDraftService.saveDraft(doc);
    // Kill every durable copy: project package, checkpoint, legacy slot.
    const store = new ProjectStore();
    disk.files.set(store.getProjectJsonPath(doc.id), '{broken');
    disk.files.set(store.getProjectBakPath(doc.id), '{broken');
    index.set(`creator_draft_${doc.id}`, '{broken');
    const result = await CreatorDraftService.resumeDraft(doc.id);
    expect(result).toMatchObject({ status: 'quarantined', resumable: false });
    expect(result.document).toBeUndefined();
    // Flagged in the index so the list badges it — and nothing was deleted.
    const meta = (await CreatorDraftService.listDrafts()).find(d => d.id === doc.id);
    expect(meta?.quarantinedAt).toBeTruthy();
    expect(meta?.quarantineReason).toBeTruthy();
    expect(disk.files.get(store.getProjectJsonPath(doc.id))).toBe('{broken');
    expect(index.get(`creator_draft_${doc.id}`)).toBe('{broken');
  });

  it('re-opens a partially corrupt stored payload as repaired', async () => {
    const doc = createEmptyDocument('look');
    const raw = JSON.parse(JSON.stringify(doc)) as Record<string, unknown>;
    // Damage one layer: a non-object page drops out of the salvage.
    (raw.pages as unknown[]).push('not-a-page');
    index.set(`creator_draft_${doc.id}`, JSON.stringify(raw));
    const result = await CreatorDraftService.resumeDraft(doc.id);
    expect(result).toMatchObject({ status: 'repaired', reason: 'partial-layers', resumable: true });
    expect(result.document?.pages).toHaveLength(1);
    expect(result.droppedPageCount).toBe(1);
    // The lossy salvage never overwrote the stored bytes.
    expect(JSON.parse(index.get(`creator_draft_${doc.id}`)!).pages).toHaveLength(2);
  });

  it('self-heals the quarantine flag when the payload parses again', async () => {
    const doc = createEmptyDocument('look');
    await CreatorDraftService.saveDraft(doc);
    index.set(`creator_draft_${doc.id}`, '{broken');
    const store = new ProjectStore();
    disk.files.set(store.getProjectJsonPath(doc.id), '{broken');
    disk.files.set(store.getProjectBakPath(doc.id), '{broken');
    expect((await CreatorDraftService.evaluateDraftEligibility(doc.id)).status).toBe('quarantined');
    expect((await CreatorDraftService.listDrafts())[0].quarantinedAt).toBeTruthy();
    // A repair pass (or a newer build) rewrites the payload — the flag clears.
    index.set(`creator_draft_${doc.id}`, JSON.stringify(doc));
    const eligibility = await CreatorDraftService.evaluateDraftEligibility(doc.id);
    expect(eligibility.status).toBe('ready');
    expect((await CreatorDraftService.listDrafts())[0].quarantinedAt).toBeUndefined();
    // A successful save also clears the flag.
    index.set(`creator_draft_${doc.id}`, '{broken-again');
    disk.files.set(store.getProjectJsonPath(doc.id), '{broken');
    disk.files.set(store.getProjectBakPath(doc.id), '{broken');
    await CreatorDraftService.resumeDraft(doc.id);
    await CreatorDraftService.saveDraft(doc);
    expect((await CreatorDraftService.listDrafts())[0].quarantinedAt).toBeUndefined();
  });

  it('reports missing for unknown, malformed, and pending-deletion ids', async () => {
    expect((await CreatorDraftService.resumeDraft('never-saved')).status).toBe('missing');
    expect((await CreatorDraftService.resumeDraft('../escape')).status).toBe('missing');
    const doc = createEmptyDocument('look');
    await CreatorDraftService.saveDraft(doc);
    await CreatorDraftService.removeDraftWithUndo(doc.id);
    expect(await CreatorDraftService.resumeDraft(doc.id)).toMatchObject({
      status: 'missing',
      reason: 'pending-deletion',
      resumable: false,
    });
    // loadDraft still reads the retained bytes inside the undo window —
    // the deletion gate applies to the editor entry only.
    expect(await CreatorDraftService.loadDraft(doc.id)).not.toBeNull();
  });

  it('eligibility probe flags corruption without claiming the draft can open', async () => {
    const doc = createEmptyDocument('look');
    await CreatorDraftService.saveDraft(doc);
    index.set(`creator_draft_${doc.id}`, '{broken');
    const store = new ProjectStore();
    disk.files.set(store.getProjectJsonPath(doc.id), '{broken');
    disk.files.set(store.getProjectBakPath(doc.id), '{broken');
    const first = await CreatorDraftService.evaluateDraftEligibility(doc.id);
    expect(first).toMatchObject({ status: 'quarantined', resumable: false });
    expect(first.quarantinedAt).toBeTruthy();
    // Idempotent: a second probe keeps the original stamp.
    const second = await CreatorDraftService.evaluateDraftEligibility(doc.id);
    expect(second.quarantinedAt).toBe(first.quarantinedAt);
    // Never-saved ids probe as missing and touch nothing.
    expect((await CreatorDraftService.evaluateDraftEligibility('ghost')).status).toBe('missing');
  });
});
