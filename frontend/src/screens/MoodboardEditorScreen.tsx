/**
 * MoodboardEditorScreen — creative composition surface
 *
 * The editor is the authoring surface for a Thryftverse Moodboard: a themed
 * canvas where users arrange marketplace listings into an editorial collage.
 *
 * Layout:
 *  - Canvas (top ~70% of screen) — themed background with pan/pinch/rotate items
 *  - Bottom panel (~30%) — item picker rail; tap to add to canvas center
 *  - Selected item shows delete + layer-order controls
 *
 * Truthful UI (AGENTS.md §11):
 *  Every operation flows through the real moodboards API — there is no
 *  in-memory demo path. Sync state is reported honestly via the per-operation
 *  status machine (syncing / synced / conflict / error); an unknown outcome
 *  is never presented as success.
 *
 * Structure:
 *  This file is the orchestrator only. Canvas items, picker tiles, theme
 *  chips, selection controls, and the sync overlay live in
 *  `components/moodboard/`; board state, selection, and mutations live in
 *  the colocated hooks (`useMoodboardBoard`, `useMoodboardSelection`,
 *  `useMoodboardMutations`).
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  StyleSheet,
  useWindowDimensions,
  Pressable,
  LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useAppTheme } from '../theme/ThemeContext';
import { Space, Radius, Stroke, Elevation, Control, PressScale } from '../theme/designTokens';
import { useNavigation } from '@react-navigation/native';
import { NativeStackScreenProps, RootStackParamList, NativeStackNavigationProp } from '../navigation/types';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { HorizontalRail } from '../components/HorizontalRail';
import {
  FlagshipScreen,
  FlagshipHeader,
  FlagshipState } from '../components/flagship';
import { AppIcon } from '../components/common/AppIcon';
import { IconSize } from '../theme/iconTokens';
import { PremiumSkeletonTile } from '../components/flagship/skeleton/PremiumSkeletonTile';
import { OfflineBanner } from '../components/OfflineBanner';
import { MoodboardCollaboratorSheet } from '../components/MoodboardCollaboratorSheet';
import { MoodboardCommentsSheet } from '../components/MoodboardCommentsSheet';
import { MoodboardVersionHistorySheet } from '../components/MoodboardVersionHistorySheet';
import { MoodboardConflictCompareSheet } from '../components/MoodboardConflictCompareSheet';
import { MoodboardSettingsSheet } from '../components/MoodboardSettingsSheet';
import { ConfirmationSheet } from '../components/ConfirmationSheet';
import { useHaptic } from '../hooks/useHaptic';
import { useConnectivity } from '../hooks/useConnectivity';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useToast } from '../context/ToastContext';
import { usePublicProfileQuery } from '../platform/server/usePublicProfileQuery';
import { useFollowMutation } from '../platform/server/useProfileSocialQueries';
import { ShareSheet } from '../components/ShareSheet';
import { buildMoodboardShareUrl } from '../components/share/shareLinks';
import { openProductDetail } from '../platform/product/openProductDetail';
import {
  CanvasItem,
  ThemeChip,
  SelectionControls,
  MultiSelectBadge,
  MoodboardSyncOverlay,
  MoodboardSourcePicker,
  useMoodboardBoard,
  useMoodboardSelection,
  useMoodboardMutations,
  useMoodboardHistory,
  useMoodboardImport,
  PICKER_TILE_SIZE,
  PICKER_TILE_GAP,
  PICKER_TILE_RADIUS } from '../components/moodboard';
import { type Moodboard, type MoodboardItem } from '../services/moodboardApi';
import type { LookApiItem } from '../services/looksApi';
import { useAppTranslation } from '../i18n/useAppTranslation';

type Props = NativeStackScreenProps<RootStackParamList, 'MoodboardEditor'>;

// ── Layout constants ──
const CANVAS_HEIGHT_RATIO = 0.7;

// ── Canvas texture (pinboard dots) ──
// A sparse dot grid pitched at 64pt gives the themed canvas the depth cue of
// a real board: items cast onto a textured plane, not flat colour. The ink is
// the theme's own fontColor at ~12% alpha, so Linen, Noir, Sage and the rest
// each get a texture in their own palette. Pinterest grammar reference:
// board tiles float over a distinct surface with ~2dp hairline seams
// (board_section_inter_item_margin) and a defined board plane.
const CANVAS_DOT_SPACING = 64;
const CANVAS_DOT_SIZE = Space.xxs;
// Hard cap on rendered dots so an unusually tall canvas can't stamp hundreds
// of views into the layout tree.
const CANVAS_DOT_MAX = 160;

/** Alpha-tint a 6-digit hex colour; falls back to the theme token when the
 *  theme supplies a non-hex value (API themes are not guaranteed hex). */
function themeInk(hexColor: string, alphaHex: string, fallback: string): string {
  return /^#[0-9a-f]{6}$/i.test(hexColor) ? `${hexColor}${alphaHex}` : fallback;
}

function CanvasTexture({ width, height, ink }: { width: number; height: number; ink: string }) {
  const dots = React.useMemo(() => {
    if (width <= 0 || height <= 0) return [] as Array<{ x: number; y: number }>;
    const cols = Math.floor(width / CANVAS_DOT_SPACING);
    const rows = Math.floor(height / CANVAS_DOT_SPACING);
    if (cols < 2 || rows < 2 || cols * rows > CANVAS_DOT_MAX) return [];
    const padX = (width - (cols - 1) * CANVAS_DOT_SPACING) / 2;
    const padY = (height - (rows - 1) * CANVAS_DOT_SPACING) / 2;
    const pts: Array<{ x: number; y: number }> = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        pts.push({ x: padX + c * CANVAS_DOT_SPACING, y: padY + r * CANVAS_DOT_SPACING });
      }
    }
    return pts;
  }, [width, height]);
  if (dots.length === 0) return null;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" accessible={false}>
      {dots.map((dot, index) => (
        <View
          key={index}
          style={[
            canvasTextureStyles.dot,
            { left: dot.x, top: dot.y, backgroundColor: ink },
          ]}
        />
      ))}
    </View>
  );
}

const canvasTextureStyles = StyleSheet.create({
  dot: {
    position: 'absolute',
    width: CANVAS_DOT_SIZE,
    height: CANVAS_DOT_SIZE,
    borderRadius: Radius.full,
    // Center the dot on its grid point.
    marginLeft: -CANVAS_DOT_SIZE / 2,
    marginTop: -CANVAS_DOT_SIZE / 2 } });

// ---------------------------------------------------------------------------
// Main screen
// ---------------------------------------------------------------------------
// Props are optional: CreatorStudioShell embeds this screen directly
// (no route/navigation injection), so fall back to the navigator context.
export default function MoodboardEditorScreen({ route, navigation }: Partial<Props>) {
  const contextNavigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const nav = navigation ?? contextNavigation;
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('moodboard');
  const haptic = useHaptic();
  const { isOffline } = useConnectivity();
  const { show } = useToast();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const { width: SCREEN_W, height: SCREEN_H } = useWindowDimensions();
  const CANVAS_HEIGHT = Math.round(SCREEN_H * CANVAS_HEIGHT_RATIO);
  const styles = useStyles();

  const moodboardId = route?.params?.moodboardId;

  // ── Board state, selection, and mutations (extracted feature hooks) ──
  const board = useMoodboardBoard({ moodboardId });
  const selection = useMoodboardSelection();
  const mutations = useMoodboardMutations({ board, selection });
  // Undo/redo — wraps the mutation handlers; each edit records its inverse
  // and replaying it goes through the same op-log sync path.
  const history = useMoodboardHistory({ board, selection, mutations });
  // Media-import job tray (Photos tab) — the committed add goes through the
  // SAME canonical op path as every canvas write (mutations.handleAddImportedMedia:
  // op-log row, realtime event, offline outbox), never the legacy REST route.
  // Offline jobs queue and auto-resume while the editor is mounted
  // (session-scoped — leaving the screen discards the tray rows; a queued
  // op itself is durable in the board's outbox).
  const importController = useMoodboardImport({
    moodboardId: board.moodboard?.id ?? '',
    enabled: board.canEdit,
    commitImportedItem: mutations.handleAddImportedMedia,
    onItemAdded: (item, outcome) => {
      // The inverse is recorded on applied OR durably queued — the same
      // rule as the picker/look adds.
      history.recordAddedItem(item);
      // Reconcile only on 'applied': a queued op's canonical re-fetch would
      // drop the optimistic tile (the server does not have the item yet) —
      // the reconnect drain lands it and re-fetches from there.
      if (outcome === 'applied') return board.reconcileBoard();
    },
  });

  // ── Curator relationship (read-only boards) ──
  // The same machinery LookDetail's follow row runs — the shared profile
  // cache and the canonical optimistic follow mutation — keyed on the
  // board's creator. A viewer of someone's public board can follow them
  // without leaving the board. The queries stay gated on "someone else's
  // board": an owner opening their own board never pays for a profile
  // fetch of themselves.
  const curatorId = board.moodboard?.creatorId ?? '';
  const canFollowCurator = Boolean(
    board.permissionsReady
    && board.moodboard
    && !board.isOwner
    && curatorId
    && curatorId !== board.currentUserId,
  );
  const curatorProfileQuery = usePublicProfileQuery(canFollowCurator ? curatorId : null);
  const curatorFollowMutation = useFollowMutation(canFollowCurator ? curatorId : '');
  const isFollowingCurator = curatorProfileQuery.aggregate?.viewer?.isFollowing ?? false;
  const followBusy = curatorFollowMutation.isPending;
  const [shareSheetVisible, setShareSheetVisible] = useState(false);

  const handleFollowCurator = useCallback(async () => {
    if (!canFollowCurator || followBusy) return;
    haptic.light();
    if (!board.currentUserId) {
      // Following is an account action — an anonymous viewer is sent to
      // sign in, the same posture LookDetail's follow row takes.
      show(t('hooks.signInFollow'), 'info');
      nav.navigate('Login');
      return;
    }
    try {
      await curatorFollowMutation.mutateAsync(!isFollowingCurator);
    } catch {
      show(t('hooks.followFailed'), 'error');
    }
  }, [canFollowCurator, followBusy, haptic, board.currentUserId, show, t, nav, curatorFollowMutation, isFollowingCurator]);

  // A private board has no public read route — sharing it would emit a link
  // that 403s for the recipient. The share control is offered only on a
  // public board, the same honesty rule the collection surface applies.
  const canShareBoard = Boolean(
    board.permissionsReady && board.moodboard?.isPublic && !board.moodboard?.isDemo,
  );

  const handleShareBoard = useCallback(() => {
    if (!canShareBoard || !board.moodboard) return;
    haptic.light();
    setShareSheetVisible(true);
  }, [canShareBoard, board.moodboard, haptic]);

  const {
    moodboard,
    themes,
    pickerItems,
    loading,
    currentUserId,
    permissionsReady,
    error,
    saving,
    syncStatus,
    conflictDetail,
    activeThemeId,
    activeTheme,
    collaboratorsOnline,
    isOwner,
    canEdit,
    canComment,
    isMember,
    loadAll,
    setSyncStatus,
    setConflictDetail } = board;
  const {
    selectedItemId,
    multiSelectMode,
    selectedItemIds,
    handleSelect,
    handleLongPress,
    handleCancelMultiSelect,
    handleCanvasBackgroundPress } = selection;
  const {
    publishing,
    handlePublishAsPoster,
    handleBoardSettingsSave,
    handleAddLookItem,
    handleDeleteBoard } = mutations;
  const {
    canUndo,
    canRedo,
    undo,
    redo,
    recordAddedItem,
    handlePositionCommit,
    handleAddItem,
    handleDeleteItem,
    handleReorder,
    handleDeleteSelected,
    handleBringAllToFront,
    handleThemeChange } = history;

  const [canvasWidth, setCanvasWidth] = useState(SCREEN_W);
  const [canvasHeight, setCanvasHeight] = useState(CANVAS_HEIGHT);

  // ── Collaboration sheet state ──
  const [collaboratorSheetVisible, setCollaboratorSheetVisible] = useState(false);
  const [commentsSheetVisible, setCommentsSheetVisible] = useState(false);
  const [commentsItemId, setCommentsItemId] = useState<string | undefined>(undefined);
  const [versionHistoryVisible, setVersionHistoryVisible] = useState(false);
  const [conflictCompareVisible, setConflictCompareVisible] = useState(false);
  const [localConflictSnapshot, setLocalConflictSnapshot] = useState<Moodboard | null>(null);
  // Board settings (name / description / visibility). The entry point is the
  // header's board title — the sheet's subject IS the title, so pressing the
  // name to edit the board's metadata is the native grammar (Pinterest's
  // board-edit affordance). No seventh icon joins the header row.
  const [settingsSheetVisible, setSettingsSheetVisible] = useState(false);
  // Publish confirmation — the publish makes the board publicly visible as a
  // timed story, so the commit is stated before it happens (§11 truthful UI).
  const [publishConfirmVisible, setPublishConfirmVisible] = useState(false);

  useEffect(() => {
    if (!canEdit && multiSelectMode) handleCancelMultiSelect();
  }, [canEdit, multiSelectMode, handleCancelMultiSelect]);

  useEffect(() => {
    if (!permissionsReady) {
      setCommentsSheetVisible(false);
      setVersionHistoryVisible(false);
      setCollaboratorSheetVisible(false);
      setConflictCompareVisible(false);
      setSettingsSheetVisible(false);
      return;
    }
    if (!isMember) {
      setVersionHistoryVisible(false);
      setCollaboratorSheetVisible(false);
    }
    if (!canEdit) {
      setConflictCompareVisible(false);
      setSettingsSheetVisible(false);
    }
  }, [permissionsReady, isMember, canEdit]);

  // ── Handlers ──
  const handleGoBack = useCallback(() => {
    if (nav.canGoBack()) {
      nav.goBack();
    } else {
      nav.navigate('MoodboardHome');
    }
  }, [nav]);

  const handleCanvasLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width > 0 && height > 0) {
      setCanvasWidth(width);
      setCanvasHeight(height);
    }
  }, []);

  // Add a published look to the canvas through the editor's canonical op
  // path (item.add — op-logged, realtime-emitting, offline-queued like every
  // other canvas write). Outcome surfacing (sync overlay) lives in the
  // mutations layer; the history layer records the inverse once the item is
  // placed. The board refresh after the add lands is the picker's
  // onItemAdded callback (reconcileBoard).
  const handleAddLook = useCallback(
    async (look: LookApiItem) => {
      if (!moodboard || !canEdit) return;
      const added = await handleAddLookItem(look);
      if (added) recordAddedItem(added);
    },
    [moodboard, canEdit, handleAddLookItem, recordAddedItem],
  );

  // Viewer-mode tap-through: on a board a tile is a doorway. Look items
  // open the look; listing items open the product through the canonical
  // resolver (never an ad-hoc ItemDetail route). Edit mode never reaches
  // here — tap is selection there.
  const handleOpenSource = useCallback(
    (item: MoodboardItem) => {
      haptic.light();
      if (item.sourceType === 'look' && item.sourceLookId) {
        nav.navigate('LookDetail', { lookId: item.sourceLookId });
        return;
      }
      if (item.sourceType === 'listing' && item.listingId) {
        openProductDetail(nav, {
          referenceKind: 'listing',
          canonicalId: item.listingId,
          sourceSurface: 'moodboard',
        });
      }
    },
    [haptic, nav],
  );

  // ── Derived ──
  const selectedItem = useMemo(
    () => moodboard?.items.find((it) => it.id === selectedItemId) ?? null,
    [moodboard, selectedItemId],
  );

  const canvasA11yLabel = useMemo(() => {
    if (!moodboard || moodboard.items.length === 0) {
      return t('editor.canvasEmpty');
    }
    const count = moodboard.items.length;
    if (selectedItem) {
      return t('editor.canvasSelected', { count, title: selectedItem.title });
    }
    return t('editor.canvasItems', { count });
  }, [moodboard, selectedItem, t]);

  // ── Reporting a board a viewer only reads ──
  // The gate is the server's gate: an author cannot report their own content,
  // and a board that exists only on this device has no row to report against.
  const canReportBoard = Boolean(
    permissionsReady
    && moodboard
    && !isOwner
    && currentUserId
    && moodboard.isPublic
    && !moodboard.isDemo,
  );

  const handleReportBoard = useCallback(() => {
    if (!moodboard || !canReportBoard) return;
    haptic.light();
    // The board itself, not its creator — reporting a person lives on their
    // profile, exactly as the look detail's report row scopes to the look.
    nav.navigate('Report', {
      type: 'ugc',
      ugcSubjectType: 'moodboard',
      targetId: moodboard.id,
    });
  }, [moodboard, canReportBoard, haptic, nav]);

  // ── Publish gate ──
  // A private board's content is member-only; publishing it as a story would
  // create a PUBLIC story whose body every non-member opens as an error —
  // the server refuses it (BOARD_PRIVATE) and the gate says so here, before
  // a request is sent. A public board confirms the commit (timed public
  // visibility) before the idempotent publish runs.
  const handlePublishPress = useCallback(() => {
    if (!moodboard || !canEdit || publishing) return;
    haptic.light();
    if (!moodboard.isPublic) {
      show(t('hooks.publishPrivateBlocked'), 'info');
      return;
    }
    setPublishConfirmVisible(true);
  }, [moodboard, canEdit, publishing, haptic, show, t]);

  // ── Delete (trash) the board — owner-only, confirmed in the settings sheet ──
  // On a landed trash move the editor leaves the board behind: the truthful
  // destination is wherever the user came from (home refetches on focus and
  // the board is gone from its rail).
  const handleDeleteBoardConfirmed = useCallback(async (): Promise<boolean> => {
    const deleted = await handleDeleteBoard();
    if (deleted) {
      setSettingsSheetVisible(false);
      if (nav.canGoBack()) {
        nav.goBack();
      } else {
        nav.navigate('MoodboardHome');
      }
    }
    return deleted;
  }, [handleDeleteBoard, nav]);

  // ── Header actions — transparent 44pt icon targets (AGENTS.md §4) ──
  const headerActions = (
    <View style={styles.headerActions}>
      {canEdit && collaboratorsOnline && (
        <View style={styles.liveIndicator}>
          <View style={styles.liveDot} />
        </View>
      )}
      {canEdit && <AnimatedPressable
        style={styles.headerActionButton}
        onPress={() => void undo()}
        activeOpacity={0.7}
        scaleValue={PressScale.icon}
        hapticFeedback="light"
        accessibilityRole="button"
        accessibilityLabel={t('history.undo')}
        accessibilityHint={canUndo ? t('history.undoHint') : t('history.nothingToUndo')}
        disabled={!canUndo}
      >
        <AppIcon
          name="arrow-undo-outline"
          size={IconSize.md}
          color={canUndo ? 'textPrimary' : 'textMuted'}
          accessible={false}
        />
      </AnimatedPressable>}
      {canEdit && <AnimatedPressable
        style={styles.headerActionButton}
        onPress={() => void redo()}
        activeOpacity={0.7}
        scaleValue={PressScale.icon}
        hapticFeedback="light"
        accessibilityRole="button"
        accessibilityLabel={t('history.redo')}
        accessibilityHint={canRedo ? t('history.redoHint') : t('history.nothingToRedo')}
        disabled={!canRedo}
      >
        <AppIcon
          name="arrow-redo-outline"
          size={IconSize.md}
          color={canRedo ? 'textPrimary' : 'textMuted'}
          accessible={false}
        />
      </AnimatedPressable>}
      <AnimatedPressable
        style={styles.headerActionButton}
        onPress={() => {
          haptic.selection();
          setCommentsItemId(undefined);
          setCommentsSheetVisible(true);
        }}
        activeOpacity={0.7}
        scaleValue={PressScale.icon}
        hapticFeedback="light"
        accessibilityRole="button"
        accessibilityLabel={t('editor.comments')}
        accessibilityHint={t('editor.commentsHint')}
      >
        <AppIcon concept="chat" size={IconSize.md} color="textPrimary" accessible={false} />
      </AnimatedPressable>
      {/* Read-only boards: follow the curator, share the board. Both are
          header actions on transparent 44pt targets — no chrome. The follow
          toggle carries its state in the glyph pair (outline → filled) and
          the a11y label; share opens the canonical share sheet on a public
          board only. */}
      {!canEdit && canFollowCurator && (
        <AnimatedPressable
          style={styles.headerActionButton}
          onPress={() => void handleFollowCurator()}
          activeOpacity={0.7}
          scaleValue={PressScale.icon}
          hapticFeedback="light"
          accessibilityRole="button"
          accessibilityLabel={isFollowingCurator ? t('editor.unfollowCurator') : t('editor.followCurator')}
          accessibilityHint={isFollowingCurator ? t('editor.unfollowCuratorHint') : t('editor.followCuratorHint')}
          accessibilityState={{ selected: isFollowingCurator }}
          disabled={followBusy}
        >
          <AppIcon
            concept="follow"
            variant={isFollowingCurator ? 'filled' : 'outline'}
            size={IconSize.md}
            color={isFollowingCurator ? 'textMuted' : 'textPrimary'}
            accessible={false}
          />
        </AnimatedPressable>
      )}
      {!canEdit && canShareBoard && (
        <AnimatedPressable
          style={styles.headerActionButton}
          onPress={handleShareBoard}
          activeOpacity={0.7}
          scaleValue={PressScale.icon}
          hapticFeedback="light"
          accessibilityRole="button"
          accessibilityLabel={t('editor.shareBoard')}
          accessibilityHint={t('editor.shareBoardHint')}
        >
          <AppIcon concept="share" size={IconSize.md} color="textPrimary" accessible={false} />
        </AnimatedPressable>
      )}
      {isMember && <AnimatedPressable
        style={styles.headerActionButton}
        onPress={() => {
          haptic.selection();
          setVersionHistoryVisible(true);
        }}
        activeOpacity={0.7}
        scaleValue={PressScale.icon}
        hapticFeedback="light"
        accessibilityRole="button"
        accessibilityLabel={t('editor.versionHistory')}
        accessibilityHint={t('editor.versionHistoryHint')}
      >
        <AppIcon concept="clock" size={IconSize.md} color="textPrimary" accessible={false} />
      </AnimatedPressable>}
      {isMember && <AnimatedPressable
        style={styles.headerActionButton}
        onPress={() => {
          haptic.selection();
          setCollaboratorSheetVisible(true);
        }}
        activeOpacity={0.7}
        scaleValue={PressScale.icon}
        hapticFeedback="light"
        accessibilityRole="button"
        accessibilityLabel={t('editor.collaborators')}
        accessibilityHint={t('editor.collaboratorsHint')}
      >
        <AppIcon concept="people" size={IconSize.md} color="textPrimary" accessible={false} />
      </AnimatedPressable>}
      {/* Read-only viewers report the board itself. The comments under a board
          have had this path since the UGC intake shipped; the board's own
          title, description and cover did not (item 8). The gate is exactly
          the server's: an author cannot report their own content, so the
          control is not shown to the author — and it is not shown before the
          permission read settles, because "is this mine?" is not yet known. */}
      {canReportBoard && <AnimatedPressable
        style={styles.headerActionButton}
        onPress={handleReportBoard}
        activeOpacity={0.7}
        scaleValue={PressScale.icon}
        hapticFeedback="light"
        accessibilityRole="button"
        accessibilityLabel={t('editor.reportBoard')}
        accessibilityHint={t('editor.reportBoardHint')}
      >
        <AppIcon concept="flag" size={IconSize.md} color="textPrimary" accessible={false} />
      </AnimatedPressable>}
      {canEdit && <AnimatedPressable
        style={styles.headerActionButton}
        onPress={handlePublishPress}
        activeOpacity={0.7}
        scaleValue={PressScale.icon}
        hapticFeedback="light"
        accessibilityRole="button"
        accessibilityLabel={t('editor.publishPoster')}
        accessibilityHint={t('editor.publishPosterHint')}
        disabled={publishing}
      >
        <AppIcon
          concept="share"
          size={IconSize.md}
          color={publishing ? 'textMuted' : 'textPrimary'}
          accessible={false}
        />
      </AnimatedPressable>}
    </View>
  );

  // ── Loading state — skeleton mirrors final canvas + picker geometry ──
  if (loading || (!permissionsReady && !error)) {
    return (
      <FlagshipScreen
        testID="moodboard-editor-screen"
        scrollEnabled={false}
        contentStyle={styles.screenContent}
        header={
          <FlagshipHeader title={t('editor.title')} onBack={handleGoBack} />
        }
      >
        <View style={styles.canvasSkeleton}>
          <PremiumSkeletonTile width="100%" height="100%" borderRadius={Radius.lg} />
          {/* Floating collage tiles — the skeleton already rehearses the
              board grammar (items hovering over a plane) while data loads. */}
          <View style={styles.canvasSkeletonTileA} pointerEvents="none">
            <PremiumSkeletonTile width={120} height={150} borderRadius={Radius.xl} />
          </View>
          <View style={styles.canvasSkeletonTileB} pointerEvents="none">
            <PremiumSkeletonTile width={96} height={120} borderRadius={Radius.xl} />
          </View>
        </View>
        <View style={styles.pickerSkeletonRail}>
          {Array.from({ length: 5 }).map((_, i) => (
            <View key={i} style={[styles.pickerTile, { width: PICKER_TILE_SIZE }]}>
              <PremiumSkeletonTile width={PICKER_TILE_SIZE} height={PICKER_TILE_SIZE} borderRadius={PICKER_TILE_RADIUS} />
              <PremiumSkeletonTile width="80%" height={10} borderRadius={Radius.sm} />
              <PremiumSkeletonTile width={40} height={9} borderRadius={Radius.sm} />
            </View>
          ))}
        </View>
      </FlagshipScreen>
    );
  }

  // ── Error state ──
  if (error && !permissionsReady) {
    return (
      <FlagshipScreen
        scrollEnabled={false}
        contentStyle={styles.screenContent}
        header={
          <FlagshipHeader title={t('editor.title')} onBack={handleGoBack} />
        }
      >
        <View style={styles.stateContainer}>
          <FlagshipState
            variant="error"
            icon="cloud-offline-outline"
            title={t('editor.unavailableTitle')}
            subtitle={error}
            actionLabel={t('common:buttons.retry')}
            onAction={() => void loadAll()}
          />
        </View>
      </FlagshipScreen>
    );
  }

  return (
    <GestureHandlerRootView style={styles.rootContainer}>
      <FlagshipScreen
        testID="moodboard-editor-screen"
        scrollEnabled={false}
        contentStyle={styles.screenContent}
        header={
          <FlagshipHeader
            title={moodboard?.title ?? t('editor.title')}
            onBack={handleGoBack}
            rightAction={headerActions}
            // Editors open board settings from the title itself — the name is
            // the sheet's subject. Read-only viewers get no press affordance:
            // there is nothing for them to edit.
            onTitlePress={
              moodboard && canEdit
                ? () => {
                    haptic.selection();
                    setSettingsSheetVisible(true);
                  }
                : undefined
            }
            titleAccessibilityLabel={moodboard && canEdit ? t('editor.editBoard') : undefined}
          />
        }
      >
      {/* Offline banner */}
      {isOffline && (
        <OfflineBanner message={t('editor.offlineBanner')} />
      )}

      {/* ── Canvas (top ~70%) ── */}
      {/* Shadow shell — carries the board's elevation (an unclipped host, since
          the canvas clips its items) plus the themed background the shadow
          takes its silhouette from. */}
      <View style={[styles.canvasShell, { backgroundColor: activeTheme.backgroundColor }]}>
      <Pressable
        style={[
          styles.canvas,
          {
            backgroundColor: activeTheme.backgroundColor,
            borderColor: themeInk(activeTheme.fontColor, '33', colors.borderSubtle) },
        ]}
        onLayout={handleCanvasLayout}
        onPress={handleCanvasBackgroundPress}
        accessibilityLabel={canvasA11yLabel}
        accessibilityRole="image"
      >
        {/* Pinboard dot texture — theme ink at low alpha, behind everything */}
        <CanvasTexture
          width={canvasWidth}
          height={canvasHeight}
          ink={themeInk(activeTheme.fontColor, '1F', 'transparent')}
        />

        {/* Empty canvas prompt */}
        {canEdit && moodboard && moodboard.items.length === 0 && (
          <View style={styles.canvasEmpty} pointerEvents="box-none">
            <FlagshipState
              variant="empty"
              icon="create-outline"
              title={t('editor.startTitle')}
              subtitle={t('editor.startSubtitle')}
              actionLabel={pickerItems.length > 0 ? t('editor.addItems') : undefined}
              onAction={pickerItems.length > 0 ? () => void handleAddItem(pickerItems[0]) : undefined}
            />
          </View>
        )}

        {/* Canvas items — rendered in layer order (array order = back→front) */}
        {moodboard?.items.map((item) => (
          <CanvasItem
            key={item.id}
            item={item}
            canvasWidth={canvasWidth}
            canvasHeight={canvasHeight}
            isSelected={multiSelectMode ? selectedItemIds.has(item.id) : selectedItemId === item.id}
            multiSelectMode={multiSelectMode}
            editable={canEdit}
            reducedMotion={reducedMotion}
            onSelect={handleSelect}
            onPositionCommit={handlePositionCommit}
            onLongPress={handleLongPress}
            onOpenSource={handleOpenSource}
            curatorId={moodboard.creatorId}
          />
        ))}

        {/* Multi-select badge — count + cancel, overlaid at the top of the canvas */}
        {canEdit && multiSelectMode && (
          <MultiSelectBadge count={selectedItemIds.size} onCancel={handleCancelMultiSelect} />
        )}

        {/* Selection controls — overlaid on canvas, above items.
            In multi-select mode, batch controls replace the single-item controls. */}
        <SelectionControls
          multiSelectMode={multiSelectMode}
          canEdit={canEdit}
          canComment={canComment}
          selectedCount={selectedItemIds.size}
          selectedItem={selectedItem}
          onBringAllToFront={handleBringAllToFront}
          onDeleteSelected={handleDeleteSelected}
          onReorder={handleReorder}
          onComment={(itemId) => {
            setCommentsItemId(itemId);
            setCommentsSheetVisible(true);
          }}
          onDeleteItem={handleDeleteItem}
        />

        {/* Sync status indicator — honest per-operation status.
            Replaces the global "Saving…" pill. Shows syncing, synced,
            conflict, or error states for position/theme operations.
            The saving boolean still drives the pill for add/delete/reorder
            (heavier operations that re-fetch the full board). */}
        {canEdit && <MoodboardSyncOverlay
          saving={saving}
          syncStatus={syncStatus}
          conflictDetail={conflictDetail}
          onRetrySync={() => void board.retrySync()}
          onCompareConflict={() => {
            setLocalConflictSnapshot(moodboard);
            setConflictCompareVisible(true);
          }}
          onDismissConflict={() => {
            setSyncStatus('idle');
            setConflictDetail(null);
          }}
        />}
      </Pressable>
      </View>

      {/* ── Bottom panel (~30%) — picker + themes ── */}
      {canEdit && <View style={[styles.bottomPanel, { paddingBottom: insets.bottom || Space.sm }]}>
        {/* Theme selector rail */}
        {isOwner && themes.length > 0 && (
          <View style={styles.themeRailWrap}>
            <HorizontalRail
              contentContainerStyle={styles.themeRailContent}
              showsHorizontalScrollIndicator={false}
              accessibilityLabel={t('editor.themeSelector')}
            >
              {themes.map((theme) => (
                <ThemeChip
                  key={theme.id}
                  theme={theme}
                  selected={theme.id === activeThemeId}
                  onPress={() => handleThemeChange(theme.id)}
                />
              ))}
            </HorizontalRail>
          </View>
        )}

        {/* Source picker — Listings / Looks / Photos tabs + import tray */}
        {moodboard && (
          <MoodboardSourcePicker
            moodboardId={moodboard.id}
            pickerItems={pickerItems}
            onAddListing={handleAddItem}
            onAddLook={handleAddLook}
            importHook={importController}
            onItemAdded={board.reconcileBoard}
          />
        )}
      </View>}

      {/* ── Collaboration sheets ── */}
      {moodboard && (
        <>
          {isMember && <MoodboardCollaboratorSheet
            visible={collaboratorSheetVisible}
            onDismiss={() => setCollaboratorSheetVisible(false)}
            moodboardId={moodboard.id}
            isOwner={isOwner}
          />}
          <MoodboardCommentsSheet
            visible={commentsSheetVisible}
            onDismiss={() => setCommentsSheetVisible(false)}
            moodboardId={moodboard.id}
            itemId={commentsItemId}
            canComment={canComment}
            canEdit={canEdit}
          />
          {isMember && <MoodboardVersionHistorySheet
            visible={versionHistoryVisible}
            onDismiss={() => setVersionHistoryVisible(false)}
            moodboardId={moodboard.id}
            isOwner={isOwner}
            canSaveVersion={canEdit}
            onRestored={() => void loadAll()}
          />}
          {canEdit && <MoodboardSettingsSheet
            visible={settingsSheetVisible}
            onDismiss={() => setSettingsSheetVisible(false)}
            moodboard={moodboard}
            onSave={handleBoardSettingsSave}
            isOwner={isOwner}
            onDelete={handleDeleteBoardConfirmed}
          />}
          {/* Publish confirmation — states what the commit does before it
              happens: the board goes live as a timed story. */}
          <ConfirmationSheet
            visible={publishConfirmVisible}
            onDismiss={() => setPublishConfirmVisible(false)}
            title={t('hooks.publishConfirmTitle')}
            message={t('hooks.publishConfirmMessage')}
            confirmLabel={t('hooks.publishConfirmCta')}
            variant="default"
            onConfirm={() => {
              setPublishConfirmVisible(false);
              void handlePublishAsPoster();
            }}
          />
          {canEdit && <MoodboardConflictCompareSheet
            visible={conflictCompareVisible}
            onDismiss={() => setConflictCompareVisible(false)}
            localVersion={board.conflictLocalSnapshot ?? localConflictSnapshot}
            serverVersion={moodboard}
            onKeepLocal={() => {
              setConflictCompareVisible(false);
              // Honest "keep mine": the snapshot is re-applied to the server
              // via ops (outbox + drain), not just dismissed. The wholesale
              // re-application also clears the undo stacks.
              void history.handleKeepLocalVersion(
                board.conflictLocalSnapshot ?? localConflictSnapshot,
              );
            }}
            onKeepServer={() => {
              setConflictCompareVisible(false);
              // Discards queued local ops for this board, then re-fetches.
              void history.handleKeepServerVersion();
            }}
          />}
          {/* Share sheet — the canonical share grammar (copy link / native
              share) over the board's canonical public URL. Public boards
              only; a private board's link would 403 for the recipient. */}
          {canShareBoard && (
            <ShareSheet
              visible={shareSheetVisible}
              onDismiss={() => setShareSheetVisible(false)}
              url={buildMoodboardShareUrl(moodboard.id)}
              title={moodboard.title}
              imageUri={moodboard.coverImage || undefined}
            />
          )}
        </>
      )}
      </FlagshipScreen>
    </GestureHandlerRootView>
  );
}

