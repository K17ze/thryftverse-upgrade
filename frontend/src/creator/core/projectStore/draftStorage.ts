import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { File, Paths } from 'expo-file-system';
import { isAccountScopeCurrent, type AccountScope } from '../../../lib/accountScope';
import { createStableId } from '../../../utils/createStableId';
import { namespaceT } from '../../../i18n/i18n';
import { documentHasUserEdits, migrateDocument, parseCreatorDocument, safeValidateDocument, type CreatorDocument } from './composition';
import { PENDING_DELETION_ELIGIBILITY, resolveDraftResumeEligibility, type DraftPayloadState } from '../recovery/draftEligibility';
import { sortDraftsByRecency } from './draftOrdering';
import { ProjectStore } from './ProjectStore';
import { CrashJournal } from './CrashJournal';
import { persistOwnedDraft } from './draftMediaOwnership';
import { CreatorDraftService, DraftPendingDeletionError, DRAFT_UNDO_WINDOW_MS, subscribeDraftRemovalUndo as subscribeLegacyRemovalUndo, type DraftEligibilityResult, type DraftMeta, type DraftResumeResult, type Folder } from './drafts';
import { RecoveryWriteQueue } from '../recovery/recoveryWriteQueue';

const LEGACY_DRAFT_PREFIX = 'creator_draft_';
const LEGACY_INDEX_KEY = 'creator_draft_index';
const LEGACY_FOLDERS_KEY = '@thryftverse/creator/folders';
const LEGACY_REMOVAL_PREFIX = 'creator_draft_removal_';
const SCOPED_PREFIX = '@thryftverse/creator/scoped';
const VALID_ORIGIN_KINDS = new Set(['legacy-device', 'guest', 'account']);
const mutationTails = new Map<string, Promise<unknown>>();
const removalTimers = new Map<string, ReturnType<typeof setTimeout>>();
const removalListeners = new Map<string, Set<() => void>>();
const recoveryQueues = new Map<string, Promise<RecoveryWriteQueue>>();

export type CreatorDraftStorageOrigin =
  | { readonly kind: 'legacy-device' }
  | { readonly kind: 'guest' }
  | { readonly kind: 'account'; readonly ownerId: string };

export class StaleCreatorDraftScopeError extends Error {
  constructor() {
    super('Creator draft storage scope is no longer current');
    this.name = 'StaleCreatorDraftScopeError';
  }
}

export interface CreatorDraftStorageKeys {
  readonly draft: (id: string) => string;
  readonly removal: (id: string) => string;
  readonly index: string;
  readonly folders: string;
}

export interface CreatorDraftStorageHandle {
  readonly origin: CreatorDraftStorageOrigin;
  readonly keys: CreatorDraftStorageKeys;
  readonly projectStore: ProjectStore;
  readonly crashJournal: CrashJournal;
  assertCurrent(): void;
  persistOwnedDraft(document: CreatorDocument): Promise<CreatorDocument>;
  saveDraft(document: CreatorDocument): Promise<CreatorDocument>;
  loadDraft(id: string): Promise<CreatorDocument | null>;
  resumeDraft(id: string): Promise<DraftResumeResult>;
  evaluateDraftEligibility(id: string): Promise<DraftEligibilityResult>;
  listDrafts(): Promise<DraftMeta[]>;
  getFolders(): Promise<Folder[]>;
  createFolder(name: string): Promise<Folder>;
  renameFolder(id: string, name: string): Promise<void>;
  moveDraftToFolder(draftId: string, folderId: string | null): Promise<void>;
  removeDraftWithUndo(id: string): Promise<string>;
  undoDraftRemoval(id: string, token: string): Promise<boolean>;
  deleteDraft(id: string, removalToken?: string): Promise<void>;
  deleteFolder(id: string): Promise<void>;
  subscribeDraftRemovalUndo(id: string, listener: () => void): () => void;
  flushPendingRecoveryWrites(): Promise<void>;
}

function validateDraftId(id: string): void {
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error('Invalid draft ID');
}

