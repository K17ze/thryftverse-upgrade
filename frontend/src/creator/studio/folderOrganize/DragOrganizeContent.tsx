/**
 * DragOrganizeContent — drag-mode content for the generic
 * FolderOrganizeSheet surface: drag-and-drop items into folder drop
 * zones. Includes the memoized DraggableItemRow. Extracted verbatim
 * from FolderOrganizeSheet.tsx.
 */
import React, { useCallback, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
} from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Reanimated, { runOnJS } from 'react-native-reanimated';
import { IconGrammar, HitSlop } from '../../../theme/designTokens';
import type { ThemeColors } from '../../../theme/ThemeContext';
import { useHaptic } from '../../../hooks/useHaptic';
import type { OrganizeFolder, OrganizeItem } from '../FolderOrganizeSheet';
import type { createStyles } from './folderOrganizeStyles';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

interface DragOrganizeContentProps {
  folders: OrganizeFolder[];
  items: OrganizeItem[];
  unfiledItems: OrganizeItem[];
  itemNoun: { singular: string; plural: string };
  draggingItemId: string | null;
  dropTargetFolderId: string | null;
  styles: ReturnType<typeof createStyles>;
  colors: ThemeColors;
  panGesture: ReturnType<typeof Gesture.Pan>;
  onSetDraggingItem: (id: string) => void;
  onStartRename: (folder: OrganizeFolder) => void;
  onStartDelete: (folder: OrganizeFolder) => void;
  onStartCreate: () => void;
  rootDropLayout: React.MutableRefObject<{ x: number; y: number; width: number; height: number } | null>;
  folderLayouts: React.MutableRefObject<Map<string, { x: number; y: number; width: number; height: number }>>;
  buildItemAccessibilityActions: (item: OrganizeItem) => { name: string; label: string }[];
  onAccessibilityAction: (item: OrganizeItem, actionName: string) => void;
}

export function DragOrganizeContent({
  folders,
  items,
  unfiledItems,
  itemNoun,
  draggingItemId,
  dropTargetFolderId,
  styles,
  colors,
  panGesture,
  onSetDraggingItem,
  onStartRename,
  onStartDelete,
  onStartCreate,
  rootDropLayout,
  folderLayouts,
  buildItemAccessibilityActions,
  onAccessibilityAction,
}: DragOrganizeContentProps) {
  const { t } = useAppTranslation('creator');
  const getItemsInFolder = useCallback(
    (folderId: string) => items.filter((i) => i.folderId === folderId),
    [items],
  );

  return (
    <ScrollView
      style={styles.scrollArea}
      contentContainerStyle={styles.scrollContent}
      keyboardShouldPersistTaps="handled"
    >
      {/* New folder button */}
      <AnimatedPressable
        onPress={onStartCreate}
        style={styles.newFolderBtn}
        accessibilityLabel={t('folderOrganize.createA11y')}
        accessibilityHint={t('folderOrganize.createHint')}
        accessibilityRole="button"
        scaleValue={0.97}
      >
        <AppIcon name="folder-open-outline" size="standard" color="brand" decorative />
        <Text style={styles.newFolderText}>{t('folderOrganize.newFolder')}</Text>
        <AppIcon concept="add" size="standard" color="brand" decorative />
      </AnimatedPressable>

      {/* Root (unfiled) drop zone */}
      <View
        onLayout={(e) => {
          rootDropLayout.current = {
            x: e.nativeEvent.layout.x,
            y: e.nativeEvent.layout.y,
            width: e.nativeEvent.layout.width,
            height: e.nativeEvent.layout.height,
          };
        }}
        style={[
          styles.dropZone,
          dropTargetFolderId === null && draggingItemId && styles.dropZoneActive,
        ]}
      >
        <View style={styles.dropZoneHeader}>
          <AppIcon
            name={dropTargetFolderId === null && draggingItemId ? 'folder-open' : 'folder-outline'}
            size="sm"
            color={dropTargetFolderId === null && draggingItemId ? 'brand' : 'textSecondary'}
            decorative
          />
          <Text style={styles.dropZoneTitle}>{t('folderOrganize.allItems', { noun: itemNoun.plural })}</Text>
          <Text style={styles.dropZoneCount}>{unfiledItems.length}</Text>
        </View>
        {unfiledItems.length === 0 ? (
          <Text style={styles.emptyHint}>{t('folderOrganize.noUnfiled', { noun: itemNoun.plural })}</Text>
        ) : (
          unfiledItems.map((item) => (
            <DraggableItemRow
              key={item.id}
              item={item}
              folderName={t('folderOrganize.allItems', { noun: itemNoun.plural })}
              colors={colors}
              styles={styles}
              panGesture={panGesture}
              onDragStart={() => onSetDraggingItem(item.id)}
              isDragging={draggingItemId === item.id}
              accessibilityActions={buildItemAccessibilityActions(item)}
              onAccessibilityAction={(actionName) => onAccessibilityAction(item, actionName)}
            />
          ))
        )}
      </View>

      {/* Folders */}
      {folders.length === 0 && unfiledItems.length === 0 && (
        <Text style={styles.emptyHint}>{t('folderOrganize.noFoldersDrag')}</Text>
      )}
      {folders.map((folder) => {
        const folderItems = getItemsInFolder(folder.id);
        const isDropTarget = dropTargetFolderId === folder.id && draggingItemId;
        return (
          <View
            key={folder.id}
            onLayout={(e) => {
              folderLayouts.current.set(folder.id, {
                x: e.nativeEvent.layout.x,
                y: e.nativeEvent.layout.y,
                width: e.nativeEvent.layout.width,
                height: e.nativeEvent.layout.height,
              });
            }}
            style={[
              styles.dropZone,
              isDropTarget && styles.dropZoneActive,
            ]}
          >
            <View style={styles.dropZoneHeader}>
              <AppIcon
                name="folder"
                variant={isDropTarget ? 'filled' : 'outline'}
                size="sm"
                color={isDropTarget ? 'brand' : 'textSecondary'}
                decorative
              />
              <AnimatedPressable
                onPress={() => onStartRename(folder)}
                onLongPress={() => onStartDelete(folder)}
                delayLongPress={500}
                style={styles.folderNameBtn}
                accessibilityLabel={t('folderOrganize.folderManageA11y', {
                  name: folder.name,
                  count: folderItems.length,
                  noun: itemNoun.plural })}
                accessibilityHint={t('folderOrganize.folderManageHint')}
                accessibilityRole="button"
              >
                <Text style={styles.dropZoneTitle} numberOfLines={1}>
                  {folder.name}
                </Text>
              </AnimatedPressable>
              <Text style={styles.dropZoneCount}>{folderItems.length}</Text>
              <AnimatedPressable
                onPress={() => onStartDelete(folder)}
                style={styles.folderActionBtn}
                accessibilityLabel={t('folderOrganize.deleteA11y', { name: folder.name })}
                accessibilityHint={t('folderOrganize.deleteHint')}
                accessibilityRole="button"
                hitSlop={HitSlop.around(IconGrammar.metadata)}
              >
                <AppIcon concept="delete" size="sm" color="dangerText" decorative />
              </AnimatedPressable>
            </View>
            {folderItems.length === 0 ? (
              <Text style={styles.emptyHint}>{t('folderOrganize.emptyFolderDrag', { noun: itemNoun.plural })}</Text>
            ) : (
              folderItems.map((item) => (
                <DraggableItemRow
                  key={item.id}
                  item={item}
                  folderName={folder.name}
                  colors={colors}
                  styles={styles}
                  panGesture={panGesture}
                  onDragStart={() => onSetDraggingItem(item.id)}
                  isDragging={draggingItemId === item.id}
                  accessibilityActions={buildItemAccessibilityActions(item)}
                  onAccessibilityAction={(actionName) => onAccessibilityAction(item, actionName)}
                />
              ))
            )}
          </View>
        );
      })}
    </ScrollView>
  );
}

