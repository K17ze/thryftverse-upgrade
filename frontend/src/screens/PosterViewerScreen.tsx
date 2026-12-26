import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  StatusBar,
  Pressable,
  useWindowDimensions,
  AppState,
  Image,
  ActivityIndicator,
  AccessibilityInfo,
  BackHandler } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import { useAppTheme } from '../theme/ThemeContext';
import { RootStackParamList } from '../navigation/types';
import { openProfile } from '../navigation/openProfile';
import { openProductDetail } from '../platform/product/openProductDetail';
import {
  fetchPosterStories,
  fetchPosterStoryById,
  recordPosterFrameView,
  setPosterFrameReaction,
  removePosterFrameReaction,
  createPosterReply,
  deletePosterStory,
  archivePosterStory,
  fetchPosterTags,
  addPosterTag,
  deletePosterTag,
  recordPosterTagClick } from '../services/postersApi';
import { usePosterStickerInteraction } from '../hooks/poster/usePosterStickerInteraction';
import type {
  PosterStory,
  PosterFrame,
  PosterReactionType,
  PosterTag,
  PosterSticker as ApiPosterSticker } from '../services/postersApi';
import { useStore } from '../store/useStore';
import { useToast } from '../context/ToastContext';
import { useHaptic } from '../hooks/useHaptic';
import { usePosterViewerGesture } from '../hooks/usePosterViewerGesture';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useConnectivity } from '../hooks/useConnectivity';
import { useAnalyticsEvent } from '../hooks/useAnalyticsEvent';
import { AvatarRing, Control, Elevation, HitSlop, LetterSpacing, Radius, Space, Typography, ZIndex } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { Motion } from '../theme/motionTokens';
import { isVideoUrl, shadeColor } from '../utils/posterPhysics';
import { videoFrameProgress, didVideoReachEnd } from '../creator/core/playback/posterPlayback';
import { AppIcon } from '../components/common/AppIcon';
import { IconSize } from '../theme/iconTokens';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { OfflineBanner } from '../components/OfflineBanner';
import { PosterViewerSkeleton } from '../components/skeletons/PosterViewerSkeleton';
import { PosterProgressSegments } from '../components/poster/PosterProgressSegments';
import { PosterStickerLayer } from '../components/poster/PosterStickerLayer';
import { MoodboardPosterFrame } from '../components/poster/MoodboardPosterFrame';
import { PosterReactionReplyBar } from '../components/poster/PosterReactionReplyBar';
import { HeartBurst } from '../components/poster/HeartBurst';
import { StickerInteractionPanel } from '../components/poster/StickerInteractionPanel';
import { ShareSheet } from '../components/ShareSheet';
import { PosterOptionsMenu } from '../components/poster/PosterOptionsMenu';
import { PosterTagManageSheet } from '../components/poster/PosterTagManageSheet';
import { CachedImage } from '../components/CachedImage';
import { VerificationBadge } from '../components/ui/VerificationBadge';
import { Video } from '../components/compat/Video';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring } from 'react-native-reanimated';
import { safeValidateDocument, POSTER_DEFAULT_BACKGROUND, type CreatorDocument, type CreatorLayer, type CreatorPage } from '../creator/core/projectStore/composition';
import { pageWithRenderedMedia } from '../creator/export/renderedViewDocument';
import { CreatorCanvas } from '../creator/canvas/CreatorCanvas';
import { PosterViewerTransition } from '../components/poster/PosterViewerTransition';
import * as Clipboard from 'expo-clipboard';
import {
  isAdaptivePlaylistUri,
  savePublishedFileToDevice,
} from '../services/publishedMediaSave';
import { Sentry } from '../platform/monitoring';
import { ConfirmationSheet } from '../components/ConfirmationSheet';
import { ApiRequestError } from '../lib/apiClient';
import { CreatorCredentialDisclosure } from '../creator/publish/CreatorCredentialDisclosure';

const TICK_MS = 50;

type NavT = NativeStackNavigationProp<RootStackParamList>;
type RouteT = RouteProp<RootStackParamList, 'PosterViewer'>;