function scopeSegment(origin: CreatorDraftStorageOrigin): string {
  if (origin.kind === 'guest') return 'guest';
  if (origin.kind === 'legacy-device') return '';
  // URI percent escapes can be decoded by filesystem providers, turning an
  // encoded slash into a path separator. Escape the remaining punctuation and
  // replace the escape marker so the directory is one unambiguous segment.
  const safeOwner = encodeURIComponent(origin.ownerId)
    .replace(/[!'()*_.~]/g, char => `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`)
    .replace(/%/g, '_');
  return `accounts/owner-${safeOwner}`;
}

function storageKeys(origin: CreatorDraftStorageOrigin): CreatorDraftStorageKeys {
  if (origin.kind === 'legacy-device') {
    return {
      draft: id => `${LEGACY_DRAFT_PREFIX}${id}`,
      removal: id => `${LEGACY_REMOVAL_PREFIX}${id}`,
      index: LEGACY_INDEX_KEY,
      folders: LEGACY_FOLDERS_KEY,
    };
  }
  const owner = origin.kind === 'guest' ? 'guest' : `account:${encodeURIComponent(origin.ownerId)}`;
  const prefix = `${SCOPED_PREFIX}:${owner}`;
  return {
    draft: id => `${prefix}:draft:${id}`,
    removal: id => `${prefix}:removal:${id}`,
    index: `${prefix}:index`,
    folders: `${prefix}:folders`,
  };
}

function createScopedHandle(scope: AccountScope, origin: CreatorDraftStorageOrigin): CreatorDraftStorageHandle {
  const assertCurrent = () => {
    if (!isAccountScopeCurrent(scope)) throw new StaleCreatorDraftScopeError();
  };
  const baseDir = (() => {
    const docDir = Paths.document.uri;
    const rootName = origin.kind === 'legacy-device' ? 'creator_projects' : 'creator_scoped_projects';
    const root = `${docDir}${docDir.endsWith('/') ? '' : '/'}${rootName}/`;
    const segment = scopeSegment(origin);
    return segment ? `${root}${segment}/` : root;
  })();
  const projectStore = new ProjectStore(baseDir, { assertCurrent });
  const crashJournal = new CrashJournal(baseDir, assertCurrent);
  const keys = storageKeys(origin);
  const namespace = origin.kind === 'account' ? `account:${origin.ownerId}` : origin.kind;
  const mutationKey = `${SCOPED_PREFIX}:${namespace}`;
  const recoveryQueueKey = `${mutationKey}:generation:${scope.generation}`;
  const mutate = <T>(fn: () => Promise<T>): Promise<T> => {
    const previous = mutationTails.get(mutationKey) ?? Promise.resolve();
    const result = previous.then(async () => { assertCurrent(); return fn(); });
    const tail = result.catch(() => {});
    mutationTails.set(mutationKey, tail);
    void tail.then(() => { if (mutationTails.get(mutationKey) === tail) mutationTails.delete(mutationKey); });
    return result;
  };
  const waitForMutations = async () => {
    await mutationTails.get(mutationKey);
    assertCurrent();
  };
  const getRecoveryQueue = async () => {
    if (Platform.OS === 'web') return null;
    let pending = recoveryQueues.get(recoveryQueueKey);
    if (!pending) {
      pending = Promise.resolve(new RecoveryWriteQueue({
        writeRecoveryModel: entry => crashJournal.begin(entry),
        clearRecoveryModel: () => crashJournal.commit(),
      }, {
        onWriteExhausted: (entry, error) => console.warn(`[CreatorDraftStorage] Recovery model write for ${entry.projectId} exhausted retries:`, error),
      }));
      recoveryQueues.set(recoveryQueueKey, pending);
    }
    return pending;
  };
  const readIndex = async (): Promise<DraftMeta[]> => {
    assertCurrent();
    const raw = await AsyncStorage.getItem(keys.index);
    assertCurrent();
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error('Invalid creator draft index');
    return parsed as DraftMeta[];
  };
  const writeIndex = async (items: DraftMeta[]) => {
    assertCurrent();
    await AsyncStorage.setItem(keys.index, JSON.stringify(items));
    assertCurrent();
  };
  const removeFromIndex = async (id: string) => writeIndex((await readIndex()).filter(item => item.id !== id));
  const updateIndex = async (doc: CreatorDocument) => {
    const items = await readIndex();
    const previous = items.find(item => item.id === doc.id);
    const firstMedia = doc.pages.flatMap(page => page.layers).find(layer => layer.type === 'media');
    const meta: DraftMeta = {
      id: doc.id,
      type: doc.type,
      title: doc.metadata.title || doc.metadata.caption.slice(0, 40) || namespaceT('creator')('entry.untitledType', { type: namespaceT('creator')(`draftList.type${doc.type === 'poster' ? 'Poster' : 'Look'}`) }),
      updatedAt: doc.updatedAt,
      folderId: previous?.folderId,
      lastOpenedAt: previous?.lastOpenedAt,
      thumbnailUri: firstMedia?.type === 'media'
        ? (firstMedia.payload.mediaType === 'video' && firstMedia.payload.thumbnailUri ? firstMedia.payload.thumbnailUri : firstMedia.payload.mediaUri) ?? previous?.thumbnailUri
        : previous?.thumbnailUri,
    };
    const index = items.findIndex(item => item.id === doc.id);
    if (index < 0) items.push(meta); else items[index] = meta;
    await writeIndex(items);
  };
  const readDocument = async (id: string): Promise<{ document: CreatorDocument | null; state: DraftPayloadState; droppedLayerCount: number; droppedPageCount: number }> => {
    validateDraftId(id);
    assertCurrent();
    if (Platform.OS !== 'web') {
      const project = await projectStore.loadProject(id);
      assertCurrent();
      if (project) {
        const result = parseCreatorDocument(project.composition);
        return { document: result.document ?? null, state: result.document ? result.status : 'failed', droppedLayerCount: result.droppedLayerCount, droppedPageCount: result.droppedPageCount };
      }
      const projectCorrupt = new File(projectStore.getProjectJsonPath(id)).exists || new File(projectStore.getProjectBakPath(id)).exists;
      const raw = await AsyncStorage.getItem(keys.draft(id));
      assertCurrent();
      if (!raw) return { document: null, state: projectCorrupt ? 'unreadable' : 'absent', droppedLayerCount: 0, droppedPageCount: 0 };
      const legacy = await parseCompatibilityDraft(keys.draft(id), raw);
      if (legacy.document || !projectCorrupt) return legacy;
      return { ...legacy, state: 'unreadable' };
    }
    const raw = await AsyncStorage.getItem(keys.draft(id));
    assertCurrent();
    if (!raw) return { document: null, state: 'absent', droppedLayerCount: 0, droppedPageCount: 0 };
    return parseCompatibilityDraft(keys.draft(id), raw);
  };
  // Every caller enters through the shared namespace mutation lane, so a
  // matching-byte migration repair cannot race a save to the same slot.
  const parseCompatibilityDraft = async (key: string, raw: string): Promise<{ document: CreatorDocument | null; state: DraftPayloadState; droppedLayerCount: number; droppedPageCount: number }> => {
    try {
      const parsed = JSON.parse(raw) as unknown;
      const result = parseCreatorDocument(parsed);
      if (!result.document) return { document: null, state: result.status, droppedLayerCount: result.droppedLayerCount, droppedPageCount: result.droppedPageCount };
      const migrated = migrateDocument(result.document);
      if (result.status === 'success' && JSON.stringify(migrated) !== JSON.stringify(parsed)) {
        try {
          assertCurrent();
          if (await AsyncStorage.getItem(key) === raw) {
            assertCurrent();
            await AsyncStorage.setItem(key, JSON.stringify(migrated));
            assertCurrent();
          }
        } catch (error) {
          if (error instanceof StaleCreatorDraftScopeError) throw error;
          // A failed best-effort rewrite must not hide readable draft data.
        }
      }
      return { document: migrated, state: result.status, droppedLayerCount: result.droppedLayerCount, droppedPageCount: result.droppedPageCount };
    } catch (error) {
      // Scope invalidation is a control-flow boundary, not malformed data.
      if (error instanceof StaleCreatorDraftScopeError) throw error;
      return { document: null, state: 'unreadable', droppedLayerCount: 0, droppedPageCount: 0 };
    }
  };
  const expireRemoval = (id: string, token: string, expiresAt: number) => {
    const key = keys.removal(id);
    const previous = removalTimers.get(key);
    if (previous) clearTimeout(previous);
    removalTimers.set(key, setTimeout(() => {
      removalTimers.delete(key);
      void handle.deleteDraft(id, token).catch(() => {});
    }, Math.max(0, expiresAt - Date.now())));
  };

  const handle: CreatorDraftStorageHandle = {
    origin, keys, projectStore, crashJournal, assertCurrent,
    async persistOwnedDraft(document) {
      assertCurrent();
      if (origin.kind === 'legacy-device') return persistOwnedDraft(document, projectStore);
      const owned = await persistOwnedDraft(document, projectStore);
      assertCurrent();
      return owned;
    },
    async saveDraft(document) {
      if (origin.kind === 'legacy-device') {
        assertCurrent();
        const persisted = await CreatorDraftService.saveDraft(document);
        assertCurrent();
        return persisted;
      }
      const snapshot = JSON.parse(JSON.stringify(document)) as CreatorDocument;
      if (!safeValidateDocument(snapshot).success) throw new Error('Invalid draft document');
      validateDraftId(snapshot.id);
      return mutate(async () => {
        assertCurrent();
        const pendingRemoval = await AsyncStorage.getItem(keys.removal(snapshot.id));
        assertCurrent();
        if (pendingRemoval) throw new DraftPendingDeletionError(snapshot.id);
        const previous = await AsyncStorage.getItem(keys.draft(snapshot.id));
        assertCurrent();
        if (previous) {
          let salvage = false;
          try { salvage = parseCreatorDocument(JSON.parse(previous)).status !== 'success'; } catch { salvage = true; }
          if (salvage) {
            const salvageKey = `${keys.draft(snapshot.id)}.salvage`;
            const priorSalvage = await AsyncStorage.getItem(salvageKey);
            assertCurrent();
            if (priorSalvage !== previous) {
              let destination = salvageKey;
              if (priorSalvage !== null) {
                do {
                  destination = `${salvageKey}.${createStableId('revision')}`;
                } while (await AsyncStorage.getItem(destination) !== null);
              }
              assertCurrent();
              await AsyncStorage.setItem(destination, previous);
            }
          }
        }
        const journalEntry = {
          projectId: snapshot.id, action: 'save-draft' as const, timestamp: Date.now(),
          lastEditTime: Date.parse(snapshot.updatedAt) || Date.now(),
          hasUserEdit: documentHasUserEdits(snapshot), data: snapshot,
        };
        const recoveryQueue = await getRecoveryQueue();
        await recoveryQueue?.writeRecoveryModel(journalEntry);
        assertCurrent();
        const persisted = Platform.OS === 'web' ? snapshot : await persistOwnedDraft(snapshot, projectStore);
        assertCurrent();
        if (persisted !== snapshot) await recoveryQueue?.writeRecoveryModel({ ...journalEntry, data: persisted });
        assertCurrent();
        await AsyncStorage.setItem(keys.draft(snapshot.id), JSON.stringify(persisted));
        assertCurrent();
        await updateIndex(persisted);
        await recoveryQueue?.clearRecoveryModel().catch(error => console.warn('[CreatorDraftStorage] Recovery checkpoint failed:', error));
        return persisted;
      });
    },
    async loadDraft(id) {
      if (origin.kind === 'legacy-device') {
        assertCurrent();
        const { CreatorDraftService } = await import('./drafts');
        const result = await CreatorDraftService.loadDraft(id);
        assertCurrent();
        return result;
      }
      return mutate(async () => (await readDocument(id)).document);
    },
    async resumeDraft(id) {
      if (origin.kind === 'legacy-device') {
        assertCurrent();
        const result = await CreatorDraftService.resumeDraft(id);
        assertCurrent();
        return result;
      }
      return mutate(async () => {
        if (!/^[A-Za-z0-9_-]+$/.test(id)) return { ...resolveDraftResumeEligibility('absent'), droppedLayerCount: 0, droppedPageCount: 0 };
        const pendingRemoval = await AsyncStorage.getItem(keys.removal(id));
        assertCurrent();
        if (pendingRemoval) return { ...PENDING_DELETION_ELIGIBILITY, droppedLayerCount: 0, droppedPageCount: 0 };
        const stored = await readDocument(id);
        const eligibility = resolveDraftResumeEligibility(stored.state);
        const items = await readIndex();
        const current = items.find(item => item.id === id);
        if (current && (stored.document || eligibility.status === 'quarantined')) {
          const stamp = new Date().toISOString();
          const next = items.map(item => item.id !== id ? item : stored.document
            ? { ...item, lastOpenedAt: stamp, quarantinedAt: undefined, quarantineReason: undefined }
            : { ...item, quarantinedAt: item.quarantinedAt ?? stamp, quarantineReason: eligibility.reason });
          await writeIndex(next);
        }
        return { ...eligibility, document: stored.document ?? undefined, droppedLayerCount: stored.droppedLayerCount, droppedPageCount: stored.droppedPageCount };
      });
    },
    async evaluateDraftEligibility(id) {
      if (origin.kind === 'legacy-device') {
        assertCurrent();
        const result = await CreatorDraftService.evaluateDraftEligibility(id);
        assertCurrent();
        return result;
      }
      return mutate(async () => {
        if (!/^[A-Za-z0-9_-]+$/.test(id)) return resolveDraftResumeEligibility('absent');
        const stored = await readDocument(id);
        const eligibility = resolveDraftResumeEligibility(stored.state);
        const items = await readIndex();
        const index = items.findIndex(item => item.id === id);
        if (index < 0) return { ...eligibility, ...(eligibility.status === 'quarantined' ? { quarantinedAt: new Date().toISOString() } : {}) };
        const current = items[index];
        const needsQuarantine = eligibility.status === 'quarantined'
          && (!current.quarantinedAt || current.quarantineReason !== eligibility.reason);
        const needsClear = eligibility.status !== 'quarantined'
          && Boolean(current.quarantinedAt || current.quarantineReason);
        const next = needsQuarantine
          ? { ...current, quarantinedAt: current.quarantinedAt ?? new Date().toISOString(), quarantineReason: eligibility.reason }
          : needsClear ? { ...current, quarantinedAt: undefined, quarantineReason: undefined } : current;
        if (next !== current) {
          items[index] = next;
          await writeIndex(items);
        }
        return { ...eligibility, ...(eligibility.status === 'quarantined' ? { quarantinedAt: next.quarantinedAt } : {}) };
      });
    },
    async listDrafts() {
      if (origin.kind === 'legacy-device') {
        assertCurrent();
        const { CreatorDraftService } = await import('./drafts');
        const result = await CreatorDraftService.listDrafts();
        assertCurrent();
        return result;
      }
      await waitForMutations();
      const items = await readIndex();
      const visible: DraftMeta[] = [];
      for (const item of items) {
        assertCurrent();
        const marker = await AsyncStorage.getItem(keys.removal(item.id));
        assertCurrent();
        if (!marker) visible.push(item);
        else {
          try {
            const removal = JSON.parse(marker) as { token: string; expiresAt: number };
            expireRemoval(item.id, removal.token, removal.expiresAt);
          } catch { /* Keep corrupt removal metadata invisible; no bytes are deleted. */ }
        }
      }
      return sortDraftsByRecency(visible);
    },
    async getFolders() {
      if (origin.kind === 'legacy-device') {
        assertCurrent();
        const { CreatorDraftService } = await import('./drafts');
        const result = await CreatorDraftService.getFolders();
        assertCurrent();
        return result;
      }
      assertCurrent();
      const raw = await AsyncStorage.getItem(keys.folders);
      assertCurrent();
      const folders = raw ? JSON.parse(raw) as Folder[] : [];
      const drafts = await handle.listDrafts();
      return folders.map(folder => ({ ...folder, draftCount: drafts.filter(draft => draft.folderId === folder.id).length })).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    },
    async createFolder(name) {
      if (origin.kind === 'legacy-device') {
        assertCurrent(); const { CreatorDraftService } = await import('./drafts');
        const result = await CreatorDraftService.createFolder(name); assertCurrent(); return result;
      }
      return mutate(async () => {
        const raw = await AsyncStorage.getItem(keys.folders); assertCurrent();
        const folders = raw ? JSON.parse(raw) as Folder[] : [];
        const folder: Folder = { id: createStableId('folder'), name: name.trim() || namespaceT('creator')('folderOrganize.newFolder'), createdAt: new Date().toISOString() };
        await AsyncStorage.setItem(keys.folders, JSON.stringify([...folders, folder])); assertCurrent(); return { ...folder, draftCount: 0 };
      });
    },
    async renameFolder(id, name) {
      if (origin.kind === 'legacy-device') {
        assertCurrent(); const { CreatorDraftService } = await import('./drafts');
        await CreatorDraftService.renameFolder(id, name); assertCurrent(); return;
      }
      await mutate(async () => {
        const raw = await AsyncStorage.getItem(keys.folders); assertCurrent();
        const folders = raw ? JSON.parse(raw) as Folder[] : [];
        const trimmed = name.trim();
        if (!trimmed) return;
        const index = folders.findIndex(folder => folder.id === id);
        if (index < 0) return;
        folders[index] = { ...folders[index], name: trimmed };
        await AsyncStorage.setItem(keys.folders, JSON.stringify(folders)); assertCurrent();
      });
    },
    async moveDraftToFolder(draftId, folderId) {
      if (origin.kind === 'legacy-device') {
        assertCurrent(); const { CreatorDraftService } = await import('./drafts');
        await CreatorDraftService.moveDraftToFolder(draftId, folderId); assertCurrent(); return;
      }
      await mutate(async () => {
        validateDraftId(draftId);
        const drafts = await readIndex();
        if (!drafts.some(draft => draft.id === draftId)) return;
        await writeIndex(drafts.map(draft => draft.id === draftId ? { ...draft, folderId: folderId ?? undefined } : draft));
      });
    },
    async removeDraftWithUndo(id) {
      if (origin.kind === 'legacy-device') {
        assertCurrent(); const { CreatorDraftService } = await import('./drafts');
        const token = await CreatorDraftService.removeDraftWithUndo(id); assertCurrent(); return token;
      }
      return mutate(async () => {
        if (!(await readIndex()).some(item => item.id === id)) throw new Error('Draft not found');
        const removal = { token: createStableId('removal'), expiresAt: Date.now() + DRAFT_UNDO_WINDOW_MS };
        await AsyncStorage.setItem(keys.removal(id), JSON.stringify(removal)); assertCurrent();
        expireRemoval(id, removal.token, removal.expiresAt);
        return removal.token;
      });
    },
    async undoDraftRemoval(id, token) {
      if (origin.kind === 'legacy-device') {
        assertCurrent(); const { CreatorDraftService } = await import('./drafts');
        const result = await CreatorDraftService.undoDraftRemoval(id, token); assertCurrent(); return result;
      }
      return mutate(async () => {
        const raw = await AsyncStorage.getItem(keys.removal(id)); assertCurrent();
        if (!raw) return false;
        const removal = JSON.parse(raw) as { token: string; expiresAt: number };
        if (removal.token !== token || removal.expiresAt <= Date.now()) return false;
        await AsyncStorage.removeItem(keys.removal(id)); assertCurrent();
        const timerKey = keys.removal(id);
        const timer = removalTimers.get(timerKey); if (timer) clearTimeout(timer); removalTimers.delete(timerKey);
        for (const listener of removalListeners.get(timerKey) ?? []) { try { listener(); } catch { /* Listener cannot fail undo. */ } }
        return true;
      });
    },
    async deleteDraft(id, removalToken) {
      if (origin.kind === 'legacy-device') {
        assertCurrent(); const { CreatorDraftService } = await import('./drafts');
        await CreatorDraftService.deleteDraft(id, removalToken); assertCurrent(); return;
      }
      await mutate(async () => {
        if (removalToken) {
          const raw = await AsyncStorage.getItem(keys.removal(id)); assertCurrent();
          if (!raw) return;
          const removal = JSON.parse(raw) as { token: string; expiresAt: number };
          if (removal.token !== removalToken) return;
          if (removal.expiresAt > Date.now()) { expireRemoval(id, removalToken, removal.expiresAt); return; }
        }
        assertCurrent();
        if (Platform.OS !== 'web') await projectStore.deleteProject(id);
        assertCurrent();
        await AsyncStorage.removeItem(keys.draft(id)); assertCurrent();
        await removeFromIndex(id);
        await AsyncStorage.removeItem(keys.removal(id)); assertCurrent();
        const timerKey = keys.removal(id);
        const timer = removalTimers.get(timerKey); if (timer) clearTimeout(timer); removalTimers.delete(timerKey);
        if (Platform.OS !== 'web') {
          const recoveryQueue = await getRecoveryQueue();
          await recoveryQueue?.discardPending(id);
          const pending = await crashJournal.read(); assertCurrent();
          if (pending?.projectId === id) await crashJournal.commitIfCurrent(pending);
        }
      });
    },
    async deleteFolder(id) {
      if (origin.kind === 'legacy-device') {
        assertCurrent(); const { CreatorDraftService } = await import('./drafts');
        await CreatorDraftService.deleteFolder(id); assertCurrent(); return;
      }
      await mutate(async () => {
        const [rawFolders, drafts] = await Promise.all([AsyncStorage.getItem(keys.folders), readIndex()]);
        assertCurrent();
        const folders = rawFolders ? JSON.parse(rawFolders) as Folder[] : [];
        await writeIndex(drafts.map(item => item.folderId === id ? { ...item, folderId: undefined } : item));
        assertCurrent();
        await AsyncStorage.setItem(keys.folders, JSON.stringify(folders.filter(folder => folder.id !== id)));
        assertCurrent();
      });
    },
    subscribeDraftRemovalUndo(id, listener) {
      assertCurrent();
      if (origin.kind === 'legacy-device') return subscribeLegacyRemovalUndo(id, listener);
      const key = keys.removal(id);
      const listeners = removalListeners.get(key) ?? new Set<() => void>();
      listeners.add(listener);
      removalListeners.set(key, listeners);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) removalListeners.delete(key);
      };
    },
    async flushPendingRecoveryWrites() {
      assertCurrent();
      if (origin.kind === 'legacy-device') {
        await CreatorDraftService.flushPendingRecoveryWrites();
        assertCurrent();
        return;
      }
      const queue = await getRecoveryQueue();
      assertCurrent();
      await queue?.flushPending();
      assertCurrent();
    },
  };
  return Object.freeze(handle);
}

