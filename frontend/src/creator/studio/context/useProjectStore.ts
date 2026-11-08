import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import {
  parseCreatorDocument,
  safeValidateDocument,
  type CreatorDocument,
} from '../../core/projectStore/composition';
import { recoveryMediaMatches } from '../../core/projectStore/mediaReferenceWalker';
import { CreatorDraftService } from '../../core/projectStore/drafts';
import { ProjectStore, AssetRegistry, CrashJournal } from '../../core/projectStore';
import { RecoveryJournalChangedError } from '../../core/projectStore/CrashJournal';
import type { ProjectPackage } from '../../core/projectStore';
import type { CreatorInitialMedia } from '../../../navigation/types';
import type { JournalEntry } from '../../core/projectStore/projectTypes';

export interface UseProjectStoreOptions {
  initialType: 'look' | 'poster';
  setDocument: (doc: CreatorDocument) => void;
  setIsDirty: Dispatch<SetStateAction<boolean>>;
  /** The draft this session was opened on, if any. A recovery model is
      bound to the project it was captured from — a pending entry for a
      different draft is never offered in this session. */
  draftId?: string;
  /** Media acquired at the entry point — the session's media identity.
      A recovery model that does not match it is never restored
      (Snapchat: "Recovery media doesn't match incoming media"). */
  initialMedia?: CreatorInitialMedia[];
  /** Legacy single-asset acquisition — folded into the identity set. */
  initialMediaUri?: string;
}

export interface UseProjectStore {
  projectStoreRef: MutableRefObject<ProjectStore | null>;
  assetRegistryRef: MutableRefObject<AssetRegistry | null>;
  crashJournalRef: MutableRefObject<CrashJournal | null>;
  projectIdRef: MutableRefObject<string | null>;
  hasPendingRecovery: boolean;
  /** Recover the crashed project by loading the last journal checkpoint. */
  recoverCrashedProject: () => Promise<void>;
  /** Dismiss the recovery prompt without recovering. */
  dismissRecovery: () => void;
  importAsset: (sourceUri: string, mediaType: 'image' | 'video') => Promise<string | null>;
}

