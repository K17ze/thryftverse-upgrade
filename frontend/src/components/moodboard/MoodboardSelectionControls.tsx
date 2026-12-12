/**
 * MoodboardSelectionControls — selection overlay controls for the canvas.
 *
 * `SelectionControl` is the 44pt circular overlay button (delete / layer
 * order / comment). `SelectionControls` is the overlay row that hosts the
 * buttons: single-item controls (bring to front / send to back / comment /
 * delete) or, in multi-select mode with 2+ items, batch controls (bring all
 * to front / delete all). `MultiSelectBadge` is the count + cancel pill
 * overlaid at the top of the canvas while multi-select is active.
 */
import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { Control, Elevation, HitSlop, Radius, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { IconSize, type IoniconsGlyphName, type SemanticIconName } from '../../theme/iconTokens';
import type { MoodboardItem } from '../../services/moodboardApi';

// ---------------------------------------------------------------------------
// Selection control button — delete / layer order
// ---------------------------------------------------------------------------
export interface SelectionControlProps {
  icon: SemanticIconName | IoniconsGlyphName;
  label: string;
  hint: string;
  onPress: () => void;
  destructive?: boolean;
}

export const SelectionControl = React.memo(function SelectionControl({
  icon,
  label,
  hint,
  onPress,
  destructive }: SelectionControlProps) {
  const { colors } = useAppTheme();
  return (
    <AnimatedPressable
      style={[
        styles.selectionControl,
        // The destructive action is the only tool that keeps its own plate —
        // a danger fill inside the bar, last in order.
        destructive && { backgroundColor: colors.danger },
      ]}
      onPress={onPress}
      activeOpacity={0.8}
      scaleValue={0.97}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
    >
      <AppIcon
        name={icon}
        size={IconSize.md}
        color={colors.scrimTextPrimary}
        accessible={false}
      />
    </AnimatedPressable>
  );
});

// ---------------------------------------------------------------------------
// Multi-select badge — count + cancel, overlaid at the top of the canvas
// ---------------------------------------------------------------------------
export interface MultiSelectBadgeProps {
  count: number;
  onCancel: () => void;
}

export function MultiSelectBadge({ count, onCancel }: MultiSelectBadgeProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('moodboard');
  return (
    <View style={styles.multiSelectBadge} pointerEvents="box-none">
      <View style={[styles.multiSelectPill, { backgroundColor: colors.overlay }]}>
        <Text style={[styles.multiSelectCountText, { color: colors.scrimTextPrimary }]}>
          {t('selection.selectedCount', { count })}
        </Text>
        <Pressable
          hitSlop={{ top: HitSlop.around(IconSize.compact), bottom: HitSlop.around(IconSize.compact), left: HitSlop.around(IconSize.compact), right: HitSlop.around(IconSize.compact) }}
          onPress={onCancel}
          accessibilityRole="button"
          accessibilityLabel={t('selection.cancel')}
          accessibilityHint={t('selection.cancelHint')}
        >
          <Text style={[styles.multiSelectCancelText, { color: colors.scrimTextPrimary }]}>{t('selection.cancelVisible')}</Text>
        </Pressable>
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Selection controls row — overlaid on canvas, above items.
// In multi-select mode, batch controls replace the single-item controls.
// ---------------------------------------------------------------------------
export interface SelectionControlsProps {
  multiSelectMode: boolean;
  canEdit: boolean;
  canComment: boolean;
  selectedCount: number;
  selectedItem: MoodboardItem | null;
  onBringAllToFront: () => void;
  onDeleteSelected: () => void;
  onReorder: (id: string, direction: 'front' | 'back') => void;
  onComment: (itemId: string) => void;
  onDeleteItem: (itemId: string) => void;
}

export function SelectionControls({
  multiSelectMode,
  canEdit,
  canComment,
  selectedCount,
  selectedItem,
  onBringAllToFront,
  onDeleteSelected,
  onReorder,
  onComment,
  onDeleteItem }: SelectionControlsProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('moodboard');
  if (multiSelectMode) {
    if (!canEdit || selectedCount < 2) return null;
    return (
      <View style={styles.selectionControlsRow} pointerEvents="box-none">
        <View style={[styles.selectionToolBar, { backgroundColor: colors.overlay }]}>
          <SelectionControl
            icon="arrow-up"
            label={t('selection.bringAllToFront')}
            hint={t('selection.bringAllToFrontHint')}
            onPress={() => void onBringAllToFront()}
          />
          <SelectionControl
            icon="trash-outline"
            label={t('selection.deleteSelected')}
            hint={t('selection.deleteSelectedHint')}
            onPress={() => void onDeleteSelected()}
            destructive
          />
        </View>
      </View>
    );
  }
  if (!selectedItem || (!canEdit && !canComment)) return null;
  return (
    <View style={styles.selectionControlsRow} pointerEvents="box-none">
      <View style={[styles.selectionToolBar, { backgroundColor: colors.overlay }]}>
        {canEdit && <>
        <SelectionControl
          icon="arrow-up"
          label={t('selection.bringToFront')}
          hint={t('selection.bringToFrontHint')}
          onPress={() => void onReorder(selectedItem.id, 'front')}
        />
        <SelectionControl
          icon="arrow-down"
          label={t('selection.sendToBack')}
          hint={t('selection.sendToBackHint')}
          onPress={() => void onReorder(selectedItem.id, 'back')}
        />
        </>}
        {canComment && (
        <SelectionControl
          icon="chatbubble-outline"
          label={t('selection.commentLabel')}
          hint={t('selection.commentItem')}
          onPress={() => {
            onComment(selectedItem.id);
          }}
        />
        )}
        {canEdit && (
        <SelectionControl
          icon="trash-outline"
          label={t('selection.removeItem')}
          hint={t('selection.removeItemHint')}
          onPress={() => void onDeleteItem(selectedItem.id)}
          destructive
        />
        )}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Static styles (no theme dependency — themed colors are applied inline)
// ---------------------------------------------------------------------------
const styles = StyleSheet.create({
  selectionControlsRow: {
    position: 'absolute',
    bottom: Space.sm,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'center' },
  // One floating board toolbar, not a scatter of separate buttons: Pinterest
  // ships `board_tool_rounded_bg` for exactly this surface and floats it at
  // `board_tool_bar_elevation` = 6dp (the floating rung); the select-pins
  // variant pads its bar 8dp in from the tools
  // (`lego_board_select_pins_toolbar_side_padding`). Individual controls keep
  // their 44pt target but draw no chrome of their own.
  selectionToolBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xxs,
    borderRadius: Radius.full,
    ...Elevation.floating },
  selectionControl: {
    width: Control.hit,
    height: Control.hit,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center' },
  multiSelectBadge: {
    position: 'absolute',
    top: Space.sm,
    left: 0,
    right: 0,
    alignItems: 'center' },
  multiSelectPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    borderRadius: Radius.full,
    ...Elevation.floating },
  multiSelectCountText: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  multiSelectCancelText: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily } });
