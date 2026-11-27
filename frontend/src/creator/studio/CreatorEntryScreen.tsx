import React, { useState, useCallback, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  useWindowDimensions,
  Image as RNImage,
} from 'react-native';
import { Image } from 'expo-image';
import { AppIcon } from '../../components/common/AppIcon';
import * as ImagePicker from 'expo-image-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  Typography,
  Radius,
  Space,
  EditorMaterial,
  Stroke,
  Control,
  HitSlop,
  IconHitTarget,
  MediaTile,
} from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme } from '../../theme/ThemeContext';
// The palette names the media stage colour so components do not carry their own '#000'
// (constants/colors.ts:388-391). A themed stage would read as a coloured frame around media.
import { MEDIA_STAGE_SURFACE } from '../../constants/colors';
import type { CreatorInitialMedia, CreatorEntryIntent } from '../../navigation/types';
import type { RootStackParamList } from '../../navigation/types';
import CreatorCamera from '../capture/CreatorCamera';
import type { CaptureViewport } from '../shared/captureViewport';
import { SheetContainer } from '../shared/CreatorAnimations';
import { MediaBrowserSheet, type SelectedAsset } from '../tools/MediaBrowser';
import { CreatorDraftService, type DraftMeta } from '../core/projectStore/drafts';
import { useHaptic } from '../../hooks/useHaptic';
import { CreatorModeSwitch, type CreatorCaptureMode } from './CreatorModeSwitch';
import { localizeEntryMedia } from '../core/session/entryMediaLocalize';
import { bandFor } from '../shared/creatorBands';
import { useCreatorSelector } from '../core/session/CreatorContext';
import { CreatorDocumentSchema } from '../core/projectStore/composition';
import {
  fetchCreatorDocument,
  listCreatorDocuments,
  listCreatorInvitations,
  type CreatorDocumentListItem,
} from '../../services/creatorDocumentsApi';
import { acceptInvitation } from '../../services/creatorPublicationsApi';
import { useStore } from '../../store/useStore';
import { AnimatedPressable } from '../../components/AnimatedPressable';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { namespaceT } from '../../i18n/i18n';

// ── Relative time formatter for draft "Last edited" timestamps ────────
// Compact, human wording. Falls back to a localized date for old entries.
// Resolves copy through the creator namespace at call time — this runs
// during render, never at module scope.
function formatRelativeTime(iso: string): string {
  const t = namespaceT('creator');
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return '';
  const now = Date.now();
  const diffMs = now - then;
  const sec = Math.round(diffMs / 1000);
  if (sec < 60) return t('entry.timeJustNow');
  const min = Math.round(sec / 60);
  if (min < 60) return t('entry.timeMinutesAgo', { count: min });
  const hr = Math.round(min / 60);
  if (hr < 24) return t('entry.timeHoursAgo', { count: hr });
  const day = Math.round(hr / 24);
  if (day < 7) return t('entry.timeDaysAgo', { count: day });
  const wk = Math.round(day / 7);
  if (wk < 5) return t('entry.timeWeeksAgo', { count: wk });
  return new Date(iso).toLocaleDateString();
}

// ── Creator Entry Screen (camera-root) ────────────────────────────────
// Per the human-flow reconstruction spec: "Creation is a continuous state,
// not a wizard." The camera is the ROOT creator state — the first and only
// thing the user sees when opening the creator. There is no dashboard, no
// 2×2 tile grid, no intent classification.
//
// From the camera the user can:
//   - capture (photo / video) → enters the editor directly
//   - open the gallery → system picker (zero-permission) → select → editor
//     (long-press the gallery button for the full library browser)
//   - switch capture mode (Look / Poster / Search) via the in-camera mode
//     switch — no route transition, just a reframing
//   - open Drafts (small affordance in the camera top bar)
//   - start a blank text poster ("Aa" button, top-right)
//
// Items (ProductBrowserSheet) and Templates (CreatorTemplateBrowser) are
// accessible from inside the editor, NOT from the entry screen.

export type CreatorCameraMode = 'look' | 'poster' | 'moodboard' | 'visual-search';

export interface CreatorEntryScreenProps {
  documentType: 'look' | 'poster' | 'moodboard';
  onClose: () => void;
  /**
   * Returns the selected media in tap/selection order as a typed
   * CreatorInitialMedia[] payload. The caller (CreatorStudioShell) is
   * responsible for deciding how to seed the document — Poster creates
   * one page per asset, Look creates stacked layers on one page.
   * `intent` carries the capture-review verb when the user confirmed via
   * a seeded surface (caption prompt or Send) rather than the plain
   * confirm — the composer maps it to a landing action.
   */
  onMediaSelected: (media: CreatorInitialMedia[], intent?: CreatorEntryIntent) => void;
  /** Switches the canonical composer before any media is committed. */
  onDocumentTypeChange: (type: 'look' | 'poster' | 'moodboard') => void;
  onBlankStart: () => void;
  /**
   * Optional: apply a template selected from inside the editor. Kept on the
   * props for contract parity but the entry screen no longer hosts the
   * template browser — it lives in the composer chrome.
   */
  onApplyTemplate?: (template: import('../core/templates').CreatorTemplate) => void;
  /**
   * Optional: resume a draft from the Drafts affordance in the camera top
   * bar. When not provided, the Drafts button is hidden (truthful UI — no
   * tappable control without a handler).
   */
  onOpenDraft?: (draftId: string) => void;
  /**
   * Optional: invoked when the user captures a photo while the in-camera
   * mode switcher is set to "Search" (visual-search). The caller (composer
   * screen) should navigate to the VisualSearch screen with the captured
   * URI. When not provided, the "Search" mode is still selectable but the
   * capture falls back to onMediaSelected.
   */
  onVisualSearchCapture?: (uri: string) => void;
  /**
   * Optional: receives the measured camera viewport so the parent can
   * build the camera→editor transition snapshot with the source content
   * transform (the guide frame rect in screen coordinates).
   */
  onViewportChange?: (viewport: CaptureViewport | null) => void;
}

