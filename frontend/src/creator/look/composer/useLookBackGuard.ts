/**
 * useLookBackGuard — truthful back handling for the Look composer.
 *
 * Extracted from LookComposerScreen — pure relocation, no changes.
 * `handleBack` offers Save Draft / Discard / Keep Editing when the
 * document is dirty. Autosave belongs to CreatorContext.
 */

import { useCallback } from 'react';
import type { NativeStackNavigationProp, RootStackParamList } from '../../../navigation/types';
import type { CreatorContextValue } from '../../studio/CreatorContext';
import type { LookComposerStateResult } from './useLookComposerState';

export function useLookBackGuard({
  cs,
  creator,
  navigation,
}: {
  cs: LookComposerStateResult;
  creator: CreatorContextValue;
  navigation: NativeStackNavigationProp<RootStackParamList, 'CreatorStudio'>;
}) {
  const { setConfirmSheet } = cs;
  const { isDirty, saveDraft } = creator;

  // ── Truthful back — offers Save Draft / Discard / Keep Editing ──────
  const handleBack = useCallback(() => {
    if (!isDirty) {
      navigation.goBack();
      return;
    }
    setConfirmSheet({
      visible: true,
      title: 'Save draft?',
      message: 'Your changes haven\'t been published yet.',
      confirmLabel: 'Save draft',
      variant: 'default',
      onConfirm: async () => {
        try {
          await saveDraft();
          navigation.goBack();
        } catch {
          setConfirmSheet({
            visible: true,
            title: 'Could not save draft',
            message: 'Try again.',
            confirmLabel: 'OK',
            variant: 'default',
            onConfirm: () => {} });
        }
      } });
  }, [isDirty, navigation, saveDraft, setConfirmSheet]);

  return { handleBack };
}
