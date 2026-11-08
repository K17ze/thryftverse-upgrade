import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  StatusBar,
  TextInput,
  ActivityIndicator,
  FlatList,
  ScrollView,
  useWindowDimensions,
  AccessibilityInfo } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { AspectRatio, Control, Elevation, Radius, Space, Stroke } from '../theme/designTokens'
import { TypographyV2 } from '../theme/typography.v2';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { SkeletonLoader } from '../components/SkeletonLoader';
import { useHaptic } from '../hooks/useHaptic';
import { CachedImage } from '../components/CachedImage';
import { useToast } from '../context/ToastContext';
import { AppIcon } from '../components/common/AppIcon';
import { IconSize } from '../theme/iconTokens';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { useStore } from '../store/useStore';
import { makeStableId } from '../utils/createStableId';
import { ConfirmationSheet } from '../components/ConfirmationSheet';
import {
  fetchPosterStoryArchive,
  createPosterHighlight,
  fetchPosterHighlightById,
  updatePosterHighlight,
  addFrameToHighlight,
  removeFrameFromHighlight,
  POSTER_HIGHLIGHT_TITLE_MAX,
  type PosterStory,
  type PosterHighlight } from '../services/postersApi';

type Props = NativeStackScreenProps<RootStackParamList, 'CreatePosterHighlight'>;

const NUM_COLS = 3;
const COVER_PREVIEW_W = 120;
const COVER_THUMB_W = 52;

