/**
 * useLookBackGuard — truthful back handling for the Look composer.
 *
 * Extracted from LookComposerScreen — pure relocation, no changes.
 * `handleBack` offers Save Draft / Discard / Keep Editing when the
 * document is dirty. Autosave belongs to CreatorContext.
 */

import { useCallback } from 'react';
import type { NativeStackNavigationProp, RootStackParamList } from '../../../navigation/types';
import type { CreatorContextValue } from '../../core/session/CreatorContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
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
  const { t } = useAppTranslation('creator');

  // ── Truthful back — offers Save Draft / Discard / Keep Editing ──────
  const handleBack = useCallback(() => {
    if (!isDirty) {
      navigation.goBack();
      return;
    }
    setConfirmSheet({
      visible: true,
      title: t('composer.backGuard.title'),
      // One sheet, one namespace: title and confirm already resolve under composer.backGuard,
      // and composer.backGuard.message is the copy this sheet is meant to show.
      message: t('composer.backGuard.message'),
      confirmLabel: t('composer.backGuard.confirm'),
      variant: 'default',
      onConfirm: async () => {
        try {
          await saveDraft();
          navigation.goBack();
        } catch {
          setConfirmSheet({
            visible: true,
            title: t('composer.backGuard.errorTitle'),
            message: t('composer.backGuard.errorMessage'),
            confirmLabel: t('common:buttons.ok'),
            variant: 'default',
            onConfirm: () => {} });
        }
      } });
  }, [isDirty, navigation, saveDraft, setConfirmSheet, t]);

  return { handleBack };
}
