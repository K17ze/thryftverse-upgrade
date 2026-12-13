import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';
import type { CreatorDocument } from './composition';
import { documentHasUserEdits, migrateDocument, parseCreatorDocument, safeValidateDocument } from './composition';
import { RecoveryWriteQueue } from '../recovery/recoveryWriteQueue';
import {
  PENDING_DELETION_ELIGIBILITY,
  resolveDraftResumeEligibility,
  type DraftPayloadState,
  type DraftResumeEligibility,
} from '../recovery/draftEligibility';
import { sortDraftsByRecency } from './draftOrdering';
import { createStableId } from '../../../utils/createStableId';
import { namespaceT } from '../../../i18n/i18n';

const DRAFT_PREFIX = 'creator_draft_';
const DRAFT_INDEX_KEY = 'creator_draft_index';
const FOLDERS_KEY = '@thryftverse/creator/folders';
const REMOVAL_PREFIX = 'creator_draft_removal_';
export const DRAFT_UNDO_WINDOW_MS = 5000;
interface DraftRemoval { token: string; expiresAt: number }
const removalTimers = new Map<string, ReturnType<typeof setTimeout>>();
const removalUndoListeners = new Map<string, Set<() => void>>();
let recoveryWriteQueue: RecoveryWriteQueue | null = null;
let recoveryWriteQueueInit: Promise<RecoveryWriteQueue> | null = null;

/** Listen for a draft becoming writable again after the user undoes removal. */
export function subscribeDraftRemovalUndo(id: string, listener: () => void): () => void {
  const listeners = removalUndoListeners.get(id) ?? new Set<() => void>();
  listeners.add(listener);
  removalUndoListeners.set(id, listeners);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) removalUndoListeners.delete(id);
  };
}

function notifyDraftRemovalUndone(id: string): void {
  for (const listener of removalUndoListeners.get(id) ?? []) {
    try { listener(); } catch { /* A subscriber cannot fail the undo operation. */ }
  }
}

/**
 * Thrown by saveDraft when the draft sits inside the delete-undo window
 * (REMOVAL_PREFIX marker). Typed so the autosave loop can treat the skip
 * as expected — the draft is leaving — instead of reporting 'failed'.
 */
export class DraftPendingDeletionError extends Error {
  constructor(id: string) {
    super(`Draft ${id} is pending deletion`);
    this.name = 'DraftPendingDeletionError';
  }
}

function scheduleRemoval(id: string, removal: DraftRemoval) {
  const previous = removalTimers.get(id);
  if (previous) clearTimeout(previous);
  removalTimers.set(id, setTimeout(() => {
    removalTimers.delete(id);
    // Keep the marker on failure: the next list load retries cleanup.
    void CreatorDraftService.deleteDraft(id, removal.token).catch(() => {});
  }, Math.max(0, removal.expiresAt - Date.now())));
}

// The recovery-model writer is module-scoped so a deferred write
// survives across save calls: when the journal file is temporarily
// unwritable the model is queued and retried via scheduleWriteRetry
// semantics instead of being dropped or failing the save that produced
// it. Lazily bound to the crash journal on first use; `null` on web
// where there is no journal file.
async function getRecoveryWriteQueue(): Promise<RecoveryWriteQueue | null> {
  if (Platform.OS === 'web') return null;
  if (recoveryWriteQueue) return recoveryWriteQueue;
  // Mount-time flush and a draft save can initialize concurrently. Share the
  // same promise so they cannot create separate queues for one journal file.
  if (!recoveryWriteQueueInit) {
    recoveryWriteQueueInit = (async () => {
      const { ProjectStore } = await import('./ProjectStore');
      const { CrashJournal } = await import('./CrashJournal');
      const journal = new CrashJournal(new ProjectStore().getBaseDir());
      const queue = new RecoveryWriteQueue(
        {
          writeRecoveryModel: (entry) => journal.begin(entry),
          clearRecoveryModel: () => journal.commit(),
        },
        {
          onWriteExhausted: (entry, error) =>
            console.warn(
              `[CreatorDraftService] Recovery model write for ${entry.projectId} exhausted retries:`,
              error,
            ),
        },
      );
      recoveryWriteQueue = queue;
      return queue;
    })().catch((error: unknown) => {
      recoveryWriteQueueInit = null;
      throw error;
    });
  }
  return recoveryWriteQueueInit;
}

