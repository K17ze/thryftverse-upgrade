/**
 * MoodboardSettingsSheet — board metadata: name, description, visibility,
 * and (owner-only) the board's trash move.
 *
 * One sheet, opened from the editor's board title. The draft is seeded from
 * the board's server state every time the sheet opens — the visibility
 * control reflects the board's REAL visibility ('public' ⇄ true), never a
 * local default — and Save submits only the fields the user changed as a
 * single `board.update` op through the editor's canonical op path
 * (useMoodboardMutations.handleBoardSettingsSave: optimistic update,
 * durable outbox offline, honest conflict/error surfacing via the sync
 * overlay). An unchanged save, or a save with an empty name (the server
 * rejects one), offers no Save — a control that can only fail is not a
 * control.
 *
 * Delete (wave 87): the owner's trash move lives here, separated from the
 * metadata form by a hairline and confirmed through a danger ConfirmationSheet
 * — the board is soft-deleted (restorable from the home screen's Trash), never
 * hard-deleted, and the copy says so. The row is offered only to the owner;
 * the server's delete is owner-only, so a control a member could only fail
 * with is not offered (§13).
 *
 * Failure honesty: the sheet dismisses only when the op is persisted or
 * durably queued ('applied' | 'queued' | 'unreconciled' — the last means
 * the rows drained to the server and only the verification re-fetch failed,
 * which the sync overlay reports with its own retry). A conflict, permission
 * loss or submission failure keeps the draft in place with one inline line;
 * nothing here claims success the server did not confirm.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, TextInput, StyleSheet, Pressable } from 'react-native';
import { FormSheet } from './sheets/FormSheet';
import { ConfirmationSheet } from './ConfirmationSheet';
import { useAppTheme } from '../theme/ThemeContext';
import { useHaptic } from '../hooks/useHaptic';
import { Space, Radius, FontFamily, Stroke, Control } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { useAppTranslation } from '../i18n/useAppTranslation';
import type { Moodboard } from '../services/moodboardApi';
import type { BoardSettingsDraft } from './moodboard/useMoodboardMutations';
import type { SubmitBoardOpsOutcome } from './moodboard/useMoodboardBoard';

export interface MoodboardSettingsSheetProps {
  visible: boolean;
  onDismiss: () => void;
  /** The board being edited — the sheet's draft seeds from its server truth. */
  moodboard: Moodboard;
  /** Persist the draft through the canonical op path; resolves with how far
   *  the batch got. Never throws (the mutation layer owns honest outcomes). */
  onSave: (draft: BoardSettingsDraft) => Promise<SubmitBoardOpsOutcome>;
  /** Owner-only: offers the trash move. The server's delete is owner-only,
   *  so the row is not shown to anyone who could only fail it. */
  isOwner?: boolean;
  /** Trash the board (confirmed here first). Resolves true when the move
   *  landed — the caller then leaves the board; false keeps this sheet open
   *  with the failure stated by the mutation layer. */
  onDelete?: () => Promise<boolean>;
}

const seedFromBoard = (moodboard: Moodboard): BoardSettingsDraft => ({
  title: moodboard.title,
  description: moodboard.description ?? '',
  isPublic: moodboard.isPublic,
});

