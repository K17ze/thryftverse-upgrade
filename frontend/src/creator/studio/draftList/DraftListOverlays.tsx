/**
 * DraftListOverlays — the overlay surfaces for CreatorDraftListScreen:
 * UndoToast (undo-delete snackbar) and DeleteConfirmSheet (delete
 * confirmation action sheet). Extracted verbatim from
 * CreatorDraftListScreen.tsx.
 */
import React from 'react';
import { View, Text } from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import Reanimated, {
  useAnimatedStyle,
  type SharedValue } from 'react-native-reanimated';
import { Space, Radius, Typography, Elevation, Control, HitSlop } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import type { ThemeColors } from '../../../theme/ThemeContext';
import type { DraftMeta } from '../../core/projectStore/drafts';
import { ActionSheet } from '../../../components/sheets/ActionSheet';
import { SheetContainer } from '../../shared/CreatorAnimations';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

export function DraftActionSheet({ draft, colors, duplicating, canOpen = true, canDuplicate = true, onDismiss, onOpen, onDuplicate, onDelete }: {
  draft: DraftMeta | null;
  colors: ThemeColors;
  duplicating: boolean;
  canOpen?: boolean;
  canDuplicate?: boolean;
  onDismiss: () => void;
  onOpen: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const { t } = useAppTranslation('creator');
  if (!draft) return null;
  return (
    <ActionSheet visible onDismiss={onDismiss}>
      <View style={{ paddingHorizontal: Space.md }}>
        <Text style={{ color: colors.textPrimary, fontFamily: Typography.family.semibold, fontSize: TypographyV2.itemTitle.size, marginBottom: Space.sm }} numberOfLines={2}>{draft.title}</Text>
        {[
          { label: t('draftList.actionContinue'), onPress: onOpen, destructive: false, enabled: canOpen },
          { label: duplicating ? t('draftList.actionDuplicating') : t('draftList.actionDuplicate'), onPress: onDuplicate, destructive: false, enabled: canDuplicate },
          { label: t('draftList.actionDelete'), onPress: onDelete, destructive: true, enabled: true },
        ].map(action => (
          <AnimatedPressable key={action.label} onPress={action.onPress} disabled={duplicating || !action.enabled} accessibilityState={{ disabled: duplicating || !action.enabled, busy: duplicating && action.onPress === onDuplicate }} accessibilityHint={!action.enabled ? t('draftList.scopedEditorUnavailable') : undefined} accessibilityRole="button" accessibilityLabel={action.label}
            style={{ minHeight: Control.row, justifyContent: 'center', paddingVertical: Space.sm, marginTop: action.destructive ? Space.sm : 0 }}>
            <Text style={{ color: action.destructive ? colors.dangerText : action.enabled ? colors.textPrimary : colors.textMuted, fontFamily: Typography.family.medium, fontSize: TypographyV2.body.size }}>{action.label}</Text>
          </AnimatedPressable>
        ))}
      </View>
    </ActionSheet>
  );
}

interface UndoToastProps {
  visible: boolean;
  /** Heading detail — single title or "N drafts" for bulk removal. */
  title: string;
  /** Number of removed drafts — drives "Draft removed" vs "N drafts removed". */
  count: number;
  colors: ThemeColors;
  toastTranslateY: SharedValue<number>;
  toastOpacity: SharedValue<number>;
  onUndo: () => void;
  onDismiss: () => void;
}

export function UndoToast({
  visible,
  title,
  count,
  colors,
  toastTranslateY,
  toastOpacity,
  onUndo,
  onDismiss }: UndoToastProps) {
  const { t } = useAppTranslation('creator');
  const toastStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: toastTranslateY.value }],
    opacity: toastOpacity.value }));

  if (!visible) return null;

  return (
    <Reanimated.View
      style={[
        {
          position: 'absolute',
          bottom: Space.lg,
          left: Space.md,
          right: Space.md,
          backgroundColor: colors.surfaceElevated,
          borderRadius: Radius.lg,
          paddingHorizontal: Space.md,
          paddingVertical: Space.md,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: Space.sm,
          // Floating overlay chrome takes the named floating elevation, not
          // a hand-tuned shadow quartet.
          ...Elevation.floating,
          shadowColor: colors.shadow },
        toastStyle,
      ]}
    >
      <View style={{ flex: 1, gap: Space.xxs }}>
        <Text
          style={{
            fontFamily: Typography.family.medium,
            fontSize: TypographyV2.body.size,
            color: colors.textPrimary }}
          numberOfLines={1}
        >
          {t('draftList.toastRemoved', { count })}
        </Text>
        <Text
          style={{
            fontFamily: TypographyV2.body.fontFamily,
            fontSize: TypographyV2.meta.size,
            color: colors.textSecondary }}
          numberOfLines={1}
        >
          {title}
        </Text>
      </View>
      <AnimatedPressable
        onPress={onUndo}
        style={{
          paddingHorizontal: Space.md,
          paddingVertical: Space.sm,
          minHeight: Control.row,
          justifyContent: 'center',
          borderRadius: Radius.lg,
          backgroundColor: colors.brand }}
        accessibilityLabel={t('draftList.toastUndoA11y')}
        accessibilityHint={t('draftList.toastUndoHint')}
        accessibilityRole="button"
      >
        <Text
          style={{
            fontFamily: Typography.family.semibold,
            fontSize: TypographyV2.bodyStrong.size,
            color: colors.textInverse }}
        >
          {t('draftList.toastUndo')}
        </Text>
      </AnimatedPressable>
      <AnimatedPressable
        onPress={onDismiss}
        style={{ width: Control.chromeCompact, height: Control.chromeCompact, justifyContent: 'center', alignItems: 'center' }}
        accessibilityLabel={t('draftList.toastDismissA11y')}
        accessibilityHint={t('draftList.toastDismissHint')}
        accessibilityRole="button"
        hitSlop={HitSlop.around(Control.chromeCompact)}
      >
        <AppIcon concept="close" size="sm" color="textSecondary" decorative />
      </AnimatedPressable>
    </Reanimated.View>
  );
}