// Every save/delete shares an index. Serialize writes so simultaneous saves
// cannot overwrite each other's index entry or the same project's temp file.
let mutationTail: Promise<unknown> = Promise.resolve();
function mutate<T>(operation: () => Promise<T>): Promise<T> {
  const result = mutationTail.then(operation);
  mutationTail = result.catch(() => {});
  return result;
}

export interface DraftMeta {
  id: string;
  type: 'look' | 'poster';
  title: string;
  updatedAt: string;
  /**
   * ISO stamp of the last editor open (`resumeDraft`). Drives the
   * last-opened list ordering; absent on drafts indexed before the
   * stamp existed — they rank by `updatedAt` exactly as before.
   */
  lastOpenedAt?: string;
  /**
   * ISO stamp set when the stored payload proved unrecoverable on read
   * (quarantine). The list badges the row instead of presenting a dead
   * card; the payload itself is never moved or deleted. Cleared by any
   * later successful parse (self-heal) or save.
   */
  quarantinedAt?: string;
  /** Machine-readable quarantine cause (`DraftResumeReason`). */
  quarantineReason?: string;
  thumbnailUri?: string;
  folderId?: string;
}

/** Outcome of an eligibility read on a stored draft (`evaluateDraftEligibility`). */
export interface DraftEligibilityResult extends DraftResumeEligibility {
  /** Quarantine stamp applied (or already present) when the draft is quarantined. */
  quarantinedAt?: string;
}

/**
 * Typed resume result (`resumeDraft`) — Snap's
 * `SpotlightDraftsResumeLauncher.resume(draftId, payload): Promise`
 * parity: resume resolves a verdict instead of conflating missing and
 * corrupt behind `null`.
 */
export interface DraftResumeResult extends DraftResumeEligibility {
  /** Present for `ready`/`repaired`; a repaired document is a lossy salvage. */
  document?: CreatorDocument;
  droppedLayerCount: number;
  droppedPageCount: number;
}

/** What `readStoredDraft` found for a draft id, with the salvaged doc if any. */
interface StoredDraft {
  state: DraftPayloadState;
  document?: CreatorDocument;
  droppedLayerCount: number;
  droppedPageCount: number;
}

export interface Folder {
  id: string;
  name: string;
  createdAt: string;
  draftCount?: number;
}