export default function PosterViewerScreen() {
  const navigation = useNavigation<NavT>();
  const route = useRoute<RouteT>();
  const insets = useSafeAreaInsets();
  const { show } = useToast();
  const { t } = useAppTranslation('poster');
  const currentUser = useStore((state) => state.currentUser);
  const toggleSavedPosterStory = useStore((state) => state.toggleSavedPosterStory);
  const isSavedPosterStory = useStore((state) => state.isSavedPosterStory);
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  const reducedMotion = useReducedMotion();
  const { isOffline } = useConnectivity();
  const analyticsEvent = useAnalyticsEvent();
  const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = useWindowDimensions();
  const styles = React.useMemo(() => createStyles(colors, SCREEN_WIDTH, SCREEN_HEIGHT), [colors, SCREEN_WIDTH, SCREEN_HEIGHT]);

  const [stories, setStories] = React.useState<PosterStory[]>([]);
  const [storyIndex, setStoryIndex] = React.useState(0);
  const [frameIndex, setFrameIndex] = React.useState(0);
  const [isPaused, setIsPaused] = React.useState(false);
  const [isLoading, setIsLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<{ kind: 'connection' | 'offline' | 'missing' } | null>(null);
  const [mediaError, setMediaError] = React.useState(false);
  const [recordedFrames, setRecordedFrames] = React.useState<Set<string>>(new Set());
  const [posterTags, setPosterTags] = React.useState<PosterTag[]>([]);
  const [shareVisible, setShareVisible] = React.useState(false);
  const [moreMenuVisible, setMoreMenuVisible] = React.useState(false);
  const [isMuted, setIsMuted] = React.useState(true);
  const [mediaRetryKey, setMediaRetryKey] = React.useState(0);
  const [isBuffering, setIsBuffering] = React.useState(false);
  // Real playback position/duration for video frames — progression and
  // auto-advance follow actual playback, not the authored durationMs
  // (video end drives advance per the story-player contract).
  const [videoPositionMs, setVideoPositionMs] = React.useState(0);
  const [videoDurationMs, setVideoDurationMs] = React.useState(0);
  // Latest playback values + throttle marker — onPlaybackStatusUpdate
  // fires every ~200ms; React state syncs at ~500ms so the viewer doesn't
  // re-render twice per player tick.
  const videoPlaybackRef = React.useRef({ position: 0, duration: 0, lastSync: 0 });
  // Caption expand/collapse — 3-line clamp with "more" tap.
  const [captionExpanded, setCaptionExpanded] = React.useState(false);
  // Owner product-tag management (Pinterest product_tags / idea_pin_product_tagging
  // grammar): the sheet lists and removes this frame's tags; the placement
  // overlay captures the tap location for a new tag (normalised 0–1 against
  // the screen — the same space the hotspot layer renders in).
  const [tagSheetVisible, setTagSheetVisible] = React.useState(false);
  const [tagPlacement, setTagPlacement] = React.useState<{ id: string; title: string; priceGbp: number } | null>(null);
  const [tagBusy, setTagBusy] = React.useState(false);

  /* The frame on screen, resolved once, before anything that depends on it. The
     sticker owner needs it to clear an answer when playback moves on, and the
     hardware-back layer below needs to know whether a sticker panel is open. */
  const activeStory = stories[storyIndex];
  const activeFrame: PosterFrame | undefined = activeStory?.frames[frameIndex];

  // ── Sticker interaction ──────────────────────────────────────────────
  // Polls, quizzes, questions and style votes, with their results and the
  // reset that belongs to a frame change. Owned by `usePosterStickerInteraction`
  // so the in-flight guard, the announcement and the haptic tier exist once.
  const sticker = usePosterStickerInteraction({
    frameId: activeFrame?.id,
    haptic,
    show,
    t,
  });
  const {
    activeInteractionSticker,
    pollResult,
    quizResult,
    questionAnswer,
    questionAnswerSent,
    isStickerSubmitting,
    setQuestionAnswer,
    openSticker,
    closeSticker,
    votePoll,
    voteQuiz,
    voteStyle,
    submitQuestion,
  } = sticker;
  const [confirmSheet, setConfirmSheet] = React.useState<{
    visible: boolean;
    title: string;
    message: string;
    confirmLabel?: string;
    variant?: 'default' | 'danger';
    onConfirm: () => void;
  }>({ visible: false, title: '', message: '', onConfirm: () => {} });

  const storyId = route.params?.storyId;
  const startFrameIndex = route.params?.startFrameIndex ?? 0;

  // Android hardware back button — dismiss the topmost open layer first
  // (options menu → confirm sheet → share sheet → sticker panel); only
  // exit the viewer when nothing is open above the media. Without this,
  // hardware back would exit the viewer out from under an open sheet.
  React.useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      haptic.light();
      if (moreMenuVisible) {
        setMoreMenuVisible(false);
        return true;
      }
      if (confirmSheet.visible) {
        setConfirmSheet((s) => ({ ...s, visible: false }));
        return true;
      }
      if (shareVisible) {
        setShareVisible(false);
        return true;
      }
      if (activeInteractionSticker) {
        closeSticker();
        return true;
      }
      navigation.goBack();
      return true;
    });
    return () => subscription.remove();
  }, [navigation, haptic, moreMenuVisible, confirmSheet.visible, shareVisible, activeInteractionSticker, closeSticker]);

  React.useEffect(() => {
    let mounted = true;
    setIsLoading(true);
    setLoadError(null);

    const loadStories = async () => {
      try {
        if (storyId) {
          const story = await fetchPosterStoryById(storyId);
          if (!mounted) return;
          setStories([story]);
          setStoryIndex(0);
          setFrameIndex(Math.min(startFrameIndex, story.frames.length - 1));
        } else {
          const res = await fetchPosterStories({ active: true, limit: 50 });
          if (!mounted) return;
          setStories(res.items);
          setStoryIndex(0);
          setFrameIndex(0);
        }
      } catch (err: unknown) {
        if (!mounted) return;
        if (err instanceof ApiRequestError && (err.status === 404 || err.status === 410)) {
          setLoadError({ kind: 'missing' });
        } else if (isOffline) {
          setLoadError({ kind: 'offline' });
        } else {
          setLoadError({ kind: 'connection' });
        }
      } finally {
        if (mounted) setIsLoading(false);
      }
    };

    loadStories();
    return () => { mounted = false; };
  }, [storyId, startFrameIndex, isOffline]);

  // Clear recorded-frames set when the storyId changes so view counts are
  // re-recorded for a freshly opened story (prevents stale-set memory leak).
  React.useEffect(() => {
    setRecordedFrames(new Set());
  }, [storyId]);

  const isOwner = !!activeStory && !!currentUser && activeStory.creatorId === currentUser.id;

  // Video frames drive progression from real playback position; image/text
  // frames use the authored durationMs wall-clock timer.
  const isVideoFrame = !!activeFrame && (
    activeFrame.mediaType === 'video' || (!!activeFrame.mediaUrl && isVideoUrl(activeFrame.mediaUrl))
  );

  // blockAutoAdvance veto — any managed layer above the media (sticker
  // interaction panel, share sheet, options menu, confirm dialog), a
  // hold-pause, or a media error freezes playback AND progression.
  // Buffering vetoes auto-advance only — the video itself keeps loading.
  const overlayLayerOpen =
    !!activeInteractionSticker || shareVisible || moreMenuVisible || confirmSheet.visible;
  const playbackPaused = isPaused || overlayLayerOpen || mediaError;
  const blockAutoAdvance = playbackPaused || isBuffering;

  // Reset caption expansion whenever the frame changes so each frame starts
  // in its collapsed (3-line clamp) state.
  React.useEffect(() => {
    setCaptionExpanded(false);
  }, [activeFrame?.id]);

  // Parse the canonical composition document for WYSIWYG rendering. When
  // present, each page maps to a story frame and is rendered through the
  // same CreatorCanvas used in the editor, preserving all layers, geometry,
  // styles, and background.
  const compositionDoc = React.useMemo<CreatorDocument | null>(() => {
    if (!activeStory?.compositionDocument) return null;
    const result = safeValidateDocument(activeStory.compositionDocument);
    if (result.success && result.data && result.data.type === 'poster') {
      return result.data;
    }
    return null;
  }, [activeStory?.compositionDocument]);
  const credentialAssetIds = React.useMemo(() => {
    const ids = new Set<string>();
    for (const frame of activeStory?.frames ?? []) if (typeof frame.mediaAssetId === 'string') ids.add(frame.mediaAssetId);
    for (const page of compositionDoc?.pages ?? []) for (const layer of page.layers) {
      if (layer.type !== 'media') continue;
      const assetId = (layer.payload as Record<string, unknown>).mediaAssetId;
      if (typeof assetId === 'string') ids.add(assetId);
      const maskId = (layer as unknown as Record<string, unknown>).maskMediaAssetId;
      if (typeof maskId === 'string') ids.add(maskId);
    }
    return [...ids];
  }, [compositionDoc, activeStory?.frames]);

  // When the frame's published `media_url` is a rendered artifact (the
  // backend burned trim/speed/freeze/reverse/overlays into it at publish),
  // the canvas must play THAT — not the doc's raw source URI — so the
  // viewer shows exactly what was published. `pageWithRenderedMedia`
  // substitutes the artifact and keeps only live/interactive layers.
  const compositionPage = React.useMemo(
    () => pageForViewerFrame(
      compositionDoc?.pages[frameIndex] ?? null,
      activeFrame?.mediaUrl,
      activeFrame?.mediaType,
    ),
    [compositionDoc, frameIndex, activeFrame?.mediaUrl, activeFrame?.mediaType],
  );

  // The incoming side of the authored page transition — the NEXT frame's
  // doc page, with the same rendered-artifact substitution, so the
  // composite shows exactly what the viewer is about to land on. Requires
  // a matching next FRAME: a transition only ever runs inside one story —
  // page i+1 with no frame i+1 is a story boundary, not a transition
  // (the advance goes to the next story's first frame).
  const hasNextFrame = frameIndex + 1 < (activeStory?.frames.length ?? 0);
  const nextFrameMediaUrl = hasNextFrame ? activeStory?.frames[frameIndex + 1]?.mediaUrl : undefined;
  const nextFrameMediaType = hasNextFrame ? activeStory?.frames[frameIndex + 1]?.mediaType : undefined;
  const nextCompositionPage = React.useMemo(
    () => (hasNextFrame
      ? pageForViewerFrame(
          compositionDoc?.pages[frameIndex + 1] ?? null,
          nextFrameMediaUrl,
          nextFrameMediaType,
        )
      : null),
    [hasNextFrame, compositionDoc, frameIndex, nextFrameMediaUrl, nextFrameMediaType],
  );

  const goNextFrame = React.useCallback(() => {
    if (!activeStory) return;
    if (frameIndex < activeStory.frames.length - 1) {
      haptic.selection();
      setFrameIndex(frameIndex + 1);
      AccessibilityInfo.announceForAccessibility(
        t('viewer.frameOfTotal', { index: frameIndex + 2, total: activeStory.frames.length })
      );
    } else if (storyIndex < stories.length - 1) {
      haptic.selection();
      const nextStory = stories[storyIndex + 1];
      const nextCreator = nextStory?.creator?.username ?? nextStory?.creatorId ?? '';
      setStoryIndex(storyIndex + 1);
      setFrameIndex(0);
      AccessibilityInfo.announceForAccessibility(
        t('viewer.nowViewing', {
          creator: nextCreator,
          frame: t('viewer.frameOfTotal', { index: 1, total: nextStory?.frames.length ?? 1 }) })
      );
    }
    // At the last frame of the last story, do NOT auto-exit.
    // User must manually swipe down or tap X.
    // The progress timer simply stops advancing.
  }, [activeStory, frameIndex, storyIndex, stories.length, stories, haptic, t]);

  const goPrevFrame = React.useCallback(() => {
    if (frameIndex > 0) {
      haptic.selection();
      setFrameIndex(frameIndex - 1);
      AccessibilityInfo.announceForAccessibility(
        t('viewer.frameOfTotal', { index: frameIndex, total: activeStory?.frames.length ?? 1 })
      );
    } else if (storyIndex > 0) {
      haptic.selection();
      const prevStory = stories[storyIndex - 1];
      const prevCreator = prevStory?.creator?.username ?? prevStory?.creatorId ?? '';
      const prevFrameCount = prevStory?.frames.length ?? 1;
      setStoryIndex(storyIndex - 1);
      setFrameIndex(Math.max(0, prevFrameCount - 1));
      AccessibilityInfo.announceForAccessibility(
        t('viewer.nowViewing', {
          creator: prevCreator,
          frame: t('viewer.frameOfTotal', { index: prevFrameCount, total: prevFrameCount }) })
      );
    }
  }, [frameIndex, storyIndex, stories, activeStory, haptic, t]);

  // ── Story transition — flat scale/fade (flagship restraint) ─────────
  // Per audit: the 3D cube rotation reads as a "demo effect" rather than
  // flagship restraint. Replaced with a flatter spatial transition:
  // horizontal edge continuity + small scale/fade only, keeping the
  // progress bar and header stable. Reduced-motion = no transform.
  const storyScale = useSharedValue(1);
  const storyOpacity = useSharedValue(1);
  const prevStoryIndexRef = React.useRef(storyIndex);

  React.useEffect(() => {
    if (prevStoryIndexRef.current === storyIndex) return;
    prevStoryIndexRef.current = storyIndex;
    if (reducedMotion) {
      storyScale.value = 1;
      storyOpacity.value = 1;
      return;
    }
    // Subtle scale dip (0.94→1) + brief opacity fade (0.5→1) for a
    // clean crossfade that preserves edge continuity without a 3D demo.
    storyScale.value = 0.94;
    storyOpacity.value = 0.5;
    storyScale.value = withSpring(1, Motion.spring.entrance);
    storyOpacity.value = withSpring(1, Motion.spring.entrance);
  }, [storyIndex, storyScale, storyOpacity, reducedMotion]);

  const storyAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: storyScale.value }],
    opacity: storyOpacity.value }));

  // Skip to the next story (account) — used by swipe-left gesture.
  const goNextStory = React.useCallback(() => {
    if (storyIndex < stories.length - 1) {
      haptic.selection();
      setStoryIndex(storyIndex + 1);
      setFrameIndex(0);
    }
  }, [storyIndex, stories.length, haptic]);

  // Go to the previous story (account) — used by swipe-right gesture.
  const goPrevStory = React.useCallback(() => {
    if (storyIndex > 0) {
      haptic.selection();
      setStoryIndex(storyIndex - 1);
      setFrameIndex(0);
    }
  }, [storyIndex, haptic]);

  const handleDelete = async () => {
    if (!activeStory || !isOwner) return;
    haptic.medium();
    setConfirmSheet({
      visible: true,
      title: t('viewer.deleteTitle'),
      message: t('viewer.deleteBody'),
      confirmLabel: t('viewer.deleteConfirm'),
      variant: 'danger',
      onConfirm: async () => {
        try {
          await deletePosterStory(activeStory.id);
          show(t('viewer.deletedToast'), 'info');
          navigation.goBack();
        } catch {
          show(t('viewer.deleteFailed'), 'error');
        }
      } });
  };

  const handleArchive = async () => {
    if (!activeStory || !isOwner) return;
    haptic.medium();
    try {
      await archivePosterStory(activeStory.id);
      show(t('viewer.archivedToast'), 'info');
      navigation.goBack();
    } catch {
      show(t('viewer.archiveFailed'), 'error');
    }
  };

  // ── Owner product-tag management ────────────────────────────────────────
  // Pinterest product_tags grammar: the owner picks one of their own active
  // listings, then taps where the product appears on the frame. The tag is
  // keyed by the FRAME id (the contract GET/POST /posters/:posterId/tags).
  const handleCreateTagAt = async (locationX: number, locationY: number) => {
    if (!activeFrame || !tagPlacement || tagBusy || !isOwner) return;
    setTagBusy(true);
    const x = Math.min(1, Math.max(0, locationX / SCREEN_WIDTH));
    const y = Math.min(1, Math.max(0, locationY / SCREEN_HEIGHT));
    const { id: listingId, title } = tagPlacement;
    try {
      await addPosterTag(activeFrame.id, { listingId, label: title, x, y });
      haptic.light();
      setTagPlacement(null);
      refetchTags(activeFrame.id);
      show(t('placement.added'), 'success');
    } catch {
      show(t('placement.failed'), 'error');
    } finally {
      setTagBusy(false);
    }
  };

  const handleDeleteTag = async (tag: PosterTag) => {
    if (!activeFrame || tagBusy || !isOwner) return;
    setTagBusy(true);
    try {
      await deletePosterTag(activeFrame.id, tag.id);
      refetchTags(activeFrame.id);
      show(t('tags.removed'), 'info');
    } catch {
      show(t('tags.removeFailed'), 'error');
    } finally {
      setTagBusy(false);
    }
  };

  // Fetch shoppable product tags for the active FRAME. poster_tags rows
  // are keyed by posters.id — i.e. the frame id in the story model — not
  // the story id, so tags must be refetched on every frame change or the
  // hotspots never match (contract: GET /posters/:posterId/tags).
  const refetchTags = React.useCallback((frameId: string | undefined) => {
    if (!frameId) {
      setPosterTags([]);
      return;
    }
    let mounted = true;
    fetchPosterTags(frameId)
      .then((res) => {
        if (mounted) setPosterTags(res.items ?? []);
      })
      .catch(() => {
        if (mounted) setPosterTags([]);
      });
    return () => { mounted = false; };
  }, []);

  React.useEffect(() => {
    if (!activeFrame) {
      setPosterTags([]);
      return;
    }
    return refetchTags(activeFrame.id);
  }, [activeFrame?.id, refetchTags]);

  // Placement is per-frame: if playback advances mid-placement, abort rather
  // than dropping the tag on the wrong frame.
  React.useEffect(() => {
    setTagPlacement(null);
  }, [activeFrame?.id]);

  // Record view when frame changes
  React.useEffect(() => {
    if (!activeFrame || !activeStory || isOwner) return;
    if (recordedFrames.has(activeFrame.id)) return;

    setRecordedFrames((prev) => new Set(prev).add(activeFrame.id));
    recordPosterFrameView(activeFrame.id).catch((err: unknown) => { Sentry.captureException?.(err); });
  }, [activeFrame?.id, activeStory, isOwner, recordedFrames]);

  // Fire creator analytics v2 view event when a new story is viewed.
  // This feeds the summary/timeline/content-ranking dashboards. Only fires
  // once per story (not per frame) and skips self-views via ownerId.
  //
  // Attribution grammar: content_type names the TABLE the id lives in — the
  // backend resolves the owner from (content_type, content_id) via
  // CONTENT_TABLE_MAP (look→looks, poster→posters, story→poster_stories),
  // and rejects the event when the row does not resolve. This viewer plays
  // poster STORIES, so every event here records ('story', activeStory.id);
  // tagging a story id as 'poster' made every event unresolvable and the
  // creator's story analytics structurally dead. The pairing is locked by
  // creatorAnalyticsAttribution.test.ts.
  const recordedStoryIdsRef = React.useRef<Set<string>>(new Set());
  React.useEffect(() => {
    if (!activeStory || isOwner) return;
    if (recordedStoryIdsRef.current.has(activeStory.id)) return;
    recordedStoryIdsRef.current.add(activeStory.id);
    analyticsEvent.view('story', activeStory.id, {
      surface: 'poster_viewer',
      ownerId: activeStory.creatorId,
    });
  }, [activeStory?.id, isOwner, activeStory, analyticsEvent]);


  // Preload the next frame's media and the first frame of the next story
  // to eliminate blank-spinner gaps during navigation (reference apps
  // three-layer preloading pattern).
  React.useEffect(() => {
    if (!activeStory) return;

    const nextFrame = activeStory.frames[frameIndex + 1];
    if (nextFrame?.mediaUrl && !isVideoUrl(nextFrame.mediaUrl)) {
      Image.prefetch(nextFrame.mediaUrl).catch((err: unknown) => { Sentry.captureException?.(err); });
    } else if (nextFrame?.posterUrl) {
      // Video frames preload their poster still — the m3u8 itself streams.
      Image.prefetch(nextFrame.posterUrl).catch((err: unknown) => { Sentry.captureException?.(err); });
    }

    const nextStory = stories[storyIndex + 1];
    const nextStoryFirstFrame = nextStory?.frames[0];
    if (nextStoryFirstFrame?.mediaUrl && !isVideoUrl(nextStoryFirstFrame.mediaUrl)) {
      Image.prefetch(nextStoryFirstFrame.mediaUrl).catch((err: unknown) => { Sentry.captureException?.(err); });
    } else if (nextStoryFirstFrame?.posterUrl) {
      Image.prefetch(nextStoryFirstFrame.posterUrl).catch((err: unknown) => { Sentry.captureException?.(err); });
    }
  }, [activeStory, frameIndex, stories, storyIndex]);

  // Pause when app goes to background
  React.useEffect(() => {
    const sub = AppState.addEventListener('change', (nextAppState) => {
      if (nextAppState !== 'active') setIsPaused(true);
    });
    return () => sub.remove();
  }, []);

  // Auto-advance timer for image/text frames lives inside ViewerProgressBar
  // (below) — its 50ms tick re-renders only that subtree, not the whole
  // viewer. Video frames advance on playback end (video end drives advance
  // per the story-player contract); a wall-clock durationMs would cut a
  // longer video short or strand a shorter one on its last frame.

  // Video end drives advance. Progress itself tracks real playback position
  // via onPlaybackStatusUpdate; the last frame of the last story still
  // stops for a manual exit.
  React.useEffect(() => {
    if (!isVideoFrame || blockAutoAdvance || isLoading) return;
    const isLastFrameOfLastStory =
      frameIndex >= (activeStory?.frames.length ?? 1) - 1 &&
      storyIndex >= stories.length - 1;
    if (isLastFrameOfLastStory) return;
    if (didVideoReachEnd(videoPositionMs, videoDurationMs)) {
      goNextFrame();
    }
  }, [videoPositionMs, videoDurationMs, isVideoFrame, blockAutoAdvance, isLoading, frameIndex, storyIndex, activeStory?.frames.length, stories.length, goNextFrame]);

  // Reset media error, pause, and buffering state when frame changes.
  // For video frames, set buffering=true so the indicator shows until onLoad fires.
  // A short delay threshold prevents the buffering indicator from flashing
  // for videos that load quickly (only show after ~400ms).
  React.useEffect(() => {
    setMediaError(false);
    setIsPaused(false);
    setVideoPositionMs(0);
    setVideoDurationMs(0);
    videoPlaybackRef.current = { position: 0, duration: 0, lastSync: 0 };
    if (isVideoFrame) {
      // Delay showing the buffering indicator to avoid flash on fast loads.
      const thresholdTimer = setTimeout(() => setIsBuffering(true), 400);
      return () => clearTimeout(thresholdTimer);
    }
    setIsBuffering(false);
  }, [activeFrame?.id, isVideoFrame]);

  // Patch a frame's reaction state in `stories` — used for the optimistic
  // update, the server reconciliation, and the rollback on failure. Keyed
  // by frame id (not index) so it stays correct if the user navigates
  // while the API call is in flight.
  const patchFrameReaction = React.useCallback((
    frameId: string,
    viewerReaction: string | null,
    reactions?: Record<string, number>,
  ) => {
    setStories((prev) =>
      prev.map((story) => ({
        ...story,
        frames: story.frames.map((frame) =>
          frame.id === frameId
            ? { ...frame, viewerReaction, ...(reactions ? { reactions } : {}) }
            : frame
        ),
      }))
    );
  }, []);

  const handleReaction = React.useCallback(async (reaction: PosterReactionType) => {
    if (!activeFrame || !activeStory) return;
    haptic.light();
    const frameId = activeFrame.id;
    const prevReaction = activeFrame.viewerReaction;
    const prevCounts = activeFrame.reactions;
    // Optimistic in-session feedback: the reaction bar must reflect the
    // tap immediately — and "tap the same reaction again to remove" only
    // works once viewerReaction is set locally.
    const optimisticCounts = { ...prevCounts };
    if (prevReaction && prevReaction !== reaction) {
      optimisticCounts[prevReaction] = Math.max(0, (optimisticCounts[prevReaction] ?? 0) - 1);
    }
    if (prevReaction !== reaction) {
      optimisticCounts[reaction] = (optimisticCounts[reaction] ?? 0) + 1;
    }
    patchFrameReaction(frameId, reaction, optimisticCounts);
    try {
      const res = await setPosterFrameReaction(frameId, reaction);
      // Reconcile with the server's authoritative counts/viewerReaction.
      patchFrameReaction(frameId, res.viewerReaction ?? reaction, res.reactionCounts);
      analyticsEvent.like('story', activeStory.id, {
        surface: 'poster_viewer',
        ownerId: activeStory.creatorId,
      });
      AccessibilityInfo.announceForAccessibility(t('viewer.reactionSent'));
    } catch {
      // Roll back the optimistic patch so the UI matches server truth.
      patchFrameReaction(frameId, prevReaction, prevCounts);
      haptic.error();
      show(t('viewer.reactionFailed'), 'error');
    }
  }, [activeFrame, activeStory, haptic, show, analyticsEvent, t, patchFrameReaction]);

  // ── Gesture layer (pinch-to-zoom, swipe dismiss, tap zones, heart burst) ──
  // Extracted to usePosterViewerGesture hook — particle physics and gesture
  // handlers are identical to the previous inline implementation.
  const {
    rootGesture,
    dismissAnimatedStyle,
    zoomAnimatedStyle,
    leftZoneGesture,
    rightZoneGesture,
    heartBurst } = usePosterViewerGesture({
    activeFrame,
    activeStory,
    compositionDoc,
    reducedMotion,
    goPrevFrame,
    goNextFrame,
    goNextStory,
    goPrevStory,
    handleReaction,
    setIsPaused,
    navigation,
    haptic,
    currentUserId: currentUser?.id,
    announceStrings: {
      paused: t('viewer.paused'),
      resumed: t('viewer.resumed') } });

  // Throttled playback-status sync — the player ticks every ~200ms;
  // writing two React states per tick re-renders the whole viewer ~5×/s.
  // Refs always hold the latest values; state flushes at ~500ms cadence,
  // with an immediate flush on the end-of-video tick so auto-advance
  // never waits on the throttle window. Stable identity ([]) also keeps
  // the compat Video from re-subscribing its timeUpdate listener every
  // render.
  const handlePlaybackStatusUpdate = React.useCallback(
    (status: { positionMillis: number; durationMillis: number; isPlaying: boolean }) => {
      const st = videoPlaybackRef.current;
      st.position = status.positionMillis;
      st.duration = status.durationMillis;
      const now = Date.now();
      if (now - st.lastSync >= 500 || didVideoReachEnd(st.position, st.duration)) {
        st.lastSync = now;
        setVideoPositionMs(st.position);
        setVideoDurationMs(st.duration);
      }
    },
    []
  );

  const handleRemoveReaction = async () => {
    if (!activeFrame) return;
    const frameId = activeFrame.id;
    const prevReaction = activeFrame.viewerReaction;
    const prevCounts = activeFrame.reactions;
    // Optimistic clear — the button must un-highlight immediately.
    const optimisticCounts = { ...prevCounts };
    if (prevReaction) {
      optimisticCounts[prevReaction] = Math.max(0, (optimisticCounts[prevReaction] ?? 0) - 1);
    }
    patchFrameReaction(frameId, null, optimisticCounts);
    try {
      await removePosterFrameReaction(frameId);
    } catch {
      patchFrameReaction(frameId, prevReaction, prevCounts);
      show(t('viewer.reactionRemoveFailed'), 'error');
    }
  };

  const handleReply = async (text: string) => {
    if (!activeFrame || !activeStory) return;
    try {
      const replyId = `reply_${typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36)}`;
      await createPosterReply(activeFrame.id, { id: replyId, body: text });
      haptic.success();
      show(t('viewer.replySent'), 'success');
      analyticsEvent.comment('story', activeStory.id, {
        surface: 'poster_viewer',
        ownerId: activeStory.creatorId,
      });
      AccessibilityInfo.announceForAccessibility(t('viewer.replySent'));
    } catch {
      haptic.error();
      show(t('viewer.replyFailed'), 'error');
    }
  };

  // ── Sticker interaction handlers ─────────────────────────────────────
  // Poll votes, quiz answers, question replies and style votes live in
  // `usePosterStickerInteraction`, which owns the in-flight guard, the result
  // state and the reset that belongs to a frame change.

  const handleShare = () => {
    haptic.light();
    if (activeStory) {
      analyticsEvent.share('story', activeStory.id, {
        surface: 'poster_viewer',
        ownerId: activeStory.creatorId,
      });
    }
    setShareVisible(true);
  };

  const handleCopyLink = async () => {
    if (!activeStory) return;
    haptic.light();
    const url = `https://thryftverse.com/story/${activeStory.id}`;
    try {
      await Clipboard.setStringAsync(url);
      show(t('viewer.linkCopied'), 'info');
    } catch {
      show(t('viewer.copyLinkFailed'), 'error');
    }
  };

  // Save the published frame to the camera roll (Edits/Snap export parity).
  // The device work — permission, download, library write, and the rule that an
  // adaptive playlist is not a file anyone can keep — lives in
  // `services/publishedMediaSave`, which the Look detail uses for the same
  // action. This surface decides the wording and reports the outcome honestly.
  const handleSaveToCameraRoll = async () => {
    // Prefer the progressive MP4 — mediaUrl may be an m3u8 playlist for
    // processed/rendered video, which saves as playlist text, not video.
    const uri = activeFrame?.downloadUrl ?? activeFrame?.mediaUrl;
    if (!uri) return;
    if (isAdaptivePlaylistUri(uri)) {
      // Adaptive playlist with no progressive fallback on the row (e.g.
      // frames published before download_media_url existed) — saving it
      // would store playlist text, not a playable video.
      show(t('viewer.saveUnavailable'), 'info');
      return;
    }
    haptic.light();
    const isVideo = activeFrame?.mediaType === 'video' || isVideoUrl(uri);
    const ext = isVideo ? 'mp4' : 'jpg';
    const result = await savePublishedFileToDevice({
      uri,
      fileName: `thryft-save-${activeFrame?.id ?? Date.now()}.${ext}`,
    });
    if (result.ok) {
      show(t('viewer.savedToCameraRoll'), 'success');
      haptic.light();
      return;
    }
    if (result.cause === 'permission_denied') {
      show(t('viewer.photoPermission'), 'info');
      return;
    }
    Sentry.captureException?.(new Error(`poster media save ${result.cause}: ${result.detail ?? 'no detail'}`));
    show(t('viewer.saveFailed'), 'error');
  };

  // Consolidated "more" menu. Archive, delete, and
  // copy-link are tucked into an action sheet so the top bar stays clean
  // (only mute + close remain visible). Owner-only actions are gated.
  const handleMoreMenu = () => {
    haptic.light();
    setMoreMenuVisible(true);
  };

  const handleRetryMedia = () => {
    setMediaError(false);
    // Force media components to remount by incrementing a key.
    // This causes CachedImage/Video to re-fetch from the network.
    setMediaRetryKey((k) => k + 1);
  };

  if (isLoading) {
    return (
      <View style={styles.loadingContainer}>
        <StatusBar barStyle="light-content" />
        <PosterViewerSkeleton />
      </View>
    );
  }

  if (loadError) {
    const isMissing = loadError.kind === 'missing';
    const isOfflineErr = loadError.kind === 'offline';
    const errorIcon = isMissing
      ? 'trash-outline'
      : isOfflineErr
        ? 'cloud-offline-outline'
        : 'alert-circle-outline';
    const errorTitle = isMissing
      ? t('viewer.missingTitle')
      : isOfflineErr
        ? t('viewer.offlineTitle')
        : t('viewer.loadFailedTitle');
    const errorSub = isMissing
      ? t('viewer.missingBody')
      : isOfflineErr
        ? t('viewer.offlineBody')
        : t('viewer.loadFailedBody');
    const canRetry = !isMissing;
    return (
      <View style={styles.loadingContainer}>
        <StatusBar barStyle="light-content" />
        <AppIcon name={errorIcon} size={IconSize.display} color="scrimTextSecondary" accessible={false} />
        <Text style={styles.emptyText}>{errorTitle}</Text>
        <Text style={styles.emptySubText}>{errorSub}</Text>
        {canRetry ? (
          <AnimatedPressable
            onPress={() => {
              setLoadError(null);
              setIsLoading(true);
              // Re-trigger the load effect by calling the same fetch logic
              const reload = async () => {
                try {
                  if (storyId) {
                    const story = await fetchPosterStoryById(storyId);
                    setStories([story]);
                    setStoryIndex(0);
                    setFrameIndex(Math.min(startFrameIndex, story.frames.length - 1));
                  } else {
                    const res = await fetchPosterStories({ active: true, limit: 50 });
                    setStories(res.items);
                    setStoryIndex(0);
                    setFrameIndex(0);
                  }
                } catch (err: unknown) {
                  if (err instanceof ApiRequestError && (err.status === 404 || err.status === 410)) {
                    setLoadError({ kind: 'missing' });
                  } else if (isOffline) {
                    setLoadError({ kind: 'offline' });
                  } else {
                    setLoadError({ kind: 'connection' });
                  }
                } finally {
                  setIsLoading(false);
                }
              };
              void reload();
            }}
            style={styles.closeBtn}
            scaleValue={0.97}
            activeOpacity={0.85}
            hapticFeedback="light"
            accessibilityLabel={t('viewer.tryAgain')}
            accessibilityHint={t('viewer.tryAgainHint')}
          >
            <AppIcon concept="refresh" size={IconSize.sm} color="scrimTextPrimary" accessible={false} />
            <Text style={styles.closeBtnText}>{t('viewer.tryAgain')}</Text>
          </AnimatedPressable>
        ) : null}
        <AnimatedPressable
          onPress={() => navigation.goBack()}
          style={canRetry ? styles.secondaryBtn : styles.closeBtn}
          scaleValue={0.97}
          activeOpacity={0.85}
          hapticFeedback="light"
          accessibilityLabel={t('viewer.close')}
          accessibilityHint={t('viewer.closeHint')}
        >
          <Text style={styles.closeBtnText}>{t('viewer.close')}</Text>
        </AnimatedPressable>
      </View>
    );
  }

  if (!activeStory || !activeFrame) {
    return (
      <View style={styles.loadingContainer}>
        <StatusBar barStyle="light-content" />
        <Text style={styles.emptyText}>{t('viewer.noStories')}</Text>
        <AnimatedPressable
          onPress={() => navigation.goBack()}
          style={styles.closeBtn}
          scaleValue={0.97}
          activeOpacity={0.85}
          hapticFeedback="light"
          accessibilityLabel={t('viewer.close')}
          accessibilityHint={t('viewer.closeHint')}
        >
          <Text style={styles.closeBtnText}>{t('viewer.close')}</Text>
        </AnimatedPressable>
      </View>
    );
  }

  const creatorName = activeStory.creator.username ?? activeStory.creatorId;
  const minutesSincePosted = Math.max(1, Math.floor((Date.now() - new Date(activeStory.createdAt).getTime()) / (60 * 1000)));
  const postedTimeLabel = minutesSincePosted < 60
    ? t('viewer.minutesAgo', { count: minutesSincePosted })
    : t('viewer.hoursAgo', { count: Math.floor(minutesSincePosted / 60) });
  // Expiration time — shows how long until the story expires (24h lifecycle).
  const minutesUntilExpiry = Math.max(0, Math.floor((new Date(activeStory.expiresAt).getTime() - Date.now()) / (60 * 1000)));
  const expiryLabel = minutesUntilExpiry < 60
    ? t('viewer.minutesLeft', { count: minutesUntilExpiry })
    : t('viewer.hoursLeft', { count: Math.floor(minutesUntilExpiry / 60) });
  const isVideo = isVideoFrame;
  const videoProgress = videoFrameProgress(videoPositionMs, videoDurationMs);
  // At the last frame of the last story the progress timer stops advancing
  // — the user exits manually (swipe down or X).
  const isLastFrameOfLastStory =
    frameIndex >= activeStory.frames.length - 1 && storyIndex >= stories.length - 1;

  return (
    <GestureHandlerRootView style={styles.container}>
      {/* rootGesture = container swipe + pinch-zoom + zoom-pan on the shared
          ancestor so pinch works even over the tap zones. */}
      <GestureDetector gesture={rootGesture}>
        <Reanimated.View style={[StyleSheet.absoluteFill, dismissAnimatedStyle]}>
      <StatusBar barStyle="light-content" backgroundColor="transparent" translucent />

      {/* Background — canonical composition or legacy media.
          Wrapped in a Reanimated.View for the flat scale/fade story transition. */}
      <Reanimated.View style={[styles.mediaFull, storyAnimatedStyle]}>
      {activeStory?.contentType === 'moodboard' && activeStory.moodboardId ? (
        <MoodboardPosterFrame
          moodboardId={activeStory.moodboardId}
          width={SCREEN_WIDTH}
          height={SCREEN_HEIGHT}
        />
      ) : compositionDoc && compositionPage ? (
        // Authored page transitions composite here — during the last
        // resolveTransitionDurationMs of a wall-clock frame the outgoing
        // page renders under spec.a while the next page enters under
        // spec.b through the shared TransitionStage (same engine/spec as
        // the composer preview and the backend xfade mapping). Video
        // frames keep the video-end contract: no wall-clock composite
        // fights the playback clock. Keyed per frame+retry so the
        // transition clock resets with the progress timer.
        <PosterViewerTransition
          key={`pt-${activeFrame.id}-${mediaRetryKey}`}
          document={compositionDoc}
          pageIndex={frameIndex}
          spanMs={activeFrame.durationMs || 5000}
          blocked={blockAutoAdvance}
          holdAtEnd={isLastFrameOfLastStory}
          reducedMotion={reducedMotion}
          wallClockAdvance={!isVideoFrame}
          width={SCREEN_WIDTH}
          height={SCREEN_HEIGHT}
          a={
            <CreatorCanvas
              document={compositionDoc}
              page={compositionPage}
              canvasWidth={SCREEN_WIDTH}
              canvasHeight={SCREEN_HEIGHT}
              mode="view"
            />
          }
          b={
            nextCompositionPage ? (
              <CreatorCanvas
                document={compositionDoc}
                page={nextCompositionPage}
                canvasWidth={SCREEN_WIDTH}
                canvasHeight={SCREEN_HEIGHT}
                mode="view"
              />
            ) : null
          }
        />
      ) : isVideo && activeFrame.mediaUrl ? (
        <Video
          key={`video-${activeFrame.id}-${mediaRetryKey}`}
          source={{ uri: activeFrame.mediaUrl }}
          style={styles.mediaFull}
          shouldPlay={!playbackPaused}
          isMuted={isMuted}
          isLooping={false}
          resizeMode="cover"
          usePoster={!!activeFrame.posterUrl}
          posterSource={activeFrame.posterUrl ? { uri: activeFrame.posterUrl } : undefined}
          onLoad={() => setIsBuffering(false)}
          onError={() => { setMediaError(true); setIsBuffering(false); }}
          onPlaybackStatusUpdate={handlePlaybackStatusUpdate}
        />
      ) : activeFrame.mediaUrl ? (
        // Zoom gestures live on the root detector (shared ancestor of media
        // + tap zones) — a detector here only saw pinches in the thin chrome
        // strips the tap layer didn't cover.
        <Reanimated.View style={[styles.mediaFull, zoomAnimatedStyle]}>
          <CachedImage
            key={`img-${activeFrame.id}-${mediaRetryKey}`}
            uri={activeFrame.mediaUrl}
            style={styles.mediaFull}
            contentFit="cover"
            priority="high"
            containerStyle={StyleSheet.absoluteFill}
            onError={() => setMediaError(true)}
          />
        </Reanimated.View>
      ) : (
        <LinearGradient
          colors={(() => {
            // Text-frame background: a stated color shades by the app's own rule;
            // the fallback uses the engine's published default canvas color through
            // the same rule. The hand-picked '#1a1a1a' -> '#0a0a0a' pair this branch
            // used before followed no rule; the fallback endpoint is now the rule's
            // output for the default color ('#000000' — shadeColor clamps at 26pt
            // ink), which is the intended "deeper vignette" reading.
            const frameBg = activeFrame.backgroundColor ?? POSTER_DEFAULT_BACKGROUND;
            return [frameBg, shadeColor(frameBg, -18)];
          })()}
          start={{ x: 0.3, y: 0 }}
          end={{ x: 0.7, y: 1 }}
          style={styles.mediaFull}
        >
          {/* Subtle vignette for depth — Create-mode pattern */}
          <LinearGradient
            colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.18)']}
            style={styles.textFrameVignette}
            pointerEvents="none"
          />
          <Text
            style={[
              styles.textFrameContent,
              { color: activeFrame.backgroundColor === '#ffffff' ? '#000' : '#fff' },
            ]}
          >
            {activeFrame.caption}
          </Text>
        </LinearGradient>
      )}
      </Reanimated.View>

      <View style={styles.backdropOverlay} />

      {/* Top gradient scrim — ensures progress bar, username, and close button
          are always legible regardless of media content.
          Slightly stronger at the top edge so the meta row reads cleanly over
          bright media (white backgrounds, light product photography). */}
      <LinearGradient
        colors={['rgba(0,0,0,0.45)', 'rgba(0,0,0,0)']}
        style={styles.topScrim}
        pointerEvents="none"
      />

      {mediaError && (
        <View style={styles.mediaErrorOverlay}>
          <AppIcon name="alert-circle-outline" size={IconSize.display} color="scrimTextPrimary" accessible={false} />
          <Text style={styles.mediaErrorText}>{t('viewer.mediaErrorTitle')}</Text>
          <AnimatedPressable
            onPress={handleRetryMedia}
            style={styles.retryBtn}
            activeOpacity={0.8}
            scaleValue={0.97}
            hapticFeedback="light"
            accessibilityLabel={t('viewer.retryMedia')}
            accessibilityHint={t('viewer.retryMediaHint')}
          >
            <AppIcon concept="refresh" size={IconSize.sm} color="scrimTextPrimary" accessible={false} />
            <Text style={styles.retryBtnText}>{t('viewer.retryMedia')}</Text>
          </AnimatedPressable>
        </View>
      )}

      {/* Pause indicator — subtle pill with "Paused" label.
          Appears only when paused by long-press. Refined from a bare circle
          to a soft pill so it reads as a status, not a loading spinner. */}
      {isPaused && !mediaError && (
        <View style={styles.pauseIndicator} pointerEvents="none">
          <AppIcon name="pause" size={IconSize.sm} color="scrimTextSecondary" accessible={false} />
          <Text style={styles.pauseIndicatorText}>{t('viewer.paused')}</Text>
        </View>
      )}

      {/* Video buffering indicator — shows while video is loading/buffering.
          Progress bar pauses, subtle spinner shows. */}
      {isBuffering && !mediaError && !isPaused && (
        <View style={styles.bufferingIndicator} pointerEvents="none">
          <ActivityIndicator size="small" color={colors.scrimTextSecondary} />
        </View>
      )}

      {/* Double-tap heart burst — Core gesture.
          Shows a floating heart at the tap location that scales up and fades. */}
      {heartBurst && (
        <HeartBurst key={heartBurst.id} x={heartBurst.x} y={heartBurst.y} reducedMotion={reducedMotion} />
      )}

      <SafeAreaView style={styles.overlay} edges={['top', 'bottom']}>
        {/* Progress segments for frames in current story. The 50ms tick
            and auto-advance timer live inside ViewerProgressBar so the
            whole viewer doesn't re-render 20×/sec — only that subtree
            updates per tick. `frameKey` resets progress on frame/media
            retry changes. */}
        <ViewerProgressBar
          frameKey={`${activeFrame.id}:${mediaRetryKey}`}
          total={activeStory.frames.length}
          currentIndex={frameIndex}
          isVideo={isVideo}
          videoProgress={videoProgress}
          durationMs={activeFrame.durationMs || 5000}
          blocked={blockAutoAdvance}
          isPaused={playbackPaused}
          isLoading={isLoading}
          reducedMotion={reducedMotion}
          holdAtEnd={isLastFrameOfLastStory}
          onComplete={goNextFrame}
        />

        {/* Tap zones for frame navigation.
            The tap layer is positioned between the top meta row and the
            bottom footer using safe-area insets, so it never overlaps the
            reply bar or the top controls. Long-press on either zone pauses
            without advancing (the didLongPressRef flag prevents the tap
            from firing after a hold). */}
        <View
          style={[
            styles.tapLayer,
            { top: insets.top + 52, bottom: insets.bottom + 72 },
          ]}
          pointerEvents="box-none"
        >
          <GestureDetector gesture={leftZoneGesture}>
            <Reanimated.View
              style={styles.tapLeft}
              accessible
              accessibilityLabel={t('viewer.previousFrame')}
              accessibilityRole="button"
              accessibilityHint={t('viewer.prevFrameHint')}
            />
          </GestureDetector>
          <GestureDetector gesture={rightZoneGesture}>
            <Reanimated.View
              style={styles.tapRight}
              accessible
              accessibilityLabel={t('viewer.nextFrame')}
              accessibilityRole="button"
              accessibilityHint={t('viewer.nextFrameHint')}
            />
          </GestureDetector>
        </View>

        {/* Top meta row */}
        <View style={styles.topMetaRow}>
          <AnimatedPressable
            style={styles.authorBtn}
            onPress={() => {
              analyticsEvent.profileVisit('story', activeStory.id, {
                surface: 'poster_viewer',
                ownerId: activeStory.creatorId,
              });
              openProfile(navigation, activeStory.creatorId, currentUser?.id);
            }}
            activeOpacity={0.85}
            scaleValue={0.97}
            hapticFeedback="light"
            accessibilityLabel={t('viewer.openProfileA11y', { name: creatorName })}
            accessibilityRole="button"
            accessibilityHint={t('viewer.openProfileHint')}
          >
            {activeStory.creator.avatar ? (
              <CachedImage
                uri={activeStory.creator.avatar}
                style={styles.authorAvatar}
                // The ring rides containerStyle, not `style`: CachedImage
                // applies `style` to the container AND the image, which would
                // draw a second hairline inside the first.
                containerStyle={[styles.authorAvatarRing, { borderRadius: Radius.full, overflow: 'hidden' }]}
                contentFit="cover"
              />
            ) : (
              <View style={[styles.authorAvatar, styles.authorAvatarPlaceholder, styles.authorAvatarRing]}>
                <Text style={styles.authorAvatarText}>{creatorName[0]?.toUpperCase()}</Text>
              </View>
            )}
            <Text style={styles.authorName}>@{creatorName}</Text>
            {activeStory.creator.isVerified && activeStory.creator.verificationTier && (
              <VerificationBadge tier={activeStory.creator.verificationTier} compact />
            )}
            <Text style={styles.postedTime}>{'\u2022'} {postedTimeLabel}</Text>
          </AnimatedPressable>

          <View style={styles.topControlRow}>
            {/* Mute is only meaningful on video frames — hide it for
                image/text frames so the chrome stays honest. */}
            {isVideo && (
              <AnimatedPressable
                style={styles.topIconBtn}
                onPress={() => { haptic.patterns.toggle(); setIsMuted((m) => !m); }}
                activeOpacity={0.85}
                scaleValue={0.97}
                hapticFeedback="light"
                accessibilityLabel={isMuted ? t('viewer.unmute') : t('viewer.mute')}
                accessibilityRole="button"
                accessibilityHint={t('viewer.muteHint')}
              >
                <AppIcon name={isMuted ? 'volume-mute-outline' : 'volume-high-outline'} size={IconSize.md} color="scrimTextPrimary" accessible={false} />
              </AnimatedPressable>
            )}
            <AnimatedPressable
              style={styles.topIconBtn}
              onPress={handleMoreMenu}
              activeOpacity={0.85}
              scaleValue={0.97}
              hapticFeedback="light"
              accessibilityLabel={t('viewer.moreOptions')}
              accessibilityRole="button"
              accessibilityHint={t('viewer.moreOptionsHint')}
            >
              <AppIcon concept="more" size={IconSize.md} color="scrimTextPrimary" accessible={false} />
            </AnimatedPressable>
            <AnimatedPressable
              style={styles.topIconBtn}
              onPress={() => navigation.goBack()}
              activeOpacity={0.85}
              scaleValue={0.97}
              hapticFeedback="light"
              accessibilityLabel={t('viewer.closeViewer')}
              accessibilityRole="button"
              accessibilityHint={t('viewer.closeHint')}
            >
              <AppIcon name="close" size={IconSize.lg} color="scrimTextPrimary" accessible={false} />
            </AnimatedPressable>
          </View>
        </View>

        {/* Offline banner — surfaces connectivity loss below the header
            chrome and above the media content. Returns null when online. */}
        {isOffline && (
          <OfflineBanner onRetry={handleRetryMedia} />
        )}

        {/* Stickers overlay — the visual layer is skipped when rendering a
            canonical composition (the composition canvas already paints all
            layers), but the tap-target overlays render on EVERY path:
            CreatorCanvas view-mode paints stickers as flat non-interactive
            layers, so polls/quizzes/mentions on composer-published stories
            would otherwise be dead. Hitboxes are centered on the sticker's
            normalized (x, y) center and sized by base box × sticker.scale
            with its rotation applied — a fixed box ignored the transform
            and blanketed the center nav tap zones. */}
        {activeFrame.stickers.length > 0 && (
          <>
            {!compositionDoc && (
              <PosterStickerLayer
                stickers={activeFrame.stickers}
                containerWidth={SCREEN_WIDTH}
                containerHeight={SCREEN_HEIGHT}
              />
            )}
            {/* Mention sticker tap targets — the PosterStickerLayer renders
                stickers with pointerEvents="none" in view mode, so we overlay
                transparent Pressables at mention sticker positions for
                tap-to-view-profile functionality. */}
            <View style={styles.mentionTapLayer} pointerEvents="box-none">
              {activeFrame.stickers
                .filter((s) => s.type === 'mention' && s.payload.userId)
                .map((sticker) => {
                  const targetW = 60 * (sticker.scale || 1);
                  const targetH = 48 * (sticker.scale || 1);
                  return (
                    <Pressable
                      key={sticker.id}
                      style={[
                        styles.mentionTapTarget,
                        {
                          left: sticker.x * SCREEN_WIDTH - targetW / 2,
                          top: sticker.y * SCREEN_HEIGHT - targetH / 2,
                          width: targetW,
                          height: targetH,
                          transform: [{ rotate: `${sticker.rotation ?? 0}deg` }] },
                      ]}
                      hitSlop={HitSlop.around(IconSize.compact)}
                      accessibilityLabel={t('viewer.viewProfileA11y', { username: sticker.payload.username })}
                      accessibilityRole="button"
                      accessibilityHint={t('viewer.viewProfileHint')}
                      onPress={() => {
                        if (sticker.payload.userId) {
                          haptic.light();
                          openProfile(navigation, sticker.payload.userId, currentUser?.id);
                        }
                      }}
                    />
                  );
                })}
            </View>

            {/* Interactive sticker tap targets — poll, quiz, question, and
                style_vote stickers are tappable to open an interaction panel.
                The PosterStickerLayer renders these with pointerEvents="none"
                in view mode, so we overlay transparent Pressables at each
                interactive sticker's position. Tapping opens a panel with
                the sticker's options or input field. */}
            <View style={styles.stickerInteractionLayer} pointerEvents="box-none">
              {activeFrame.stickers
                .filter((s) => s.type === 'poll' || s.type === 'quiz' || s.type === 'question' || s.type === 'style_vote')
                .map((sticker) => {
                  const targetW = 160 * (sticker.scale || 1);
                  const targetH = 120 * (sticker.scale || 1);
                  return (
                    <Pressable
                      key={sticker.id}
                      style={[
                        styles.stickerTapTarget,
                        {
                          left: sticker.x * SCREEN_WIDTH - targetW / 2,
                          top: sticker.y * SCREEN_HEIGHT - targetH / 2,
                          width: targetW,
                          height: targetH,
                          transform: [{ rotate: `${sticker.rotation ?? 0}deg` }] },
                      ]}
                      hitSlop={HitSlop.around(IconSize.compact)}
                      accessibilityLabel={
                        sticker.type === 'poll' ? t('viewer.pollA11y', { question: sticker.payload.question }) :
                        sticker.type === 'quiz' ? t('viewer.quizA11y', { question: sticker.payload.question }) :
                        sticker.type === 'question' ? t('viewer.questionA11y', { question: sticker.payload.question }) :
                        t('viewer.styleVoteA11y', { question: sticker.payload.question })
                      }
                      accessibilityRole="button"
                      accessibilityHint={
                        sticker.type === 'question' ? t('viewer.answerHint') : t('viewer.voteHint')
                      }
                      onPress={() => openSticker(sticker)}
                    />
                  );
                })}
            </View>
          </>
        )}

        {/* Shoppable product tag hotspots — only for the current frame.
            Coordinates are normalized (0–1) relative to the frame media.
            Dot-only at rest: the frame's painted product card (composition
            canvas, or the listing sticker on a legacy frame) already carries
            the title and price — a persistent label under the dot would
            restate it. Tap opens the product detail and records the click
            demand signal. */}
        {posterTags.length > 0 && (
          <View style={styles.tagLayer} pointerEvents="box-none">
            {posterTags.map((tag) => (
              <View
                key={tag.id}
                style={[
                  styles.tagHotspot,
                  {
                    left: tag.x * SCREEN_WIDTH,
                    top: tag.y * SCREEN_HEIGHT },
                ]}
              >
                <AnimatedPressable
                  hitSlop={HitSlop.around(IconSize.compact)}
                  accessibilityLabel={tag.label}
                  accessibilityRole="button"
                  accessibilityHint={t('viewer.viewTaggedProduct')}
                  onPress={() => handleTagPress(tag, activeStory, activeFrame, navigation, haptic, show, analyticsEvent, t)}
                  style={styles.tagDot}
                >
                  <View style={[styles.tagDotInner, { backgroundColor: colors.brand }]} />
                </AnimatedPressable>
              </View>
            ))}
          </View>
        )}

        {/* Owner tag placement — Pinterest idea_pin_product_tagging preview
            grammar: after a listing is picked, the owner taps where the
            product appears on the frame. The tap becomes the tag's normalised
            (0–1) anchor; Cancel aborts without writing anything. */}
        {tagPlacement && activeFrame && isOwner && (
          <>
            <Pressable
              style={styles.placementLayer}
              onPress={(event) => {
                void handleCreateTagAt(event.nativeEvent.locationX, event.nativeEvent.locationY);
              }}
              accessibilityRole="button"
              accessibilityLabel={t('placement.hint')}
              disabled={tagBusy}
            />
            <View style={[styles.placementBanner, { top: insets.top + Space.xxl }]} pointerEvents="box-none">
              <Text style={styles.placementBannerText}>{t('placement.hint')}</Text>
              <Pressable
                onPress={() => setTagPlacement(null)}
                hitSlop={HitSlop.around(IconSize.compact)}
                accessibilityRole="button"
                accessibilityLabel={t('placement.cancel')}
                style={styles.placementCancel}
              >
                <Text style={styles.placementCancelText}>{t('placement.cancel')}</Text>
              </Pressable>
            </View>
          </>
        )}

        {/* Caption — skipped when rendering canonical composition.
            3-line clamp with "more" tap to expand.
            The caption sits above the reply bar with deliberate spacing so
            the reply bar remains the primary interactive element. */}
        <LinearGradient
          colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.45)', 'rgba(0,0,0,0.82)']}
          style={[styles.footerGradient, { bottom: 0 }]}
          pointerEvents="none"
        />

        <View style={[styles.viewerFooter, { bottom: insets.bottom }]} pointerEvents="box-none">
          {!compositionDoc && activeFrame.caption && activeFrame.mediaType !== 'text' && (
            <Pressable
              style={styles.captionWrap}
              onPress={() => { haptic.selection(); setCaptionExpanded((v) => !v); }}
              accessibilityLabel={captionExpanded ? t('viewer.collapseCaption') : t('viewer.expandCaption')}
              accessibilityRole="button"
              accessibilityHint={t('viewer.captionHint')}
            >
              <Text
                style={styles.captionText}
                numberOfLines={captionExpanded ? undefined : 3}
              >
                <Text style={styles.captionAuthor}>@{creatorName} </Text>
                {activeFrame.caption}
                {!captionExpanded && (
                  <Text style={styles.captionMore}>{t('viewer.more')}</Text>
                )}
              </Text>
            </Pressable>
          )}

          {/* Subtle expiry indicator — moved here from the top meta row so the
              top stays clean. Sits between caption and
              reply bar as quiet metadata, not a loud badge. */}
          {!compositionDoc && (
            <Text style={styles.footerExpiry} pointerEvents="none">
              {expiryLabel}
            </Text>
          )}

          <CreatorCredentialDisclosure assetIds={credentialAssetIds} overlay />
          <PosterReactionReplyBar
            allowReactions={activeStory.allowReactions}
            allowReplies={activeStory.allowReplies}
            viewerReaction={activeFrame.viewerReaction}
            onReaction={handleReaction}
            onRemoveReaction={handleRemoveReaction}
            onReply={handleReply}
            isOwner={isOwner}
            viewerCount={activeStory.uniqueViewerCount}
            onShowActivity={() => navigation.navigate('PosterStoryActivity', { storyId: activeStory.id })}
            onShare={handleShare}
            onSave={() => {
              haptic.light();
              toggleSavedPosterStory(activeStory.id);
              const isNowSaved = !isSavedPosterStory(activeStory.id);
              if (isNowSaved) {
                analyticsEvent.save('story', activeStory.id, {
                  surface: 'poster_viewer',
                  ownerId: activeStory.creatorId,
                });
              }
              show(isNowSaved ? t('viewer.savedToast') : t('viewer.unsavedToast'), 'info');
            }}
            isSaved={isSavedPosterStory(activeStory.id)}
          />
        </View>
        {/* Sticker interaction panel — slides up from the bottom when a
            poll, quiz, question, or style_vote sticker is tapped. Shows
            the question, tappable options (with live results after voting),
            or a text input for question stickers. Dismissed by tapping
            outside or pressing close. */}
        {activeInteractionSticker && (
          <StickerInteractionPanel
            sticker={activeInteractionSticker}
            pollResult={pollResult}
            quizResult={quizResult}
            questionAnswer={questionAnswer}
            questionAnswerSent={questionAnswerSent}
            isSubmitting={isStickerSubmitting}
            onQuestionAnswerChange={setQuestionAnswer}
            onPollVote={(optionId) => votePoll(optionId)}
            onQuizVote={(optionId) => voteQuiz(optionId)}
            onQuestionSubmit={() => submitQuestion()}
            onStyleVote={(optionId) => voteStyle(optionId)}
            onDismiss={closeSticker}
            colors={colors}
          />
        )}
      </SafeAreaView>

      <ShareSheet
        visible={shareVisible}
        onDismiss={() => setShareVisible(false)}
        url={`https://thryftverse.com/story/${activeStory.id}`}
        title={`@${creatorName}'s story`}
        imageUri={activeFrame.mediaUrl || activeStory.creator.avatar || undefined}
      />
      <ConfirmationSheet
        visible={confirmSheet.visible}
        onDismiss={() => setConfirmSheet((s) => ({ ...s, visible: false }))}
        title={confirmSheet.title}
        message={confirmSheet.message}
        confirmLabel={confirmSheet.confirmLabel ?? t('common:buttons.confirm')}
        variant={confirmSheet.variant ?? 'default'}
        onConfirm={() => { confirmSheet.onConfirm(); setConfirmSheet((s) => ({ ...s, visible: false })); }}
      />
      <PosterOptionsMenu
        visible={moreMenuVisible}
        isOwner={!!isOwner}
        canSaveMedia={!!activeFrame?.mediaUrl}
        onClose={() => setMoreMenuVisible(false)}
        onCopyLink={() => { setMoreMenuVisible(false); void handleCopyLink(); }}
        onSaveToCameraRoll={() => { setMoreMenuVisible(false); void handleSaveToCameraRoll(); }}
        // Archive/Delete open the ConfirmationSheet (also a Modal) — defer
        // until the options sheet has dismissed so the two modals never
        // race each other during presentation.
        onArchive={() => { setMoreMenuVisible(false); setTimeout(() => { void handleArchive(); }, 250); }}
        onDelete={() => { setMoreMenuVisible(false); setTimeout(() => { void handleDelete(); }, 250); }}
        onReport={activeStory ? () => {
          setMoreMenuVisible(false);
          setTimeout(() => {
            navigation.navigate('Report', {
              type: 'ugc',
              ugcSubjectType: 'poster',
              targetId: activeStory.id,
            });
          }, 250);
        } : undefined}
        onManageProductTags={isOwner && activeFrame ? () => {
          setMoreMenuVisible(false);
          // Defer until the options sheet has dismissed so the two modals
          // never race each other during presentation (same grammar as
          // Archive/Delete).
          setTimeout(() => { setTagSheetVisible(true); }, 250);
        } : undefined}
      />
      <PosterTagManageSheet
        visible={tagSheetVisible && !!activeFrame}
        frameId={activeFrame?.id}
        tags={posterTags}
        ownerId={currentUser?.id}
        onClose={() => setTagSheetVisible(false)}
        onStartPlacement={(listing) => {
          setTagSheetVisible(false);
          // The placement overlay takes over from here — the owner taps where
          // the product appears on THIS frame.
          setTagPlacement(listing);
        }}
        onDeleteTag={(tag) => { void handleDeleteTag(tag); }}
      />
        </Reanimated.View>
      </GestureDetector>
    </GestureHandlerRootView>
  );
}

