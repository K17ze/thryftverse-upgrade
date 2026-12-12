import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  files: new Map<string, string>(),
  directories: new Set<string>(),
  storage: new Map<string, string>(),
  indexReads: 0,
}));

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async (key: string) => {
      if (key.startsWith('@thryftverse/creator/project_index')) {
        mocks.indexReads += 1;
        // Force the first index read to finish after the second create would
        // have read/written without serialization. Later reads observe the
        // latest stored value immediately.
        if (mocks.indexReads === 1) {
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
      }
      return mocks.storage.get(key) ?? null;
    }),
    setItem: vi.fn(async (key: string, value: string) => {
      mocks.storage.set(key, value);
    }),
    removeItem: vi.fn(async (key: string) => {
      mocks.storage.delete(key);
    }),
  },
}));

vi.mock('expo-file-system', () => {
  const uriFor = (parts: Array<string | { uri: string }>) => parts
    .map((part, index) => {
      const uri = typeof part === 'string' ? part : part.uri;
      return index < parts.length - 1 ? uri.replace(/\/+$/, '') : uri;
    })
    .join('/');

  class Directory {
    uri: string;
    constructor(...parts: Array<string | { uri: string }>) { this.uri = uriFor(parts); }
    get exists() { return mocks.directories.has(this.uri); }
    create() { mocks.directories.add(this.uri); }
    delete() {
      for (const key of mocks.files.keys()) {
        if (key.startsWith(this.uri)) mocks.files.delete(key);
      }
      mocks.directories.delete(this.uri);
    }
    list() {
      const prefix = this.uri.replace(/\/+$/, '') + '/';
      const children = new Set<string>();
      for (const uri of mocks.directories) {
        if (!uri.startsWith(prefix)) continue;
        const name = uri.slice(prefix.length).split('/')[0];
        if (name) children.add(name);
      }
      return [...children].map((name) => new Directory(prefix + name + '/'));
    }
  }

  class File {
    uri: string;
    constructor(...parts: Array<string | { uri: string }>) { this.uri = uriFor(parts); }
    get exists() { return mocks.files.has(this.uri); }
    get parentDirectory() { return new Directory(this.uri.slice(0, this.uri.lastIndexOf('/'))); }
    get size() { return mocks.files.get(this.uri)?.length ?? 0; }
    create() { mocks.files.set(this.uri, ''); }
    write(value: string) { mocks.files.set(this.uri, value); }
    async copy(target: File) { mocks.files.set(target.uri, mocks.files.get(this.uri) ?? 'asset'); }
    textSync() {
      const value = mocks.files.get(this.uri);
      if (value === undefined) throw new Error('Missing file');
      return value;
    }
    async text() { return this.textSync(); }
    delete() { mocks.files.delete(this.uri); }
    moveSync(target: File) {
      mocks.files.set(target.uri, this.textSync());
      mocks.files.delete(this.uri);
      this.uri = target.uri;
    }
  }

  return { Directory, File, Paths: { document: { uri: 'file:///index-test/' } } };
});

import { ProjectStore } from './ProjectStore';
import { AssetRegistry } from './AssetRegistry';
import { createCreatorDraftStorage } from './draftStorage';
import { getAccountScope, setAccountScope } from '../../../lib/accountScope';

