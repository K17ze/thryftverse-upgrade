import { useCallback, useRef, useState } from 'react';
import { Alert } from 'react-native';
import type { DraftLibraryItem } from './useDraftLibrary';
import { duplicateDocument } from '../../core/projectStore/composition/duplicateDocument';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { getAccountScope, isAccountScopeCurrent } from '../../../lib/accountScope';

export function useDuplicateDraft() {
  const { t } = useAppTranslation('creator');
  const [duplicating, setDuplicating] = useState(false);
  const busy = useRef(false);
  const duplicateDraft = useCallback(async (draft: DraftLibraryItem): Promise<boolean> => {
    if (busy.current) return false;
    const actionScope = getAccountScope();
    const isCurrent = () => isAccountScopeCurrent(actionScope);
    busy.current = true;
    setDuplicating(true);
    try {
      const doc = await draft.storage.loadDraft(draft.id);
      if (!isCurrent()) return false;
      if (!doc) throw new Error('Draft could not be opened');
      await draft.storage.saveDraft(duplicateDocument(doc, draft.title));
      if (!isCurrent()) return false;
      return true;
    } catch {
      if (!isCurrent()) return false;
      Alert.alert(t('draftList.duplicateErrorTitle'), t('draftList.duplicateErrorBody'));
      return false;
    } finally {
      busy.current = false;
      setDuplicating(false);
    }
  }, [t]);
  return { duplicating, duplicateDraft };
}
