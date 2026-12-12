import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import type { DraftMeta, Folder } from '../../core/projectStore/drafts';
import { createCreatorDraftStorage, type CreatorDraftStorageHandle, type CreatorDraftStorageOrigin } from '../../core/projectStore/draftStorage';
import type { CreatorDocument } from '../../core/projectStore/composition';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { getAccountScope, isAccountScopeCurrent, subscribeAccountScope } from '../../../lib/accountScope';

export interface DraftLibraryItem extends DraftMeta {
  origin: CreatorDraftStorageOrigin;
  originKey: string;
  identity: string;
  storage: CreatorDraftStorageHandle;
}

export interface DraftLibraryFolder extends Folder {
  origin: CreatorDraftStorageOrigin;
  originKey: string;
  identity: string;
  storage: CreatorDraftStorageHandle;
}

export function creatorDraftOriginKey(origin: CreatorDraftStorageOrigin): string {
  return origin.kind === 'account' ? `account:${origin.ownerId}` : origin.kind;
}

export function creatorDraftIdentity(origin: CreatorDraftStorageOrigin, id: string): string {
  return `${creatorDraftOriginKey(origin)}:${id}`;
}

export function createDraftLibraryStorages(scope = getAccountScope()): CreatorDraftStorageHandle[] {
  const legacy = createCreatorDraftStorage(scope, { kind: 'legacy-device' });
  const scoped = createCreatorDraftStorage(scope);
  return [legacy, scoped];
}