describe('ProjectStore index mutation serialization', () => {
  beforeEach(() => {
    mocks.files.clear();
    mocks.directories.clear();
    mocks.storage.clear();
    mocks.indexReads = 0;
  });

  it('keeps concurrent creates from separate store instances in the shared index', async () => {
    const firstStore = new ProjectStore();
    const secondStore = new ProjectStore();

    const [first, second] = await Promise.all([
      firstStore.createProject('look'),
      secondStore.createProject('poster'),
    ]);

    const entries = await new ProjectStore().listProjects();
    expect(entries.map((entry) => entry.projectId).sort()).toEqual(
      [first.projectId, second.projectId].sort(),
    );
  });

  it('uses separate indexes for every account-owned project root', async () => {
    const defaultStore = new ProjectStore();
    const isolatedStore = new ProjectStore('file:///isolated-projects/');
    const defaultProject = await defaultStore.createProject('look');
    const isolatedProject = await isolatedStore.createProject('poster');

    expect(mocks.storage.has('@thryftverse/creator/project_index')).toBe(true);
    expect(mocks.storage.has('@thryftverse/creator/project_index:file%3A%2F%2F%2Fisolated-projects%2F')).toBe(true);
    expect((await defaultStore.listProjects()).map((entry) => entry.projectId)).toEqual([defaultProject.projectId]);
    expect((await isolatedStore.listProjects()).map((entry) => entry.projectId)).toEqual([isolatedProject.projectId]);
  });

  it('does not replace an unreadable index while creating a project', async () => {
    const key = '@thryftverse/creator/project_index';
    mocks.storage.set(key, '{broken');
    const store = new ProjectStore();
    await expect(store.listProjects()).rejects.toThrow();
    await expect(store.createProject('look')).rejects.toThrow();
    expect(mocks.storage.get(key)).toBe('{broken');
  });

  it('keeps index rebuild and deletion inside the owning base directory', async () => {
    const firstStore = new ProjectStore('file:///first-projects/');
    const secondStore = new ProjectStore('file:///second-projects/');
    const firstProject = await firstStore.createProject('look');
    const secondProject = await secondStore.createProject('poster');

    // A rebuild scans only its own root and cannot replace the other root's index.
    await firstStore.rebuildIndex();
    expect((await firstStore.listProjects()).map((entry) => entry.projectId)).toEqual([firstProject.projectId]);
    expect((await secondStore.listProjects()).map((entry) => entry.projectId)).toEqual([secondProject.projectId]);

    await firstStore.deleteProject(firstProject.projectId);
    expect(await firstStore.listProjects()).toEqual([]);
    expect((await secondStore.listProjects()).map((entry) => entry.projectId)).toEqual([secondProject.projectId]);
    expect(await secondStore.loadProject(secondProject.projectId)).not.toBeNull();
  });

  it('keeps scoped account and guest projects outside legacy garbage collection', async () => {
    const legacyStore = new ProjectStore();
    await legacyStore.init();

    setAccountScope('gc-owner');
    const accountStore = createCreatorDraftStorage(getAccountScope()).projectStore;
    await accountStore.init();
    const accountProject = accountStore.getProjectDir('accountDraft');
    mocks.directories.add(accountProject);

    setAccountScope(null);
    const guestStore = createCreatorDraftStorage(getAccountScope()).projectStore;
    await guestStore.init();
    const guestProject = guestStore.getProjectDir('guestDraft');
    mocks.directories.add(guestProject);

    expect(accountStore.getBaseDir()).toContain('/creator_scoped_projects/');
    expect(guestStore.getBaseDir()).toContain('/creator_scoped_projects/');
    expect(legacyStore.getBaseDir()).toContain('/creator_projects/');
    expect(await legacyStore.gc([])).toEqual([]);
    expect(mocks.directories.has(accountProject)).toBe(true);
    expect(mocks.directories.has(guestProject)).toBe(true);
  });

  it('serializes concurrent project read-modify-write updates', async () => {
    const store = new ProjectStore();
    const project = await store.createProject('look');

    await Promise.all([
      store.updateProject(project.projectId, async (current) => {
        await new Promise((resolve) => setTimeout(resolve, 10));
        current.name += ' first';
      }),
      store.updateProject(project.projectId, (current) => {
        current.name += ' second';
      }),
    ]);

    expect((await store.loadProject(project.projectId))?.name).toBe(
      'Untitled Look first second',
    );
    expect(await store.saveProject(project)).toBe(false);
    expect((await store.loadProject(project.projectId))?.name).toBe(
      'Untitled Look first second',
    );
  });

  it('does not allow a stale save to recreate a deleted project', async () => {
    const store = new ProjectStore();
    const project = await store.createProject('look');

    await store.deleteProject(project.projectId);

    expect(await store.saveProject(project)).toBe(false);
    expect(await store.loadProject(project.projectId)).toBeNull();
    expect(await store.listProjects()).toEqual([]);

    expect(await store.saveProject(project, { allowCreate: true })).toBe(true);
    expect(await store.loadProject(project.projectId)).not.toBeNull();
  });

  it('keeps concurrent asset imports in the project package', async () => {
    const store = new ProjectStore();
    const project = await store.createProject('look');
    const registry = new AssetRegistry(store);

    const imported = await Promise.all([
      registry.importAsset(project.projectId, 'file:///source/first.jpg', {
        type: 'image', source: 'gallery',
      }),
      registry.importAsset(project.projectId, 'file:///source/second.jpg', {
        type: 'image', source: 'gallery',
      }),
    ]);

    expect(imported.every(Boolean)).toBe(true);
    expect(await registry.listAssets(project.projectId)).toHaveLength(2);
  });
});
