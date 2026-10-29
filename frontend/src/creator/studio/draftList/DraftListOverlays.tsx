/**
 * DraftListOverlays — the overlay surfaces for CreatorDraftListScreen:
 * UndoToast (undo-delete snackbar) and DeleteConfirmSheet (delete
 * confirmation action sheet). Extracted verbatim from
 * CreatorDraftListScreen.tsx.
 */
import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import Reanimated, {
  useAnimatedStyle,
  type SharedValue } from 'react-native-reanimated';
import { Space, Radius, Typography, Elevation, Control, HitSlop } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import type { ThemeColors } from '../../../theme/ThemeContext';
import type { DraftMeta } from '../../core/projectStore/drafts';
import { ActionSheet } from '../../../components/sheets/ActionSheet';
import { SheetContainer } from '../../shared/CreatorAnimations';

export function DraftActionSheet({ draft, colors, duplicating, onDismiss, onOpen, onDuplicate, onDelete }: {
  draft: DraftMeta | null;
  colors: ThemeColors;
  duplicating: boolean;
  onDismiss: () => void;
  onOpen: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  if (!draft) return null;
  return (
    <ActionSheet visible onDismiss={onDismiss}>
      <View style={{ paddingHorizontal: Space.md }}>
        <Text style={{ color: colors.textPrimary, fontFamily: Typography.family.semibold, fontSize: TypographyV2.itemTitle.size, marginBottom: Space.sm }} numberOfLines={2}>{draft.title}</Text>
        {[
          { label: 'Continue editing', onPress: onOpen, destructive: false },
          { label: duplicating ? 'Duplicating…' : 'Duplicate', onPress: onDuplicate, destructive: false },
          { label: 'Delete draft', onPress: onDelete, destructive: true },
        ].map(action => (
          <Pressable key={action.label} onPress={action.onPress} disabled={duplicating} accessibilityState={{ disabled: duplicating, busy: duplicating && action.onPress === onDuplicate }} accessibilityRole="button" accessibilityLabel={action.label}
            style={({ pressed }) => ({ minHeight: Control.row, justifyContent: 'center', paddingVertical: Space.sm, marginTop: action.destructive ? Space.sm : 0, opacity: pressed || duplicating ? 0.6 : 1 })}>
            <Text style={{ color: action.destructive ? colors.dangerText : colors.textPrimary, fontFamily: Typography.family.medium, fontSize: TypographyV2.body.size }}>{action.label}</Text>
          </Pressable>
        ))}
      </View>
    </ActionSheet>
  );
}

interface UndoToastProps {
  visible: boolean;
  title: string;
  colors: ThemeColors;
  toastTranslateY: SharedValue<number>;
  toastOpacity: SharedValue<number>;
  onUndo: () => void;
  onDismiss: () => void;
}

export function UndoToast({
  visible,
  title,
  colors,
  toastTranslateY,
  toastOpacity,
  onUndo,
  onDismiss }: UndoToastProps) {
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
          Draft removed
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
      <Pressable
        onPress={onUndo}
        style={({ pressed }) => [
          {
            paddingHorizontal: Space.md,
            paddingVertical: Space.sm,
            minHeight: Control.row,
            justifyContent: 'center',
            borderRadius: Radius.lg,
            backgroundColor: pressed ? colors.brandPressed : colors.brand },
        ]}
        accessibilityLabel="Undo delete"
        accessibilityHint="Restores the deleted draft"
        accessibilityRole="button"
      >
        <Text
          style={{
            fontFamily: Typography.family.semibold,
            fontSize: TypographyV2.bodyStrong.size,
            color: colors.textInverse }}
        >
          Undo
        </Text>
      </Pressable>
      <Pressable
        onPress={onDismiss}
        style={{ width: Control.chromeCompact, height: Control.chromeCompact, justifyContent: 'center', alignItems: 'center' }}
        accessibilityLabel="Dismiss"
        accessibilityHint="Hides this message"
        accessibilityRole="button"
        hitSlop={HitSlop.around(Control.chromeCompact)}
      >
        <AppIcon concept="close" size="sm" color="textSecondary" decorative />
      </Pressable>
    </Reanimated.View>
  );
}

// ── Delete confirmation ActionSheet ────────────────────────────────
interface DeleteConfirmSheetProps {
  draft: DraftMeta | null;
  colors: ThemeColors;
  reduceMotion: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function DeleteConfirmSheet({ draft, colors, onCancel, onConfirm }: DeleteConfirmSheetProps) {
  // Standard sheet chrome (scrim, grabber, sheet radius, slide-up, swipe
  // and back dismissal) is owned by SheetContainer — this keeps only the
  // confirm/cancel content. `reduceMotion` is handled inside SheetContainer.
  return (
    <SheetContainer visible={!!draft} onClose={onCancel} maxHeight={0.5}>
      <View style={{ paddingHorizontal: Space.md, paddingBottom: Space.lg }}>
        <Text style={{ fontFamily: TypographyV2.sectionTitle.fontFamily, fontSize: TypographyV2.sectionTitle.size, color: colors.textPrimary, textAlign: 'center' }}>
          Delete draft?
        </Text>
        <Text style={{ fontFamily: TypographyV2.body.fontFamily, fontSize: TypographyV2.body.size, color: colors.textSecondary, textAlign: 'center', marginTop: Space.xs, marginBottom: Space.md }}>
          This can&rsquo;t be undone.
        </Text>
        <Pressable
          onPress={onConfirm}
          style={({ pressed }) => ({
            backgroundColor: pressed ? colors.danger : colors.danger,
            opacity: pressed ? 0.85 : 1,
            paddingVertical: Space.md,
            minHeight: Control.row,
            justifyContent: 'center',
            borderRadius: Radius.lg,
            alignItems: 'center',
            marginBottom: Space.sm })}
          accessibilityLabel="Confirm delete"
          accessibilityHint="Permanently deletes the draft"
          accessibilityRole="button"
        >
          <Text style={{ fontFamily: TypographyV2.bodyStrong.fontFamily, fontSize: TypographyV2.bodyStrong.size, color: colors.textInverse }}>
            Delete
          </Text>
        </Pressable>
        <Pressable
          onPress={onCancel}
          style={({ pressed }) => ({
            backgroundColor: pressed ? colors.surfaceAlt : 'transparent',
            paddingVertical: Space.md,
            minHeight: Control.row,
            justifyContent: 'center',
            borderRadius: Radius.lg,
            alignItems: 'center' })}
          accessibilityLabel="Cancel"
          accessibilityHint="Dismisses without deleting"
          accessibilityRole="button"
        >
          <Text style={{ fontFamily: TypographyV2.body.fontFamily, fontSize: TypographyV2.body.size, color: colors.textSecondary }}>
            Cancel
          </Text>
        </Pressable>
      </View>
    </SheetContainer>
  );
}