// Rendered-artifact substitution for one doc page — shared by the visible
// page and the transition's incoming page so both show what was actually
// published (not the doc's raw source URI). Returns the authored page
// verbatim when the frame has no rendered artifact to substitute.
function pageForViewerFrame(
  page: CreatorPage | null,
  mediaUrl: string | undefined,
  mediaType: PosterFrame['mediaType'] | undefined,
): CreatorPage | null {
  if (!page) return null;
  if (!mediaUrl) return page;
  const mediaLayer = page.layers.find((l) => l.type === 'media' && !l.hidden);
  if (!mediaLayer || mediaLayer.type !== 'media') return page;
  if (mediaLayer.payload.mediaUri === mediaUrl) return page;
  return pageWithRenderedMedia(
    page,
    mediaUrl,
    mediaType === 'video' ? 'video' : 'image',
  );
}

// Extracted tag-press handler to keep the component body focused on render.
// Tag clicks are recorded against the FRAME id — poster_tags rows are
// keyed by posters.id, not story id.
function handleTagPress(
  tag: PosterTag,
  activeStory: PosterStory,
  activeFrame: PosterFrame,
  navigation: NativeStackNavigationProp<RootStackParamList>,
  haptic: ReturnType<typeof useHaptic>,
  show: (message: string, type?: 'info' | 'error' | 'success') => void,
  analyticsEvent: ReturnType<typeof useAnalyticsEvent>,
  t: (key: string) => string,
) {
  haptic.selection();
  recordPosterTagClick(activeFrame.id, tag.id).catch((err: unknown) => { Sentry.captureException?.(err); });
  analyticsEvent.productClick('story', activeStory.id, {
    surface: 'poster_viewer',
    ownerId: activeStory.creatorId,
  });
  if (tag.listingId) {
    openProductDetail(navigation, { referenceKind: 'listing', canonicalId: tag.listingId, sourceSurface: 'PosterViewer' });
  } else {
    show(t('viewer.productUnavailable'), 'info');
  }
}