export default function CreatePosterHighlightScreen({ navigation, route }: Props) {
  const { colors, isDark } = useAppTheme();
  const { width: SCREEN_W } = useWindowDimensions();
  const THUMB_SIZE = (SCREEN_W - Space.lg * (NUM_COLS - 1)) / NUM_COLS;
  const styles = React.useMemo(() => createStyles(colors, THUMB_SIZE), [colors, THUMB_SIZE]);
  const { show } = useToast();
  const { t } = useAppTranslation('poster');
  const haptic = useHaptic();
  const currentUser = useStore((state) => state.currentUser);

  const [title, setTitle] = React.useState('');
  const [stories, setStories] = React.useState<PosterStory[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState(false);
  const [isSaving, setIsSaving] = React.useState(false);
  // Selected frame IDs — maps storyId-frameIndex to frameId
  const [selectedFrames, setSelectedFrames] = React.useState<Map<string, string>>(new Map());
  // Cover frame ID — defaults to the first selected frame, can be changed independently
  const [coverFrameId, setCoverFrameId] = React.useState<string | null>(null);
  const [isTitleFocused, setIsTitleFocused] = React.useState(false);
  // Stable highlight id generated once per session so a create retry reuses
  // the same id (idempotency) instead of creating a duplicate highlight.
  const highlightIdRef = React.useRef<string>(makeStableId('hl'));

  // ── Edit mode ──────────────────────────────────────────────────────
  // Opened from the archive's highlight "…" sheet with a highlightId.
  // Loads the highlight, preselects its frames, and on save diffs the
  // selection into add/remove-frame calls plus a PATCH for title/cover.
  const editHighlightId = route.params?.highlightId ?? null;
  const [editHighlight, setEditHighlight] = React.useState<PosterHighlight | null>(null);
  const editInitRef = React.useRef(false);
  // Baseline for the discard-confirm dirty check — create mode starts
  // empty; edit mode snapshots whatever the init effect prefilled.
  const initialSelectionRef = React.useRef<ReadonlySet<string>>(new Set());
  const initialTitleRef = React.useRef('');
  const initialCoverRef = React.useRef<string | null>(null);
  const [confirmSheet, setConfirmSheet] = React.useState<{
    visible: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
    confirmLabel?: string;
    variant?: 'default' | 'danger';
  }>({ visible: false, title: '', message: '', onConfirm: () => {} });

  // Load all archived stories to pick frames from. A failed fetch surfaces
  // a real error state — without it a network failure reads as "no
  // stories", which is dishonest.
  const [reloadKey, setReloadKey] = React.useState(0);
  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [res, highlight] = await Promise.all([
          fetchPosterStoryArchive({ includeActive: true }),
          editHighlightId ? fetchPosterHighlightById(editHighlightId) : Promise.resolve(null),
        ]);
        if (!cancelled) {
          // In edit mode a missing highlight is a real load failure, not an
          // empty picker — the screen has nothing honest to edit.
          if (editHighlightId && !highlight) {
            setLoadError(true);
            show(t('highlightCreate.loadFailed'), 'error');
            return;
          }
          setStories(res.items);
          setEditHighlight(highlight);
          setLoadError(false);
        }
      } catch {
        if (!cancelled) {
          setLoadError(true);
          show(t('highlightCreate.loadFailed'), 'error');
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [show, reloadKey, t, editHighlightId]);

  // Flatten all frames from all stories into a selectable list
  const allFrames = React.useMemo(() => {
    const frames: Array<{
      key: string;
      frameId: string;
      mediaUrl: string | null;
      posterUrl: string | null;
      caption: string;
      mediaType: string;
      backgroundColor: string | null;
      storyId: string;
      storyCreatedAt: string;
    }> = [];
    for (const story of stories) {
      for (const frame of story.frames) {
        frames.push({
          key: `${story.id}-${frame.id}`,
          frameId: frame.id,
          mediaUrl: frame.mediaUrl,
          posterUrl: frame.posterUrl ?? null,
          caption: frame.caption || '',
          mediaType: frame.mediaType,
          backgroundColor: frame.backgroundColor,
          storyId: story.id,
          storyCreatedAt: story.createdAt });
      }
    }
    return frames;
  }, [stories]);

  // Selected frame objects in selection order — used by the cover selector
  const selectedFrameList = React.useMemo(() => {
    return Array.from(selectedFrames.keys())
      .map((key) => allFrames.find((f) => f.key === key))
      .filter((f): f is NonNullable<typeof f> => f !== undefined);
  }, [selectedFrames, allFrames]);

  // Edit-mode prefill — once the highlight and the frame pool are both
  // loaded, select the highlight's existing frames (matched by frameId;
  // frames from deleted stories simply can't be re-picked) and seed the
  // dirty-check baseline.
  React.useEffect(() => {
    if (!editHighlight || editInitRef.current || allFrames.length === 0) return;
    editInitRef.current = true;
    const keyByFrameId = new Map(allFrames.map((f) => [f.frameId, f.key]));
    const next = new Map<string, string>();
    for (const hf of editHighlight.frames) {
      const key = keyByFrameId.get(hf.frameId);
      if (key) next.set(key, hf.frameId);
    }
    const firstSelected = next.values().next().value as string | undefined;
    const initialCover =
      editHighlight.coverFrameId && Array.from(next.values()).includes(editHighlight.coverFrameId)
        ? editHighlight.coverFrameId
        : firstSelected ?? null;
    setSelectedFrames(next);
    setCoverFrameId(initialCover);
    setTitle(editHighlight.title);
    initialSelectionRef.current = new Set(next.keys());
    initialTitleRef.current = editHighlight.title;
    initialCoverRef.current = initialCover;
  }, [editHighlight, allFrames]);

  const toggleFrame = (key: string, frameId: string) => {
    haptic.selection();
    // Compute the next map outside the updater — side effects inside a
    // functional updater run twice under StrictMode's double invocation,
    // which double-announces and can race the cover update.
    const wasSelected = selectedFrames.has(key);
    const next = new Map(selectedFrames);
    if (wasSelected) {
      next.delete(key);
    } else {
      next.set(key, frameId);
    }
    setSelectedFrames(next);
    // Pure state computations may stay inside an updater — only the
    // announcement is a side effect, and it runs after the sets below.
    setCoverFrameId((currCover) => {
      if (!wasSelected) {
        // Adding — first selected frame becomes the cover by default.
        return currCover ?? frameId;
      }
      // Removing — if the removed frame was the cover, fall back to the
      // first remaining frame.
      if (currCover === frameId) {
        const remaining = Array.from(next.values());
        return remaining.length > 0 ? remaining[0] : null;
      }
      return currCover;
    });
    AccessibilityInfo.announceForAccessibility(
      wasSelected
        ? t('highlightCreate.frameDeselected', { count: next.size })
        : t('highlightCreate.frameSelected', { count: next.size })
    );
  };

  // Set a specific selected frame as the cover
  const setCover = (frameId: string) => {
    // Only allow setting cover from selected frames
    if (Array.from(selectedFrames.values()).includes(frameId)) {
      haptic.light();
      setCoverFrameId(frameId);
      AccessibilityInfo.announceForAccessibility(t('highlightCreate.coverSet'));
    }
  };

  const handleCreate = async () => {
    if (!title.trim()) {
      show(t('highlightCreate.nameRequired'), 'error');
      return;
    }
    if (selectedFrames.size === 0) {
      show(t('highlightCreate.framesRequired'), 'error');
      return;
    }
    if (!currentUser) {
      show(t('highlightCreate.signInRequired'), 'error');
      return;
    }

    setIsSaving(true);
    try {
      const frameIds = Array.from(selectedFrames.values());
      // Use the user-selected cover frame (falls back to first selected frame)
      const resolvedCoverFrameId = coverFrameId ?? frameIds[0];

      if (editHighlight) {
        // Edit mode — diff the selection into add/remove calls and PATCH
        // title/cover only when they actually changed.
        const originalIds = new Set(editHighlight.frames.map((f) => f.frameId));
        const pickableIds = new Set(allFrames.map((f) => f.frameId));
        const selectedIds = new Set(frameIds);
        const toAdd = frameIds.filter((id) => !originalIds.has(id));
        // Only frames that are still pickable can be managed here — a frame
        // whose story was deleted stays on the highlight rather than being
        // removed as a side effect of an unrelated edit.
        const toRemove = editHighlight.frames
          .map((f) => f.frameId)
          .filter((id) => pickableIds.has(id) && !selectedIds.has(id));

        const ops: Promise<unknown>[] = [];
        const patch: { title?: string; coverFrameId?: string } = {};
        if (title.trim() !== editHighlight.title) patch.title = title.trim();
        if (resolvedCoverFrameId && resolvedCoverFrameId !== editHighlight.coverFrameId) {
          patch.coverFrameId = resolvedCoverFrameId;
        }
        if (Object.keys(patch).length > 0) {
          ops.push(updatePosterHighlight(editHighlight.id, patch));
        }
        for (const id of toAdd) ops.push(addFrameToHighlight(editHighlight.id, id));
        for (const id of toRemove) ops.push(removeFrameFromHighlight(editHighlight.id, id));
        await Promise.all(ops);

        haptic.success();
        AccessibilityInfo.announceForAccessibility(t('highlightCreate.updated'));
        show(t('highlightCreate.updated'), 'success');
        navigation.goBack();
        return;
      }

      await createPosterHighlight({
        id: highlightIdRef.current,
        title: title.trim(),
        coverFrameId: resolvedCoverFrameId,
        frameIds });

      haptic.success();
      AccessibilityInfo.announceForAccessibility(t('highlightCreate.created'));
      show(t('highlightCreate.created'), 'success');
      navigation.goBack();
    } catch {
      haptic.error();
      show(t(editHighlight ? 'highlightCreate.updateFailed' : 'highlightCreate.createFailed'), 'error');
    } finally {
      setIsSaving(false);
    }
  };

  // Dirty check for the discard-confirm — compares against the baseline
  // captured at mount (create) or prefill (edit).
  const isDirty = (() => {
    if (title !== initialTitleRef.current) return true;
    if (coverFrameId !== initialCoverRef.current) return true;
    if (selectedFrames.size !== initialSelectionRef.current.size) return true;
    for (const key of selectedFrames.keys()) {
      if (!initialSelectionRef.current.has(key)) return true;
    }
    return false;
  })();

  const handleClose = () => {
    if (isDirty) {
      haptic.light();
      setConfirmSheet({
        visible: true,
        title: t('highlightCreate.discardTitle'),
        message: t('highlightCreate.discardMessage'),
        confirmLabel: t('highlightCreate.discardConfirm'),
        variant: 'danger',
        onConfirm: () => {
          setConfirmSheet((s) => ({ ...s, visible: false }));
          navigation.goBack();
        } });
      return;
    }
    navigation.goBack();
  };

  const renderFrame = ({ item }: { item: typeof allFrames[0] }) => {
    const isSelected = selectedFrames.has(item.key);
    const isCover = coverFrameId === item.frameId;
    return (
      <AnimatedPressable
        onPress={() => toggleFrame(item.key, item.frameId)}
        onLongPress={() => {
          if (isSelected && !isCover) {
            haptic.medium();
            setCover(item.frameId);
          }
        }}
        delayLongPress={300}
        style={styles.thumbWrap}
        scaleValue={0.97}
        hapticFeedback="light"
        activeOpacity={0.85}
        accessibilityLabel={
          (isSelected ? t('highlightCreate.deselectFrame') : t('highlightCreate.selectFrame')) +
          (item.caption ? `: ${item.caption}` : '') +
          (isCover ? `, ${t('highlightCreate.coverBadge')}` : '')
        }
        accessibilityHint={t('highlightCreate.frameHint')}
        accessibilityRole="button"
        accessibilityState={{ selected: isSelected }}
      >
        <View style={[styles.thumb, isSelected && styles.thumbSelected, isCover && styles.thumbCover]}>
          {(item.posterUrl ?? (item.mediaType !== 'video' ? item.mediaUrl : null)) ? (
            <CachedImage
              uri={(item.posterUrl ?? item.mediaUrl) as string}
              style={styles.thumbImage}
              contentFit="cover"
              containerStyle={{ borderRadius: Radius.md, overflow: 'hidden' }}
            />
          ) : (
            <View style={[styles.thumbImage, { backgroundColor: item.backgroundColor || colors.surfaceAlt }]}>
              <Text style={styles.thumbPlaceholder} numberOfLines={3}>{item.caption || t('highlightCreate.textFrame')}</Text>
            </View>
          )}
          {isSelected && !isCover && (
            <View style={styles.checkBadge}>
              <AppIcon name="checkmark" size={IconSize.sm} color="textInverse" accessible={false} />
            </View>
          )}
          {isCover && (
            <View style={styles.coverBadge}>
              <AppIcon name="image-outline" size={IconSize.xs} color="textInverse" accessible={false} />
              <Text style={styles.coverBadgeText}>{t('highlightCreate.coverBadge')}</Text>
            </View>
          )}
        </View>
      </AnimatedPressable>
    );
  };

  if (isLoading) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
        <View style={styles.topBar}>
          <AnimatedPressable
            onPress={() => navigation.goBack()}
            style={styles.iconBtn}
            activeOpacity={0.7}
            scaleValue={0.97}
            hapticFeedback="light"
            accessibilityLabel={t('common:buttons.close')}
            accessibilityHint={t('highlightCreate.closeHint')}
            accessibilityRole="button"
          >
            <AppIcon name="close" size={IconSize.lg} color="textPrimary" accessible={false} />
          </AnimatedPressable>
          <Text style={styles.topTitle}>{editHighlightId ? t('highlightCreate.editTitle') : t('highlightCreate.title')}</Text>
          <View style={styles.iconBtn} />
        </View>
        {/* Skeleton title input */}
        <View style={styles.titleSection}>
          <SkeletonLoader width="70%" height={Control.row} borderRadius={Radius.lg} />
          <SkeletonLoader width={32} height={TypographyV2.meta.size} borderRadius={Radius.sm} />
        </View>
        {/* Skeleton grid of thumbnails */}
        <View style={styles.gridContent}>
          <View style={styles.skeletonGrid}>
            {Array.from({ length: 9 }, (_, i) => (
              <SkeletonLoader key={i} width={THUMB_SIZE} height={THUMB_SIZE} borderRadius={Radius.md} />
            ))}
          </View>
        </View>
      </SafeAreaView>
    );
  }

  // Load error — an archive fetch failure must not masquerade as "no
  // stories". Retry reloads; close exits.
  if (loadError) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
        <View style={styles.topBar}>
          <AnimatedPressable
            onPress={() => navigation.goBack()}
            style={styles.iconBtn}
            activeOpacity={0.7}
            scaleValue={0.97}
            hapticFeedback="light"
            accessibilityLabel={t('common:buttons.close')}
            accessibilityHint={t('highlightCreate.closeHint')}
            accessibilityRole="button"
          >
            <AppIcon name="close" size={IconSize.lg} color="textPrimary" accessible={false} />
          </AnimatedPressable>
          <Text style={styles.topTitle}>{editHighlightId ? t('highlightCreate.editTitle') : t('highlightCreate.title')}</Text>
          <View style={styles.iconBtn} />
        </View>
        <View style={styles.errorBody}>
          <AppIcon name="cloud-offline-outline" size={IconSize.hero} color="textMuted" accessible={false} />
          <Text style={styles.errorTitle}>{t('highlightCreate.loadFailed')}</Text>
          <Text style={styles.errorHint}>{t('highlightCreate.loadFailedHint')}</Text>
          <AnimatedPressable
            onPress={() => {
              setIsLoading(true);
              setLoadError(false);
              setReloadKey((k) => k + 1);
            }}
            style={styles.retryBtn}
            activeOpacity={0.8}
            scaleValue={0.97}
            hapticFeedback="light"
            accessibilityLabel={t('common:buttons.retry')}
            accessibilityRole="button"
          >
            <AppIcon name="refresh-outline" size={IconSize.sm} color="textInverse" accessible={false} />
            <Text style={styles.retryBtnText}>{t('common:buttons.retry')}</Text>
          </AnimatedPressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />

      <View style={styles.topBar}>
        <AnimatedPressable
          onPress={handleClose}
          style={styles.iconBtn}
          activeOpacity={0.7}
          scaleValue={0.97}
          hapticFeedback="light"
          accessibilityLabel={t('common:buttons.close')}
          accessibilityHint={t('highlightCreate.closeHint')}
          accessibilityRole="button"
        >
          <AppIcon name="close" size={IconSize.lg} color="textPrimary" accessible={false} />
        </AnimatedPressable>
        <Text style={styles.topTitle}>{editHighlight ? t('highlightCreate.editTitle') : t('highlightCreate.title')}</Text>
        <AnimatedPressable
          onPress={handleCreate}
          style={[styles.saveBtn, (!title.trim() || selectedFrames.size === 0 || isSaving) && styles.saveBtnDisabled]}
          activeOpacity={0.7}
          scaleValue={0.97}
          hapticFeedback="medium"
          disabled={!title.trim() || selectedFrames.size === 0 || isSaving}
          accessibilityLabel={editHighlight ? t('common:buttons.save') : t('highlightCreate.createLabel')}
          accessibilityHint={t('highlightCreate.createHint')}
          accessibilityRole="button"
        >
          {isSaving ? (
            <ActivityIndicator size="small" color={colors.textInverse} />
          ) : (
            <Text style={styles.saveBtnText}>{editHighlight ? t('common:buttons.save') : t('highlightCreate.createBtn')}</Text>
          )}
        </AnimatedPressable>
      </View>

      {/* Title input */}
      <View style={styles.titleSection}>
        <TextInput
          style={[styles.titleInput, isTitleFocused && styles.titleInputFocused]}
          placeholder={t('highlightCreate.namePlaceholder')}
          placeholderTextColor={colors.textMuted}
          value={title}
          onChangeText={setTitle}
          maxLength={POSTER_HIGHLIGHT_TITLE_MAX}
          onFocus={() => setIsTitleFocused(true)}
          onBlur={() => setIsTitleFocused(false)}
          accessibilityLabel={t('highlightCreate.nameLabel')}
          accessibilityHint={t('highlightCreate.nameHint')}
        />
        <Text style={styles.titleCount}>{title.length}/{POSTER_HIGHLIGHT_TITLE_MAX}</Text>
      </View>

      {/* Cover preview — shows the selected cover frame.
          Tap a thumbnail in the horizontal strip below to change the cover.
          Long-press a selected frame in the grid as a shortcut. */}
      {coverFrameId && (() => {
        const coverFrame = allFrames.find((f) => f.frameId === coverFrameId);
        if (!coverFrame) return null;
        return (
          <View style={styles.coverSection}>
            <Text style={styles.coverSectionLabel}>{t('highlightCreate.coverBadge')}</Text>
            <View style={styles.coverPreviewWrap}>
              <View style={styles.coverPreview}>
                {(coverFrame.posterUrl ?? (coverFrame.mediaType !== 'video' ? coverFrame.mediaUrl : null)) ? (
                  <CachedImage
                    uri={(coverFrame.posterUrl ?? coverFrame.mediaUrl) as string}
                    style={styles.coverPreviewImage}
                    contentFit="cover"
                    containerStyle={{ borderRadius: Radius.md, overflow: 'hidden' }}
                  />
                ) : (
                  <View style={[styles.coverPreviewImage, { backgroundColor: coverFrame.backgroundColor || colors.surfaceAlt }]}>
                    <Text style={styles.thumbPlaceholder} numberOfLines={2}>{coverFrame.caption || t('highlightCreate.textFrame')}</Text>
                  </View>
                )}
                <View style={styles.coverPreviewBadge}>
                  <AppIcon name="image-outline" size={IconSize.xs} color="textInverse" accessible={false} />
                  <Text style={styles.coverPreviewBadgeText}>{t('highlightCreate.coverBadge')}</Text>
                </View>
              </View>
            </View>
            {selectedFrameList.length > 1 && (
              <ScrollView keyboardShouldPersistTaps="handled"
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.coverSelector}
                accessibilityRole="list"
                accessibilityLabel={t('highlightCreate.coverSelectorLabel')}
              >
                {selectedFrameList.map((frame) => {
                  const isCover = coverFrameId === frame.frameId;
                  return (
                    <AnimatedPressable
                      key={frame.key}
                      onPress={() => setCover(frame.frameId)}
                      style={[styles.coverThumbWrap, isCover && styles.coverThumbActive]}
                      scaleValue={0.97}
                      hapticFeedback="light"
                      accessibilityLabel={isCover ? t('highlightCreate.coverCurrentA11y') : t('highlightCreate.coverSetA11y')}
                      accessibilityHint={t('highlightCreate.coverThumbHint')}
                      accessibilityRole="button"
                      accessibilityState={{ selected: isCover }}
                    >
                      {(frame.posterUrl ?? (frame.mediaType !== 'video' ? frame.mediaUrl : null)) ? (
                        <CachedImage
                          uri={(frame.posterUrl ?? frame.mediaUrl) as string}
                          style={styles.coverThumb}
                          contentFit="cover"
                          containerStyle={{ borderRadius: Radius.sm, overflow: 'hidden' }}
                        />
                      ) : (
                        <View style={[styles.coverThumb, { backgroundColor: frame.backgroundColor || colors.surfaceAlt }]}>
                          <Text style={styles.coverThumbText} numberOfLines={2}>{frame.caption || t('highlightCreate.textFrame')}</Text>
                        </View>
                      )}
                    </AnimatedPressable>
                  );
                })}
              </ScrollView>
            )}
          </View>
        );
      })()}

      {/* Frame count */}
      <Text style={styles.sectionLabel}>
        {selectedFrames.size > 0
          ? t('highlightCreate.framesSelected', { count: selectedFrames.size })
          : t('highlightCreate.tapToAdd')}
      </Text>

      {/* Frame grid */}
      <FlatList
        data={allFrames}
        keyExtractor={(item) => item.key}
        renderItem={renderFrame}
        numColumns={NUM_COLS}
        contentContainerStyle={styles.gridContent}
        ListEmptyComponent={
          <View style={styles.emptyBody}>
            <AppIcon name="images-outline" size={IconSize.display} color="textMuted" accessible={false} />
            <Text style={styles.emptyTitle}>{t('highlightCreate.emptyTitle')}</Text>
            <Text style={styles.emptyHint}>{t('highlightCreate.emptyHint')}</Text>
          </View>
        }
      />

      <ConfirmationSheet
        visible={confirmSheet.visible}
        onDismiss={() => setConfirmSheet((prev) => ({ ...prev, visible: false }))}
        title={confirmSheet.title}
        message={confirmSheet.message}
        confirmLabel={confirmSheet.confirmLabel ?? t('common:buttons.confirm')}
        variant={confirmSheet.variant ?? 'default'}
        onConfirm={confirmSheet.onConfirm}
      />
    </SafeAreaView>
  );
}