// ── Delete confirmation ActionSheet ────────────────────────────────
interface DeleteConfirmSheetProps {
  /** Number of drafts pending deletion — 1 for single, N for bulk. */
  count: number;
  visible: boolean;
  colors: ThemeColors;
  reduceMotion: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function DeleteConfirmSheet({ count, visible, colors, onCancel, onConfirm }: DeleteConfirmSheetProps) {
  const { t } = useAppTranslation('creator');
  // Standard sheet chrome (scrim, grabber, sheet radius, slide-up, swipe
  // and back dismissal) is owned by SheetContainer — this keeps only the
  // confirm/cancel content. `reduceMotion` is handled inside SheetContainer.
  return (
    <SheetContainer visible={visible} onClose={onCancel} maxHeight={0.5}>
      <View style={{ paddingHorizontal: Space.md, paddingBottom: Space.lg }}>
        <Text style={{ fontFamily: TypographyV2.sectionTitle.fontFamily, fontSize: TypographyV2.sectionTitle.size, color: colors.textPrimary, textAlign: 'center' }}>
          {t('draftList.confirmTitle', { count })}
        </Text>
        <Text style={{ fontFamily: TypographyV2.body.fontFamily, fontSize: TypographyV2.body.size, color: colors.textSecondary, textAlign: 'center', marginTop: Space.xs, marginBottom: Space.md }}>
          {t('draftList.confirmBody')}
        </Text>
        <AnimatedPressable
          onPress={onConfirm}
          style={{
            backgroundColor: colors.danger,
            paddingVertical: Space.md,
            minHeight: Control.row,
            justifyContent: 'center',
            borderRadius: Radius.lg,
            alignItems: 'center',
            marginBottom: Space.sm }}
          accessibilityLabel={t('draftList.confirmA11y')}
          accessibilityHint={t('draftList.confirmHint')}
          accessibilityRole="button"
        >
          <Text style={{ fontFamily: TypographyV2.bodyStrong.fontFamily, fontSize: TypographyV2.bodyStrong.size, color: colors.textInverse }}>
            {t('draftList.confirmDelete')}
          </Text>
        </AnimatedPressable>
        <AnimatedPressable
          onPress={onCancel}
          style={{
            backgroundColor: 'transparent',
            paddingVertical: Space.md,
            minHeight: Control.row,
            justifyContent: 'center',
            borderRadius: Radius.lg,
            alignItems: 'center' }}
          accessibilityLabel={t('draftList.cancelA11y')}
          accessibilityHint={t('draftList.cancelHint')}
          accessibilityRole="button"
        >
          <Text style={{ fontFamily: TypographyV2.body.fontFamily, fontSize: TypographyV2.body.size, color: colors.textSecondary }}>
            {t('draftList.cancel')}
          </Text>
        </AnimatedPressable>
      </View>
    </SheetContainer>
  );
}

// ── Folder pick sheet — bulk "move to folder" target chooser ───────
interface FolderPickSheetProps {
  visible: boolean;
  folders: { id: string; name: string }[];
  colors: ThemeColors;
  onDismiss: () => void;
  /** folderId is null for "No folder" (unfile). */
  onPick: (folderId: string | null) => void;
}

export function FolderPickSheet({ visible, folders, colors, onDismiss, onPick }: FolderPickSheetProps) {
  const { t } = useAppTranslation('creator');
  return (
    <ActionSheet visible={visible} onDismiss={onDismiss}>
      <View style={{ paddingHorizontal: Space.md, paddingBottom: Space.lg }}>
        <Text style={{ fontFamily: TypographyV2.sectionTitle.fontFamily, fontSize: TypographyV2.sectionTitle.size, color: colors.textPrimary, textAlign: 'center', marginBottom: Space.sm }}>
          {t('draftList.moveToFolder')}
        </Text>
        {[
          { id: null as string | null, name: t('draftList.noFolder') },
          ...folders.map(folder => ({ id: folder.id as string | null, name: folder.name })),
        ].map(option => (
          <AnimatedPressable
            key={option.id ?? 'none'}
            onPress={() => onPick(option.id)}
            accessibilityRole="button"
            accessibilityLabel={t('draftList.moveToA11y', { name: option.name })}
            style={{ minHeight: Control.row, justifyContent: 'center', paddingVertical: Space.sm }}
          >
            <Text style={{ fontFamily: Typography.family.medium, fontSize: TypographyV2.body.size, color: colors.textPrimary }}>
              {option.name}
            </Text>
          </AnimatedPressable>
        ))}
      </View>
    </ActionSheet>
  );
}