// ── Progress ticker ──────────────────────────────────────────────────
// Owns the 50ms progress tick and the wall-clock auto-advance timer for
// image/text frames so the whole viewer doesn't re-render 20×/sec — only
// this subtree updates per tick. Video frames bypass the timer: progress
// tracks the (throttled) real playback position and the parent advances
// on playback end.
interface ViewerProgressBarProps {
  /** Frame identity (+ media retry) — a change resets progress to 0. */
  frameKey: string;
  total: number;
  currentIndex: number;
  isVideo: boolean;
  /** Real playback progress for video frames (0..1). */
  videoProgress: number;
  /** Authored wall-clock duration for image/text frames. */
  durationMs: number;
  /** Auto-advance veto (pause, overlay layer, media error, buffering). */
  blocked: boolean;
  /** Paused flag for the progress bar's accessibility label. */
  isPaused: boolean;
  isLoading: boolean;
  reducedMotion: boolean;
  /** Last frame of the last story — fill stops, no auto-advance. */
  holdAtEnd: boolean;
  onComplete: () => void;
}

const ViewerProgressBar = React.memo(function ViewerProgressBar({
  frameKey,
  total,
  currentIndex,
  isVideo,
  videoProgress,
  durationMs,
  blocked,
  isPaused,
  isLoading,
  reducedMotion,
  holdAtEnd,
  onComplete,
}: ViewerProgressBarProps) {
  const [progress, setProgress] = React.useState(0);
  // Always-current complete callback — keeps the interval effect out of
  // the churn when goNextFrame's identity changes between renders.
  const onCompleteRef = React.useRef(onComplete);
  onCompleteRef.current = onComplete;

  // Render-phase reset (React-endorsed derived-state pattern): zero the
  // fill synchronously with the frame change so no stale fill paints on
  // the newly active segment for even a single frame.
  const [prevFrameKey, setPrevFrameKey] = React.useState(frameKey);
  if (prevFrameKey !== frameKey) {
    setPrevFrameKey(frameKey);
    setProgress(0);
  }

  React.useEffect(() => {
    if (isVideo || blocked || isLoading || holdAtEnd) return;

    // Reduced-motion: no animated fill — just advance after the duration.
    if (reducedMotion) {
      const timeoutId = setTimeout(() => {
        onCompleteRef.current();
      }, durationMs);
      return () => clearTimeout(timeoutId);
    }

    const intervalId = setInterval(() => {
      setProgress((prev) => {
        const next = prev + TICK_MS / durationMs;
        if (next >= 1) {
          clearInterval(intervalId);
          onCompleteRef.current();
          return 0;
        }
        return next;
      });
    }, TICK_MS);

    return () => clearInterval(intervalId);
  }, [frameKey, isVideo, blocked, isLoading, holdAtEnd, reducedMotion, durationMs]);

  return (
    <PosterProgressSegments
      total={total}
      currentIndex={currentIndex}
      progress={isVideo ? videoProgress : progress}
      isPaused={isPaused}
      isLoading={isLoading}
      reducedMotion={reducedMotion}
    />
  );
});

