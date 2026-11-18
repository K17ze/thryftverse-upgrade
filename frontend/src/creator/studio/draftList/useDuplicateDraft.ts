import { useCallback, useRef, useState } from 'react';
import { Alert } from 'react-native';
import { CreatorDraftService, type DraftMeta } from '../../core/projectStore/drafts';
import { duplicateDocument } from '../../core/projectStore/composition/duplicateDocument';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

export function useDuplicateDraft() {
  const { t } = useAppTranslation('creator');
  const [duplicating, setDuplicating] = useState(false);
  const busy = useRef(false);
  const duplicateDraft = useCallback(async (draft: DraftMeta): Promise<boolean> => {
    if (busy.current) return false;
    busy.current = true;
    setDuplicating(true);
    try {
      const doc = await CreatorDraftService.loadDraft(draft.id);
      if (!doc) throw new Error('Draft could not be opened');
      await CreatorDraftService.saveDraft(duplicateDocument(doc, draft.title));
      return true;
    } catch {
      Alert.alert(t('draftList.duplicateErrorTitle'), t('draftList.duplicateErrorBody'));
      return false;
    } finally {
      busy.current = false;
      setDuplicating(false);
    }
  }, [t]);
  return { duplicating, duplicateDraft };
}