/** Creates device-local, owner-scoped storage. Legacy access is opt-in and never inferred. */
export function createCreatorDraftStorage(
  scope: AccountScope,
  requestedOrigin?: CreatorDraftStorageOrigin,
): CreatorDraftStorageHandle {
  if (!scope || (scope.ownerId !== null && (typeof scope.ownerId !== 'string' || !scope.ownerId)) || !Number.isSafeInteger(scope.generation) || scope.generation < 0) {
    throw new Error('Invalid creator draft account scope');
  }
  const origin = requestedOrigin ?? (scope.ownerId === null
    ? { kind: 'guest' as const }
    : { kind: 'account' as const, ownerId: scope.ownerId });
  if (!origin || typeof origin !== 'object' || !VALID_ORIGIN_KINDS.has((origin as { kind?: string }).kind ?? '')) {
    throw new Error('Invalid creator draft storage origin');
  }
  if (origin.kind === 'account' && (typeof origin.ownerId !== 'string' || !origin.ownerId)) {
    throw new Error('Account draft storage requires an owner ID');
  }
  if (origin.kind === 'account' && scope.ownerId !== origin.ownerId) {
    throw new Error('Account draft storage owner must match the captured account scope');
  }
  if (origin.kind === 'guest' && scope.ownerId !== null) {
    throw new Error('Guest draft storage requires a guest account scope');
  }
  return createScopedHandle(scope, Object.freeze({ ...origin }));
}
