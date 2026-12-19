/**
 * MoodboardTrashSheet — the owner's trashed boards and their way back.
 *
 * Opened from the home screen's Trash action. Lists the boards the owner
 * soft-deleted (the server's trash view is owner-only — members never see
 * the owner's trash) with one restrained action per row: Restore. Delete
 * itself lives in the board's settings sheet; this surface exists only to
 * un-delete.
 *
 * Truthful states (AGENTS.md §14): loading, load-error with retry, empty
 * ("No boards in trash"), and a per-row busy state while the restore runs.
 * A failed restore states itself on the row and leaves the board in the
 * list — nothing is claimed that the server did not confirm. After a
 * successful restore the row leaves the list and the caller re-reads the
 * home lists so the board reappears where it belongs.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, ImageStyle } from 'react-native';
import { FormSheet } from './sheets/FormSheet';
import { AnimatedPressable } from './AnimatedPressable';
import { CachedImage } from './CachedImage';
import { AppIcon } from './common/AppIcon';
import { IconSize } from '../theme/iconTokens';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { Space, Radius, FontFamily, Control } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { useHaptic } from '../hooks/useHaptic';
import { useToast } from '../context/ToastContext';
import {
  fetchTrashedMoodboards,
  restoreMoodboard,
  type Moodboard } from '../services/moodboardApi';
import { formatRelativeTime } from './moodboard/relativeTime';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { namespaceT } from '../i18n/i18n';

export interface MoodboardTrashSheetProps {
  visible: boolean;
  onDismiss: () => void;
  /** Fired after a board was restored — the caller re-reads its lists so
   *  the board reappears in "Your moodboards". */
  onRestored: () => void;
}

export function MoodboardTrashSheet({ visible, onDismiss, onRestored }: MoodboardTrashSheetProps) {
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  const { show } = useToast();
  const { t } = useAppTranslation('moodboard');
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [boards, setBoards] = useState<Moodboard[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [restoreErrorId, setRestoreErrorId] = useState<string | null>(null);

  // The error copy is resolved per use through the catalogue (the
  // mutations hook's pattern) rather than captured from the translation
  // hook — the callback's identity must not chase the hook's, or the
  // open-effect below re-runs every render.
  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      setBoards(await fetchTrashedMoodboards());
    } catch {
      setError(namespaceT('moodboard')('home.trashLoadError'));
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Read on open — the trash is a destination, not a live surface; it does
  // not need to poll while the sheet sits closed.
  useEffect(() => {
    if (visible) void load();
  }, [visible, load]);

  const handleRestore = useCallback(async (board: Moodboard) => {
    if (busyId) return;
    haptic.medium();
    setBusyId(board.id);
    setRestoreErrorId(null);
    try {
      await restoreMoodboard(board.id);
      // The row leaves the list; the caller re-reads the home lists.
      setBoards((prev) => prev.filter((b) => b.id !== board.id));
      show(t('home.trashRestored', { title: board.title }), 'success');
      onRestored();
    } catch {
      // Honest failure: the board stays in the list, the row says so.
      haptic.error();
      setRestoreErrorId(board.id);
    } finally {
      setBusyId(null);
    }
  }, [busyId, haptic, show, t, onRestored]);

  const renderRow = (board: Moodboard) => {
    const isBusy = busyId === board.id;
    const thumbUri = board.coverImage || board.items[0]?.imageUri || '';
    return (
      <View key={board.id} style={styles.row}>
        <View style={styles.thumbWrap}>
          {thumbUri ? (
            <CachedImage
              uri={thumbUri}
              style={styles.thumb}
              contentFit="cover"
              priority="normal"
              blurhash={board.items[0]?.blurhash ?? undefined}
              accessible={false}
            />
          ) : (
            <View style={[styles.thumb, styles.thumbEmpty]}>
              <AppIcon name="images" size={IconSize.sm} color={colors.textMuted} accessible={false} />
            </View>
          )}
        </View>
        <View style={styles.rowMain}>
          <Text style={styles.rowTitle} numberOfLines={1}>{board.title}</Text>
          <Text style={styles.rowMeta} numberOfLines={1}>
            {board.updatedAt ? formatRelativeTime(board.updatedAt, t) : ''}
          </Text>
          {restoreErrorId === board.id ? (
            <Text style={styles.rowError}>{t('home.trashRestoreFailed')}</Text>
          ) : null}
        </View>
        <AnimatedPressable
          style={styles.restoreButton}
          onPress={() => void handleRestore(board)}
          disabled={isBusy || Boolean(busyId)}
          hapticFeedback="light"
          accessibilityRole="button"
          accessibilityLabel={t('home.trashRestoreA11y', { title: board.title })}
        >
          {isBusy ? (
            <ActivityIndicator size="small" color={colors.brand} />
          ) : (
            <Text style={styles.restoreText}>{t('home.trashRestore')}</Text>
          )}
        </AnimatedPressable>
      </View>
    );
  };

  let content: React.ReactNode;
  if (isLoading && boards.length === 0) {
    content = (
      <View style={styles.stateWrap}>
        <ActivityIndicator size="small" color={colors.brand} />
      </View>
    );
  } else if (error && boards.length === 0) {
    content = (
      <View style={styles.stateWrap}>
        <Text style={styles.stateText}>{error}</Text>
        <AnimatedPressable
          style={styles.retryButton}
          onPress={() => void load()}
          hapticFeedback="light"
          accessibilityRole="button"
          accessibilityLabel={t('common:buttons.retry')}
        >
          <Text style={styles.retryText}>{t('common:buttons.retry')}</Text>
        </AnimatedPressable>
      </View>
    );
  } else if (boards.length === 0) {
    content = (
      <View style={styles.stateWrap}>
        <Text style={styles.stateText}>{t('home.trashEmpty')}</Text>
      </View>
    );
  } else {
    content = <View style={styles.list}>{boards.map(renderRow)}</View>;
  }

  return (
    <FormSheet
      visible={visible}
      onDismiss={onDismiss}
      title={t('home.trash')}
      snapPoint={0.6}
    >
      {content}
    </FormSheet>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    list: { paddingBottom: Space.lg },
    row: {
      flexDirection: 'row', alignItems: 'center',
      paddingVertical: Space.sm, paddingHorizontal: Space.xs,
      gap: Space.sm },
    thumbWrap: {
      width: 44, height: 44, borderRadius: Radius.md, overflow: 'hidden',
      backgroundColor: colors.surfaceAlt },
    thumb: { width: '100%', height: '100%' } as ImageStyle,
    thumbEmpty: { alignItems: 'center', justifyContent: 'center' },
    rowMain: { flex: 1, gap: Space.xxs },
    rowTitle: {
      fontFamily: FontFamily.semibold,
      fontSize: TypographyV2.bodyStrong.size, lineHeight: TypographyV2.bodyStrong.lineHeight,
      color: colors.textPrimary },
    rowMeta: {
      fontFamily: FontFamily.regular,
      fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight,
      color: colors.textMuted },
    rowError: {
      fontFamily: FontFamily.regular,
      fontSize: TypographyV2.meta.size,
      color: colors.dangerText },
    // The version-history sheet's restore grammar — one action family for
    // "put this thing back" across the moodboard sheets.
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
    retryText: { fontFamily: FontFamily.semibold, fontSize: TypographyV2.meta.size, color: colors.brand } });