export class CreatorDraftService {
  static async saveDraft(doc: CreatorDocument): Promise<CreatorDocument> {
    const snapshot = JSON.parse(JSON.stringify(doc)) as CreatorDocument;
    if (!safeValidateDocument(snapshot).success) throw new Error('Invalid draft document');
    if (!/^[A-Za-z0-9_-]+$/.test(snapshot.id)) throw new Error('Invalid draft ID');
    return mutate(async () => {
      if (await AsyncStorage.getItem(`${REMOVAL_PREFIX}${snapshot.id}`)) {
        throw new DraftPendingDeletionError(snapshot.id);
      }
      const key = `${DRAFT_PREFIX}${snapshot.id}`;
      // Preserve unreadable or lossy payloads before touching either the
      // native project package or the compatibility slot. A failed salvage
      // must abort the save rather than destroy the only recoverable bytes.
      const existingRaw = await AsyncStorage.getItem(key);
      if (existingRaw) {
        let needsSalvage = false;
        try {
          needsSalvage = parseCreatorDocument(JSON.parse(existingRaw)).status !== 'success';
        } catch {
          needsSalvage = true;
        }
        if (needsSalvage) {
          const salvageKey = `${key}.salvage`;
          const previousSalvage = await AsyncStorage.getItem(salvageKey);
          if (previousSalvage !== existingRaw) {
            const destination = previousSalvage === null
              ? salvageKey
              : `${salvageKey}.${createStableId('revision')}`;
            await AsyncStorage.setItem(destination, existingRaw);
          }
        }
      }
      const queue = await getRecoveryWriteQueue();
      // The journal entry doubles as the recovery model
      // (snap_editor_recovery): `lastEditTime` feeds the 24h expiry and
      // `hasUserEdit` marks whether the journaled session carried user
      // work — a pristine save is an operation marker, never a recovery
      // offer. The write goes through the deferred-write queue: a store
      // that is temporarily unwritable retries the model write
      // (scheduleWriteRetry) rather than failing the save.
      const baseEntry = {
        projectId: snapshot.id,
        action: 'save-draft' as const,
        timestamp: Date.now(),
        lastEditTime: Date.parse(snapshot.updatedAt) || Date.now(),
        hasUserEdit: documentHasUserEdits(snapshot),
      };
      // Intent marker BEFORE the risky write — a crash mid-persist must
      // leave a pending journal entry, never silence. When the queue is
      // absent (web) this is a no-op; the AsyncStorage write below is the
      // durability path there.
      await queue?.writeRecoveryModel({ ...baseEntry, data: snapshot });
      const persisted = Platform.OS === 'web' ? snapshot
        : await (await import('./draftMediaOwnership')).persistOwnedDraft(snapshot);
      // Then the journal must hold the OWNED document: restored after a
      // restart, the original cache/tmp URIs are dead while the owned
      // copies under the project dir are durable. A mid-persist crash is
      // still journaled (previous write); its pre-owned references are
      // gated by the media-identity check on the recovery path.
      if (persisted !== snapshot) {
        await queue?.writeRecoveryModel({ ...baseEntry, data: persisted });
      }
      await AsyncStorage.setItem(key, JSON.stringify(persisted));
      await this.updateDraftIndex(persisted);
      // The checkpoint is bookkeeping, same as the model write: a
      // failure leaves a stale marker that is offered once as a
      // recovery candidate (and expires in 24h) — safe. Failing an
      // otherwise-persisted save over the journal is not.
      await queue?.clearRecoveryModel().catch((error) =>
        console.warn('[CreatorDraftService] Recovery checkpoint failed:', error),
      );
      return persisted;
    });
  }

  static async loadDraft(id: string): Promise<CreatorDocument | null> {
    const stored = await this.readStoredDraft(id);
    return stored.document ?? null;
  }

  /**
   * Read the stored payload for a draft and report what was found —
   * the shared read path behind `loadDraft`, `resumeDraft`, and
   * `evaluateDraftEligibility`.
   *
   * Source order (unchanged from the original `loadDraft`): the
   * filesystem project package first on native (primary → `.bak`
   * checkpoint inside ProjectStore), then the AsyncStorage JSON slot
   * (the only path on web, and the compatibility slot on native).
   *
   * `state` distinguishes absence from corruption: `absent` means no
   * payload existed anywhere; `unreadable`/`failed` mean durable bytes
   * exist but no document could be built — the quarantine trigger.
   */
  private static async readStoredDraft(id: string): Promise<StoredDraft> {
    await mutationTail;
    if (Platform.OS !== 'web') {
      const { ProjectStore } = await import('./ProjectStore');
      const store = new ProjectStore();
      const project = await store.loadProject(id);
      if (project) {
        // validateProject already migrated and (if necessary) salvaged the
        // composition; re-parse defensively for callers that bypassed it.
        const result = parseCreatorDocument(project.composition);
        return {
          state: result.document ? result.status : 'failed',
          document: result.document,
          droppedLayerCount: result.droppedLayerCount,
          droppedPageCount: result.droppedPageCount,
        };
      }
      // `loadProject` null conflates "no package" with "package exists
      // but primary and checkpoint both failed". Corrupt project files
      // still fall through to the AsyncStorage slot — a readable legacy
      // copy can rescue the draft — but they decide the state when the
      // slot is absent or equally unreadable.
      const { File } = await import('expo-file-system');
      const projectCorrupt =
        new File(store.getProjectJsonPath(id)).exists ||
        new File(store.getProjectBakPath(id)).exists;
      const key = `${DRAFT_PREFIX}${id}`;
      const raw = await AsyncStorage.getItem(key);
      if (!raw) {
        return {
          state: projectCorrupt ? 'unreadable' : 'absent',
          droppedLayerCount: 0,
          droppedPageCount: 0,
        };
      }
      const legacy = await this.parseLegacyDraft(key, raw);
      if (legacy.document || !projectCorrupt) return legacy;
      return {
        state: 'unreadable',
        droppedLayerCount: legacy.droppedLayerCount,
        droppedPageCount: legacy.droppedPageCount,
      };
    }
    const key = `${DRAFT_PREFIX}${id}`;
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return { state: 'absent', droppedLayerCount: 0, droppedPageCount: 0 };
    return this.parseLegacyDraft(key, raw);
  }

