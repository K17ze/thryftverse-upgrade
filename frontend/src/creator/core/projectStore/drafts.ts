import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';
import type { CreatorDocument } from './composition';
import { documentHasUserEdits, migrateDocument, parseCreatorDocument, safeValidateDocument } from './composition';
import { RecoveryWriteQueue } from '../recovery/recoveryWriteQueue';
import { createStableId } from '../../../utils/createStableId';

const DRAFT_PREFIX = 'creator_draft_';
const DRAFT_INDEX_KEY = 'creator_draft_index';
const FOLDERS_KEY = '@thryftverse/creator/folders';

// The recovery-model writer is module-scoped so a deferred write
// survives across save calls: when the journal file is temporarily
// unwritable the model is queued and retried via scheduleWriteRetry
// semantics instead of being dropped or failing the save that produced
// it. Lazily bound to the crash journal on first use; `null` on web
// where there is no journal file.
let recoveryWriteQueue: RecoveryWriteQueue | null = null;
async function getRecoveryWriteQueue(): Promise<RecoveryWriteQueue | null> {
  if (Platform.OS === 'web') return null;
  if (!recoveryWriteQueue) {
    const { ProjectStore } = await import('./ProjectStore');
    const { CrashJournal } = await import('./CrashJournal');
    const journal = new CrashJournal(new ProjectStore().getBaseDir());
    recoveryWriteQueue = new RecoveryWriteQueue(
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
  }
  return recoveryWriteQueue;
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
  thumbnailUri?: string;
  folderId?: string;
}

export interface Folder {
  id: string;
  name: string;
  createdAt: string;
  draftCount?: number;
}

export class CreatorDraftService {
  static async saveDraft(doc: CreatorDocument): Promise<void> {
    const snapshot = JSON.parse(JSON.stringify(doc)) as CreatorDocument;
    if (!safeValidateDocument(snapshot).success) throw new Error('Invalid draft document');
    if (!/^[A-Za-z0-9_-]+$/.test(snapshot.id)) throw new Error('Invalid draft ID');
    return mutate(async () => {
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
      const key = `${DRAFT_PREFIX}${doc.id}`;
      // Never silently destroy a stored payload that this build could not
      // losslessly read back. A partial / version-mismatched / corrupt slot
      // may still be recoverable (a newer build, a repair pass), so its
      // bytes get a `.salvage` sidecar before the overwrite.
      const existingRaw = await AsyncStorage.getItem(key);
      if (existingRaw) {
        let needsSalvage = false;
        try {
          needsSalvage = parseCreatorDocument(JSON.parse(existingRaw)).status !== 'success';
        } catch {
          needsSalvage = true;
        }
        if (needsSalvage) {
          await AsyncStorage.setItem(`${key}.salvage`, existingRaw).catch(() => {});
        }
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
    });
  }

  static async loadDraft(id: string): Promise<CreatorDocument | null> {
    await mutationTail;
    if (Platform.OS !== 'web') {
      const { ProjectStore } = await import('./ProjectStore');
      const project = await new ProjectStore().loadProject(id);
      if (project) {
        // validateProject already migrated and (if necessary) salvaged the
        // composition; re-parse defensively for callers that bypassed it.
        const result = parseCreatorDocument(project.composition);
        return result.document ?? null;
      }
    }
    const key = `${DRAFT_PREFIX}${id}`;
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as unknown;
      // Parse before migrating: a malformed canvas (e.g. missing object)
      // would make migrateDocument throw, and a single corrupt layer
      // should cost that layer — not the whole draft.
      const result = parseCreatorDocument(parsed);
      if (!result.document) return null;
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
        await AsyncStorage.setItem(key, JSON.stringify(migrated));
      }
      return migrated;
    } catch {
      return null;
    }
  }

  static async deleteDraft(id: string): Promise<void> {
    return mutate(async () => {
      if (Platform.OS !== 'web') {
        const { ProjectStore } = await import('./ProjectStore');
        await new ProjectStore().deleteProject(id);
      }
      const key = `${DRAFT_PREFIX}${id}`;
      await AsyncStorage.removeItem(key);
      await this.removeFromDraftIndex(id);
      if (Platform.OS !== 'web') {
        // A recovery-model write queued for retry must not resurrect a
        // draft the user just deleted.
        const queue = await getRecoveryWriteQueue();
        queue?.discardPending(id);
        const { ProjectStore } = await import('./ProjectStore');
        const { CrashJournal } = await import('./CrashJournal');
        const journal = new CrashJournal(new ProjectStore().getBaseDir());
        if ((await journal.read())?.projectId === id) await journal.checkpoint();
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
    try {
      const items = JSON.parse(raw) as DraftMeta[];
      return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    } catch {
      return [];
    }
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
      title: doc.metadata.title || doc.metadata.caption.slice(0, 40) || `Untitled ${doc.type}`,
      updatedAt: doc.updatedAt,
      // Preserve existing folder assignment when re-saving a draft
      folderId: existingIdx >= 0 ? items[existingIdx].folderId : undefined,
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

  // ── Folders ────────────────────────────────────────────────────────
  // Folders are stored under `@thryftverse/creator/folders` as a JSON
  // array of Folder records. Drafts reference a folder via `folderId`
  // on their DraftMeta entry in the draft index. Existing drafts without
  // a folderId remain visible under "All Projects" (backward compatible).

  static async getFolders(): Promise<Folder[]> {
    const raw = await AsyncStorage.getItem(FOLDERS_KEY);
    if (!raw) return [];
    try {
      const folders = JSON.parse(raw) as Folder[];
      // Hydrate draft counts from the current draft index
      const drafts = await this.listDrafts();
      return folders
        .map((f) => ({
          ...f,
          draftCount: drafts.filter((d) => d.folderId === f.id).length,
        }))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    } catch {
      return [];
    }
  }

  static async createFolder(name: string): Promise<Folder> {
    return mutate(async () => {
      const trimmed = name.trim();
      const folder: Folder = {
        id: createStableId('folder'),
        name: trimmed || 'New Folder',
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
      // Remove the folder record and unfile any drafts that belonged to it
      const folders = await this.getFoldersRaw();
      const filtered = folders.filter((f) => f.id !== id);
      await AsyncStorage.setItem(FOLDERS_KEY, JSON.stringify(filtered));

      const drafts = await this.listDrafts();
      const updated = drafts.map((d) =>
        d.folderId === id ? { ...d, folderId: undefined } : d,
      );
      // Persist the unfiled state back to the index
      await AsyncStorage.setItem(DRAFT_INDEX_KEY, JSON.stringify(updated));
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
    try {
      return JSON.parse(raw) as Folder[];
    } catch {
      return [];
    }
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
