import React from 'react';
import { Pressable, Text, View } from 'react-native';
import type { ThemeColors } from '../../theme/ThemeContext';
import type { InventoryScreenStyles } from './inventoryScreenStyles';
import { AppIcon } from '../../components/common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { Control, HitSlop } from '../../theme/designTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export interface InventoryBulkActionsBarProps {
  selectedCount: number;
  /** Visible-row count — renders the eBay "N of M selected" grammar. */
  totalCount: number;
  /** Every visible row currently selected — toggles the "Select all" verb. */
  allSelected: boolean;
  onSelectAll: () => void;
  onEdit: () => void;
  onPause: () => void;
  onResume: () => void;
  onDelete: () => void;
  onDone: () => void;
  colors: ThemeColors;
  styles: InventoryScreenStyles;
}

/** Bulk actions bar — docked at the bottom while selection mode is active.
 *  Grammar mirrors eBay's bulk rail: "N of M selected" + Select all +
 *  verb actions, Done on the trailing edge. */
export function InventoryBulkActionsBar({
  selectedCount,
  totalCount,
  allSelected,
  onSelectAll,
  onEdit,
  onPause,
  onResume,
  onDelete,
  onDone,
  colors,
  styles,
}: InventoryBulkActionsBarProps) {
  const { t } = useAppTranslation('inventory');
  return (
    <View
      style={[styles.bulkBar, { backgroundColor: colors.surface, borderTopColor: colors.border }]}
    >
      <View style={styles.bulkBarInfo}>
        <Pressable
          onPress={onSelectAll}
          accessibilityRole="button"
          accessibilityLabel={allSelected ? t('bulk.deselectAll') : t('bulk.selectAll')}
          hitSlop={HitSlop.around(Control.icon)}
          style={styles.bulkSelectAllBtn}
        >
          <AppIcon
            name={allSelected ? 'checkbox' : 'square-outline'}
            size={IconSize.xs}
            color={allSelected ? 'brand' : 'textMuted'}
            accessible={false}
          />
          <Text style={styles.bulkSelectAllText}>
            {allSelected ? t('bulk.allSelected') : t('bulk.selectAll')}
          </Text>
        </Pressable>
        <Text style={styles.bulkBarCount}>
          {t('bulk.selectedCount', { selected: selectedCount, total: totalCount })}
        </Text>
      </View>
      <View style={styles.bulkBarActions}>
        {selectedCount > 0 ? (
          <Pressable
            onPress={onEdit}
            style={styles.bulkActionBtn}
            accessibilityRole="button"
            accessibilityLabel={t('bulk.a11yEdit')}
          >
            <AppIcon name="create-outline" size={IconSize.sm} color="textPrimary" accessible={false} />
            <Text style={styles.bulkActionText}>{t('bulk.edit')}</Text>
          </Pressable>
        ) : null}
        {selectedCount > 0 ? (
          <>
            <Pressable
              onPress={onPause}
              style={styles.bulkActionBtn}
              accessibilityRole="button"
              accessibilityLabel={t('bulk.a11yPause')}
            >
              <AppIcon name="pause-outline" size={IconSize.sm} color="textPrimary" accessible={false} />
              <Text style={styles.bulkActionText}>{t('bulk.pause')}</Text>
            </Pressable>
            <Pressable
              onPress={onResume}
              style={styles.bulkActionBtn}
              accessibilityRole="button"
              accessibilityLabel={t('bulk.a11yResume')}
            >
              <AppIcon name="play-outline" size={IconSize.sm} color="textPrimary" accessible={false} />
              <Text style={styles.bulkActionText}>{t('bulk.resume')}</Text>
            </Pressable>
            <Pressable
              onPress={onDelete}
              style={styles.bulkActionBtn}
              accessibilityRole="button"
              accessibilityLabel={t('bulk.a11yDelete')}
            >
              <AppIcon name="trash-outline" size={IconSize.sm} color="dangerText" accessible={false} />
              <Text style={[styles.bulkActionText, { color: colors.dangerText }]}>{t('bulk.delete')}</Text>
            </Pressable>
          </>
        ) : null}
        <Pressable
          onPress={onDone}
          style={styles.bulkActionBtn}
          accessibilityRole="button"
          accessibilityLabel={t('bulk.done')}
        >
          <Text style={styles.bulkCancelText}>{t('bulk.done')}</Text>
        </Pressable>
      </View>
    </View>
  );
}
