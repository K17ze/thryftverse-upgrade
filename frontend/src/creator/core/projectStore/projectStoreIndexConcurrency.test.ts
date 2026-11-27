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
      if (key === '@thryftverse/creator/project_index') {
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
    list() { return []; }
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