// ---------------------------------------------------------------------------
// Themed styles (depend on useAppTheme colors)
// ---------------------------------------------------------------------------
function useStyles() {
  const { colors } = useAppTheme();
  return React.useMemo(
    () =>
      StyleSheet.create({
        rootContainer: {
          flex: 1 },
        screenContent: {
          paddingHorizontal: 0,
          paddingTop: 0 },
        stateContainer: {
          flex: 1,
          backgroundColor: colors.background,
          justifyContent: 'center',
          alignItems: 'center',
          paddingHorizontal: Space.lg },
        // Unclipped shadow host for the canvas — the board lifts a hair off the
        // screen so its items read as layered paper on a raised plane.
        canvasShell: {
          flex: 1,
          marginHorizontal: Space.md,
          borderRadius: Radius.lg,
          ...Elevation.subtle },
        canvas: {
          flex: 1,
          borderRadius: Radius.lg,
          // Theme-derived hairline (fontColor ≈ 20%) — the board edge reads in
          // every theme without leaning on the app chrome palette.
          borderWidth: Stroke.hairline,
          overflow: 'hidden',
          position: 'relative' },
        bottomPanel: {
          paddingTop: Space.md,
          gap: Space.xs,
          // Hairline seam between the floating board and the source panel —
          // Pinterest separates the board plane from its toolbar the same way.
          borderTopWidth: Stroke.hairline,
          borderTopColor: colors.borderSubtle,
          backgroundColor: colors.background },
        themeRailWrap: {
          marginBottom: Space.xs },
        themeRailContent: {
          paddingHorizontal: Space.md,
          // 6dp between tool cells — Pinterest `collage_effect_font_item_spacing`.
          gap: Space.xsSm },
        canvasSkeleton: {
          flex: 1,
          marginHorizontal: Space.md,
          borderRadius: Radius.lg,
          overflow: 'hidden',
          backgroundColor: colors.surfaceAlt },
        headerActions: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: Space.xs },
        headerActionButton: {
          width: Control.hit,
          height: Control.hit,
          alignItems: 'center',
          justifyContent: 'center' },
        liveIndicator: {
          width: Control.hit,
          height: Control.hit,
          alignItems: 'center',
          justifyContent: 'center' },
        liveDot: {
          width: Space.sm,
          height: Space.sm,
          borderRadius: Radius.sm,
          backgroundColor: colors.success },
        pickerSkeletonRail: {
          flexDirection: 'row',
          gap: PICKER_TILE_GAP,
          paddingHorizontal: Space.md,
          paddingVertical: Space.md },
        // Collage items rehearsing on the loading canvas — loose rotation so
        // the board reads as a composition surface before data lands.
        canvasSkeletonTileA: {
          position: 'absolute',
          top: '22%',
          left: '14%',
          transform: [{ rotate: '-6deg' }] },
        canvasSkeletonTileB: {
          position: 'absolute',
          bottom: '18%',
          right: '12%',
          transform: [{ rotate: '7deg' }] },
        pickerTile: {
          alignItems: 'flex-start',
          gap: Space.xxs },
        canvasEmpty: {
          ...StyleSheet.absoluteFill,
          alignItems: 'center',
          justifyContent: 'center',
          gap: Space.sm } }),
    [colors],
  );
}