// ── Draggable item row ──────────────────────────────────────────────

interface DraggableItemRowProps {
  item: OrganizeItem;
  folderName: string;
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
  panGesture: ReturnType<typeof Gesture.Pan>;
  onDragStart: () => void;
  isDragging: boolean;
  accessibilityActions: { name: string; label: string }[];
  onAccessibilityAction: (actionName: string) => void;
}

const DraggableItemRow = React.memo(function DraggableItemRow({
  item,
  folderName,
  colors,
  styles,
  panGesture,
  onDragStart,
  isDragging,
  accessibilityActions,
  onAccessibilityAction,
}: DraggableItemRowProps) {
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();
  const longPress = useMemo(
    () =>
      Gesture.LongPress()
        .minDuration(350)
        .onStart(() => {
          runOnJS(() => haptic.medium())();
          runOnJS(onDragStart)();
        }),
    [haptic, onDragStart],
  );

  const composedGesture = useMemo(
    () => Gesture.Race(panGesture, longPress),
    [panGesture, longPress],
  );

  return (
    <GestureDetector gesture={composedGesture}>
      <Reanimated.View
        style={[
          styles.itemRow,
          isDragging && styles.itemRowDragging,
        ]}
        accessibilityLabel={t('folderOrganize.itemDragA11y', { title: item.title, folder: folderName })}
        accessibilityHint={t('folderOrganize.itemDragHint')}
        accessibilityRole="button"
        accessibilityActions={accessibilityActions}
        onAccessibilityAction={(e) => onAccessibilityAction(e.nativeEvent.actionName)}
      >
        <AppIcon
          name={item.type === 'look' ? 'shirt-outline' : 'film-outline'}
          size="sm"
          color="textSecondary"
          decorative
        />
        <Text style={styles.itemTitle} numberOfLines={1}>
          {item.title}
        </Text>
        {/* Explicit drag handle */}
        <View style={styles.dragHandle} accessibilityLabel={t('folderOrganize.dragHandleA11y')} accessibilityRole="button" accessibilityHint={t('folderOrganize.dragHandleHint')}>
          <AppIcon concept="menu" size="sm" color="textMuted" decorative />
        </View>
      </Reanimated.View>
    </GestureDetector>
  );
});
