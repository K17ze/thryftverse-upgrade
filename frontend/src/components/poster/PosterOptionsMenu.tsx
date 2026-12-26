import React, { useMemo } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { ActionSheet } from '../sheets/ActionSheet';
import { Control, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export interface PosterOptionsMenuProps {
  visible: boolean;
  isOwner: boolean;
  /** Whether the active frame has a published mediaUrl that can be saved. */
  canSaveMedia: boolean;
  onClose: () => void;
  onCopyLink: () => void;
  onSaveToCameraRoll: () => void;
  onArchive: () => void;
  onDelete: () => void;
  /** Report the story — non-owners only (Apple UGC reportability). */
  onReport?: () => void;
  /** Manage this frame's shoppable product tags — owners only. Absent when
   *  the surface is unavailable (the viewer always provides it for owners). */
  onManageProductTags?: () => void;
}

/**
 * Poster viewer overflow menu — context-aware bottom sheet.
 * Everyone sees: Copy link, Save to camera roll (when the frame has a
 * published artifact). Owner additionally sees: Archive, Delete
 * (destructive, red, separated by a hairline).
 *
 * Anatomy mirrors LookOverflowMenu: drag handle, icon+label rows, 48pt
 * targets, hairline dividers between groups, destructive actions last.
 */
function PosterOptionsMenuImpl({
  visible,
  isOwner,
  canSaveMedia,
  onClose,
  onCopyLink,
  onSaveToCameraRoll,
  onArchive,
  onDelete,
  onReport,
  onManageProductTags,
}: PosterOptionsMenuProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('poster');
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    // The shared action sheet owns the scrim, the grab handle, the back press
    // and the dismissal. This menu describes its rows and their grouping only.
    <ActionSheet visible={visible} onDismiss={onClose}>
      <View
        accessibilityRole="menu"
        accessibilityLabel={t('options.menuLabel')}
        onAccessibilityEscape={onClose}
      >
          <Pressable
            style={styles.item}
            onPress={onCopyLink}
            accessibilityRole="menuitem"
            accessibilityLabel={t('options.copyLink')}
          >
            <AppIcon name="link" size={IconSize.md} color="textPrimary" opticalCenter accessible={false} />
            <Text style={styles.itemText}>{t('options.copyLink')}</Text>
          </Pressable>

          {canSaveMedia && (
            <Pressable
              style={styles.item}
              onPress={onSaveToCameraRoll}
              accessibilityRole="menuitem"
              accessibilityLabel={t('options.saveToCameraRoll')}
              accessibilityHint={t('options.saveToCameraRollHint')}
            >
              <AppIcon concept="download" size={IconSize.md} color="textPrimary" opticalCenter accessible={false} />
              <Text style={styles.itemText}>{t('options.saveToCameraRoll')}</Text>
            </Pressable>
          )}

          {!isOwner && onReport && (
            <>
              <View style={styles.divider} />
              <Pressable
                style={styles.item}
                onPress={onReport}
                accessibilityRole="menuitem"
                accessibilityLabel={t('options.reportStory')}
              >
                <AppIcon name="flag" size={IconSize.md} color="textPrimary" opticalCenter accessible={false} />
                <Text style={styles.itemText}>{t('options.reportStory')}</Text>
              </Pressable>
            </>
          )}

          {isOwner && (
            <>
              <View style={styles.divider} />
              {onManageProductTags && (
                <Pressable
                  style={styles.item}
                  onPress={onManageProductTags}
                  accessibilityRole="menuitem"
                  accessibilityLabel={t('options.manageProductTags')}
                >
                  <AppIcon name="tag-outline" size={IconSize.md} color="textPrimary" opticalCenter accessible={false} />
                  <Text style={styles.itemText}>{t('options.manageProductTags')}</Text>
                </Pressable>
              )}
              <Pressable
                style={styles.item}
                onPress={onArchive}
                accessibilityRole="menuitem"
                accessibilityLabel={t('options.archiveStory')}
              >
                <AppIcon name="archive-outline" size={IconSize.md} color="textPrimary" opticalCenter accessible={false} />
                <Text style={styles.itemText}>{t('options.archiveStory')}</Text>
              </Pressable>
              <Pressable
                style={styles.item}
                onPress={onDelete}
                accessibilityRole="menuitem"
                accessibilityLabel={t('options.deleteStory')}
              >
                <AppIcon name="trash" size={IconSize.md} color="dangerText" opticalCenter accessible={false} />
                <Text style={[styles.itemText, { color: colors.dangerText }]}>{t('options.deleteStory')}</Text>
              </Pressable>
            </>
          )}
      </View>
    </ActionSheet>
  );
}

export const PosterOptionsMenu = React.memo(PosterOptionsMenuImpl);

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    // Rows carry the 48pt control target named by the reference apps
    // (mtrl_min_touch_target_size). The scrim, grab handle, surface and sheet
    // radius are the shared host's, so nothing here redraws them.
    item: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.md,
      minHeight: Control.row,
      paddingVertical: Space.smMd,
      paddingHorizontal: Space.lg },
    itemText: {
      flex: 1,
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textPrimary },
    divider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.border,
      marginVertical: Space.xs } });
}