// ── Durable project store wiring ─────────────────────────────────────
// Lazy-initialized singletons. The ProjectStore persists project packages
// (document + copied media) to the file system so drafts survive gallery
// media deletion. Additive to the existing AsyncStorage draft system.
export function useProjectStore({
  initialType,
  setDocument,
  setIsDirty,
  draftId,
  initialMedia,
  initialMediaUri,
}: UseProjectStoreOptions): UseProjectStore {
  const projectStoreRef = useRef<ProjectStore | null>(null);
  const assetRegistryRef = useRef<AssetRegistry | null>(null);
  const crashJournalRef = useRef<CrashJournal | null>(null);
  const projectIdRef = useRef<string | null>(null);
  const [hasPendingRecovery, setHasPendingRecovery] = useState(false);
  const offeredRecoveryRef = useRef<JournalEntry | null>(null);

  // Deferred readiness — the store initializes asynchronously on mount.
  // A recovery action landing before init resolves awaits this deferred
  // promise (Snapchat's scheduleWriteRetry semantics: defer the operation
  // until the store is ready) instead of silently dropping it.
  const readyRef = useRef<{ promise: Promise<void>; resolve: () => void } | null>(null);
  if (!readyRef.current) {
    let resolve!: () => void;
    const promise = new Promise<void>((r) => { resolve = r; });
    readyRef.current = { promise, resolve };
  }

  // The session's media identity — the acquisition URIs this composer
  // was opened with. Route params are stable for the session's lifetime.
  const incomingMediaUris = useMemo(
    () => [
      ...(initialMedia ?? []).map((media) => media.uri),
      ...(initialMediaUri ? [initialMediaUri] : []),
    ],
    [initialMedia, initialMediaUri],
  );

  // Initialize project store on mount
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const store = new ProjectStore();
        await store.init();
        const registry = new AssetRegistry(store);
        const journal = new CrashJournal(store.getBaseDir());
        if (!mounted) return;
        projectStoreRef.current = store;
        assetRegistryRef.current = registry;
        crashJournalRef.current = journal;
        // The store is ready — drain any recovery-model write that was
        // deferred while the journal was unwritable (scheduleWriteRetry).
        await CreatorDraftService.flushPendingRecoveryWrites().catch(() => {});
        if (!mounted) return;
        const pending = await journal.readRecoverable();
        if (!mounted || !pending) return;
        // A recovery model is bound to the session it was captured in —
        // the same draft, and the same acquired media. A pending entry
        // for a different draft is left on disk (its own session may
        // still claim it) but is never offered here.
        if (draftId && pending.projectId !== draftId) return;
        // Offer-time media gate, enforceable only when the journal
        // snapshot parses — the restore path re-checks with the full
        // package asset index.
        const pendingDoc = pending.data
          ? parseCreatorDocument(pending.data).document
          : undefined;
        if (pendingDoc && !recoveryMediaMatches(pendingDoc, incomingMediaUris)) return;
        offeredRecoveryRef.current = pending;
        setHasPendingRecovery(true);
      } catch {
        // Project store is optional — AsyncStorage drafts remain the fallback.
      } finally {
        readyRef.current?.resolve();
      }
    })();
    return () => { mounted = false; };
  }, [draftId, incomingMediaUris]);

  // ── Crash recovery ─────────────────────────────────────────────────
  // When a pending crash journal entry is detected, the composer shows
  // a recovery prompt. If the user accepts, we load the last saved
  // project package from the ProjectStore and restore it as the current
  // document. If the user declines, we checkpoint the journal to clear
  // the pending state.
  const recoverCrashedProject = useCallback(async () => {
    await readyRef.current?.promise;
    const store = projectStoreRef.current;
    const journal = crashJournalRef.current;
    if (!store || !journal) {
      setHasPendingRecovery(false);
      return;
    }
    try {
      // Expired (>24h), attempt-exhausted or pristine entries are
      // already cleared by readRecoverable.
      const pending = await journal.readRecoverable();
      if (!pending) {
        offeredRecoveryRef.current = null;
        setHasPendingRecovery(false);
        return;
      }
      // The prompt authorizes the snapshot that was shown, not a newer
      // entry which may have replaced it while the user was deciding.
      const offered = offeredRecoveryRef.current;
      if (!offered || JSON.stringify(pending) !== JSON.stringify(offered)) {
        offeredRecoveryRef.current = null;
        setHasPendingRecovery(false);
        return;
      }
      // This model belongs to another draft's session — keep it on disk
      // for the session that owns it, but never restore it here.
      if (draftId && pending.projectId !== draftId) {
        setHasPendingRecovery(false);
        return;
      }
      // Count the attempt BEFORE applying it — a crash mid-restore must
      // still advance recovery_attempt_count toward the cap. A failed
      // stamp never blocks the restore itself.
      const stamped: JournalEntry = await journal
        .recordRecoveryAttempt(pending)
        .catch((error: unknown) => {
          if (error instanceof RecoveryJournalChangedError) throw error;
          return pending;
        });
      offeredRecoveryRef.current = stamped;
      // Recover the interrupted document, never an unrelated recent project.
      // The journal revision may be newer than the last disk checkpoint.
      const snapshot = safeValidateDocument(stamped.data);
      const pkg = snapshot.success ? null : await store.loadProject(stamped.projectId);
      const recovered = snapshot.data ?? pkg?.composition;
      if (!recovered) return;
      // Media-identity validation — never graft a recovery model onto a
      // session built from different source media. A mismatch leaves the
      // model on disk for the session that owns it; the last durable
      // draft checkpoint remains untouched either way.
      if (incomingMediaUris.length > 0) {
        let matches = recoveryMediaMatches(recovered, incomingMediaUris);
        if (!matches) {
          // The recovered document may already reference project-owned
          // media copies; the package asset index maps those owned URIs
          // back to their acquisition URIs.
          const resolved = pkg ?? await store.loadProject(stamped.projectId).catch(() => null);
          if (resolved) {
            const resolver = sourceUriResolver(store, resolved);
            matches = recoveryMediaMatches(recovered, incomingMediaUris, resolver);
          }
        }
        if (!matches) {
          console.warn(
            '[useProjectStore] Recovery media does not match incoming media; model stays on disk for the session that owns it.',
          );
          setHasPendingRecovery(false);
          return;
        }
      }
      // Loading and media resolution can yield while a newer recovery model
      // is written. Never apply the older snapshot after that replacement.
      if (!journal.isCurrent(stamped)) {
        offeredRecoveryRef.current = null;
        setHasPendingRecovery(false);
        return;
      }
      setDocument(recovered);
      setIsDirty(true);
      // The next confirmed save checkpoints the journal, preserving retry
      // evidence if the device still cannot persist the recovered revision.
      setHasPendingRecovery(false);
    } catch {
      // Keep recovery available. Only explicit dismissal discards its offer.
    }
  }, [setDocument, setIsDirty, draftId, incomingMediaUris]);

  const dismissRecovery = useCallback(async () => {
    await readyRef.current?.promise;
    const journal = crashJournalRef.current;
    const offered = offeredRecoveryRef.current;
    try {
      if (journal && offered && !(await journal.commitIfCurrent(offered))) {
        const latest = await journal.readRecoverable();
        const latestDoc = latest?.data ? parseCreatorDocument(latest.data).document : undefined;
        if (latest && (!draftId || latest.projectId === draftId) &&
            (!latestDoc || recoveryMediaMatches(latestDoc, incomingMediaUris))) {
          offeredRecoveryRef.current = latest;
          return;
        }
      }
    } catch {
      // Retain the prompt so the user can retry a failed disk write.
      return;
    }
    offeredRecoveryRef.current = null;
    setHasPendingRecovery(false);
  }, [draftId, incomingMediaUris]);

  // ── Asset import via durable AssetRegistry ─────────────────────────
  // Copies a media file into project storage so it survives gallery deletion.
  // Returns the AssetRef ID, or null if the registry isn't initialized.
  const importAsset = useCallback(async (
    sourceUri: string,
    mediaType: 'image' | 'video',
  ): Promise<string | null> => {
    const registry = assetRegistryRef.current;
    const store = projectStoreRef.current;
    if (!registry || !store) return null;

    // Ensure a project exists
    if (!projectIdRef.current) {
      try {
        const pkg = await store.createProject(initialType);
        projectIdRef.current = pkg.projectId;
      } catch {
        return null;
      }
    }

    const projectId = projectIdRef.current;
    if (!projectId) return null;

    try {
      return await registry.importAsset(
        projectId,
        sourceUri,
        { type: mediaType, source: 'gallery' },
      );
    } catch {
      return null;
    }
  }, [initialType]);

  return {
    projectStoreRef,
    assetRegistryRef,
    crashJournalRef,
    projectIdRef,
    hasPendingRecovery,
    recoverCrashedProject,
    dismissRecovery,
    importAsset,
  };
}

/**
 * Build a resolver that maps a project-owned media URI back to the
 * acquisition URI recorded in the package's asset index
 * (`ProjectAssetEntry.sourceUri`). Persisted drafts rewrite layer URIs
 * into project storage — both spellings identify the same media.
 */
function sourceUriResolver(
  store: ProjectStore,
  pkg: ProjectPackage,
): (ownedUri: string) => string | undefined {
  let projectDir: string;
  try {
    projectDir = store.getProjectDir(pkg.projectId);
  } catch {
    return () => undefined;
  }
  const assets = Object.values(pkg.assets);
  return (ownedUri) =>
    assets.find((asset) => `${projectDir}${asset.localPath}` === ownedUri)?.sourceUri;
}