function createStyles(colors: ReturnType<typeof useAppTheme>['colors'], screenWidth: number, screenHeight: number) {
  return StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background },
  loadingContainer: {
    flex: 1,
    backgroundColor: colors.background,
    justifyContent: 'center',
    alignItems: 'center',
    gap: Space.md },
  emptyText: {
    color: colors.scrimTextPrimary,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily },
  emptySubText: {
    color: colors.scrimTextSecondary,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    textAlign: 'center' },
  closeBtn: {
    paddingHorizontal: Space.mdLg,
    paddingVertical: Space.sm,
    borderRadius: Radius.full,
    // Near-transparent chrome. Legibility
    // comes from the top scrim + text shadows, not an opaque pill fill.
    backgroundColor: colors.glassBorder },
  closeBtnText: {
    color: colors.scrimTextPrimary,
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.body.size },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xsSm,
    paddingHorizontal: Space.mdLg,
    paddingVertical: Space.sm,
    borderRadius: Radius.full,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.glassBorder },
  mediaFull: {
    position: 'absolute',
    width: screenWidth,
    height: screenHeight,
    justifyContent: 'center',
    alignItems: 'center' },
  textFrameContent: {
    fontFamily: Typography.family.bold,
    fontSize: TypographyV2.sectionTitle.size,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing,
    textAlign: 'center',
    paddingHorizontal: Space.xl,
    textShadowColor: colors.shadow,
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 12 },
  textFrameVignette: {
    ...StyleSheet.absoluteFill },
  backdropOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.overlay },
  // Top gradient scrim — ensures chrome legibility over any media content
  topScrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 160,
    zIndex: 5 },
  overlay: {
    flex: 1,
    paddingHorizontal: Space.smMd },
  // Tap layer positioned between the top meta row and the bottom footer
  // using safe-area insets. This replaces the fragile Space.xxl*10-40 math.
  tapLayer: {
    position: 'absolute',
    left: 0,
    right: 0,
    flexDirection: 'row',
    zIndex: 5 },
  // Tap zones: left third for previous frame,
  // right two-thirds for next frame. The "next" action is the primary
  // intent (users advance forward far more often than they go back),
  // so it gets the larger hit area.
  tapLeft: {
    flex: 1 },
  tapRight: {
    flex: 2 },
  topMetaRow: {
    marginTop: Space.xsSm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.xsSm,
    zIndex: ZIndex.elevated },
  authorBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    minHeight: Control.row,
    borderRadius: Radius.full,
    paddingHorizontal: Space.xsSm,
    // Near-transparent chrome. The author
    // name + posted time carry text shadows for legibility over media.
    backgroundColor: colors.glassBg,
    gap: Space.sm },
  authorAvatar: {
    width: Space.lg + 4,
    height: Space.lg + 4,
    borderRadius: Radius.full,
    justifyContent: 'center',
    alignItems: 'center' },
  // The hairline that separates the author avatar from the poster media under
  // the top scrim (wave 91 — Pinterest's 1dp theme-invariant avatar container
  // border). Scrim-toned so it reads as an edge over arbitrary media in both
  // themes; the placeholder's fill is the same tone, so the ring is a no-op
  // there and the two branches render as one slot.
  authorAvatarRing: {
    borderWidth: AvatarRing.hairline,
    borderColor: colors.scrimTextTertiary },
  authorAvatarPlaceholder: {
    backgroundColor: colors.scrimTextTertiary },
  authorAvatarText: {
    color: colors.scrimTextPrimary,
    fontFamily: Typography.family.bold,
    fontSize: TypographyV2.meta.size },
  authorName: {
    color: colors.scrimTextPrimary,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    textShadowColor: colors.shadow,
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4 },
  postedTime: {
    color: colors.scrimTextSecondary,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    textShadowColor: colors.shadow,
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4 },
  topControlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm },
  topIconBtn: {
    width: Control.hit,
    height: Control.hit,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    // Near-transparent chrome. Icons rely
    // on the top scrim for legibility rather than an opaque dark disc.
    backgroundColor: colors.glassBg },
  viewerFooter: {
    position: 'absolute',
    left: 0,
    right: 0,
    paddingHorizontal: Space.smMd,
    zIndex: 20 },
  captionWrap: {
    paddingBottom: Space.sm,
    // Deliberate breathing room above the reply bar so the caption reads
    // as authored content, not a label stuck to the input.
    marginBottom: Space.xs },
  captionText: {
    color: colors.scrimTextPrimary,
    fontSize: TypographyV2.bodyCopy.size,
    lineHeight: TypographyV2.bodyCopy.lineHeight,
    fontFamily: TypographyV2.bodyCopy.fontFamily,
    textShadowColor: colors.shadow,
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 8 },
  captionAuthor: {
    fontFamily: Typography.family.semibold,
    fontWeight: '600' },
  captionMore: {
    color: colors.scrimTextSecondary,
    fontFamily: Typography.family.medium,
    fontSize: TypographyV2.body.size },
  footerExpiry: {
    color: colors.scrimTextSecondary,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    paddingBottom: Space.xs,
    textShadowColor: colors.shadow,
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4 },
  footerGradient: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 200,
    zIndex: 5 },
  mediaErrorOverlay: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.overlay,
    gap: Space.smMd,
    zIndex: 25 },
  mediaErrorText: {
    fontFamily: Typography.family.medium,
    fontSize: TypographyV2.body.size,
    color: colors.scrimTextPrimary },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm,
    paddingHorizontal: Space.mdLg,
    paddingVertical: Space.sm,
    borderRadius: Radius.full,
    backgroundColor: colors.glassBorder },
  retryBtnText: {
    color: colors.scrimTextPrimary,
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.body.size },
  pauseIndicator: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    marginLeft: -44,
    marginTop: -22,
    height: 44,
    borderRadius: Radius.full,
    backgroundColor: colors.overlay,
    justifyContent: 'center',
    alignItems: 'center',
    flexDirection: 'row',
    gap: Space.xsSm,
    paddingHorizontal: Space.mdLg,
    zIndex: 15 },
  pauseIndicatorText: {
    color: colors.scrimTextSecondary,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: LetterSpacing.wide },
  bufferingIndicator: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    marginLeft: -Space.md,
    marginTop: -Space.md,
    width: 32,
    height: 32,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 15 },
  tagLayer: {
    ...StyleSheet.absoluteFill,
    zIndex: 15 },
  mentionTapLayer: {
    ...StyleSheet.absoluteFill,
    zIndex: 16 },
  mentionTapTarget: {
    position: 'absolute',
    // width/height set inline = 60×48 base × sticker.scale
    borderRadius: Radius.full },
  // Interactive sticker tap targets — poll, quiz, question, style_vote
  stickerInteractionLayer: {
    ...StyleSheet.absoluteFill,
    zIndex: 17 },
  stickerTapTarget: {
    position: 'absolute',
    // width/height set inline = 160×120 base × sticker.scale
    borderRadius: Radius.lg },
  tagHotspot: {
    position: 'absolute',
    // Centre the dot on the tag's normalised anchor: a product layer's
    // (x, y) is its centre, and a top-left-anchored dot would sit half a
    // dot-size down-right of the product it marks.
    marginLeft: -Space.lg / 2,
    marginTop: -Space.lg / 2 },
  tagDot: {
    width: Space.lg,
    height: Space.lg,
    borderRadius: Radius.full,
    backgroundColor: colors.scrimTextPrimary,
    alignItems: 'center',
    justifyContent: 'center',
    ...Elevation.floating },
  tagDotInner: {
    width: Space.sm,
    height: Space.sm,
    borderRadius: Radius.full },
  // Owner tag placement — a full-surface tap catcher above the hotspots,
  // with a quiet hint pill + cancel below the progress segments.
  placementLayer: {
    ...StyleSheet.absoluteFill,
    zIndex: 18 },
  placementBanner: {
    position: 'absolute',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    borderRadius: Radius.full,
    // A scrim over the frame media — the same treatment the footer gradient
    // uses; the pill must read on bright imagery without a theme surface.
    backgroundColor: 'rgba(0,0,0,0.6)',
    zIndex: 19 },
  placementBannerText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    color: colors.scrimTextPrimary },
  placementCancel: {
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs },
  placementCancelText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    color: colors.brand } });
}
