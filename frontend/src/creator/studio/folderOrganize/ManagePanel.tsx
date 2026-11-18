/**
 * ManagePanel — create / rename / delete folder panel for the generic
 * FolderOrganizeSheet surface. Extracted verbatim from
 * FolderOrganizeSheet.tsx.
 */
import React from 'react';
import {
  View,
  Text,
  TextInput,
  ActivityIndicator,
} from 'react-native';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import type { ThemeColors } from '../../../theme/ThemeContext';
import type { ManageMode } from '../FolderOrganizeSheet';
import type { createStyles } from './folderOrganizeStyles';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

interface ManagePanelProps {
  manageMode: ManageMode;
  nameInput: string;
  setNameInput: (v: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
  itemNoun: { singular: string; plural: string };
  busy: boolean;
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
}

export function ManagePanel({
  manageMode,
  nameInput,
  setNameInput,
  onConfirm,
  onCancel,
  itemNoun,
  busy,
  colors,
  styles,
}: ManagePanelProps) {
  const { t } = useAppTranslation('creator');
  if (manageMode.kind === 'delete') {
    return (
      <View style={styles.managePanel}>
        <Text style={styles.manageTitle}>{t('folderOrganize.deleteTitle')}</Text>
        <Text style={styles.manageBody}>
          {t('folderOrganize.deleteBody', {
            name: manageMode.folder.name,
            noun: itemNoun.plural })}
        </Text>
        <AnimatedPressable
          onPress={onConfirm}
          disabled={busy}
          style={styles.manageDangerBtn}
          accessibilityLabel={t('folderOrganize.confirmDeleteA11y')}
          accessibilityHint={t('folderOrganize.confirmDeleteHint')}
          accessibilityRole="button"
        >
          {busy ? (
            <ActivityIndicator size="small" color={colors.textInverse} />
          ) : (
            <Text style={styles.manageDangerText}>{t('folderOrganize.deleteFolder')}</Text>
          )}
        </AnimatedPressable>
        <AnimatedPressable
          onPress={onCancel}
          style={styles.manageCancelBtn}
          accessibilityLabel={t('folderOrganize.cancelA11y')}
          accessibilityHint={t('folderOrganize.cancelDeleteHint')}
          accessibilityRole="button"
        >
          <Text style={styles.manageCancelText}>{t('folderOrganize.cancel')}</Text>
        </AnimatedPressable>
      </View>
    );
  }

  return (
    <View style={styles.managePanel}>
      <Text style={styles.manageTitle}>
        {manageMode.kind === 'create' ? t('folderOrganize.newFolder') : t('folderOrganize.renameTitle')}
      </Text>
      <TextInput
        style={styles.nameInput}
        value={nameInput}
        onChangeText={setNameInput}
        placeholder={t('folderOrganize.namePlaceholder')}
        placeholderTextColor={colors.textMuted}
        autoFocus
        maxLength={40}
        returnKeyType="done"
        onSubmitEditing={onConfirm}
        accessibilityLabel={t('folderOrganize.nameA11y')}
        accessibilityHint={t('folderOrganize.nameHint')}
      />
      <AnimatedPressable
        onPress={onConfirm}
        disabled={!nameInput.trim() || busy}
        style={styles.manageConfirmBtn}
        accessibilityLabel={manageMode.kind === 'create' ? t('folderOrganize.createFolderA11y') : t('folderOrganize.saveNameA11y')}
        accessibilityHint={manageMode.kind === 'create' ? t('folderOrganize.createFolderHint') : t('folderOrganize.saveNameHint')}
        accessibilityRole="button"
      >
        {busy ? (
          <ActivityIndicator size="small" color={colors.textInverse} />
        ) : (
          <Text style={styles.manageConfirmText}>
            {manageMode.kind === 'create' ? t('folderOrganize.create') : t('folderOrganize.save')}
          </Text>
        )}
      </AnimatedPressable>
      <AnimatedPressable
        onPress={onCancel}
        style={styles.manageCancelBtn}
        accessibilityLabel={t('folderOrganize.cancelA11y')}
        accessibilityHint={t('folderOrganize.cancelSaveHint')}
        accessibilityRole="button"
      >
        <Text style={styles.manageCancelText}>{t('folderOrganize.cancel')}</Text>
      </AnimatedPressable>
    </View>
  );
}
