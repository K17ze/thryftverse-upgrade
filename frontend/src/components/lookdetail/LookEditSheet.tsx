/**
 * LookEditSheet — the owner's edit surface for a published look.
 *
 * Before this sheet existed, a published look could not be edited from
 * native at all: PATCH /looks/:lookId (title, caption, visibility, status)
 * was complete backend-side, the client had updateLookOnApi, and neither
 * had a caller. The overflow's "Edit look" row opened the creator studio,
 * which re-publishes rather than edits — this row now opens the sheet that
 * actually edits.
 *
 * The draft seeds from the look's SERVER truth every time the sheet opens
 * (the same grammar the moodboard settings sheet uses). Save is offered
 * only when something changed, and the save hands the draft to the action
 * layer, which PATCHes ONLY the fields the user changed. Media is not
 * offered here on purpose: replacing a look's media requires the upload
 * finalization pipeline (the backend re-verifies every media field against
 * a finalized receipt scoped to this look), which is a composer concern,
 * not a field edit.
 *
 * Failure honesty (§37.7): a definitive rejection states the save failed;
 * an ambiguous outcome (network drop after send) never claims success OR
 * definitive failure — it says the result is unconfirmed, keeps the draft,
 * and offers the retry, which is safe because the PATCH sets fields to
 * values (a replay yields the same row state).
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, TextInput, StyleSheet, Pressable } from 'react-native';
import { FormSheet } from '../sheets/FormSheet';
import { useAppTheme } from '../../theme/ThemeContext';
import { useHaptic } from '../../hooks/useHaptic';
import { Space, Radius, FontFamily, Stroke, Control } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { LookApiItem } from '../../services/looksApi';
import type { LookEditDraft, LookEditSaveOutcome } from '../../hooks/lookdetail/useLookDetailActions';

export interface LookEditSheetProps {
  visible: boolean;
  onDismiss: () => void;
  /** The look being edited — the sheet's draft seeds from its server truth. */
  look: LookApiItem;
  /** Persist the draft through the canonical PATCH path; resolves with the
   *  honest outcome. Never throws (the action layer owns honest outcomes). */
  onSave: (draft: LookEditDraft) => Promise<LookEditSaveOutcome>;
}

const seedFromLook = (look: LookApiItem): LookEditDraft => ({
  title: look.title,
  caption: look.caption,
  // An archived look is not re-offered as a status here — the sheet's
  // status control is the draft↔published pair; archived looks are reached
  // through the creator's catalogue, not this sheet.
  visibility: look.visibility,
  status: look.status === 'draft' ? 'draft' : 'published',
});

const VISIBILITY_OPTIONS: Array<{ value: LookEditDraft['visibility']; labelKey: string; hintKey: string }> = [
  { value: 'public', labelKey: 'edit.visibilityPublic', hintKey: 'edit.publicHint' },
  { value: 'followers', labelKey: 'edit.visibilityFollowers', hintKey: 'edit.followersHint' },
  { value: 'private', labelKey: 'edit.visibilityPrivate', hintKey: 'edit.privateHint' },
];

const STATUS_OPTIONS: Array<{ value: LookEditDraft['status']; labelKey: string; hintKey: string }> = [
  { value: 'published', labelKey: 'edit.statusPublished', hintKey: 'edit.publishedHint' },
  { value: 'draft', labelKey: 'edit.statusDraft', hintKey: 'edit.draftHint' },
];

