import { useCallback, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { CreatorDraftService, type DraftMeta, type Folder } from '../../core/projectStore/drafts';
import type { CreatorDocument } from '../../core/projectStore/composition';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

/** Metadata is useful immediately; document previews may finish later. */
export function useDraftLibrary() {
  const { t } = useAppTranslation('creator');
  const [drafts, updateDrafts] = useState<DraftMeta[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [draftDocs, setDraftDocs] = useState<Record<string, CreatorDocument | null>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const epoch = useRef(0);
  const setDrafts: Dispatch<SetStateAction<DraftMeta[]>> = useCallback(update => {
    epoch.current += 1;
    setLoading(false);
    setRefreshing(false);
    updateDrafts(update);
  }, []);
  const loadDrafts = useCallback(async () => {
    const request = ++epoch.current;
    const quarantined = new Map<string, string>();
    setRefreshing(true);
    setError(null);
    try {
      const [items, loadedFolders] = await Promise.all([
        CreatorDraftService.listDrafts(), CreatorDraftService.getFolders(),
      ]);
      if (request !== epoch.current) return;
      updateDrafts(items);
      setFolders(loadedFolders);
      setDraftDocs(previous => Object.fromEntries(items.filter(item => item.id in previous).map(item => [item.id, previous[item.id]])));
      setLoading(false);
      setRefreshing(false);
      // Keep disk reads bounded; a large library must not open every project
      // simultaneously. Publish previews as each batch completes.
      for (let offset = 0; offset < items.length; offset += 4) {
        const entries = await Promise.all(items.slice(offset, offset + 4).map(async item => {
          const doc = await CreatorDraftService.loadDraft(item.id);
          // A listed draft with no readable document is not "empty" —
          // run the eligibility probe so a corrupt payload is flagged
          // quarantined in the index and badged on the row (Snap
          // SpotlightDraftsEligibility parity) instead of presented dead.
          if (doc === null && item.quarantinedAt === undefined) {
            const eligibility = await CreatorDraftService.evaluateDraftEligibility(item.id);
            if (eligibility.status === 'quarantined' && eligibility.quarantinedAt) {
              quarantined.set(item.id, eligibility.quarantinedAt);
            }
          }
          return [item.id, doc] as const;
        }));
        if (request !== epoch.current) return;
        if (quarantined.size > 0) {
          // Snapshot before clearing: React runs the updater lazily at
          // render time, after this synchronous block finishes.
          const flagged = new Map(quarantined);
          quarantined.clear();
          updateDrafts(previous => previous.map(item =>
            flagged.has(item.id) && item.quarantinedAt === undefined
              ? { ...item, quarantinedAt: flagged.get(item.id) }
              : item));
        }
        setDraftDocs(previous => ({ ...previous, ...Object.fromEntries(entries) }));
      }
    } catch {
      if (request === epoch.current) setError(t('draftList.refreshError'));
    } finally {
      if (request === epoch.current) { setLoading(false); setRefreshing(false); }
    }
  }, [t]);
  useFocusEffect(useCallback(() => {
    void loadDrafts();
    return () => { epoch.current += 1; };
  }, [loadDrafts]));
  return { drafts, setDrafts, folders, draftDocs, loading, refreshing, error, loadDrafts };
}
