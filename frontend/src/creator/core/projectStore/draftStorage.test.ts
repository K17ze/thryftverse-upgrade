import { beforeEach, describe, expect, it, vi } from 'vitest';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getAccountScope, setAccountScope } from '../../../lib/accountScope';
import { createEmptyDocument } from './composition';
import { createCreatorDraftStorage, StaleCreatorDraftScopeError } from './draftStorage';
import { CrashJournal } from './CrashJournal';
import { ProjectStore } from './ProjectStore';

const storage = vi.hoisted(() => ({ values: new Map<string, string>(), files: new Map<string, string>(), platform: 'web' }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: {
  getItem: vi.fn(async (key: string) => storage.values.get(key) ?? null),
  setItem: vi.fn(async (key: string, value: string) => { storage.values.set(key, value); }),
  removeItem: vi.fn(async (key: string) => { storage.values.delete(key); }),
  clear: vi.fn(async () => { storage.values.clear(); }),
} }));

vi.mock('expo-file-system', () => ({
  Paths: { document: { uri: 'file:///draft-storage-tests/' } },
  File: class {
    uri: string;
    constructor(uri: string) { this.uri = uri; }
    get exists() { return storage.files.has(this.uri); }
    async text() { const value = storage.files.get(this.uri); if (value === undefined) throw new Error('Missing'); return value; }
    textSync() { return storage.files.get(this.uri) ?? ''; }
  },
  Directory: class { exists = false; create() {} },
}));
vi.mock('react-native', async () => ({
  ...(await import('../../../__tests__/reactNativeTestSurface')),
  Platform: { get OS() { return storage.platform; } },
}));

function draft(id: string) {
  const document = createEmptyDocument('look');
  document.id = id;
  document.updatedAt = new Date().toISOString();
  document.metadata.title = `Draft ${id}`;
  return document;
}