export function CreatorEntryScreen({
  documentType,
  onClose,
  onMediaSelected,
  onDocumentTypeChange,
  onBlankStart,
  onOpenDraft,
  onVisualSearchCapture,
  onViewportChange,
}: CreatorEntryScreenProps) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { t } = useAppTranslation('creator');
  const insets = useSafeAreaInsets();
  const { height: screenHeight } = useWindowDimensions();
  const isPoster = documentType === 'poster';
  const haptic = useHaptic();
  const { colors } = useAppTheme();
  // Slice subscription: the entry screen only needs the document setter —
  // document edits, selection and autosave churn must not re-render it.
  const setDocument = useCreatorSelector((value) => value.setDocument);
  const currentUser = useStore((state) => state.currentUser);

  // ── In-camera mode switcher (Look / Poster / Search) ──
  // The camera is the root creator state; the mode switcher lets the user
  // reframe the capture intent without leaving the viewfinder. Initialized
  // from the documentType prop so the default mode matches the entry intent.
  // Canonical modes belong to the parent document type. Deriving them here
  // keeps the visible selector and capture callbacks in sync in the same render
  // as a type change. Search is the only local, transient mode.
  const [visualSearchForType, setVisualSearchForType] = useState<CreatorEntryScreenProps['documentType'] | null>(null);
  // Invalidate Search as soon as the canonical owner changes. Updating this
  // component's state during render makes React retry before committing, so no
  // stale mode is painted and it cannot reactivate on a later type roundtrip.
  if (visualSearchForType !== null && visualSearchForType !== documentType) {
    setVisualSearchForType(null);
  }
  const mode: CreatorCameraMode = visualSearchForType === documentType ? 'visual-search' : documentType;

  const handleModeChange = useCallback(
    (nextMode: CreatorCaptureMode) => {
      if (nextMode === mode) return;
      if (nextMode === 'visual-search') {
        setVisualSearchForType(documentType);
        return;
      }
      setVisualSearchForType(null);
      if (nextMode !== documentType) {
        // Look and Poster are separate canonical composers. Switch the owner
        // before capture so the selected mode can never publish into the wrong
        // document contract.
        onDocumentTypeChange(nextMode);
        return;
      }
    },
    [documentType, mode, onDocumentTypeChange],
  );

  // ── Sheet visibility ──
  const [showPhotos, setShowPhotos] = useState(false);
  const [showDrafts, setShowDrafts] = useState(false);

  // ── Drafts for the Drafts affordance ──
  const [drafts, setDrafts] = useState<DraftMeta[]>([]);
  const [canonicalDrafts, setCanonicalDrafts] = useState<CreatorDocumentListItem[]>([]);
  const [invitations, setInvitations] = useState<CreatorDocumentListItem[]>([]);
  const [openingCanonicalId, setOpeningCanonicalId] = useState<string | null>(null);
  const [canonicalDraftsLoading, setCanonicalDraftsLoading] = useState(true);
  const [canonicalDraftsError, setCanonicalDraftsError] = useState(false);
  const [openCanonicalError, setOpenCanonicalError] = useState(false);
  const canonicalRequestId = useRef(0);
  const canonicalOpenRequestId = useRef(0);
  const documentTypeRef = useRef(documentType);
  documentTypeRef.current = documentType;
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Load drafts (only if resumable). Filtered to the current document type
  // so the Drafts list is contextually relevant.
  useEffect(() => {
    if (!onOpenDraft) return;
    let cancelled = false;
    CreatorDraftService.listDrafts()
      .then((all) => {
        if (cancelled || !mountedRef.current) return;
        const filtered = all.filter((d) => d.type === documentType);
        setDrafts(filtered);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [documentType, onOpenDraft]);

  const loadCanonicalDrafts = useCallback(async () => {
    const requestId = ++canonicalRequestId.current;
    setCanonicalDraftsLoading(true);
    setCanonicalDraftsError(false);
    try {
      const [documents, pending] = await Promise.all([
        listCreatorDocuments(),
        listCreatorInvitations(),
      ]);
      if (!mountedRef.current || requestId !== canonicalRequestId.current) return;
      setCanonicalDrafts(
        documents.filter((item) => item.status === 'draft' && item.type === documentType),
      );
      setInvitations(pending.filter((item) => item.type === documentType));
    } catch {
      if (!mountedRef.current || requestId !== canonicalRequestId.current) return;
      setCanonicalDraftsError(true);
    } finally {
      if (mountedRef.current && requestId === canonicalRequestId.current) {
        setCanonicalDraftsLoading(false);
      }
    }
  }, [documentType]);

  useEffect(() => {
    setOpeningCanonicalId(null);
    setOpenCanonicalError(false);
    void loadCanonicalDrafts();
    return () => {
      canonicalRequestId.current += 1;
      canonicalOpenRequestId.current += 1;
    };
  }, [loadCanonicalDrafts]);

  const openCanonicalDraft = useCallback(
    async (draft: CreatorDocumentListItem, invited: boolean) => {
      if (openingCanonicalId) return;
      const requestId = ++canonicalOpenRequestId.current;
      setOpeningCanonicalId(draft.id);
      setOpenCanonicalError(false);
      const isCurrentRequest = () =>
        mountedRef.current &&
        requestId === canonicalOpenRequestId.current &&
        documentType === documentTypeRef.current;
      try {
        if (invited) {
          if (!currentUser?.id) throw new Error('Sign in to accept this invitation.');
          await acceptInvitation(draft.id, currentUser.id);
        }
        if (!isCurrentRequest()) return;
        const result = await fetchCreatorDocument(draft.id);
        if (!isCurrentRequest()) return;
        const parsed = CreatorDocumentSchema.parse(result.documentJson);
        setDocument({
          ...parsed,
          serverVersion: result.lockVersion,
          documentHash: result.documentHash,
          headRevision: result.headRevision,
          collaboratorRole: result.collaboratorRole,
        } as typeof parsed);
        setShowDrafts(false);
        onBlankStart();
      } catch {
        // Keep the draft discoverable and let the user retry without overwriting
        // their current in-memory project.
        if (isCurrentRequest()) setOpenCanonicalError(true);
      } finally {
        if (isCurrentRequest()) setOpeningCanonicalId(null);
      }
    },
    [openingCanonicalId, documentType, currentUser?.id, setDocument, onBlankStart],
  );

  // ── Camera capture → typed media payload → enter editor ──
  // Legacy single-URI path (visual search, backward-compatible callers).
  // For poster/look modes, the camera sends a typed batch via
  // onCaptureBatch instead, preserving the correct kind (image/video).
  // When the in-camera mode switcher is set to "Search" (visual-search),
  // the capture is routed to onVisualSearchCapture so the caller can
  // navigate to the VisualSearch screen instead of entering the editor.
  const handleCapture = useCallback(
    (uri: string) => {
      if (mode === 'visual-search') {
        haptic.light();
        if (onVisualSearchCapture) {
          onVisualSearchCapture(uri);
          return;
        }
        // Search is an optional host capability. If this entry point is used
        // without its route handler, keep the captured asset useful by
        // seeding the editor instead of swallowing the shutter action.
        RNImage.getSize(
          uri,
          (imgW: number, imgH: number) => onMediaSelected([{
            id: `capture_${Date.now()}`,
            uri,
            kind: 'image',
            width: imgW,
            height: imgH,
          }]),
          () => onMediaSelected([{
            id: `capture_${Date.now()}`,
            uri,
            kind: 'image',
          }]),
        );
        return;
      }
      RNImage.getSize(
        uri,
        (imgW: number, imgH: number) => {
          const media: CreatorInitialMedia = {
            id: `capture_${Date.now()}`,
            uri,
            kind: 'image',
            width: imgW,
            height: imgH,
          };
          onMediaSelected([media]);
        },
        () => {
          const media: CreatorInitialMedia = {
            id: `capture_${Date.now()}`,
            uri,
            kind: 'image',
          };
          onMediaSelected([media]);
        },
      );
    },
    [mode, onMediaSelected, onVisualSearchCapture, haptic],
  );

  // ── Camera batch capture → typed media payload → enter editor ──
  // Direct capture → editor: a single capture is sent as a single-element
  // array. No review page, no intermediate action page.
  const handleCaptureBatch = useCallback(
    (captures: CreatorInitialMedia[], intent?: CreatorEntryIntent) => {
      if (captures.length === 0) return;
      if (mode === 'visual-search') {
        haptic.light();
        if (onVisualSearchCapture) {
          onVisualSearchCapture(captures[0].uri);
          return;
        }
      }
      onMediaSelected(captures, intent);
    },
    [mode, onMediaSelected, onVisualSearchCapture, haptic],
  );

  // ── Photos: MediaBrowserSheet confirm → typed media payload ──
  // Direct gallery → editor: the selected assets are converted to
  // CreatorInitialMedia[] and handed to onMediaSelected. No intermediate
  // action page.
  const handlePhotosConfirm = useCallback(
    (assets: SelectedAsset[]) => {
      setShowPhotos(false);
      if (assets.length === 0) return;
      if (mode === 'visual-search') {
        haptic.light();
        if (onVisualSearchCapture) {
          onVisualSearchCapture(assets[0].uri);
          return;
        }
      }
      // Gallery-picked assets are flagged `fitNatural` so the composer seeds
      // them at their natural aspect (letterboxed inside their cell/frame)
      // instead of cover-cropping them into a fixed box. Camera captures
      // intentionally do NOT carry this flag — they keep authored full-bleed
      // framing from the viewfinder guide.
      const media: CreatorInitialMedia[] = assets.map((a, i) => ({
        id: `entry_${i}_${a.uri}`,
        uri: a.uri,
        kind: a.mediaType,
        width: a.width,
        height: a.height,
        durationMs: a.durationMs,
        fitNatural: true,
      }));
      haptic.light();
      // Imported media is copied into app-owned storage before seeding —
      // IG/Snap grammar: the composer, Skia effects, export, and drafts all
      // see a durable file:// URI rather than a transient content:// grant.
      // localizeEntryMedia passes file:// captures/picks straight through.
      void localizeEntryMedia(media).then(onMediaSelected);
    },
    [mode, onMediaSelected, onVisualSearchCapture, haptic],
  );

  // ── System picker (zero-permission path) ──
  // The system image picker (iOS PHPicker / Android Photo Picker) runs
  // out-of-process and grants access only to the selected items — no broad
  // Photo Library permission is requested. This is the DEFAULT gallery path:
  // tap the gallery button → system picker → select → editor. Zero
  // intermediate decisions (Hick's Law: one choice, not a fork).
  // The custom MediaBrowserSheet (broad library access) is reachable via
  // long-press on the gallery button — progressive disclosure for power users.
  const handleSystemPicker = useCallback(async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.All,
        allowsMultipleSelection: mode !== 'visual-search',
        allowsEditing: false,
        quality: 1,
        selectionLimit: mode === 'visual-search' ? 1 : isPoster ? 10 : 6,
      });
      if (result.canceled || !result.assets || result.assets.length === 0) return;
      const assets: SelectedAsset[] = result.assets.map((a) => ({
        uri: a.uri,
        mediaType: a.type === 'video' ? 'video' : 'image',
        width: a.width || undefined,
        height: a.height || undefined,
        durationMs: a.duration != null ? a.duration : undefined,
        filename: a.fileName ?? undefined,
      }));
      handlePhotosConfirm(assets);
    } catch {
      // System picker failures are rare (e.g. transient OS state). No
      // permission prompt was shown, so there's nothing to recover from —
      // the user can retry from the gallery button.
    }
  }, [mode, isPoster, handlePhotosConfirm]);

  // ── Drafts: open a draft in the composer ──
  const handleOpenDraft = useCallback(
    (draftId: string) => {
      setShowDrafts(false);
      haptic.selection();
      onOpenDraft?.(draftId);
    },
    [onOpenDraft, haptic],
  );

  const hasDrafts = Boolean(
    (onOpenDraft && drafts.length > 0) || canonicalDrafts.length > 0 || invitations.length > 0 ||
      canonicalDraftsLoading || canonicalDraftsError,
  );
  const modeBand = bandFor('modeSwitch', {
    insetsBottom: insets.bottom,
    screenSafeArea: { height: screenHeight, top: insets.top },
  });

  return (
    <View style={styles.container}>
      {/* ═══════════════════════════════════════════════════════════════
          CAMERA — the root creator state. Full-screen viewfinder.
          The user lands here immediately — no dashboard, no tiles. ═════ */}
      <CreatorCamera
        mode={mode}
        onCapture={handleCapture}
        onCaptureBatch={handleCaptureBatch}
        onViewportChange={onViewportChange}
        // This host routes captures into the composers, so the review
        // surface carries Snap's preview verbs (caption prompt, Send).
        reviewComposerActions
        onGallery={() => {
          haptic.selection();
          void handleSystemPicker();
        }}
        onGalleryLongPress={() => {
          haptic.selection();
          setShowPhotos(true);
        }}
        onClose={onClose}
        renderBottomOverlay={() => (
          <View
            pointerEvents="box-none"
            style={[styles.modeSwitcherContainer, { bottom: modeBand.offset }]}
          >
            <CreatorModeSwitch mode={mode} onModeChange={handleModeChange} />
          </View>
        )}
        renderTopRightAccessory={
          mode === 'poster'
            ? () => (
                <AnimatedPressable
                  // On-media grammar, like the rest of the camera chrome: the
                  // viewfinder is always dark, so the plate is a scrim over the
                  // image rather than a themed surface. `colors.surface` is
                  // #F5F5F5 in the light theme, which left this 16pt label —
                  // drawn in `scrimTextPrimary` #FFFFFF — at about 1.07:1, i.e.
                  // an effectively blank light chip over the camera.
                  style={[styles.textModeAccessory, { backgroundColor: colors.mediaOverlayScrim }]}
                  onPress={() => {
                    haptic.light();
                    onBlankStart();
                  }}
                  accessibilityLabel={t('entry.createTextPosterA11y')}
                  accessibilityHint={t('entry.createTextPosterHint')}
                  accessibilityRole="button"
                >
                  <Text style={[styles.textModeBtnLabel, { color: colors.scrimTextPrimary }]}>
                    Aa
                  </Text>
                </AnimatedPressable>
              )
            : undefined
        }
      />

      {/* Drafts button — small affordance in the camera top bar, next to
          close (top-left). Only shown when draft resumption is supported
          and drafts exist. Transparent 44pt target (AGENTS.md §4: ordinary
          controls default to transparent) — the top scrim provides legibility
          and the brand-color dot is the status signal. No glass plate. */}
      {hasDrafts && (
        <AnimatedPressable
          style={[styles.draftsBtn, { top: insets.top + 8, left: 60 }]}
          hitSlop={HitSlop.around(Control.hit)}
          onPress={() => {
            haptic.light();
            setShowDrafts(true);
          }}
          accessibilityLabel={t('entry.openDraftsA11y')}
          accessibilityHint={t('entry.openDraftsHint')}
          accessibilityRole="button"
        >
          <AppIcon name="documents-outline" size="standard" color="scrimTextPrimary" decorative />
          <Text style={[styles.draftsBtnLabel, { color: colors.scrimTextPrimary }]} numberOfLines={1}>
            {t('entry.draftsButton')}
          </Text>
          {drafts.length > 1 ? (
            <View style={[styles.draftsCountBadge, { backgroundColor: colors.brand }]}>
              <Text style={[styles.draftsCountText, { color: colors.textInverse }]}>
                {drafts.length}
              </Text>
            </View>
          ) : (
            <View
              style={[
                styles.draftsBadge,
                { backgroundColor: colors.brand, borderColor: colors.mediaOverlayScrim },
              ]}
            />
          )}
        </AnimatedPressable>
      )}

      {/* ── Photos: MediaBrowserSheet (gallery) ──
          Accessible from the camera's gallery button via long-press (the
          power-user path for broad library access). The ordinary tap
          launches the zero-permission system picker directly. Confirms
          selection → onMediaSelected directly (no intermediate action page). */}
      <MediaBrowserSheet
        visible={showPhotos}
        onClose={() => setShowPhotos(false)}
        onConfirm={handlePhotosConfirm}
        maxSelections={mode === 'visual-search' ? 1 : isPoster ? 10 : 6}
        title={t('entry.selectPhotos')}
        showCameraTile={false}
        allowVideos
      />

      {/* ── Drafts sheet — simple list of resumable drafts ── */}
      <SheetContainer visible={showDrafts} onClose={() => setShowDrafts(false)} maxHeight={0.7}>
        <View style={styles.draftsSheetHeader}>
          <Text style={[styles.draftsSheetTitle, { color: colors.textPrimary }]}>{t('draftList.title')}</Text>
          <View style={styles.draftsHeaderActions}>
            <AnimatedPressable
              style={styles.allDraftsBtn}
              hitSlop={HitSlop.around(Control.hit)}
              onPress={() => {
                setShowDrafts(false);
                haptic.light();
                navigation.navigate('CreatorDraftList');
              }}
              accessibilityLabel={t('entry.allDraftsA11y')}
              accessibilityHint={t('entry.allDraftsHint')}
              accessibilityRole="button"
            >
              <Text style={[styles.allDraftsText, { color: colors.textPrimary }]}>{t('entry.allDrafts')}</Text>
            </AnimatedPressable>
            <AnimatedPressable
              style={styles.draftsCloseBtn}
              hitSlop={HitSlop.around(Control.hit)}
              onPress={() => setShowDrafts(false)}
              accessibilityLabel={t('entry.closeDraftsA11y')}
              accessibilityHint={t('entry.closeDraftsHint')}
              accessibilityRole="button"
            >
              <AppIcon concept="close" size="xl" color="textPrimary" decorative />
            </AnimatedPressable>
          </View>
        </View>
        <ScrollView
          style={styles.draftsList}
          contentContainerStyle={{ paddingBottom: insets.bottom + Space.lg }}
          showsVerticalScrollIndicator={false}
        >
          {drafts.length === 0 ? (
            <Text style={[styles.draftsEmpty, { color: colors.textMuted }]}>
              {t('entry.noDrafts')}
            </Text>
          ) : (
            <View style={styles.draftsGrid}>
              {drafts.map((draft) => (
                <AnimatedPressable
                  key={draft.id}
                  style={styles.draftCard}
                  accessibilityLabel={t('entry.resumeDraftA11y', { title: draft.title })}
                  accessibilityHint={t('entry.resumeDraftHint')}
                  onPress={() => handleOpenDraft(draft.id)}
                >
                  {draft.thumbnailUri ? (
                    <Image
                      source={{ uri: draft.thumbnailUri }}
                      style={[styles.draftThumb, { backgroundColor: colors.mediaOverlayScrim }]}
                      resizeMode="cover"
                    />
                  ) : (
                    <View
                      style={[
                        styles.draftThumb,
                        styles.draftThumbPlaceholder,
                        { backgroundColor: colors.mediaOverlayScrim },
                      ]}
                    >
                      <AppIcon
                        name={draft.type === 'poster' ? 'film-outline' : 'square-outline'}
                        size="xl"
                        color="scrimTextSecondary"
                        decorative
                      />
                    </View>
                  )}
                  <Text
                    style={[styles.draftTitle, { color: colors.textPrimary }]}
                    numberOfLines={1}
                  >
                    {draft.title}
                  </Text>
                  {draft.updatedAt ? (
                    <Text
                      style={[styles.draftTimestamp, { color: colors.textMuted }]}
                      numberOfLines={1}
                    >
                      {formatRelativeTime(draft.updatedAt)}
                    </Text>
                  ) : null}
                </AnimatedPressable>
              ))}
            </View>
          )}
          {canonicalDraftsLoading ? (
            <Text style={{ color: colors.textMuted, paddingTop: Space.md }} accessibilityRole="text">
              {t('entry.loadingShared')}
            </Text>
          ) : canonicalDraftsError ? (
            <View style={{ paddingTop: Space.md }}>
              <Text style={{ color: colors.warningText, fontSize: TypographyV2.body.size }} accessibilityRole="alert">
                {t('entry.sharedLoadError')}
              </Text>
              <AnimatedPressable
                onPress={() => void loadCanonicalDrafts()}
                style={{ minHeight: Control.row, justifyContent: 'center', alignSelf: 'flex-start', paddingRight: Space.md }}
                accessibilityRole="button"
                accessibilityLabel={t('entry.retrySharedA11y')}
                accessibilityHint={t('entry.retrySharedHint')}
              >
                <Text style={{ color: colors.brand, fontFamily: TypographyV2.bodyStrong.fontFamily, fontSize: TypographyV2.bodyStrong.size }}>
                  {t('entry.tryAgain')}
                </Text>
              </AnimatedPressable>
            </View>
          ) : null}
          {openCanonicalError ? (
            <View style={{ paddingVertical: Space.sm }}>
              <Text
                style={{ color: colors.warningText, fontSize: TypographyV2.body.size }}
                accessibilityRole="alert"
                accessibilityLiveRegion="polite"
              >
                {t('entry.openSharedError')}
              </Text>
              <AnimatedPressable
                onPress={() => void loadCanonicalDrafts()}
                style={{ minHeight: Control.row, justifyContent: 'center', alignSelf: 'flex-start', paddingRight: Space.md }}
                accessibilityRole="button"
                accessibilityLabel={t('entry.refreshSharedA11y')}
                accessibilityHint={t('entry.refreshSharedHint')}
              >
                <Text style={{ color: colors.brand, fontFamily: TypographyV2.bodyStrong.fontFamily, fontSize: TypographyV2.bodyStrong.size }}>
                  {t('entry.refreshList')}
                </Text>
              </AnimatedPressable>
            </View>
          ) : null}
          {invitations.length > 0 ? (
            <View style={{ marginTop: Space.lg }}>
              <Text
                style={[
                  styles.draftsSheetTitle,
                  { color: colors.textPrimary, marginBottom: Space.sm },
                ]}
              >
                {t('entry.invitationsTitle')}
              </Text>
              {invitations.map((draft) => (
                <AnimatedPressable
                  key={`invite:${draft.id}`}
                  disabled={openingCanonicalId === draft.id}
                  onPress={() => void openCanonicalDraft(draft, true)}
                  accessibilityRole="button"
                  accessibilityLabel={t('entry.acceptInviteA11y', { title: String((draft.metadata && (draft.metadata as Record<string, unknown>).title) || draft.type) })}
                  accessibilityHint={t('entry.acceptInviteHint')}
                  style={{
                    minHeight: Control.row, // a tappable list row declares the published row rung (48), not a 52 typed at the call site
                    justifyContent: 'center',
                    borderBottomWidth: StyleSheet.hairlineWidth,
                    borderBottomColor: colors.borderSubtle,
                  }}
                >
                  <Text style={{ color: colors.textPrimary, fontFamily: TypographyV2.bodyStrong.fontFamily, fontSize: TypographyV2.bodyStrong.size, lineHeight: TypographyV2.bodyStrong.lineHeight }}>
                    {openingCanonicalId === draft.id
                      ? t('entry.opening')
                      : t('entry.inviteRowTitle', {
                          title: String((draft.metadata as Record<string, unknown> | undefined)?.title || t('entry.untitledType', { type: t(`draftList.type${draft.type === 'poster' ? 'Poster' : draft.type === 'moodboard' ? 'Moodboard' : 'Look'}`) })),
                        })}
                  </Text>
                  <Text style={{ color: colors.textMuted, fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight }}>
                    {t('entry.canRole', { role: draft.collaboratorRole === 'editor' ? t('entry.roleEdit') : t('entry.roleView') })} ·{' '}
                    {t(`draftList.type${draft.type === 'poster' ? 'Poster' : draft.type === 'moodboard' ? 'Moodboard' : 'Look'}`)}
                  </Text>
                </AnimatedPressable>
              ))}
            </View>
          ) : null}
          {canonicalDrafts.length > 0 ? (
            <View style={{ marginTop: Space.lg }}>
              <Text
                style={[
                  styles.draftsSheetTitle,
                  { color: colors.textPrimary, marginBottom: Space.sm },
                ]}
              >
                {t('entry.sharedDraftsTitle')}
              </Text>
              {canonicalDrafts.map((draft) => (
                <AnimatedPressable
                  key={`canonical:${draft.id}`}
                  disabled={openingCanonicalId === draft.id}
                  onPress={() => void openCanonicalDraft(draft, false)}
                  accessibilityRole="button"
                  accessibilityLabel={t('entry.resumeSharedA11y', { title: String((draft.metadata as Record<string, unknown> | undefined)?.title || draft.type) })}
                  accessibilityHint={t('entry.resumeSharedHint')}
                  style={{
                    minHeight: Control.row, // a tappable list row declares the published row rung (48), not a 52 typed at the call site
                    justifyContent: 'center',
                    borderBottomWidth: StyleSheet.hairlineWidth,
                    borderBottomColor: colors.borderSubtle,
                  }}
                >
                  <Text style={{ color: colors.textPrimary, fontFamily: TypographyV2.bodyStrong.fontFamily, fontSize: TypographyV2.bodyStrong.size, lineHeight: TypographyV2.bodyStrong.lineHeight }}>
                    {openingCanonicalId === draft.id
                      ? t('entry.opening')
                      : String(
                          (draft.metadata as Record<string, unknown> | undefined)?.title ||
                            t('entry.untitledType', { type: t(`draftList.type${draft.type === 'poster' ? 'Poster' : draft.type === 'moodboard' ? 'Moodboard' : 'Look'}`) }),
                        )}
                  </Text>
                  <Text style={{ color: colors.textMuted, fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight }}>
                    {t(`entry.role${draft.collaboratorRole === 'owner' ? 'Owner' : draft.collaboratorRole === 'editor' ? 'Editor' : 'Viewer'}`)} · {formatRelativeTime(draft.serverUpdatedAt)}
                  </Text>
                </AnimatedPressable>
              ))}
            </View>
          ) : null}
        </ScrollView>
      </SheetContainer>
    </View>
  );
}