export function LookEditSheet({ visible, onDismiss, look, onSave }: LookEditSheetProps) {
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  const { t } = useAppTranslation('looks');
  const [draft, setDraft] = useState<LookEditDraft>(() => seedFromLook(look));
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<'rejected' | 'unconfirmed' | null>(null);

  // Re-seed from server truth each time the sheet OPENS — an edit that
  // landed elsewhere must not overwrite what the user is typing; the save
  // diffs against this seed, so the seed IS the server truth at open time.
  useEffect(() => {
    if (visible) {
      setDraft(seedFromLook(look));
      setFailure(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const dirty =
    draft.title !== look.title ||
    draft.caption !== look.caption ||
    draft.visibility !== look.visibility ||
    draft.status !== (look.status === 'draft' ? 'draft' : 'published');

  const canSave = dirty && !saving;

  const handleSave = useCallback(async () => {
    if (!canSave) return;
    setSaving(true);
    setFailure(null);
    let outcome: LookEditSaveOutcome;
    try {
      outcome = await onSave(draft);
    } catch {
      outcome = 'rejected';
    }
    setSaving(false);
    if (outcome === 'saved') {
      onDismiss();
    } else {
      haptic.error();
      setFailure(outcome);
    }
  }, [canSave, draft, onSave, onDismiss, haptic]);

  const styles = useMemo(() => createStyles(colors), [colors]);

  const renderSegmentRow = <T extends string>(
    options: Array<{ value: T; labelKey: string; hintKey: string }>,
    selected: T,
    onSelect: (value: T) => void,
    activeHintKey: string,
  ) => (
    <>
      <View style={styles.segmentRow}>
        {options.map((option) => {
          const isSelected = selected === option.value;
          return (
            <Pressable
              key={option.value}
              style={[styles.segment, isSelected && styles.segmentSelected]}
              onPress={() => {
                if (selected === option.value) return;
                haptic.selection();
                onSelect(option.value);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: isSelected }}
              accessibilityLabel={t(option.labelKey)}
            >
              <Text style={[styles.segmentText, isSelected && styles.segmentTextSelected]}>
                {t(option.labelKey)}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={styles.hint}>{t(activeHintKey)}</Text>
    </>
  );

  return (
    <FormSheet
      visible={visible}
      onDismiss={onDismiss}
      title={t('edit.title')}
      leftAction={{ label: t('common:buttons.cancel'), onPress: onDismiss }}
      rightAction={{
        label: saving ? t('edit.saving') : t('common:buttons.save'),
        onPress: () => void handleSave(),
        disabled: !canSave,
      }}
      snapPoint={0.6}
    >
      <View style={styles.body}>
        <Text style={styles.fieldLabel}>{t('edit.titleLabel')}</Text>
        <TextInput
          style={styles.input}
          value={draft.title}
          onChangeText={(title) => setDraft((prev) => ({ ...prev, title }))}
          placeholder={t('edit.titlePlaceholder')}
          placeholderTextColor={colors.textMuted}
          maxLength={120}
          autoCorrect={false}
          accessibilityLabel={t('edit.titleLabel')}
        />

        <Text style={styles.fieldLabel}>{t('edit.captionLabel')}</Text>
        <TextInput
          style={[styles.input, styles.captionInput]}
          value={draft.caption}
          onChangeText={(caption) => setDraft((prev) => ({ ...prev, caption }))}
          placeholder={t('edit.captionPlaceholder')}
          placeholderTextColor={colors.textMuted}
          maxLength={2200}
          multiline
          accessibilityLabel={t('edit.captionLabel')}
        />

        <Text style={styles.fieldLabel}>{t('edit.visibilityLabel')}</Text>
        {renderSegmentRow(
          VISIBILITY_OPTIONS,
          draft.visibility,
          (visibility) => setDraft((prev) => ({ ...prev, visibility })),
          VISIBILITY_OPTIONS.find((o) => o.value === draft.visibility)?.hintKey ?? 'edit.publicHint',
        )}

        <Text style={styles.fieldLabel}>{t('edit.statusLabel')}</Text>
        {renderSegmentRow(
          STATUS_OPTIONS,
          draft.status,
          (status) => setDraft((prev) => ({ ...prev, status })),
          STATUS_OPTIONS.find((o) => o.value === draft.status)?.hintKey ?? 'edit.publishedHint',
        )}

        {failure === 'rejected' ? (
          <Text style={styles.saveError}>{t('edit.saveFailed')}</Text>
        ) : null}
        {failure === 'unconfirmed' ? (
          <Text style={styles.saveUnconfirmed}>{t('edit.saveUnconfirmed')}</Text>
        ) : null}
      </View>
    </FormSheet>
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
    // The form-field grammar shared with the moodboard settings sheet:
    // filled field, one radius, body type — the input boundary IS the
    // containment. The box is the 48pt row (Control.row).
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
    captionInput: {
      minHeight: Control.row * 2,
      textAlignVertical: 'top' },
    // Segment pair: one hairline boundary around the options — a form
    // control boundary, not decoration. Selection is fill + weight, not
    // color alone.
    segmentRow: {
      flexDirection: 'row',
      borderRadius: Radius.md,
      borderWidth: Stroke.hairline,
      borderColor: colors.borderSubtle,
      overflow: 'hidden' },
    segment: {
      flex: 1,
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
    hint: {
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
    // The unknown-outcome row (§37.7): a dropped response is unverified,
    // not failed — the warning foreground says exactly that.
    saveUnconfirmed: {
      marginTop: Space.xs,
      fontFamily: FontFamily.regular,
      fontSize: TypographyV2.meta.size,
      color: colors.warningText } });