describe('creator draft storage scopes', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    storage.files.clear();
    storage.platform = 'web';
    setAccountScope(null);
  });

  it('keeps account A, account B, guest and legacy draft slots distinct', async () => {
    setAccountScope('account/A');
    const accountScope = getAccountScope();
    const accountA = createCreatorDraftStorage(accountScope);
    await accountA.saveDraft(draft('shared-id'));

    setAccountScope('account:B');
    const accountB = createCreatorDraftStorage(getAccountScope());
    expect(await accountB.loadDraft('shared-id')).toBeNull();
    await accountB.saveDraft(draft('shared-id'));

    setAccountScope(null);
    const guest = createCreatorDraftStorage(getAccountScope());
    expect(await guest.loadDraft('shared-id')).toBeNull();
    await guest.saveDraft(draft('shared-id'));

    const legacy = createCreatorDraftStorage(getAccountScope(), { kind: 'legacy-device' });
    expect(await legacy.loadDraft('shared-id')).toBeNull();
    await legacy.saveDraft(draft('shared-id'));

    expect(accountA.keys.draft('shared-id')).not.toBe(accountB.keys.draft('shared-id'));
    expect(guest.keys.draft('shared-id')).not.toBe(legacy.keys.draft('shared-id'));
    setAccountScope('account/A');
    const reopenedAccountA = createCreatorDraftStorage(getAccountScope());
    expect((await reopenedAccountA.loadDraft('shared-id'))?.metadata.title).toBe('Draft shared-id');
    setAccountScope('account:B');
    expect((await createCreatorDraftStorage(getAccountScope()).loadDraft('shared-id'))?.metadata.title).toBe('Draft shared-id');
    setAccountScope(null);
    expect((await createCreatorDraftStorage(getAccountScope()).loadDraft('shared-id'))?.metadata.title).toBe('Draft shared-id');
    expect((await createCreatorDraftStorage(getAccountScope(), { kind: 'legacy-device' }).loadDraft('shared-id'))?.metadata.title).toBe('Draft shared-id');
  });

  it('encodes account identifiers without key or path collisions or traversal segments', () => {
    setAccountScope('a:b');
    const first = createCreatorDraftStorage(getAccountScope());
    setAccountScope('a/b');
    const second = createCreatorDraftStorage(getAccountScope());
    expect(first.keys.index).not.toBe(second.keys.index);
    expect(first.projectStore.getBaseDir()).not.toBe(second.projectStore.getBaseDir());

    const paths = new Set<string>();
    for (const ownerId of ['..', '../other', '雪', 'percent%2F', 'a/b', 'a_2Fb', 'a%2Fb', 'trailing.']) {
      setAccountScope(ownerId);
      const scoped = createCreatorDraftStorage(getAccountScope());
      const segments = scoped.projectStore.getBaseDir().split('/');
      expect(segments).not.toContain('..');
      const ownerSegment = segments.find(segment => segment.startsWith('owner-'));
      expect(ownerSegment).toMatch(/^owner-[A-Za-z0-9_-]+$/);
      expect(paths.has(scoped.projectStore.getBaseDir())).toBe(false);
      paths.add(scoped.projectStore.getBaseDir());
    }
    setAccountScope(null);
    expect(createCreatorDraftStorage(getAccountScope()).keys.index).not.toBe(first.keys.index);
    expect(() => createCreatorDraftStorage(getAccountScope(), { kind: 'account', ownerId: 'other' })).toThrow();
    expect(() => createCreatorDraftStorage(getAccountScope(), { kind: 'unknown' } as never)).toThrow();
  });

  it('keeps legacy garbage collection rooted outside every scoped project tree', async () => {
    setAccountScope('account-a');
    const scoped = createCreatorDraftStorage(getAccountScope());
    const legacy = createCreatorDraftStorage(getAccountScope(), { kind: 'legacy-device' });
    expect(scoped.projectStore.getBaseDir()).toContain('/creator_scoped_projects/accounts/owner-account-a/');
    expect(legacy.projectStore.getBaseDir()).toContain('/creator_projects/');
    expect(legacy.projectStore.getBaseDir()).not.toBe(scoped.projectStore.getBaseDir());
    // gc enumerates only its own base directory; scoped roots are siblings.
    await expect(legacy.projectStore.gc([])).resolves.toEqual([]);
    expect(storage.files.has(`${scoped.projectStore.getBaseDir()}protected/project.json`)).toBe(false);
  });

  it('rejects an old generation before it can read or write after account change', async () => {
    setAccountScope('account-a');
    const stale = createCreatorDraftStorage(getAccountScope());
    setAccountScope('account-b');
    await expect(stale.saveDraft(draft('stale-draft'))).rejects.toBeInstanceOf(StaleCreatorDraftScopeError);
    await expect(stale.loadDraft('stale-draft')).rejects.toBeInstanceOf(StaleCreatorDraftScopeError);
    const current = createCreatorDraftStorage(getAccountScope());
    expect(await current.loadDraft('stale-draft')).toBeNull();
  });

  it('rebinds recovery queues after an A to B to A account generation change', async () => {
    storage.platform = 'ios';
    setAccountScope('account-a');
    const firstA = createCreatorDraftStorage(getAccountScope());
    await firstA.flushPendingRecoveryWrites();
    setAccountScope('account-b');
    await createCreatorDraftStorage(getAccountScope()).flushPendingRecoveryWrites();
    setAccountScope('account-a');
    const returnedA = createCreatorDraftStorage(getAccountScope());
    await expect(returnedA.flushPendingRecoveryWrites()).resolves.toBeUndefined();
    expect(() => firstA.assertCurrent()).toThrow(StaleCreatorDraftScopeError);
  });

  it('preserves corrupt scoped draft bytes when salvage storage fails', async () => {
    setAccountScope('account-a');
    const storage = createCreatorDraftStorage(getAccountScope());
    const key = storage.keys.draft('corrupt');
    await AsyncStorage.setItem(key, '{broken');
    const setItem = vi.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('storage unavailable'));
    await expect(storage.saveDraft(draft('corrupt'))).rejects.toThrow('storage unavailable');
    setItem.mockRestore();
    expect(await AsyncStorage.getItem(key)).toBe('{broken');
  });

  it('treats a corrupt native package without a readable compatibility copy as quarantine', async () => {
    setAccountScope('account-a');
    const scoped = createCreatorDraftStorage(getAccountScope());
    storage.platform = 'ios';
    storage.files.set(scoped.projectStore.getProjectJsonPath('corrupt-package'), '{broken');
    const result = await scoped.evaluateDraftEligibility('corrupt-package');
    expect(result.status).toBe('quarantined');
    expect(result.reason).toBe('unreadable-payload');
  });

  it('does not swallow scope invalidation after asynchronous project or journal reads', async () => {
    const projectFile = 'file:///stale-read/creator_projects/draft/project.json';
    storage.files.set(projectFile, '{broken');
    let projectChecks = 0;
    const projectStore = new ProjectStore('file:///stale-read/creator_projects/', {
      assertCurrent: () => { if (++projectChecks === 4) throw new StaleCreatorDraftScopeError(); },
    });
    await expect(projectStore.loadProject('draft')).rejects.toBeInstanceOf(StaleCreatorDraftScopeError);

    const journalPath = 'file:///stale-read/crash_journal.json';
    storage.files.set(journalPath, JSON.stringify({ projectId: 'draft' }));
    let journalChecks = 0;
    const journal = new CrashJournal('file:///stale-read/', () => {
      if (++journalChecks === 2) throw new StaleCreatorDraftScopeError();
    });
    await expect(journal.read()).rejects.toBeInstanceOf(StaleCreatorDraftScopeError);
  });

  it('does not turn scope invalidation during compatibility migration into unreadable data', async () => {
    setAccountScope('account-a');
    const scoped = createCreatorDraftStorage(getAccountScope());
    const oldDocument = draft('migrating');
    oldDocument.version = 1;
    await AsyncStorage.setItem(scoped.keys.draft('migrating'), JSON.stringify(oldDocument));
    let reads = 0;
    vi.spyOn(AsyncStorage, 'getItem').mockImplementation(async key => {
      const value = storage.values.get(key) ?? null;
      if (++reads === 2) setAccountScope('account-b');
      return value;
    });
    try {
      await expect(scoped.loadDraft('migrating')).rejects.toBeInstanceOf(StaleCreatorDraftScopeError);
    } finally {
      vi.mocked(AsyncStorage.getItem).mockRestore();
    }
  });

  it('keeps a readable draft available when its migration rewrite fails', async () => {
    setAccountScope('account-a');
    const scoped = createCreatorDraftStorage(getAccountScope());
    const oldDocument = draft('migration-write-failure');
    oldDocument.version = 1;
    const key = scoped.keys.draft(oldDocument.id);
    const original = JSON.stringify(oldDocument);
    await AsyncStorage.setItem(key, original);
    vi.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('storage full'));
    try {
      const loaded = await scoped.loadDraft(oldDocument.id);
      expect(loaded?.id).toBe(oldDocument.id);
      expect(await AsyncStorage.getItem(key)).toBe(original);
    } finally {
      vi.mocked(AsyncStorage.setItem).mockRestore();
    }
  });

  it('supports scoped list, resume, undo and delete without crossing into another owner', async () => {
    setAccountScope('account-a');
    const ownerA = createCreatorDraftStorage(getAccountScope());
    await ownerA.saveDraft(draft('owned'));
    await ownerA.evaluateDraftEligibility('owned');
    expect((await ownerA.listDrafts()).find(item => item.id === 'owned')?.lastOpenedAt).toBeUndefined();
    expect((await ownerA.resumeDraft('owned')).resumable).toBe(true);
    const token = await ownerA.removeDraftWithUndo('owned');
    expect((await ownerA.resumeDraft('owned')).reason).toBe('pending-deletion');
    expect(await ownerA.undoDraftRemoval('owned', token)).toBe(true);
    expect(await ownerA.listDrafts()).toHaveLength(1);
    await ownerA.deleteDraft('owned');
    expect(await ownerA.listDrafts()).toHaveLength(0);

    setAccountScope('account-b');
    expect(await createCreatorDraftStorage(getAccountScope()).loadDraft('owned')).toBeNull();
  });

  it('serializes writes and removal notifications across handles for one owner', async () => {
    setAccountScope('account-a');
    const firstHandle = createCreatorDraftStorage(getAccountScope());
    const secondHandle = createCreatorDraftStorage(getAccountScope());
    await Promise.all([firstHandle.saveDraft(draft('first')), secondHandle.saveDraft(draft('second'))]);
    await Promise.all([firstHandle.resumeDraft('first'), secondHandle.saveDraft(draft('third'))]);
    expect((await firstHandle.listDrafts()).map(item => item.id).sort()).toEqual(['first', 'second', 'third']);

    const folder = await firstHandle.createFolder('Filed');
    await secondHandle.moveDraftToFolder('first', folder.id);
    const undoNotified = vi.fn();
    secondHandle.subscribeDraftRemovalUndo('first', undoNotified);
    const token = await firstHandle.removeDraftWithUndo('first');
    expect(await secondHandle.undoDraftRemoval('first', token)).toBe(true);
    expect(undoNotified).toHaveBeenCalledOnce();

    await firstHandle.removeDraftWithUndo('first');
    await secondHandle.deleteFolder(folder.id);
    expect(await firstHandle.getFolders()).toEqual([]);
    expect((await firstHandle.listDrafts()).find(item => item.id === 'first')?.folderId).toBeUndefined();
  });
});