  /**
   * Parse the AsyncStorage JSON slot. `failed` = decodable JSON that no
   * document could be salvaged from; `unreadable` = the bytes did not
   * decode at all. The lossless-migration rewrite is kept: it is a
   * best-effort repair whose failure must not hide a readable draft
   * (previously a setItem throw collapsed to `null`, which would now
   * mislabel the draft as corrupt).
   */
  private static async parseLegacyDraft(key: string, raw: string): Promise<StoredDraft> {
    try {
      const parsed = JSON.parse(raw) as unknown;
      // Parse before migrating: a malformed canvas (e.g. missing object)
      // would make migrateDocument throw, and a single corrupt layer
      // should cost that layer — not the whole draft.
      const result = parseCreatorDocument(parsed);
      if (!result.document) {
        return {
          state: 'failed',
          droppedLayerCount: result.droppedLayerCount,
          droppedPageCount: result.droppedPageCount,
        };
      }
      // Apply migrations (e.g. legacy 16:9 Poster ratio → 9:16)
      const migrated = migrateDocument(result.document);
      // If migration changed the document, persist the corrected version —
      // but only for lossless parses. A partial or version-mismatched
      // document must not overwrite the stored bytes: the user may still
      // recover the dropped content from a newer build or a checkpoint.
      if (
        result.status === 'success' &&
        JSON.stringify(migrated) !== JSON.stringify(parsed)
      ) {
        // A save may complete while this read is parsing. Serialize the
        // repair with draft writes and apply it only to the bytes we read.
        await mutate(async () => {
          if (await AsyncStorage.getItem(key) === raw) {
            await AsyncStorage.setItem(key, JSON.stringify(migrated));
          }
        }).catch(() => {});
      }
      return {
        state: result.status,
        document: migrated,
        droppedLayerCount: result.droppedLayerCount,
        droppedPageCount: result.droppedPageCount,
      };
    } catch {
      return { state: 'unreadable', droppedLayerCount: 0, droppedPageCount: 0 };
    }
  }

  /**
   * Read-only eligibility probe for the draft list: resolves the resume
   * verdict without opening the editor. When the payload is
   * unrecoverable the index entry is durably flagged `quarantinedAt`
   * (bytes preserved for a repair pass or a newer build); when a flagged
   * payload parses again the flag is cleared — quarantine self-heals.
   *
   * Snap parity: `SpotlightDraftsEligibility` gates which drafts may be
   * presented/resumed; this is the verdict, evaluated without side
   * effects on the open path.
   */
  static async evaluateDraftEligibility(id: string): Promise<DraftEligibilityResult> {
    if (!/^[A-Za-z0-9_-]+$/.test(id)) return resolveDraftResumeEligibility('absent');
    const stored = await this.readStoredDraft(id);
    const eligibility = resolveDraftResumeEligibility(stored.state);
    if (eligibility.status === 'quarantined') {
      const stamp = new Date().toISOString();
      const meta = await this.updateDraftMeta(id, existing =>
        existing.quarantinedAt
          ? existing
          : { ...existing, quarantinedAt: stamp, quarantineReason: eligibility.reason });
      return { ...eligibility, quarantinedAt: meta?.quarantinedAt ?? stamp };
    }
    // A readable payload sheds any stale quarantine marker.
    await this.updateDraftMeta(id, existing =>
      existing.quarantinedAt
        ? { ...existing, quarantinedAt: undefined, quarantineReason: undefined }
        : existing);
    return eligibility;
  }

