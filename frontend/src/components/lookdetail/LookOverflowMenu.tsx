import React, { useMemo } from 'react';
import { View, Text, StyleSheet, Pressable, ActivityIndicator } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Control, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { BottomSheet } from '../BottomSheet';

export interface LookOverflowMenuProps {
  visible: boolean;
  isOwner: boolean;
  repostBusy: boolean;
  /** Offered only when the video of this Look can actually be brought onto the
   *  device — the caller decides it with `planPublishedVideoSave`, the same
   *  plan the save itself runs. */
  canSaveVideo: boolean;
  saveVideoBusy: boolean;
  onClose: () => void;
  onSaveVideo: () => void;
  /** Open the board picker (wave 87) — shown to every viewer: saving a look
   *  onto a moodboard is a curation action, not an owner action. */
  onSaveToBoard: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onRecreate: () => void;
  onRepost: () => void;
  onReport: () => void;
}

/**
 * Overflow Menu — context-aware bottom sheet shown to ALL users.
 * Every viewer sees: Save to board (the curation path — the look lands on a
 * moodboard through the canonical op path).
 * Owner sees: Save to camera roll (video Looks whose published file is
 * available) → Edit → Delete (destructive, red, separated).
 * Non-owner sees: Recreate → Repost → Report (destructive, red, separated).
 * Anatomy: drag handle, icon+label rows, 48pt targets, hairline dividers
 * between groups, destructive actions last in red. Matches the
 * Instagram/Pinterest/TikTok bottom-sheet overflow pattern. The wording matches
 * the Poster's "Save to camera roll" row so one action has one name.
 */
function LookOverflowMenuImpl({
  visible,
  isOwner,
  repostBusy,
  canSaveVideo,
  saveVideoBusy,
  onClose,
  onSaveVideo,
  onSaveToBoard,
  onEdit,
  onDelete,
  onRecreate,
  onRepost,
  onReport,
}: LookOverflowMenuProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { t } = useAppTranslation('looks');

  // What the save row shows while it works. Built here rather than inside the
  // row so the row reads as one labelled control: the words are what size it,
  // and the glyph only reports which half of the action is happening.
  const saveRowGlyph = saveVideoBusy ? (
    <ActivityIndicator size="small" color={colors.textPrimary} />
  ) : (
    <AppIcon concept="download" size={IconSize.md} color="textPrimary" opticalCenter accessible={false} />
  );

  return (
    <BottomSheet visible={visible} onDismiss={onClose} snapPoint={0.55} scrollable={false}>
        <View
          style={styles.overflowContent}
          accessibilityRole="menu"
          accessibilityLabel={t('overflow.menu')}
        >
          {/* ── Every viewer: the curation path ──
              Saving a look onto a moodboard is not an owner action — it is
              the reason a viewer is looking at the look. First row, separated
              from the audience-specific group below. */}
          <Pressable
            style={styles.overflowItem}
            onPress={onSaveToBoard}
            accessibilityRole="menuitem"
            accessibilityLabel={t('overflow.saveToBoard')}
            accessibilityHint={t('overflow.saveToBoardHint')}
          >
            <AppIcon name="images" size={IconSize.md} color="textPrimary" opticalCenter accessible={false} />
            <Text style={styles.overflowItemText}>{t('overflow.saveToBoard')}</Text>
          </Pressable>
          <View style={styles.overflowDivider} />
          {isOwner ? (
            <>
              {/* ── Owner: take your own work off the platform ── */}
              {canSaveVideo ? (
                <Pressable
                  style={styles.overflowItem}
                  onPress={onSaveVideo}
                  accessibilityRole="menuitem"
                  accessibilityLabel={saveVideoBusy ? t('overflow.savingVideoA11y') : t('overflow.saveVideo')}
                  accessibilityHint={t('overflow.saveVideoHint')}
                  disabled={saveVideoBusy}
                >
                  {saveRowGlyph}
                  <Text style={[styles.overflowItemText, saveVideoBusy && { color: colors.textMuted }]}>
                    {saveVideoBusy ? t('overflow.savingVideo') : t('overflow.saveVideo')}
                  </Text>
                </Pressable>
              ) : null}
              {/* ── Owner: management actions ── */}
              <Pressable
                style={styles.overflowItem}
                onPress={onEdit}
                accessibilityRole="menuitem"
                accessibilityLabel={t('overflow.edit')}
                accessibilityHint={t('overflow.editHint')}
              >
                <AppIcon name="edit" size={IconSize.md} color="textPrimary" opticalCenter accessible={false} />
                <Text style={styles.overflowItemText}>{t('overflow.edit')}</Text>
              </Pressable>
              <View style={styles.overflowDivider} />
              {/* ── Destructive ── */}
              <Pressable
                style={styles.overflowItem}
                onPress={onDelete}
                accessibilityRole="menuitem"
                accessibilityLabel={t('overflow.delete')}
                accessibilityHint={t('overflow.deleteHint')}
              >
                <AppIcon name="trash" size={IconSize.md} color="dangerText" opticalCenter accessible={false} />
                <Text style={[styles.overflowItemText, { color: colors.dangerText }]}>{t('overflow.delete')}</Text>
              </Pressable>
            </>
          ) : (
            <>
              {/* ── Non-owner: creative + distributive actions ── */}
              <Pressable
                style={styles.overflowItem}
                onPress={onRecreate}
                accessibilityRole="menuitem"
                accessibilityLabel={t('overflow.recreate')}
                accessibilityHint={t('overflow.recreateHint')}
              >
                <AppIcon name="bulb-outline" size={IconSize.md} color="textPrimary" opticalCenter accessible={false} />
                <Text style={styles.overflowItemText}>{t('overflow.recreate')}</Text>
              </Pressable>
              <Pressable
                style={styles.overflowItem}
                onPress={onRepost}
                accessibilityRole="menuitem"
                accessibilityLabel={t('overflow.repostA11y')}
                accessibilityHint={t('overflow.repostHint')}
                disabled={repostBusy}
              >
                {repostBusy ? (
                  <ActivityIndicator size="small" color={colors.textPrimary} />
                ) : (
                  <AppIcon name="repeat" size={IconSize.md} color="textPrimary" opticalCenter accessible={false} />
                )}
                <Text style={[styles.overflowItemText, repostBusy && { color: colors.textMuted }]}>
                  {repostBusy ? t('overflow.reposting') : t('overflow.repost')}
                </Text>
              </Pressable>
              <View style={styles.overflowDivider} />
              {/* ── Destructive ── */}
              <Pressable
                style={styles.overflowItem}
                onPress={onReport}
                accessibilityRole="menuitem"
                accessibilityLabel={t('overflow.reportA11y')}
                accessibilityHint={t('overflow.reportHint')}
              >
                <AppIcon name="warning" size={IconSize.md} color="dangerText" opticalCenter accessible={false} />
                <Text style={[styles.overflowItemText, { color: colors.dangerText }]}>{t('overflow.report')}</Text>
              </Pressable>
            </>
          )}
        </View>
    </BottomSheet>
  );
}

export const LookOverflowMenu = React.memo(LookOverflowMenuImpl);

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    // ── Overflow menu — flagship bottom sheet anatomy ──
    overflowContent: {
      paddingBottom: Space.lg,
    },
    overflowItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.md,
      minHeight: Control.row,
      paddingVertical: Space.smMd,
      paddingHorizontal: Space.lg },
    overflowItemText: {
      flex: 1,
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textPrimary },
    overflowDivider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.border,
      marginVertical: Space.xs } });
}
