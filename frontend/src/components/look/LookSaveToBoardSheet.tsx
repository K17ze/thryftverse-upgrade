/**
 * LookSaveToBoardSheet — the compact board picker behind "Save to board".
 *
 * Before this surface, a saved look reached a moodboard only by entering the
 * board editor and using its picker's Saved lane — a detour no one discovers.
 * This is the direct path: open the picker from the look, tap a board, the
 * look lands on that board's canvas.
 *
 * The write goes through the canonical op path (wave 83's unification): one
 * `item.add` operation with a client-minted operation id, submitted to
 * POST /moodboards/:id/operations — the same endpoint, the same trust
 * boundary and the same realtime emission as an add from inside the editor.
 * The payload's display fields are hints; the server re-resolves the look
 * through the visibility policy (resolveItemSource) and never trusts them.
 *
 * Restraint: a compact sheet — the user's boards, one "New board" row, no
 * search, no settings. The board's own editor remains the place to arrange
 * what was saved.
 *
 * Honest outcomes (§11, §37.7): applied/duplicate close the sheet with the
 * saved-to confirmation carrying a "View board" action — the confirmation is
 * the entry into the board (Pinterest turns the saved acknowledgement into a
 * navigable affordance, not a passive toast); a conflict re-reads the board's
 * revision and retries ONCE with the same operation id (the endpoint's
 * idempotency makes the retry safe whether the first attempt rolled back or
 * committed); forbidden and network failures state themselves and leave the
 * sheet open.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, ImageStyle } from 'react-native';
import { FormSheet } from '../sheets/FormSheet';
import { AnimatedPressable } from '../AnimatedPressable';
import { CachedImage } from '../CachedImage';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, FontFamily, Control } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useHaptic } from '../../hooks/useHaptic';
import { useToast } from '../../context/ToastContext';
import { createStableId } from '../../utils/createStableId';
import {
  createMoodboard,
  fetchMoodboardByCreationKey,
  fetchMoodboardDetail,
  fetchMoodboards,
  submitMoodboardOperation,
  type Moodboard,
  type MoodboardItem } from '../../services/moodboardApi';
import { itemAddPayload } from '../moodboard/moodboardHistory';
import type { LookApiItem } from '../../services/looksApi';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { namespaceT } from '../../i18n/i18n';

export interface LookSaveToBoardSheetProps {
  visible: boolean;
  onDismiss: () => void;
  /** The look being saved. */
  look: LookApiItem;
  /** Opens the board that was just saved — the saved confirmation's "View
   *  board" action. The screen supplies the navigation (the board editor at
   *  the saved board's id); the sheet stays a picker and owns no router. */
  onViewBoard: (board: Moodboard) => void;
}

/** The theme a picker-created board starts on — the editor's default, so a
 *  board born here reads like one born in the editor. */
const NEW_BOARD_THEME = 'theme-linen';