  /**
   * Resume a draft for editing — `SpotlightDraftsResumeLauncher.resume`
   * parity. Unlike `loadDraft` (the preview path), resume:
   *  - refuses drafts pending deletion (they are already leaving);
   *  - returns a typed verdict — missing, quarantined, repaired, ready;
   *  - durably flags unrecoverable payloads in the index (quarantine)
   *    instead of letting the editor open onto `null` and crash or
   *    silently land on an empty document;
   *  - stamps `lastOpenedAt` on a successful open so the list orders by
   *    last-opened recency.
   *
   * The stored bytes are never moved or deleted by this path.
   */
  static async resumeDraft(id: string): Promise<DraftResumeResult> {
    await mutationTail;
    if (!/^[A-Za-z0-9_-]+$/.test(id)) {
      return {
        ...resolveDraftResumeEligibility('absent'),
        droppedLayerCount: 0,
        droppedPageCount: 0,
      };
    }
    if (await AsyncStorage.getItem(`${REMOVAL_PREFIX}${id}`)) {
      return {
        ...PENDING_DELETION_ELIGIBILITY,
        droppedLayerCount: 0,
        droppedPageCount: 0,
      };
    }
    const stored = await this.readStoredDraft(id);
    const eligibility = resolveDraftResumeEligibility(stored.state);
    if (eligibility.status === 'quarantined') {
      const stamp = new Date().toISOString();
      await this.updateDraftMeta(id, existing =>
        existing.quarantinedAt
          ? existing
          : { ...existing, quarantinedAt: stamp, quarantineReason: eligibility.reason });
    } else if (stored.document) {
      // The open stamp doubles as the self-heal: a draft that parses
      // again sheds its quarantine marker and floats to the top of the
      // last-opened ordering.
      const openedAt = new Date().toISOString();
      await this.updateDraftMeta(id, existing => ({
        ...existing,
        lastOpenedAt: openedAt,
        quarantinedAt: undefined,
        quarantineReason: undefined,
      }));
    }
    return {
      ...eligibility,
      document: stored.document,
      droppedLayerCount: stored.droppedLayerCount,
      droppedPageCount: stored.droppedPageCount,
    };
  }

  /** Hide durably while retaining every owned asset for the undo window. */
  static async removeDraftWithUndo(id: string): Promise<string> {
    return mutate(async () => {
      const raw = await AsyncStorage.getItem(DRAFT_INDEX_KEY);
      const items: DraftMeta[] = raw ? JSON.parse(raw) : [];
      if (!items.some(item => item.id === id)) throw new Error(namespaceT('creator')('drafts.error.notFound'));
      const removal: DraftRemoval = { token: createStableId('removal'), expiresAt: Date.now() + DRAFT_UNDO_WINDOW_MS };
      await AsyncStorage.setItem(`${REMOVAL_PREFIX}${id}`, JSON.stringify(removal));
      scheduleRemoval(id, removal);
      return removal.token;
    });
  }

  static async undoDraftRemoval(id: string, token: string): Promise<boolean> {
    return mutate(async () => {
      const raw = await AsyncStorage.getItem(`${REMOVAL_PREFIX}${id}`);
      if (!raw) return false;
      const removal = JSON.parse(raw) as DraftRemoval;
      if (removal.token !== token || removal.expiresAt <= Date.now()) return false;
      await AsyncStorage.removeItem(`${REMOVAL_PREFIX}${id}`);
      const timer = removalTimers.get(id);
      if (timer) clearTimeout(timer);
      removalTimers.delete(id);
      notifyDraftRemovalUndone(id);
      return true;
    });
  }

