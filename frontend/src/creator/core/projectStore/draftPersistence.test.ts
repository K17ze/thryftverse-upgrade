import { beforeEach, describe, expect, it, vi } from 'vitest';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createEmptyDocument, type CreatorLayer } from './composition';
import { CreatorDraftService } from './drafts';
import { ProjectStore } from './ProjectStore';
import { AssetRegistry } from './AssetRegistry';
import { CrashJournal } from './CrashJournal';
import { DrawingEditSession } from './DrawingEditSession';
import { CreatorLayerSchema } from './composition';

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
      disk.files.set(this.uri, disk.corruptTemp && this.uri.endsWith('.tmp') ? '{broken' : value);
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
});
