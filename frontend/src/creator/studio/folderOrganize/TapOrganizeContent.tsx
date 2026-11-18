/**
 * TapOrganizeContent — tap-mode content for the generic
 * FolderOrganizeSheet surface: select a folder, then pick items to
 * assign. Extracted verbatim from FolderOrganizeSheet.tsx.
 */
import React from 'react';
import {
  View,
  Text,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { Control, IconGrammar, HitSlop } from '../../../theme/designTokens';
import type { ThemeColors } from '../../../theme/ThemeContext';
import type { OrganizeFolder, OrganizeItem } from '../FolderOrganizeSheet';
import type { createStyles } from './folderOrganizeStyles';
import { IconSize } from '../../../theme/iconTokens';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

interface TapOrganizeContentProps {
  folders: OrganizeFolder[];
  items: OrganizeItem[];
  unfiledItems: OrganizeItem[];
  targetFolder: OrganizeFolder | null;
  selectedFolderId: string | null;
  selectedItemIds: Set<string>;
  itemNoun: { singular: string; plural: string };
  busy: boolean;
  styles: ReturnType<typeof createStyles>;
  colors: ThemeColors;
  onSelectFolder: (id: string) => void;
  onToggleItem: (id: string) => void;
  onAssignSelected: () => void;
  onMoveToFolder: (itemId: string, folderId: string) => void;
  onUnfile: (itemId: string) => void;
  onStartRename: (folder: OrganizeFolder) => void;
  onStartDelete: (folder: OrganizeFolder) => void;
  onStartCreate: () => void;
  buildItemAccessibilityActions: (item: OrganizeItem) => { name: string; label: string }[];
  onAccessibilityAction: (item: OrganizeItem, actionName: string) => void;
}

export function TapOrganizeContent({
  folders,
  items,
  unfiledItems,
  targetFolder,
  selectedFolderId,
  selectedItemIds,
  itemNoun,
  busy,
  styles,
  colors,
  onSelectFolder,
  onToggleItem,
  onAssignSelected,
  onMoveToFolder,
  onUnfile,
  onStartRename,
  onStartDelete,
  onStartCreate,
  buildItemAccessibilityActions,
  onAccessibilityAction,
}: TapOrganizeContentProps) {
  const { t } = useAppTranslation('creator');
  return (
    <>
      {/* New folder button */}
      <AnimatedPressable
        onPress={onStartCreate}
        style={styles.newFolderBtn}
        accessibilityLabel={t('folderOrganize.createA11y')}
        accessibilityHint={t('folderOrganize.createHint')}
        accessibilityRole="button"
        scaleValue={0.97}
      >
        <AppIcon concept="add" size="md" color="brand" decorative />
        <Text style={styles.newFolderText}>{t('folderOrganize.newFolder')}</Text>
      </AnimatedPressable>

      <ScrollView
        style={styles.scrollArea}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        {folders.length === 0 ? (
          <Text style={styles.emptyHint}>{t('folderOrganize.noFolders')}</Text>
        ) : (
          folders.map((folder) => {
            const isSelected = selectedFolderId === folder.id;
            return (
              <AnimatedPressable
                key={folder.id}
                onPress={() => onSelectFolder(folder.id)}
                onLongPress={() => onStartRename(folder)}
                delayLongPress={350}
                style={[
                  styles.folderRow,
                  isSelected && styles.folderRowSelected,
                ]}
                accessibilityLabel={t('folderOrganize.folderA11y', {
                  name: folder.name,
                  count: folder.itemCount,
                  noun: folder.itemCount === 1 ? itemNoun.singular : itemNoun.plural })}
                accessibilityHint={t('folderOrganize.folderHint')}
                accessibilityRole="button"
              >
                <View style={styles.folderInfo}>
                  <Text
                    style={[styles.folderName, isSelected && styles.folderNameSelected]}
                    numberOfLines={1}
                  >
                    {folder.name}
                  </Text>
                  <Text style={styles.folderCount}>
                    {t('folderOrganize.itemCount', {
                      count: folder.itemCount,
                      noun: folder.itemCount === 1 ? itemNoun.singular : itemNoun.plural })}
                  </Text>
                </View>
                {isSelected && (
                  <View style={styles.folderActions}>
                    <AnimatedPressable
                      onPress={() => onStartRename(folder)}
                      style={styles.folderActionBtn}
                      accessibilityLabel={t('folderOrganize.renameA11y', { name: folder.name })}
                      accessibilityHint={t('folderOrganize.renameHint')}
                      accessibilityRole="button"
                      hitSlop={HitSlop.around(IconSize.compact)}
                    >
                      <AppIcon concept="edit" size="compact" color="textSecondary" decorative />
                    </AnimatedPressable>
                    <AnimatedPressable
                      onPress={() => onStartDelete(folder)}
                      style={styles.folderActionBtn}
                      accessibilityLabel={t('folderOrganize.deleteA11y', { name: folder.name })}
                      accessibilityHint={t('folderOrganize.deleteHint')}
                      accessibilityRole="button"
                      hitSlop={HitSlop.around(IconSize.compact)}
                    >
                      <AppIcon concept="delete" size="compact" color="dangerText" decorative />
                    </AnimatedPressable>
                  </View>
                )}
              </AnimatedPressable>
            );
          })
        )}

        {/* Item assignment section */}
        {targetFolder && (
          <View style={styles.assignSection}>
            <View style={styles.assignHeader}>
              <Text style={styles.assignTitle} numberOfLines={1}>
                {t('folderOrganize.moveToTitle', { name: targetFolder.name })}
              </Text>
              {selectedItemIds.size > 0 && (
                <AnimatedPressable
                  onPress={onAssignSelected}
                  disabled={busy}
                  style={styles.assignConfirmBtn}
                  accessibilityLabel={t('folderOrganize.assignA11y', {
                    count: selectedItemIds.size,
                    noun: selectedItemIds.size === 1 ? itemNoun.singular : itemNoun.plural,
                    folder: targetFolder.name })}
                  accessibilityHint={t('folderOrganize.assignHint')}
                  accessibilityRole="button"
                >
                  {busy ? (
                    <ActivityIndicator size="small" color={colors.textInverse} />
                  ) : (
                    <Text style={styles.assignConfirmText}>
                      {t('folderOrganize.moveCount', { count: selectedItemIds.size })}
                    </Text>
                  )}
                </AnimatedPressable>
              )}
            </View>
            {items.map((item) => {
              const isSelected = selectedItemIds.has(item.id);
              const inThisFolder = item.folderId === targetFolder.id;
              return (
                <AnimatedPressable
                  key={item.id}
                  onPress={() => onToggleItem(item.id)}
                  hitSlop={{ top: HitSlop.around(Control.row), bottom: HitSlop.around(Control.row), left: HitSlop.around(Control.row), right: HitSlop.around(Control.row) }}
                  style={[
                    styles.itemPickRow,
                    isSelected && styles.itemPickRowSelected,
                  ]}
                  accessibilityLabel={t('folderOrganize.itemA11y', {
                    title: item.title,
                    suffix: inThisFolder ? t('folderOrganize.alreadyInFolder') : '' })}
                  accessibilityHint={t('folderOrganize.itemHint')}
                  accessibilityRole="button"
                  accessibilityActions={buildItemAccessibilityActions(item)}
                  onAccessibilityAction={(e) => onAccessibilityAction(item, e.nativeEvent.actionName)}
                >
                  <AppIcon
                    decorative
                    name={
                      isSelected
                        ? 'checkmark-circle'
                        : inThisFolder
                          ? 'folder'
                          : 'ellipse-outline'
                    }
                    variant={isSelected || inThisFolder ? 'filled' : 'outline'}
                    size="standard"
                    color={
                      isSelected
                        ? 'brand'
                        : inThisFolder
                          ? 'textMuted'
                          : colors.border
                    }
                  />
                  <View style={styles.itemPickInfo}>
                    <Text style={styles.itemPickTitle} numberOfLines={1}>
                      {item.title}
                    </Text>
                    <Text style={styles.itemPickMeta} numberOfLines={1}>
                      {item.type === 'look' ? t('draftList.typeLook') : t('draftList.typePoster')}
                      {item.updatedAt
                        ? ` · ${new Date(item.updatedAt).toLocaleDateString()}`
                        : ''}
                    </Text>
                  </View>
                  {inThisFolder && (
                    <AnimatedPressable
                      onPress={() => onUnfile(item.id)}
                      style={styles.itemPickRemove}
                      accessibilityLabel={t('folderOrganize.removeFromFolderA11y', { title: item.title })}
                      accessibilityHint={t('folderOrganize.backToUnfiledHint')}
                      accessibilityRole="button"
                      hitSlop={HitSlop.around(IconGrammar.metadata)}
                    >
                      <AppIcon name="remove-circle-outline" size="sm" color="dangerText" decorative />
                    </AnimatedPressable>
                  )}
                </AnimatedPressable>
              );
            })}
          </View>
        )}

        {/* Quick-move section when no folder is selected */}
        {!targetFolder && items.length > 0 && (
          <View style={styles.quickMoveSection}>
            {items.map((item) => (
              <View key={item.id} style={styles.quickMoveRow}>
                <View style={styles.quickMoveInfo}>
                  <Text style={styles.quickMoveTitle} numberOfLines={1}>
                    {item.title}
                  </Text>
                  <Text style={styles.quickMoveFolder} numberOfLines={1}>
                    {item.folderId
                      ? folders.find((f) => f.id === item.folderId)?.name ?? t('folderOrganize.folderFallback')
                      : t('folderOrganize.unfiled')}
                  </Text>
                </View>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  {folders.map((folder) => {
                    const isCurrent = item.folderId === folder.id;
                    return (
                      <AnimatedPressable
                        key={folder.id}
                        onPress={() => !isCurrent && onMoveToFolder(item.id, folder.id)}
                        disabled={isCurrent || busy}
                        style={[
                          styles.quickChip,
                          isCurrent ? styles.quickChipActive : styles.quickChipInactive,
                        ]}
                        accessibilityLabel={t('folderOrganize.quickMoveA11y', { title: item.title, folder: folder.name })}
                        accessibilityHint={t('folderOrganize.quickMoveHint')}
                        accessibilityRole="button"
                      >
                        <Text
                          style={[
                            styles.quickChipText,
                            isCurrent
                              ? styles.quickChipTextActive
                              : styles.quickChipTextInactive,
                          ]}
                          numberOfLines={1}
                        >
                          {folder.name}
                        </Text>
                      </AnimatedPressable>
                    );
                  })}
                  {item.folderId && (
                    <AnimatedPressable
                      onPress={() => onUnfile(item.id)}
                      disabled={busy}
                      style={[
                        styles.quickChip,
                        styles.quickChipUnfile,
                      ]}
                      accessibilityLabel={t('folderOrganize.unfileA11y', { title: item.title })}
                      accessibilityHint={t('folderOrganize.backToUnfiledHint')}
                      accessibilityRole="button"
                    >
                      <Text style={styles.quickChipTextUnfile}>{t('folderOrganize.unfile')}</Text>
                    </AnimatedPressable>
                  )}
                </ScrollView>
              </View>
            ))}
          </View>
        )}

        {unfiledItems.length > 0 && !targetFolder && folders.length > 0 && (
          <Text style={styles.footerHint}>
            {t('folderOrganize.unfiledCount', {
              count: unfiledItems.length,
              noun: unfiledItems.length === 1 ? itemNoun.singular : itemNoun.plural })}
          </Text>
        )}
      </ScrollView>
    </>
  );
}