export function MoodboardSettingsSheet({
  visible, onDismiss, moodboard, onSave, isOwner, onDelete }: MoodboardSettingsSheetProps) {
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  const { t } = useAppTranslation('moodboard');
  const [draft, setDraft] = useState<BoardSettingsDraft>(() => seedFromBoard(moodboard));
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [deleteConfirmVisible, setDeleteConfirmVisible] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // The confirm belongs to this sheet's lifetime — closing the sheet with the
  // confirm up must not leave it hanging over the editor.
  useEffect(() => {
    if (!visible) setDeleteConfirmVisible(false);
  }, [visible]);

  const handleDeleteConfirm = useCallback(async () => {
    if (!onDelete || deleting) return;
    setDeleting(true);
    try {
      await onDelete();
    } finally {
      setDeleting(false);
    }
  }, [onDelete, deleting]);

  // Re-seed from server truth each time the sheet OPENS — a remote op
  // landing mid-edit must not overwrite what the user is typing; LWW
  // resolves the edit at save time.
  useEffect(() => {
    if (visible) {
      setDraft(seedFromBoard(moodboard));
      setSaveError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const dirty =
    draft.title.trim() !== moodboard.title ||
    draft.description.trim() !== (moodboard.description ?? '').trim() ||
    draft.isPublic !== moodboard.isPublic;

  // Save is offered only when there is something to persist AND a valid name
  // — the server rejects an empty title, so an empty-name save is a control
  // that can only fail.
  const canSave = dirty && draft.title.trim().length > 0 && !saving;

  const handleSave = useCallback(async () => {
    if (!canSave) return;
    setSaving(true);
    setSaveError(null);
    let outcome: SubmitBoardOpsOutcome;
    try {
      outcome = await onSave({
        title: draft.title,
        description: draft.description,
        isPublic: draft.isPublic,
      });
    } catch {
      outcome = 'failed';
    }
    setSaving(false);
    if (outcome === 'applied' || outcome === 'queued' || outcome === 'unreconciled') {
      onDismiss();
    } else {
      haptic.error();
      setSaveError(t('sheets.settingsSaveFailed'));
    }
  }, [canSave, draft, onSave, onDismiss, haptic, t]);

  const styles = useMemo(() => createStyles(colors), [colors]);

  const visibilityOption = (isPublic: boolean) => {
    const selected = draft.isPublic === isPublic;
    return (
      <Pressable
        style={[styles.segment, selected && styles.segmentSelected]}
        onPress={() => {
          if (draft.isPublic === isPublic) return;
          haptic.selection();
          setDraft((prev) => ({ ...prev, isPublic }));
        }}
        accessibilityRole="button"
        accessibilityState={{ selected }}
        accessibilityLabel={isPublic ? t('sheets.settingsVisibilityPublic') : t('sheets.settingsVisibilityPrivate')}
      >
        <Text style={[styles.segmentText, selected && styles.segmentTextSelected]}>
          {isPublic ? t('sheets.settingsVisibilityPublic') : t('sheets.settingsVisibilityPrivate')}
        </Text>
      </Pressable>
    );
  };

  return (
    <>
    <FormSheet
      visible={visible}
      onDismiss={onDismiss}
      title={t('sheets.boardSettings')}
      leftAction={{ label: t('common:buttons.cancel'), onPress: onDismiss }}
      rightAction={{
        label: t('common:buttons.save'),
        onPress: () => void handleSave(),
        disabled: !canSave,
      }}
      snapPoint={0.5}
    >
      <View style={styles.body}>
        <Text style={styles.fieldLabel}>{t('sheets.settingsName')}</Text>
        <TextInput
          style={styles.input}
          value={draft.title}
          onChangeText={(title) => setDraft((prev) => ({ ...prev, title }))}
          placeholder={t('sheets.settingsNamePlaceholder')}
          placeholderTextColor={colors.textMuted}
          maxLength={120}
          autoCorrect={false}
          accessibilityLabel={t('sheets.settingsName')}
        />

        <Text style={styles.fieldLabel}>{t('sheets.settingsDescription')}</Text>
        <TextInput
          style={[styles.input, styles.descriptionInput]}
          value={draft.description}
          onChangeText={(description) => setDraft((prev) => ({ ...prev, description }))}
          placeholder={t('sheets.settingsDescriptionPlaceholder')}
          placeholderTextColor={colors.textMuted}
          maxLength={2000}
          multiline
          accessibilityLabel={t('sheets.settingsDescription')}
        />

        <Text style={styles.fieldLabel}>{t('sheets.settingsVisibility')}</Text>
        <View style={styles.segmentRow}>
          {visibilityOption(true)}
          {visibilityOption(false)}
        </View>
        <Text style={styles.visibilityHint}>
          {draft.isPublic ? t('sheets.settingsPublicHint') : t('sheets.settingsPrivateHint')}
        </Text>

        {saveError ? <Text style={styles.saveError}>{saveError}</Text> : null}

        {/* ── Owner-only: the trash move ──
            Separated from the metadata form by a hairline — a destructive
            action is not a form field. The copy states what actually happens:
            the board moves to Trash and can be restored (it is never
            hard-deleted), and its published story — if any — is retired with
            it. */}
        {isOwner && onDelete ? (
          <View style={styles.dangerZone}>
            <Pressable
              style={styles.deleteRow}
              onPress={() => {
                haptic.warning();
                setDeleteConfirmVisible(true);
              }}
              disabled={deleting}
              accessibilityRole="button"
              accessibilityLabel={t('sheets.settingsDeleteBoard')}
              accessibilityHint={t('sheets.settingsDeleteBoardHint')}
            >
              <Text style={[styles.deleteRowText, deleting && { opacity: 0.5 }]}>
                {t('sheets.settingsDeleteBoard')}
              </Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    </FormSheet>
    <ConfirmationSheet
      visible={deleteConfirmVisible}
      onDismiss={() => setDeleteConfirmVisible(false)}
      title={t('sheets.settingsDeleteConfirmTitle')}
      message={t('sheets.settingsDeleteConfirmMessage')}
      confirmLabel={t('sheets.settingsDeleteConfirmCta')}
      cancelLabel={t('common:buttons.cancel')}
      variant="danger"
      onConfirm={() => {
        setDeleteConfirmVisible(false);
        void handleDeleteConfirm();
      }}
    />
    </>
  );
}

const createStyles = (colors: ReturnType<typeof useAppTheme>['colors']) =>
  StyleSheet.create({
    body: {
      paddingHorizontal: Space.lg,
      paddingBottom: Space.lg,
      gap: Space.xs },
    fieldLabel: {
      marginTop: Space.sm,
      fontFamily: FontFamily.semibold,
      fontSize: TypographyV2.meta.size,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textSecondary },
    // The moodboard family's field grammar (comment input): filled field,
    // one radius, body type — the input boundary IS the containment. The box
    // is the 48pt row (Control.row): a settings form field is a row, and the
    // floor is not borrowed for it (controlBoxContract).
    input: {
      minHeight: Control.row,
      paddingHorizontal: Space.smMd,
      paddingVertical: Space.sm,
      borderRadius: Radius.md,
      backgroundColor: colors.surfaceAlt,
      fontFamily: FontFamily.regular,
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
      color: colors.inputText },
    descriptionInput: {
      minHeight: Control.row * 2,
      textAlignVertical: 'top' },
    // Visibility pair: one hairline boundary around the two options — a form
    // control boundary, not decoration. Selection is fill + weight, not color
    // alone.
    segmentRow: {
      flexDirection: 'row',
      borderRadius: Radius.md,
      borderWidth: Stroke.hairline,
      borderColor: colors.borderSubtle,
      overflow: 'hidden' },
    segment: {
      flex: 1,
      // Row box, not the floor — a form-control row (controlBoxContract).
      minHeight: Control.row,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.background },
    segmentSelected: {
      backgroundColor: colors.surfaceAlt },
    segmentText: {
      fontFamily: FontFamily.regular,
      fontSize: TypographyV2.body.size,
      color: colors.textMuted },
    segmentTextSelected: {
      fontFamily: FontFamily.semibold,
      color: colors.textPrimary },
    visibilityHint: {
      fontFamily: FontFamily.regular,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      color: colors.textMuted },
    saveError: {
      marginTop: Space.xs,
      fontFamily: FontFamily.regular,
      fontSize: TypographyV2.meta.size,
      // Text-tier danger token — `danger` is a fill accent too deep to read
      // as text on sheet surfaces (colors.ts WCAG note).
      color: colors.dangerText },
    // ── Owner trash move ──
    // Hairline seam above the danger row — the separation IS the grammar
    // (no card, no fill): a destructive action is separated, not decorated.
    dangerZone: {
      marginTop: Space.lg,
      paddingTop: Space.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.borderSubtle },
    deleteRow: {
      minHeight: Control.row,
      alignItems: 'flex-start',
      justifyContent: 'center' },
    deleteRowText: {
      fontFamily: FontFamily.semibold,
      fontSize: TypographyV2.body.size,
      // Text-tier danger token — same WCAG note as saveError.
      color: colors.dangerText } });