export function LookSaveToBoardSheet({ visible, onDismiss, look, onViewBoard }: LookSaveToBoardSheetProps) {
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  const { show } = useToast();
  const { t } = useAppTranslation('moodboard');
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [boards, setBoards] = useState<Moodboard[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyBoardId, setBusyBoardId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  // The create-new intent's key, held while its outcome is unresolved so an
  // immediate retry reuses it instead of minting a second board.
  const createKeyRef = React.useRef<string | null>(null);

  // The error copy is resolved per use through the catalogue (the
  // mutations hook's pattern) rather than captured from the translation
  // hook — the callback's identity must not chase the hook's, or the
  // open-effect below re-runs every render.
  const load = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      setBoards(await fetchMoodboards());
    } catch {
      setLoadError(namespaceT('moodboard')('saveToBoard.loadError'));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (visible) void load();
  }, [visible, load]);

  // ── The save write ──
  // One item.add op for the look. The optimistic tile fields mirror the
  // editor's look-pin add; the server re-resolves the look and replaces them
  // with verified values.
  //
  // The op key is held per board while its outcome is unresolved: a re-tap
  // after a dropped response reuses the key, so the endpoint's idempotency
  // replays the original add instead of placing the look twice. A definitive
  // outcome (applied / duplicate / forbidden / answered conflict) releases
  // the key; a network failure keeps it.
  const pendingOpKeyRef = React.useRef<Map<string, string>>(new Map());
  const saveLookToBoard = useCallback(
    async (board: Moodboard): Promise<boolean> => {
      const aspectRatio = look.coverAspectRatio
        ?? (look.mediaWidth && look.mediaHeight && look.mediaHeight > 0
          ? look.mediaWidth / look.mediaHeight
          : 1);
      const item: MoodboardItem = {
        id: createStableId('item'),
        sourceType: 'look',
        listingId: '',
        sourceLookId: look.id,
        mediaAssetId: look.mediaAssetId ?? null,
        // Video looks serve m3u8 in mediaUrl — the poster frame is the tile.
        imageUri: look.posterUrl ?? look.mediaUrl,
        videoUri: look.mediaType === 'video' ? look.mediaUrl : '',
        mediaType: look.mediaType ?? 'image',
        title: look.title,
        caption: '',
        price: 0,
        aspectRatio,
        position: { x: 0.5, y: 0.5, scale: 1, rotation: 0 },
        addedAt: new Date().toISOString(),
        isDemo: false,
        revision: 0,
      };
      const payload = itemAddPayload(item);

      setBusyBoardId(board.id);
      try {
        let clientOperationId = pendingOpKeyRef.current.get(board.id);
        if (!clientOperationId) {
          clientOperationId = createStableId('save');
          pendingOpKeyRef.current.set(board.id, clientOperationId);
        }
        let response = await submitMoodboardOperation(board.id, {
          clientOperationId,
          baseRevision: board.revision,
          type: 'item.add',
          payload,
        });

        // Conflict: the board moved since the list loaded. Re-read its
        // revision and retry ONCE with the SAME operation id — the endpoint's
        // idempotency makes the retry safe whether the first attempt rolled
        // back (the key is free) or committed (the key replays).
        if (response.outcome === 'conflict') {
          const fresh = await fetchMoodboardDetail(board.id);
          if (!fresh) {
            pendingOpKeyRef.current.delete(board.id);
            show(t('saveToBoard.saveFailed'), 'error');
            return false;
          }
          response = await submitMoodboardOperation(board.id, {
            clientOperationId,
            baseRevision: fresh.revision,
            type: 'item.add',
            payload,
          });
        }

        if (response.outcome === 'applied' || response.outcome === 'duplicate') {
          pendingOpKeyRef.current.delete(board.id);
          haptic.patterns.save();
          // The saved confirmation carries the board as its action — the
          // toast's one-action grammar (ToastContext): tapping "View board"
          // runs the navigation and dismisses the toast, so the
          // acknowledgement is the entry into the board, not a dead end.
          show(t('saveToBoard.saved', { title: board.title }), 'success', {
            action: {
              label: t('saveToBoard.viewBoard'),
              onPress: () => onViewBoard(board),
            },
          });
          onDismiss();
          return true;
        }
        // Forbidden and a second conflict are answered outcomes — the intent
        // is definitively not pending; release the key.
        pendingOpKeyRef.current.delete(board.id);
        if (response.outcome === 'forbidden') {
          show(t('saveToBoard.forbidden'), 'error');
        } else {
          show(t('saveToBoard.saveFailed'), 'error');
        }
        return false;
      } catch {
        // Unresolved outcome — the request may have committed. Keep the key;
        // a re-tap retries safely instead of duplicating the item.
        show(t('saveToBoard.saveFailed'), 'error');
        return false;
      } finally {
        setBusyBoardId(null);
      }
    },
    [look, show, haptic, onDismiss, onViewBoard, t],
  );

  // ── New board ──
  // Creates the board through the same creation grammar the editor uses (a
  // creation key so a dropped response replays instead of minting a second
  // board), then saves the look into it.
  const handleCreateBoard = useCallback(async () => {
    if (creating) return;
    haptic.light();
    setCreating(true);
    setCreateError(null);
    try {
      if (!createKeyRef.current) {
        createKeyRef.current = createStableId('mbcreate');
      }
      let board: Moodboard | null = null;
      try {
        board = await createMoodboard(t('hooks.untitled'), NEW_BOARD_THEME, {
          creationKey: createKeyRef.current,
        });
      } catch {
        // The create may have committed while its response was lost — the
        // key resolves the orphan instead of minting a duplicate.
        board = await fetchMoodboardByCreationKey(createKeyRef.current).catch(() => null);
      }
      if (!board) {
        createKeyRef.current = null;
        setCreateError(t('saveToBoard.createFailed'));
        return;
      }
      const saved = await saveLookToBoard(board);
      if (saved) {
        createKeyRef.current = null;
        // The new board belongs to the list next time it opens.
        setBoards((prev) => [board as Moodboard, ...prev]);
      }
    } catch {
      createKeyRef.current = null;
      setCreateError(t('saveToBoard.createFailed'));
    } finally {
      setCreating(false);
    }
  }, [creating, haptic, t, saveLookToBoard]);

  const renderBoardRow = (board: Moodboard) => {
    const isBusy = busyBoardId === board.id;
    const thumbUri = board.coverImage || board.items[0]?.imageUri || '';
    return (
      <AnimatedPressable
        key={board.id}
        style={styles.row}
        onPress={() => void saveLookToBoard(board)}
        disabled={Boolean(busyBoardId) || creating}
        activeOpacity={0.85}
        scaleValue={0.98}
        hapticFeedback="light"
        accessibilityRole="button"
        accessibilityLabel={t('saveToBoard.boardA11y', { title: board.title })}
        accessibilityHint={t('saveToBoard.boardHint')}
      >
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
            {t('sheets.itemCount', { count: board.items.length })}
          </Text>
        </View>
        {isBusy ? <ActivityIndicator size="small" color={colors.brand} /> : null}
      </AnimatedPressable>
    );
  };

  let content: React.ReactNode;
  if (isLoading && boards.length === 0) {
    content = (
      <View style={styles.stateWrap}>
        <ActivityIndicator size="small" color={colors.brand} />
      </View>
    );
  } else if (loadError && boards.length === 0) {
    content = (
      <View style={styles.stateWrap}>
        <Text style={styles.stateText}>{loadError}</Text>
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
  } else {
    content = (
      <View style={styles.list}>
        {/* New board — the picker's create path, above the existing boards. */}
        <AnimatedPressable
          style={styles.row}
          onPress={() => void handleCreateBoard()}
          disabled={creating || Boolean(busyBoardId)}
          activeOpacity={0.85}
          scaleValue={0.98}
          hapticFeedback="light"
          accessibilityRole="button"
          accessibilityLabel={t('saveToBoard.newBoard')}
        >
          <View style={styles.thumbWrap}>
            <View style={[styles.thumb, styles.newBoardThumb]}>
              {creating ? (
                <ActivityIndicator size="small" color={colors.brand} />
              ) : (
                <AppIcon name="plus" size={IconSize.sm} color={colors.brand} accessible={false} />
              )}
            </View>
          </View>
          <View style={styles.rowMain}>
            <Text style={[styles.rowTitle, styles.newBoardTitle]}>{t('saveToBoard.newBoard')}</Text>
          </View>
        </AnimatedPressable>
        {createError ? <Text style={styles.createError}>{createError}</Text> : null}
        {boards.length === 0 ? (
          <View style={styles.emptyWrap}>
            <Text style={styles.stateText}>{t('saveToBoard.empty')}</Text>
          </View>
        ) : (
          boards.map(renderBoardRow)
        )}
      </View>
    );
  }

  return (
    <FormSheet
      visible={visible}
      onDismiss={onDismiss}
      title={t('saveToBoard.title')}
      snapPoint={0.5}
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
    newBoardThumb: {
      alignItems: 'center', justifyContent: 'center',
      backgroundColor: colors.brandSubtle },
    newBoardTitle: { color: colors.brand },
    rowMain: { flex: 1, gap: Space.xxs },
    rowTitle: {
      fontFamily: FontFamily.semibold,
      fontSize: TypographyV2.bodyStrong.size, lineHeight: TypographyV2.bodyStrong.lineHeight,
      color: colors.textPrimary },
    rowMeta: {
      fontFamily: FontFamily.regular,
      fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight,
      color: colors.textMuted },
    createError: {
      paddingHorizontal: Space.xs,
      paddingBottom: Space.sm,
      fontFamily: FontFamily.regular,
      fontSize: TypographyV2.meta.size,
      color: colors.dangerText },
    emptyWrap: {
      alignItems: 'center', justifyContent: 'center',
      paddingVertical: Space.lg, paddingHorizontal: Space.md },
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