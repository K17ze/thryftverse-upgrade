import { useCallback, useRef, useState } from 'react';
import { Alert } from 'react-native';
import { CreatorDraftService, type DraftMeta } from '../../core/projectStore/drafts';
import { duplicateDocument } from '../../core/projectStore/composition/duplicateDocument';

export function useDuplicateDraft() {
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
      Alert.alert('Could not duplicate draft', 'Your original draft has not been changed. Try again.');
      return false;
    } finally {
      busy.current = false;
      setDuplicating(false);
    }
  }, []);
  return { duplicating, duplicateDraft };
}