  static async deleteDraft(id: string, removalToken?: string): Promise<void> {
    return mutate(async () => {
      if (removalToken) {
        const raw = await AsyncStorage.getItem(`${REMOVAL_PREFIX}${id}`);
        if (!raw) return;
        const removal = JSON.parse(raw) as DraftRemoval;
        if (removal.token !== removalToken) return;
        if (removal.expiresAt > Date.now()) {
          scheduleRemoval(id, removal);
          return;
        }
      }
      if (Platform.OS !== 'web') {
        const { ProjectStore } = await import('./ProjectStore');
        await new ProjectStore().deleteProject(id);
      }
      const key = `${DRAFT_PREFIX}${id}`;
      await AsyncStorage.removeItem(key);
      await this.removeFromDraftIndex(id);
      await AsyncStorage.removeItem(`${REMOVAL_PREFIX}${id}`);
      const timer = removalTimers.get(id);
      if (timer) clearTimeout(timer);
      removalTimers.delete(id);
      if (Platform.OS !== 'web') {
        // A recovery-model write queued for retry must not resurrect a
        // draft the user just deleted.
        const queue = await getRecoveryWriteQueue();
        await queue?.discardPending(id);
        const { ProjectStore } = await import('./ProjectStore');
        const { CrashJournal } = await import('./CrashJournal');
        const journal = new CrashJournal(new ProjectStore().getBaseDir());
        const pending = await journal.read();
        if (pending?.projectId === id) await journal.commitIfCurrent(pending);
      }
    });
  }

  /**
   * Retry a recovery-model write that was deferred while the journal
   * store was unwritable (Snapchat's `scheduleWriteRetry` — the write is
   * retried once the store is ready, not dropped). Call after the
   * project store finishes initializing on launch. No-op on web and when
   * nothing is queued.
   */
  static async flushPendingRecoveryWrites(): Promise<void> {
    const queue = await getRecoveryWriteQueue();
    await queue?.flushPending();
  }

  static async listDrafts(): Promise<DraftMeta[]> {
    const raw = await AsyncStorage.getItem(DRAFT_INDEX_KEY);
    if (!raw) return [];
    const items = JSON.parse(raw) as DraftMeta[];
    const visible = await Promise.all(items.map(async item => {
      const marker = await AsyncStorage.getItem(`${REMOVAL_PREFIX}${item.id}`);
      if (!marker) return item;
      scheduleRemoval(item.id, JSON.parse(marker) as DraftRemoval);
      return null;
    }));
    // Last-opened ordering (Snap Spotlight drafts parity): a draft is
    // ranked by its most recent touch — `lastOpenedAt` when a resume
    // stamped it, `updatedAt` otherwise.
    return sortDraftsByRecency(
      visible.filter((item): item is DraftMeta => item !== null),
    );
  }

  private static async updateDraftIndex(doc: CreatorDocument): Promise<void> {
    const raw = await AsyncStorage.getItem(DRAFT_INDEX_KEY);
    const items: DraftMeta[] = raw ? JSON.parse(raw) : [];
    const existingIdx = items.findIndex((i) => i.id === doc.id);
    // Extract a thumbnail URI from the first media layer's mediaUri or
    // thumbnailUri. This lets the draft list show visual previews instead
    // of generic icons, so users can identify drafts at a glance.
    const thumbnailUri = extractThumbnailUri(doc);
    const meta: DraftMeta = {
      id: doc.id,
      type: doc.type,
      title: doc.metadata.title || doc.metadata.caption.slice(0, 40) || namespaceT('creator')('entry.untitledType', { type: namespaceT('creator')(`draftList.type${doc.type === 'poster' ? 'Poster' : 'Look'}`) }),
      updatedAt: doc.updatedAt,
      // Preserve existing folder assignment when re-saving a draft
      folderId: existingIdx >= 0 ? items[existingIdx].folderId : undefined,
      // Preserve the resume stamp — a re-save is not an open. Quarantine
      // flags are intentionally NOT carried forward: this save validated
      // the document, so the slot is healthy again.
      lastOpenedAt: existingIdx >= 0 ? items[existingIdx].lastOpenedAt : undefined,
      // Set thumbnail from the document's first media layer. Preserve
      // the existing thumbnail if the new document has no media (e.g.
      // a text-only poster saved over a media draft).
      thumbnailUri: thumbnailUri ?? (existingIdx >= 0 ? items[existingIdx].thumbnailUri : undefined),
    };
    if (existingIdx >= 0) {
      items[existingIdx] = meta;
    } else {
      items.push(meta);
    }
    await AsyncStorage.setItem(DRAFT_INDEX_KEY, JSON.stringify(items));
  }

