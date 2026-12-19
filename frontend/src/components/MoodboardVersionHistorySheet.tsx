import React, { useState, useCallback, useEffect, useMemo } from 'react';
import { View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import { AppIcon } from './common/AppIcon';
import { FormSheet } from './sheets/FormSheet';
import { AnimatedPressable } from './AnimatedPressable';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { Space, Radius, FontFamily, Control } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { useHaptic } from '../hooks/useHaptic';
import {
  createMoodboardVersion,
  fetchMoodboardVersions,
  restoreMoodboardVersion,
  pinMoodboardVersion,
  type MoodboardVersion } from '../services/moodboardApi';
import { formatShortDateTime } from '../utils/dateFormat';
import { ConfirmationSheet } from './ConfirmationSheet';
import { IconSize } from '../theme/iconTokens';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { namespaceT } from '../i18n/i18n';

export interface MoodboardVersionHistorySheetProps {
  visible: boolean;
  onDismiss: () => void;
  moodboardId: string;
  isOwner: boolean;
  /** Owner/editor may checkpoint the board (the server's version create is
   *  owner/editor-gated) — the Save-version action is not offered to anyone
   *  who could only fail it (§13). */
  canSaveVersion?: boolean;
  onRestored: () => void;
}

/** The server's version-source vocabulary, localised. A version's source is
 *  metadata the row shows — 'manual' (the user checkpointed), 'auto' (a
 *  milestone checkpoint: first publish, pre-restore), 'restore' (the state a
 *  restore landed). */
const sourceLabelKey = (source: MoodboardVersion['source']) =>
  source === 'auto' ? 'sheets.sourceAuto'
  : source === 'restore' ? 'sheets.sourceRestore'
  : 'sheets.sourceManual';

export function MoodboardVersionHistorySheet({
  visible, onDismiss, moodboardId, isOwner, canSaveVersion, onRestored }: MoodboardVersionHistorySheetProps) {
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { t } = useAppTranslation('moodboard');

  const [versions, setVersions] = useState<MoodboardVersion[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [savingVersion, setSavingVersion] = useState(false);
  const [saveVersionError, setSaveVersionError] = useState<string | null>(null);
  const [confirmSheet, setConfirmSheet] = useState<{
    visible: boolean;
    title: string;
    message: string;
    confirmLabel?: string;
    variant?: 'default' | 'danger';
    onConfirm: () => void;
  }>({ visible: false, title: '', message: '', onConfirm: () => {} });

  // The error copy is resolved per use through the catalogue (the
  // mutations hook's pattern) rather than captured from the translation
  // hook — the callback's identity must not chase the hook's, or the
  // open-effect below re-runs every render.
  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      setVersions(await fetchMoodboardVersions(moodboardId));
    } catch {
      setError(namespaceT('moodboard')('sheets.versionsLoadError'));
    } finally {
      setIsLoading(false);
    }
  }, [moodboardId]);

  useEffect(() => {
    if (visible) load();
  }, [visible, load]);

  const sorted = useMemo(() => {
    const byNewest = (a: MoodboardVersion, b: MoodboardVersion) => b.revision - a.revision;
    const pinned = versions.filter((v) => v.isPinned).sort(byNewest);
    const rest = versions.filter((v) => !v.isPinned).sort(byNewest);
    return pinned.concat(rest);
  }, [versions]);

  const currentRevision = useMemo(
    () => versions.reduce((max, v) => Math.max(max, v.revision), 0),
    [versions],
  );

  const handlePin = useCallback(async (version: MoodboardVersion) => {
    haptic.light();
    setBusyId(version.id);
    try {
      await pinMoodboardVersion(moodboardId, version.id, !version.isPinned);
      setVersions((prev) =>
        prev.map((v) => (v.id === version.id ? { ...v, isPinned: !v.isPinned } : v)),
      );
    } catch {
      setConfirmSheet({
        visible: true,
        title: t('sheets.pinUpdateFailed'),
        message: '',
        confirmLabel: t('sheets.ok'),
        variant: 'default',
        onConfirm: () => {} });
    } finally {
      setBusyId(null);
    }
  }, [haptic, moodboardId, t]);

  const handleRestore = useCallback((version: MoodboardVersion) => {
    haptic.medium();
    setConfirmSheet({
      visible: true,
      title: t('sheets.restoreVersionTitle'),
      message: t('sheets.restoreMessage', { revision: version.revision }),
      confirmLabel: t('sheets.restore'),
      variant: 'default',
      onConfirm: async () => {
        setBusyId(version.id);
        try {
          await restoreMoodboardVersion(moodboardId, version.id);
          await load();
          onRestored();
        } catch {
          setError('Restore failed. Try again.');
        } finally {
          setBusyId(null);
        }
      } });
  }, [haptic, moodboardId, load, onRestored, t]);

  // ── Save version (wave 87) ──
  // The one manual checkpoint affordance. It snapshots the board's SERVER
  // state — an unsaved settings draft is not in the database, so the version
  // tells the truth about what exists. The refreshed list is the feedback
  // (S1): the new row appears at the top; nothing else celebrates.
  const handleSaveVersion = useCallback(async () => {
    if (savingVersion) return;
    haptic.light();
    setSavingVersion(true);
    setSaveVersionError(null);
    try {
      await createMoodboardVersion(moodboardId);
      await load();
    } catch {
      setSaveVersionError(t('sheets.saveVersionFailed'));
    } finally {
      setSavingVersion(false);
    }
  }, [savingVersion, haptic, moodboardId, load, t]);

  const renderRow = (version: MoodboardVersion, index: number) => {
    const isCurrent = version.revision === currentRevision;
    const isBusy = busyId === version.id;
    return (
      <View key={version.id} style={[styles.row, version.isPinned && styles.rowPinned, index > 0 && styles.rowSeparator]}>
        <View style={styles.rowMain}>
          <View style={styles.rowHeader}>
            <Text style={styles.revision}>r{version.revision}</Text>
            <Text style={styles.label} numberOfLines={1}>{version.label?.trim() || t('sheets.untitled')}</Text>
            <Text style={styles.source}>{t(sourceLabelKey(version.source))}</Text>
          </View>
          <View style={styles.rowMeta}>
            <Text style={styles.timestamp}>{formatShortDateTime(version.createdAt)}</Text>
            {version.createdByName ? <Text style={styles.createdBy} numberOfLines={1}>{version.createdByName}</Text> : null}
          </View>
        </View>

        {isOwner && (
          <View style={styles.rowActions}>
            <AnimatedPressable
              style={styles.iconButton}
              onPress={() => handlePin(version)}
              disabled={isBusy}
              hapticFeedback="light"
              accessibilityLabel={version.isPinned ? t('sheets.unpinVersion') : t('sheets.pinVersion')}
            >
              <AppIcon
                name="pin"
                focused={version.isPinned}
                size={IconSize.compact}
                color={version.isPinned ? colors.brand : colors.textMuted}
                accessible={false}
              />
            </AnimatedPressable>
            {!isCurrent && (
              <AnimatedPressable
                style={styles.restoreButton}
                onPress={() => handleRestore(version)}
                disabled={isBusy}
                hapticFeedback="medium"
                accessibilityLabel={t('sheets.restoreRevisionA11y', { revision: version.revision })}
              >
                {isBusy ? (
                  <ActivityIndicator size="small" color={colors.brand} />
                ) : (
                  <Text style={styles.restoreText}>{t('sheets.restore')}</Text>
                )}
              </AnimatedPressable>
            )}
          </View>
        )}
      </View>
    );
  };

  let content: React.ReactNode;
  if (isLoading && versions.length === 0) {
    content = (
      <View style={styles.stateWrap}>
        <ActivityIndicator size="small" color={colors.brand} />
      </View>
    );
  } else if (error && versions.length === 0) {
    content = (
      <View style={styles.stateWrap}>
        <Text style={styles.stateText}>{error}</Text>
        <AnimatedPressable style={styles.retryButton} onPress={load} hapticFeedback="light">
          <Text style={styles.retryText}>{t('sheets.retry')}</Text>
        </AnimatedPressable>
      </View>
    );
  } else if (versions.length === 0) {
    content = (
      <View style={styles.stateWrap}>
        <Text style={styles.stateText}>{t('sheets.noVersions')}</Text>
      </View>
    );
  } else {
    content = <View style={styles.list}>{sorted.map(renderRow)}</View>;
  }

  return (
    <>
      <FormSheet
        visible={visible}
        onDismiss={onDismiss}
        title={t('sheets.versions')}
        snapPoint={0.7}
        rightAction={
          canSaveVersion
            ? {
                label: savingVersion ? t('sheets.saveVersionBusy') : t('sheets.saveVersion'),
                onPress: () => void handleSaveVersion(),
                disabled: savingVersion,
              }
            : undefined
        }
      >
        {saveVersionError ? (
          <Text style={styles.saveVersionError}>{saveVersionError}</Text>
        ) : null}
        {content}
      </FormSheet>
      <ConfirmationSheet
        visible={confirmSheet.visible}
        onDismiss={() => setConfirmSheet((s) => ({ ...s, visible: false }))}
        title={confirmSheet.title}
        message={confirmSheet.message}
        confirmLabel={confirmSheet.confirmLabel ?? t('sheets.confirm')}
        variant={confirmSheet.variant ?? 'default'}
        onConfirm={() => { confirmSheet.onConfirm(); setConfirmSheet((s) => ({ ...s, visible: false })); }}
      />
    </>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    list: { paddingBottom: Space.lg },
    row: {
      flexDirection: 'row', alignItems: 'center',
      paddingVertical: Space.md, paddingHorizontal: Space.xs },
    rowPinned: { backgroundColor: colors.brandSubtle, borderRadius: Radius.sm },
    rowSeparator: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.borderSubtle },
    rowMain: { flex: 1, marginRight: Space.sm },
    rowHeader: { flexDirection: 'row', alignItems: 'baseline', gap: Space.sm },
    revision: {
      fontFamily: FontFamily.semibold,
      fontSize: TypographyV2.numericMeta.size, lineHeight: TypographyV2.numericMeta.lineHeight,
      color: colors.brand },
    label: {
      flexShrink: 1, fontFamily: FontFamily.semibold,
      fontSize: TypographyV2.bodyStrong.size, lineHeight: TypographyV2.bodyStrong.lineHeight,
      color: colors.textPrimary },
    source: {
      fontFamily: FontFamily.medium,
      fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight,
      color: colors.textMuted },
    rowMeta: { flexDirection: 'row', alignItems: 'baseline', gap: Space.sm, marginTop: Space.xxs },
    timestamp: {
      fontFamily: FontFamily.regular,
      fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight,
      color: colors.textMuted },
    createdBy: {
      flexShrink: 1, fontFamily: FontFamily.regular,
      fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight,
      color: colors.textSecondary },
    rowActions: { flexDirection: 'row', alignItems: 'center', gap: Space.xs },
    iconButton: {
      width: Control.hit, height: Control.hit, borderRadius: Radius.sm,
      alignItems: 'center', justifyContent: 'center' },
    // Restore is this sheet's commit action; 32pt put it under the floor every other
    // creator control now clears. minHeight, not height, so the label can grow.
    restoreButton: {
      minHeight: Control.hit, paddingHorizontal: Space.sm, borderRadius: Radius.md,
      alignItems: 'center', justifyContent: 'center',
      backgroundColor: colors.brandSubtle },
    restoreText: { fontFamily: FontFamily.semibold, fontSize: TypographyV2.meta.size, color: colors.brand },
    stateWrap: {
      alignItems: 'center', justifyContent: 'center',
      paddingVertical: Space.xl, paddingHorizontal: Space.md },
    stateText: {
      fontFamily: FontFamily.regular,
      fontSize: TypographyV2.body.size, lineHeight: TypographyV2.body.lineHeight,
      color: colors.textSecondary, textAlign: 'center' },
    retryButton: {
      marginTop: Space.md, paddingHorizontal: Space.md, minHeight: Control.hit,
      borderRadius: Radius.md, alignItems: 'center', justifyContent: 'center',
      backgroundColor: colors.brandSubtle },
    retryText: { fontFamily: FontFamily.semibold, fontSize: TypographyV2.meta.size, color: colors.brand },
    // Inline failure line for the Save-version action — same grammar as the
    // sheet's load-error state: one quiet line, text-tier danger ink.
    saveVersionError: {
      paddingHorizontal: Space.xs,
      paddingBottom: Space.sm,
      fontFamily: FontFamily.regular,
      fontSize: TypographyV2.meta.size,
      color: colors.dangerText } });