// ── Styles ─────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: MEDIA_STAGE_SURFACE,
  },

  // Camera view — "Aa" text-mode button (Instagram "Create" pattern).
  // Refined chrome: subtle dark fill + hairline white/10 border for
  // definition over bright previews. The visible glyph stays centered in a
  // preferred-size transparent target.
  textModeAccessory: {
    width: IconHitTarget.preferred,
    height: IconHitTarget.preferred,
    borderRadius: Radius.full,
    borderWidth: Stroke.standard,
    borderColor: EditorMaterial.plate.hairline,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  textModeBtnLabel: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: Typography.family.semibold,
  },

  // Drafts button — transparent preferred target (AGENTS.md §4: ordinary controls
  // default to transparent). No fill, no border — the top scrim provides
  // legibility and the brand-color dot is the status signal.
  draftsBtn: {
    position: 'absolute',
    minWidth: IconHitTarget.preferred,
    height: IconHitTarget.preferred,
    flexDirection: 'row',
    gap: Space.xs,
    paddingHorizontal: Space.xs,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 20,
  },
  draftsBtnLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  // Subtle brand-color dot — signals "there is something to resume".
  draftsBadge: {
    position: 'absolute',
    top: 10,
    left: Space.md + Space.xs,
    width: 7,
    height: 7,
    borderRadius: Radius.full,
    borderWidth: Stroke.standard,
  },
  // Count badge — when there are 2+ drafts, show the number instead of a dot.
  // Uses brand color fill with count text for clearer affordance.
  draftsCountBadge: {
    position: 'absolute',
    top: Space.xxs,
    left: Space.smMd,
    minWidth: 16,
    height: 16,
    paddingHorizontal: Space.xs,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  draftsCountText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: Typography.family.semibold,
  },

  // Drafts sheet
  draftsSheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.lg,
    paddingTop: Space.sm,
    paddingBottom: Space.sm,
  },
  draftsHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  allDraftsBtn: {
    minHeight: Control.row,
    paddingHorizontal: Space.sm,
    justifyContent: 'center',
  },
  allDraftsText: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
  },
  draftsSheetTitle: {
    fontSize: TypographyV2.screenTitle.size,
    lineHeight: TypographyV2.screenTitle.lineHeight,
    fontFamily: TypographyV2.screenTitle.fontFamily,
  },
  draftsCloseBtn: {
    width: IconHitTarget.preferred,
    height: IconHitTarget.preferred,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  draftsList: {
    flex: 1,
  },
  draftsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Space.md,
    paddingHorizontal: Space.lg,
  },
  draftCard: {
    width: MediaTile.md.width,
    gap: Space.xs,
  },
  draftThumb: {
    width: MediaTile.md.width,
    height: MediaTile.md.height,
    borderRadius: Radius.md,
  },
  draftThumbPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  draftTitle: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  draftTimestamp: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  draftsEmpty: {
    textAlign: 'center',
    paddingTop: Space.xl,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
  },

  // ── In-camera mode switcher (Look / Poster / Search) ──
  // Subtle text-based segmented control rendered into the camera's bottom
  // overlay area, above the shutter. Instagram-style progressive disclosure:
  // the viewfinder is default, modes are a tap away but never dominant.
  // pointerEvents="box-none" so taps pass through to the camera except on
  // the labels themselves.
  modeSwitcherContainer: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
});