  private static async removeFromDraftIndex(id: string): Promise<void> {
    const raw = await AsyncStorage.getItem(DRAFT_INDEX_KEY);
    if (!raw) return;
    const items: DraftMeta[] = JSON.parse(raw);
    const filtered = items.filter((i) => i.id !== id);
    await AsyncStorage.setItem(DRAFT_INDEX_KEY, JSON.stringify(filtered));
  }

  /**
   * Merge a patch into one index entry under the mutation barrier.
   * Returning the same object from `update` skips the write (idempotent
   * flag sets stay cheap). Resolves the merged entry, or `null` when the
   * draft is not indexed.
   */
  private static async updateDraftMeta(
    id: string,
    update: (meta: DraftMeta) => DraftMeta,
  ): Promise<DraftMeta | null> {
    return mutate(async () => {
      const raw = await AsyncStorage.getItem(DRAFT_INDEX_KEY);
      if (!raw) return null;
      const items: DraftMeta[] = JSON.parse(raw);
      const idx = items.findIndex((i) => i.id === id);
      if (idx < 0) return null;
      const next = update(items[idx]);
      if (next === items[idx]) return next;
      items[idx] = next;
      await AsyncStorage.setItem(DRAFT_INDEX_KEY, JSON.stringify(items));
      return next;
    });
  }

  // ── Folders ────────────────────────────────────────────────────────
  // Folders are stored under `@thryftverse/creator/folders` as a JSON
  // array of Folder records. Drafts reference a folder via `folderId`
  // on their DraftMeta entry in the draft index. Existing drafts without
  // a folderId remain visible under "All Projects" (backward compatible).