/** Metadata is useful immediately; document previews may finish later. */
export function useDraftLibrary() {
  const { t } = useAppTranslation('creator');
  const [drafts, updateDrafts] = useState<DraftLibraryItem[]>([]);
  const [folders, setFolders] = useState<DraftLibraryFolder[]>([]);
  const [draftDocs, setDraftDocs] = useState<Record<string, CreatorDocument | null>>({});
  const [storages, setStorages] = useState<CreatorDraftStorageHandle[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const draftsRef = useRef<DraftLibraryItem[]>([]);
  const foldersRef = useRef<DraftLibraryFolder[]>([]);
  useEffect(() => { draftsRef.current = drafts; }, [drafts]);
  useEffect(() => { foldersRef.current = folders; }, [folders]);
  const epoch = useRef(0);
  const focused = useRef(false);
  const loadDraftsRef = useRef<() => Promise<void>>(() => Promise.resolve());
  const setDrafts: Dispatch<SetStateAction<DraftLibraryItem[]>> = useCallback(update => {
    epoch.current += 1;
    setLoading(false);
    setRefreshing(false);
    updateDrafts(update);
  }, []);
  const loadDrafts = useCallback(async () => {
    const request = ++epoch.current;
    // Each origin is an explicit storage namespace. Capture identity to fence
    // stale async work while legacy-device data remains independently visible.
    const accountScope = getAccountScope();
    const isCurrent = () => request === epoch.current && isAccountScopeCurrent(accountScope);
    const quarantined = new Map<string, string>();
    setRefreshing(true);
    setError(null);
    try {
      const storages = createDraftLibraryStorages(accountScope);
      let sourceReadFailed = false;
      const loaded = await Promise.all(storages.map(async storage => {
        const [itemsResult, foldersResult] = await Promise.allSettled([storage.listDrafts(), storage.getFolders()]);
        if (itemsResult.status === 'rejected' || foldersResult.status === 'rejected') sourceReadFailed = true;
        return {
          storage,
          items: itemsResult.status === 'fulfilled' ? itemsResult.value : [],
          folders: foldersResult.status === 'fulfilled' ? foldersResult.value : [],
          itemsLoaded: itemsResult.status === 'fulfilled',
          foldersLoaded: foldersResult.status === 'fulfilled',
        };
      }));
      if (!isCurrent()) return;
      setStorages(loaded.map(entry => entry.storage));
      const items = loaded.flatMap(({ storage, items, itemsLoaded }) => (itemsLoaded ? items : draftsRef.current
        .filter(item => item.originKey === creatorDraftOriginKey(storage.origin))).map(item => ({
        ...item,
        origin: storage.origin,
        originKey: creatorDraftOriginKey(storage.origin),
        identity: creatorDraftIdentity(storage.origin, item.id),
        storage,
      })));
      const loadedFolders = loaded.flatMap(({ storage, folders, foldersLoaded }) => (foldersLoaded ? folders : foldersRef.current
        .filter(folder => folder.originKey === creatorDraftOriginKey(storage.origin))).map(folder => ({
        ...folder,
        origin: storage.origin,
        originKey: creatorDraftOriginKey(storage.origin),
        identity: creatorDraftIdentity(storage.origin, folder.id),
        storage,
      })));
      updateDrafts(items);
      setFolders(loadedFolders);
      setDraftDocs(previous => Object.fromEntries(items.filter(item => item.identity in previous).map(item => [item.identity, previous[item.identity]])));
      setLoading(false);
      setRefreshing(false);
      if (sourceReadFailed) setError(t('draftList.refreshError'));
      // Keep disk reads bounded; a large library must not open every project
      // simultaneously. Publish previews as each batch completes.
      for (let offset = 0; offset < items.length; offset += 4) {
        const results = await Promise.allSettled(items.slice(offset, offset + 4).map(async item => {
          const doc = await item.storage.loadDraft(item.id);
          if (!isCurrent()) return [item.id, null] as const;
          // A listed draft with no readable document is not "empty" —
          // run the eligibility probe so a corrupt payload is flagged
          // quarantined in the index and badged on the row (Snap
          // SpotlightDraftsEligibility parity) instead of presented dead.
          if (doc === null && item.quarantinedAt === undefined) {
            const eligibility = await item.storage.evaluateDraftEligibility(item.id);
            if (eligibility.status === 'quarantined' && eligibility.quarantinedAt) {
              quarantined.set(item.identity, eligibility.quarantinedAt);
            }
          }
          return [item.identity, doc] as const;
        }));
        if (!isCurrent()) return;
        // A single unreadable project must not prevent other previews (or
        // later batches) from loading. Keep its last known preview intact.
        const entries = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
        if (results.some(result => result.status === 'rejected')) setError(t('draftList.refreshError'));
        if (quarantined.size > 0) {
          // Snapshot before clearing: React runs the updater lazily at
          // render time, after this synchronous block finishes.
          const flagged = new Map(quarantined);
          quarantined.clear();
          updateDrafts(previous => previous.map(item =>
            flagged.has(item.identity) && item.quarantinedAt === undefined
              ? { ...item, quarantinedAt: flagged.get(item.identity) }
              : item));
        }
        setDraftDocs(previous => ({ ...previous, ...Object.fromEntries(entries) }));
      }
    } catch {
      if (isCurrent()) setError(t('draftList.refreshError'));
    } finally {
      if (isCurrent()) { setLoading(false); setRefreshing(false); }
    }
  }, [t]);
  loadDraftsRef.current = loadDrafts;
  useEffect(() => subscribeAccountScope(() => {
    // A previous identity's metadata and previews must not remain visible
    // while the next request is pending. Reload both the legacy device
    // namespace and the current guest/account namespace when focused.
    epoch.current += 1;
    updateDrafts([]);
    setFolders([]);
    setStorages([]);
    setDraftDocs({});
    setError(null);
    setLoading(true);
    setRefreshing(false);
    if (focused.current) void loadDraftsRef.current();
  }), []);
  useFocusEffect(useCallback(() => {
    focused.current = true;
    void loadDrafts();
    return () => { focused.current = false; epoch.current += 1; };
  }, [loadDrafts]));
  return { drafts, setDrafts, folders, draftDocs, storages, loading, refreshing, error, loadDrafts };
}