function createStyles(colors: ThemeColors, thumbSize: number) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background },
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: Space.sm,
      paddingVertical: Space.smPlus },
    iconBtn: {
      width: Control.hit,
      height: Control.hit,
      borderRadius: Radius.full,
      justifyContent: 'center',
      alignItems: 'center' },
    topTitle: {
      fontSize: TypographyV2.sectionTitle.size,
      fontFamily: TypographyV2.sectionTitle.fontFamily,
      color: colors.textPrimary,
      letterSpacing: TypographyV2.sectionTitle.letterSpacing },
    saveBtn: {
      paddingHorizontal: Space.xl,
      height: Control.row + 4,
      borderRadius: Radius.full,
      justifyContent: 'center',
      alignItems: 'center',
      backgroundColor: colors.brand },
    saveBtnDisabled: {
      opacity: 0.4 },
    saveBtnText: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textInverse },
    titleSection: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm,
      gap: Space.sm },
    titleInput: {
      flex: 1,
      height: Control.row,
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textPrimary,
      borderWidth: Stroke.standard,
      borderColor: colors.border,
      borderRadius: Radius.lg,
      paddingHorizontal: Space.md,
      backgroundColor: colors.surfaceAlt },
    titleInputFocused: {
      borderColor: colors.brand },
    titleCount: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
      fontVariant: ['tabular-nums'] },
    sectionLabel: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary,
      paddingHorizontal: Space.md,
      paddingBottom: Space.sm },
    gridContent: {
      paddingHorizontal: Space.md,
      paddingBottom: Space.xxl,
      gap: Space.sm },
    thumbWrap: {
      width: thumbSize,
      marginBottom: Space.sm },
    thumb: {
      width: thumbSize,
      aspectRatio: AspectRatio.portraitTall,
      borderRadius: Radius.md,
      backgroundColor: colors.surfaceAlt,
      overflow: 'hidden',
      position: 'relative' },
    thumbSelected: {
      borderWidth: Stroke.emphasis,
      borderColor: colors.brand,
      shadowColor: colors.brand,
      shadowOpacity: 0.2,
      shadowRadius: 4,
      shadowOffset: { width: 0, height: 0 },
      elevation: 2 },
    thumbCover: {
      borderWidth: Stroke.emphasis,
      borderColor: colors.brand },
    thumbImage: {
      width: '100%',
      height: '100%',
      justifyContent: 'center',
      alignItems: 'center' },
    thumbPlaceholder: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary,
      textAlign: 'center',
      padding: Space.xs },
    checkBadge: {
      position: 'absolute',
      top: 4,
      right: 4,
      width: 24,
      height: 24,
      borderRadius: Radius.full,
      backgroundColor: colors.brand,
      borderColor: colors.background,
      borderWidth: Stroke.emphasis,
      justifyContent: 'center',
      alignItems: 'center' },
    coverBadge: {
      position: 'absolute',
      bottom: 4,
      left: 4,
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xxs,
      paddingHorizontal: Space.sm,
      paddingVertical: Space.xs,
      borderRadius: Radius.full,
      backgroundColor: colors.brand,
      ...Elevation.modal },
    coverBadgeText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textInverse },
    // ── Cover preview section ──────────────────────────────────────────
    coverSection: {
      paddingHorizontal: Space.md,
      paddingBottom: Space.sm },
    coverSectionLabel: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary,
      paddingBottom: Space.xs },
    coverPreviewWrap: {
      alignItems: 'center',
      paddingVertical: Space.xs },
    coverPreview: {
      position: 'relative' },
    coverPreviewImage: {
      width: COVER_PREVIEW_W,
      aspectRatio: AspectRatio.portraitTall,
      borderRadius: Radius.md,
      justifyContent: 'center',
      alignItems: 'center' },
    coverPreviewBadge: {
      position: 'absolute',
      bottom: 6,
      left: 6,
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xxs,
      paddingHorizontal: Space.sm,
      paddingVertical: Space.xs,
      borderRadius: Radius.full,
      backgroundColor: colors.brand,
      ...Elevation.modal },
    coverPreviewBadgeText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textInverse },
    coverSelector: {
      gap: Space.xs,
      paddingVertical: Space.sm,
      alignItems: 'center' },
    coverThumbWrap: {
      width: COVER_THUMB_W,
      aspectRatio: AspectRatio.portraitTall,
      borderRadius: Radius.sm,
      borderWidth: Stroke.standard,
      borderColor: 'transparent',
      overflow: 'hidden' },
    coverThumbActive: {
      borderWidth: Stroke.emphasis,
      borderColor: colors.brand },
    coverThumb: {
      width: '100%',
      height: '100%',
      borderRadius: Radius.sm,
      justifyContent: 'center',
      alignItems: 'center' },
    coverThumbText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary,
      textAlign: 'center',
      padding: Space.xs },
    skeletonGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: Space.sm },
    emptyBody: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      marginTop: Space.xxl,
      gap: Space.sm },
    emptyTitle: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textSecondary },
    emptyHint: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textMuted,
      textAlign: 'center',
      paddingHorizontal: Space.xl },
    // ── Load-error state ───────────────────────────────────────────────
    errorBody: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      gap: Space.sm },
    errorTitle: {
      fontSize: TypographyV2.sectionTitle.size,
      fontFamily: TypographyV2.sectionTitle.fontFamily,
      color: colors.textPrimary },
    errorHint: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textMuted,
      textAlign: 'center',
      paddingHorizontal: Space.xl },
    retryBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      marginTop: Space.sm,
      minHeight: Control.row,
      paddingHorizontal: Space.xl,
      paddingVertical: Space.sm,
      borderRadius: Radius.full,
      backgroundColor: colors.brand },
    retryBtnText: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textInverse } });
}