  static async getFolders(): Promise<Folder[]> {
    const raw = await AsyncStorage.getItem(FOLDERS_KEY);
    if (!raw) return [];
    const folders = JSON.parse(raw) as Folder[];
    // Hydrate draft counts from the current draft index
    const drafts = await this.listDrafts();
    return folders
      .map((f) => ({
        ...f,
        draftCount: drafts.filter((d) => d.folderId === f.id).length,
      }))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  static async createFolder(name: string): Promise<Folder> {
    return mutate(async () => {
      const trimmed = name.trim();
      const folder: Folder = {
        id: createStableId('folder'),
        name: trimmed || namespaceT('creator')('folderOrganize.newFolder'),
        createdAt: new Date().toISOString(),
      };
      const folders = await this.getFoldersRaw();
      folders.push(folder);
      await AsyncStorage.setItem(FOLDERS_KEY, JSON.stringify(folders));
      return { ...folder, draftCount: 0 };
    });
  }

  static async renameFolder(id: string, name: string): Promise<void> {
    return mutate(async () => {
      const trimmed = name.trim();
      if (!trimmed) return;
      const folders = await this.getFoldersRaw();
      const idx = folders.findIndex((f) => f.id === id);
      if (idx < 0) return;
      folders[idx] = { ...folders[idx], name: trimmed };
      await AsyncStorage.setItem(FOLDERS_KEY, JSON.stringify(folders));
    });
  }

  static async deleteFolder(id: string): Promise<void> {
    return mutate(async () => {
      // Read the complete index, including drafts hidden by the undo window.
      // Rebuilding it from listDrafts() would permanently lose those entries.
      const folders = await this.getFoldersRaw();
      const raw = await AsyncStorage.getItem(DRAFT_INDEX_KEY);
      const drafts: DraftMeta[] = raw ? JSON.parse(raw) : [];
      const filtered = folders.filter((f) => f.id !== id);
      const updated = drafts.map((d) =>
        d.folderId === id ? { ...d, folderId: undefined } : d,
      );
      await AsyncStorage.setItem(DRAFT_INDEX_KEY, JSON.stringify(updated));
      await AsyncStorage.setItem(FOLDERS_KEY, JSON.stringify(filtered));
    });
  }

  static async moveDraftToFolder(draftId: string, folderId: string | null): Promise<void> {
    return mutate(async () => {
      const raw = await AsyncStorage.getItem(DRAFT_INDEX_KEY);
      if (!raw) return;
      const items: DraftMeta[] = JSON.parse(raw);
      const idx = items.findIndex((i) => i.id === draftId);
      if (idx < 0) return;
      items[idx] = {
        ...items[idx],
        folderId: folderId ?? undefined,
      };
      await AsyncStorage.setItem(DRAFT_INDEX_KEY, JSON.stringify(items));
    });
  }

  private static async getFoldersRaw(): Promise<Folder[]> {
    const raw = await AsyncStorage.getItem(FOLDERS_KEY);
    if (!raw) return [];
    // Do not replace unreadable stored folders with an empty collection on a
    // later create, rename, or delete. Preserve the bytes for recovery.
    return JSON.parse(raw) as Folder[];
  }

  /**
   * Verify that local thumbnail URIs in the draft index still point to
   * existing files. Drafts whose thumbnailUri is a local URI (file://,
   * ph://, content://, asset-library://) that no longer exists have
   * their thumbnailUri cleared — the draft content is preserved, only
   * the broken thumbnail preview is removed so the list can show a
   * graceful fallback instead of a broken image.
   *
   * Remote URIs (https://) are not checked — they are assumed valid.
   *
   * Call this on app launch or when the draft list mounts.
   */
  static async verifyAndPruneThumbnails(): Promise<void> {
    return mutate(async () => {
      const items = await this.listDrafts();
      const LOCAL_PREFIXES = ['file://', 'ph://', 'content://', 'asset-library://'];
      const toUpdate: DraftMeta[] = [];

      for (const item of items) {
        if (!item.thumbnailUri) continue;
        const isLocal = LOCAL_PREFIXES.some((p) => item.thumbnailUri!.startsWith(p));
        if (!isLocal) continue;

        try {
          const info = await FileSystem.getInfoAsync(item.thumbnailUri);
          if (!info.exists) {
            toUpdate.push({ ...item, thumbnailUri: undefined });
          }
        } catch {
          // getInfoAsync may throw for ph:// or content:// URIs on some platforms.
          // If we can't verify, keep the thumbnail — don't purge on uncertainty.
        }
      }

      if (toUpdate.length > 0) {
        const raw = await AsyncStorage.getItem(DRAFT_INDEX_KEY);
        const all: DraftMeta[] = raw ? JSON.parse(raw) : [];
        for (const updated of toUpdate) {
          const idx = all.findIndex((i) => i.id === updated.id);
          if (idx >= 0) {
            all[idx] = { ...all[idx], thumbnailUri: undefined };
          }
        }
        await AsyncStorage.setItem(DRAFT_INDEX_KEY, JSON.stringify(all));
      }
    });
  }
}

// ── Thumbnail extraction ──────────────────────────────────────────────

/**
 * Extract a thumbnail URI from the first media layer in the document.
 * For video layers, prefers `thumbnailUri` (the poster frame) over
 * `mediaUri` (the video file). For image layers, uses `mediaUri`.
 * Returns undefined for text-only documents (no media layers).
 *
 * Local URIs (file://, ph://, etc.) are returned as-is — the draft list
 * can display them directly via expo-image. Remote URIs are also returned
 * as-is for drafts that were saved after a successful upload.
 */
function extractThumbnailUri(doc: CreatorDocument): string | undefined {
  for (const page of doc.pages) {
    for (const layer of page.layers) {
      if (layer.type === 'media') {
        // For video, prefer the thumbnail (poster frame) over the video URI
        if (layer.payload.mediaType === 'video' && layer.payload.thumbnailUri) {
          return layer.payload.thumbnailUri;
        }
        if (layer.payload.mediaUri) {
          return layer.payload.mediaUri;
        }
      }
    }
  }
  return undefined;
}
