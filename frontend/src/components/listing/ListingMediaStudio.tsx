import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  useWindowDimensions,
  Pressable } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { Image as ExpoImage } from 'expo-image';
import * as FileSystem from 'expo-file-system/legacy';
import { useAppTheme } from '../../theme/ThemeContext';
import type { ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, AspectRatio, Control, HitSlop } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { Motion } from '../../theme/motionTokens';
import { useHaptic } from '../../hooks/useHaptic';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { SortablePhotoStrip } from '../SortablePhotoStrip';
import { FocalImage } from '../media/FocalImage';
import { CreatorCropSheet } from '../../creator/surfaces/CreatorCropSheet';
import type { CropResult } from '../../creator/surfaces/cropSheet/cropSheetShared';
import type { ListingMediaDraftItem, MediaEditResult } from '../../utils/mediaUploadAsset';
import { UploadQueueItem } from '../../services/mediaUploadQueue';
import { isVideoUri } from '../../utils/media';
import { useVideoPoster } from '../../platform/media/videoPoster';
import { Video, ResizeMode } from '../compat/Video';
import { UploadProgressRing, type ItemStatus } from './UploadProgressRing';
import { useAppTranslation } from '../../i18n/useAppTranslation';

const THUMB_SIZE = 80;

interface ListingMediaStudioProps {
  items: ListingMediaDraftItem[];
  queueItems: UploadQueueItem[];
  maxCount: number;
  errorText?: string;
  /**
   * Mutation handlers are all optional: omitting them renders a read-only
   * studio (no add/camera buttons, no remove glyphs, reorder dead) — the
   * non-owner branch of EditListingScreen uses exactly this shape.
   */
  onPickFromLibrary?: () => void;
  onPickFromCamera?: () => void;
  onReorder?: (newOrderedIds: string[]) => void;
  onRemoveItem?: (itemId: string) => void;
  onRetryItem?: (itemId: string) => void;
  /** Edit-Listing: label for the remove action (default: 'Remove') */
  removeLabel?: string;
  /** Edit-Listing: returns true if the item can be removed (default: true for all) */
  canRemoveItem?: (itemId: string) => boolean;
  /** Edit-Listing: whether drag reorder is enabled (default: true) */
  reorderEnabled?: boolean;
  /** Edit-Listing: optional note shown below the strip when reorder is disabled */
  lockedNote?: string;
  /** When true, the upload queue is paused due to no connectivity. */
  isOffline?: boolean;
  /**
   * Called when the user applies a crop/rotate/flip transform to an item —
   * the typed edit result (the CroppingInfo analog, docs 121 §C.2 / D14),
   * not a bare URI. The host replaces the item's URI only when `edit.uri`
   * differs; a focal-only result passes the current URI so upload state is
   * left intact.
   */
  onTransformItem?: (itemId: string, edit: MediaEditResult) => void;
}

function getItemStatus(
  item: ListingMediaDraftItem,
  queueItemMap: Map<string, UploadQueueItem>
): ItemStatus {
  const queueItem = queueItemMap.get(item.id);
  if (queueItem) {
    return queueItem.state as ItemStatus;
  }
  return item.status as ItemStatus;
}

/** Real byte progress (0-1) for an item's active upload attempt. */
function getItemProgress(
  item: ListingMediaDraftItem,
  queueItemMap: Map<string, UploadQueueItem>
): number {
  return queueItemMap.get(item.id)?.progress ?? 0;
}

function getDisplayUri(item: ListingMediaDraftItem): string {
  return item.publicUrl || item.uri;
}

/** Schemes expo-image-manipulator reads directly. */
const MANIPULABLE_URI = /^(file|content):\/\//i;
/** Local library URIs (iOS photos) that need a temp file copy first. */
const LIBRARY_URI = /^(ph|assets-library):\/\//i;

// iOS library-backed assets (ph:// / assets-library://) must land on disk
// before the crop sheet's manipulator can read them. Throws on copy failure
// so the caller can surface feedback instead of handing an unreadable ph://
// URI to expo-image-manipulator (which would fail with an opaque error).
async function resolveCropSourceUri(uri: string): Promise<string> {
  if (!LIBRARY_URI.test(uri)) return uri;
  const cacheDir = FileSystem.cacheDirectory;
  if (!cacheDir) {
    throw new Error('No cache directory available to stage library asset.');
  }
  const dest = `${cacheDir}crop-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  await FileSystem.copyAsync({ from: uri, to: dest });
  return dest;
}

/**
 * Video thumbnail backed by a real poster frame.
 *
 * The frame is decoded once per video by expo-video's native thumbnail
 * generator (platform/media/videoPoster) and rendered as a plain image with
 * a compact play glyph — no live player per thumbnail. Until the frame
 * resolves, and permanently on web (no native decoder), it falls back to
 * the videocam tile below.
 */
const VideoPosterThumb = React.memo(function VideoPosterThumb({
  uri,
  styles,
  dimmed }: {
  uri: string;
  styles: ReturnType<typeof createStyles>;
  dimmed?: boolean;
}) {
  const poster = useVideoPoster(uri);

  return (
    <View style={[styles.thumbVideoTile, dimmed && styles.mediaDimmed]}>
      {poster ? (
        <>
          <ExpoImage
            source={poster}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            transition={Motion.transitions.mediaLoad.duration}
          />
          <View style={styles.thumbPlayBadge} pointerEvents="none">
            <AppIcon name="play" variant="filled" size={IconSize.micro} color="scrimTextPrimary" accessible={false} />
          </View>
        </>
      ) : (
        <AppIcon name="videocam" variant="filled" size={IconSize.lg} color="textMuted" accessible={false} />
      )}
    </View>
  );
});

export function ListingMediaStudio({
  items,
  queueItems,
  maxCount,
  errorText,
  onPickFromLibrary,
  onPickFromCamera,
  onReorder,
  onRemoveItem,
  onRetryItem,
  removeLabel = 'Remove',
  canRemoveItem,
  reorderEnabled = true,
  lockedNote,
  isOffline = false,
  onTransformItem }: ListingMediaStudioProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('common');
  const { t: tListing } = useAppTranslation('listing');
  const haptic = useHaptic();
  const reducedMotion = useReducedMotion();
  const { width: screenWidth } = useWindowDimensions();
  const coverHeight = Math.round(screenWidth / AspectRatio.marketplace);
  const styles = React.useMemo(
    () => createStyles(colors, screenWidth, coverHeight),
    [colors, screenWidth, coverHeight],
  );

  // O(1) queue lookup keyed by item id — rebuilt once per queueItems change.
  const queueItemMap = useMemo(() => {
    const map = new Map<string, UploadQueueItem>();
    for (const q of queueItems) map.set(q.id, q);
    return map;
  }, [queueItems]);

  const handlePickLibrary = useCallback(() => {
    if (!onPickFromLibrary) return;
    haptic.light();
    onPickFromLibrary();
  }, [haptic, onPickFromLibrary]);

  const handlePickCamera = useCallback(() => {
    if (!onPickFromCamera) return;
    haptic.light();
    onPickFromCamera();
  }, [haptic, onPickFromCamera]);

  const handleRemove = useCallback((itemId: string) => {
    if (!onRemoveItem) return;
    haptic.medium();
    onRemoveItem(itemId);
  }, [haptic, onRemoveItem]);

  const handleReorder = useCallback((newOrderedIds: string[]) => {
    if (!onReorder) return;
    haptic.selection();
    onReorder(newOrderedIds);
  }, [haptic, onReorder]);

  /**
   * "Set as cover" — moves one photo to the front of the order, which is
   * exactly what the publish contract reads as the cover (the pipeline
   * derives `imageUrl`/`coverFinalizationId` from the first attached
   * image). Reorder-to-front, not a parallel cover field: there is one
   * ordering, and the tag on the cover says which object owns it.
   */
  const handleSetCover = useCallback((itemId: string) => {
    if (!onReorder) return;
    haptic.medium();
    onReorder([itemId, ...items.filter((m) => m.id !== itemId).map((m) => m.id)]);
  }, [haptic, onReorder, items]);

  const handleRetry = useCallback((itemId: string) => {
    if (!onRetryItem) return;
    haptic.light();
    onRetryItem(itemId);
  }, [haptic, onRetryItem]);

  // ── Crop sheet ──
  // Any editable item opens the full gesture crop sheet (CreatorCropSheet).
  // cropTargetId tracks WHICH item is being edited — first position is the
  // cover, but every image gets the same affordance. Holds the URI the
  // sheet edits — the display URI, or a temp file copy for library-backed
  // URIs. Null = closed.
  const [cropTargetId, setCropTargetId] = useState<string | null>(null);
  const [cropSheetUri, setCropSheetUri] = useState<string | null>(null);
  const [cropSourceUri, setCropSourceUri] = useState<string | null>(null);
  const [cropSessionId, setCropSessionId] = useState<number | null>(null);
  const [cropSourceError, setCropSourceError] = useState(false);
  const cropTarget = cropTargetId ? items.find((i) => i.id === cropTargetId && i.uri === cropSourceUri) : undefined;
  const currentItemsRef = useRef(items);
  const cropRequestRef = useRef(0);
  useLayoutEffect(() => { currentItemsRef.current = items; }, [items]);
  useLayoutEffect(() => () => { cropRequestRef.current += 1; }, []);
  useLayoutEffect(() => {
    if (cropTargetId && !cropTarget) {
      cropRequestRef.current += 1;
      setCropTargetId(null);
      setCropSheetUri(null);
      setCropSourceUri(null);
      setCropSessionId(null);
    }
  }, [cropTargetId, cropTarget]);

  const prevStatusMap = useRef<Record<string, ItemStatus>>({});
  useEffect(() => {
    const next: Record<string, ItemStatus> = {};
    for (const item of items) {
      const status = getItemStatus(item, queueItemMap);
      next[item.id] = status;
      const prev = prevStatusMap.current[item.id];
      if (prev !== status) {
        if (status === 'uploaded') {
          haptic.success();
        } else if (status === 'failed') {
          haptic.error();
        }
      }
    }
    prevStatusMap.current = next;
  }, [items, queueItems, queueItemMap, haptic]);

  const coverItem = items[0];
  const coverDisplayUri = coverItem ? getDisplayUri(coverItem) : '';
  const coverStatus = coverItem ? getItemStatus(coverItem, queueItemMap) : 'draft';
  const isCoverVideo = isVideoUri(coverDisplayUri);
  const coverCanRemove = coverItem
    ? !!onRemoveItem && (canRemoveItem ? canRemoveItem(coverItem.id) : true)
    : true;
  const photoUris = items.map(getDisplayUri);
  const itemIds = items.map((m) => m.id);

  // ── Edit entry guard ──
  // Any IMAGE item (not video, not failed/cancelled) whose URI the crop
  // sheet's manipulator can read: file:// and content:// directly, iOS
  // library URIs (ph:// / assets-library://) via a temp file copy. Videos
  // and remote http(s) items stay locked.
  const canEditItem = useCallback((item: ListingMediaDraftItem, status: ItemStatus): boolean => {
    if (!onTransformItem) return false;
    const uri = item.uri;
    return (
      !isVideoUri(uri) &&
      item.kind !== 'video' &&
      status !== 'failed' &&
      status !== 'cancelled' &&
      (MANIPULABLE_URI.test(uri) || LIBRARY_URI.test(uri))
    );
  }, [onTransformItem]);

  const coverEditable = coverItem ? canEditItem(coverItem, coverStatus) : false;

  // Crop-sheet completion → the typed edit result (output uri + measured
  // output dims + confirmed output-space focal), delivered atomically by the
  // sheet. The host stores it as the item's `editResult` — crop info as a
  // first-class model, not a side-channel URI.
  const handleCropComplete = useCallback((result: CropResult) => {
    if (!onTransformItem || !cropTarget || cropSessionId !== cropRequestRef.current ||
      !currentItemsRef.current.some((item) => item.id === cropTarget.id && item.uri === cropSourceUri)) return;
    onTransformItem(cropTarget.id, {
      uri: result.uri,
      width: result.width,
      height: result.height,
      focalPoint: result.focalPoint });
    setCropSourceError(false);
    haptic.success();
  }, [onTransformItem, cropTarget, cropSessionId, cropSourceUri, haptic]);

  // Resolve the crop source before opening the sheet — a no-op for file://
  // and content://, a temp-file copy for library URIs. If staging fails
  // (e.g. iOS photo asset unreadable), bail with error haptics rather than
  // opening the sheet on an un-manipulable URI.
  const handleEditItem = useCallback(async (itemId: string) => {
    const item = items.find((i) => i.id === itemId);
    if (!item) return;
    const requestId = ++cropRequestRef.current;
    const isCurrent = () => requestId === cropRequestRef.current &&
      currentItemsRef.current.some((current) => current.id === itemId && current.uri === item.uri);
    setCropSourceError(false);
    haptic.light();
    let stagedUri: string;
    try {
      stagedUri = await resolveCropSourceUri(item.uri);
    } catch {
      if (!isCurrent()) return;
      setCropSourceError(true);
      haptic.error();
      return;
    }
    // A later edit, removal, or replacement makes this staged file stale.
    if (!isCurrent()) return;
    setCropSourceError(false);
    setCropTargetId(itemId);
    setCropSourceUri(item.uri);
    setCropSessionId(requestId);
    setCropSheetUri(stagedUri);
  }, [items, haptic]);

  if (items.length === 0) {
    return (
      <View style={styles.container}>
        <Pressable
          style={styles.emptySurface}
          onPress={handlePickLibrary}
          disabled={!onPickFromLibrary}
          accessibilityRole="button"
          accessibilityLabel={tListing('studio.addPhotosA11y')}
        >
          <AppIcon concept="image" size={IconSize.xl} color="textMuted" accessible={false} style={styles.emptyGlyph} />
          <Text style={styles.emptyLabel}>{tListing('studio.addPhotos')}</Text>
        </Pressable>

        {onPickFromCamera && (
          <View style={styles.emptyActions}>
            <Pressable
              style={styles.emptyCameraBtn}
              onPress={handlePickCamera}
              accessibilityRole="button"
              accessibilityLabel={tListing('studio.takePhotoA11y')}
            >
              <AppIcon name="camera" size={IconSize.sm} color="textMuted" accessible={false} />
              <Text style={styles.emptyCameraText}>{tListing('studio.takePhoto')}</Text>
            </Pressable>
          </View>
        )}

        {errorText ? (
          <Text style={styles.errorText}>{errorText}</Text>
        ) : null}
      </View>
    );
  }

  /* Render each thumbnail inside SortablePhotoStrip */
  const renderThumbItem = (index: number) => {
    const item = items[index];
    if (!item) return null;
    const displayUri = getDisplayUri(item);
    const status = getItemStatus(item, queueItemMap);
    const isVideo = isVideoUri(displayUri);
    const canRemove = !!onRemoveItem && (canRemoveItem ? canRemoveItem(item.id) : true);
    const editable = canEditItem(item, status);

    return (
      <View style={styles.thumbContent}>
        {isVideo ? (
          <VideoPosterThumb uri={displayUri} styles={styles} dimmed={status === 'pending'} />
        ) : (
          <FocalImage
            uri={displayUri}
            focalPoint={item.focalPoint}
            style={[styles.thumbImage, status === 'pending' && styles.mediaDimmed]}
          />
        )}

        <UploadProgressRing
          status={status}
          progress={getItemProgress(item, queueItemMap)}
          reducedMotion={reducedMotion}
          isOffline={isOffline}
          onRetry={() => handleRetry(item.id)}
          retryLabel={t('mediaUpload.retryItem', { kind: t(isVideo ? 'mediaUpload.video' : 'mediaUpload.photo'), position: index + 1 })}
        />

        {editable && (
          <Pressable
            style={styles.thumbEditBtn}
            onPress={() => { void handleEditItem(item.id); }}
            accessibilityRole="button"
            accessibilityLabel={`Edit ${isVideo ? 'video' : 'photo'} ${index + 1}`}
          >
            <View style={styles.editScrim}>
              <AppIcon name="edit" size={IconSize.xl} color="textInverse" accessible={false} />
            </View>
          </Pressable>
        )}

        {canRemove && (
          <Pressable
            style={styles.thumbRemoveBtn}
            onPress={() => handleRemove(item.id)}
            accessibilityRole="button"
            accessibilityLabel={`${removeLabel} ${isVideo ? 'video' : 'photo'} ${index + 1}`}
          >
            <AppIcon name="close" size={IconSize.sm} color="scrimTextPrimary" accessible={false} glyphStyle={styles.mediaGlyph} />
          </Pressable>
        )}

        {/* Set as cover — images only: the publish contract derives the
            listing cover from the first attached IMAGE, so offering it on
            a video would promise a cover the wire never sends. Depop ships
            a dedicated cover-edit affordance (`ic_state_edit_cover_save`);
            this is ours, in the strip's corner grammar. */}
        {index > 0 && !isVideo && onReorder ? (
          <Pressable
            style={styles.thumbSetCoverBtn}
            onPress={() => handleSetCover(item.id)}
            accessibilityRole="button"
            accessibilityLabel={t('listingMedia.setCoverA11y', { position: index + 1 })}
          >
            <AppIcon name="star-outline" size={IconSize.sm} color="scrimTextPrimary" accessible={false} glyphStyle={styles.mediaGlyph} />
          </Pressable>
        ) : null}
      </View>
    );
  };

  return (
    <View style={styles.container}>
      {/* ── Cover — the media is the interface ── */}
      <View style={styles.coverWrap}>
        {isCoverVideo ? (
          <Video
            source={{ uri: coverDisplayUri }}
            style={[styles.coverImage, coverStatus === 'pending' && styles.mediaDimmed]}
            resizeMode={ResizeMode.COVER}
            shouldPlay={false}
            isMuted
            isLooping={false}
            useNativeControls
            onError={() => {
              haptic.error();
            }}
          />
        ) : (
          <FocalImage
            uri={coverDisplayUri}
            focalPoint={coverItem.focalPoint}
            style={[styles.coverImage, coverStatus === 'pending' && styles.mediaDimmed]}
            transition={Motion.transitions.mediaLoad.duration}
            recyclingKey={coverDisplayUri}
          />
        )}

        <UploadProgressRing
          status={coverStatus}
          progress={getItemProgress(coverItem, queueItemMap)}
          reducedMotion={reducedMotion}
          isOffline={isOffline}
          onRetry={() => handleRetry(coverItem.id)}
          retryLabel={t('mediaUpload.retryCoverItem', { kind: t(isCoverVideo ? 'mediaUpload.video' : 'mediaUpload.photo') })}
        />

        {coverCanRemove && (
          <Pressable
            style={styles.coverRemoveBtn}
            onPress={() => handleRemove(coverItem.id)}
            accessibilityRole="button"
            accessibilityLabel={`${removeLabel} cover ${isCoverVideo ? 'video' : 'photo'}`}
          >
            <AppIcon name="close" size={IconSize.md} color="scrimTextPrimary" accessible={false} glyphStyle={styles.mediaGlyph} />
          </Pressable>
        )}

        {coverEditable && (
          <Pressable
            style={styles.coverEditBtn}
            onPress={() => { void handleEditItem(coverItem.id); }}
            accessibilityRole="button"
            accessibilityLabel={tListing('studio.editCoverA11y')}
          >
            <View style={styles.editScrim}>
              <AppIcon name="edit" size={IconSize.xl} color="textInverse" accessible={false} />
            </View>
          </Pressable>
        )}

        {/* Cover tag — eBay's `listing_photos_main_photo_tag` ("Main"): the
            first photo leads the listing, and the tag says so on the object
            itself instead of in helper copy. */}
        <View style={styles.coverTag} pointerEvents="none">
          <Text style={styles.coverTagText}>{t('listingMedia.coverTag')}</Text>
        </View>
      </View>

      {/* ── Thumbnail rail ── */}
      <SortablePhotoStrip
        photos={photoUris}
        itemIds={itemIds}
        onReorder={handleReorder}
        renderItem={renderThumbItem}
        showAddButton={false}
        reorderEnabled={reorderEnabled && !!onReorder}
      />

      {/* Locked note for immutable remote media */}
      {lockedNote && (
        <Text style={styles.lockedNote}>{lockedNote}</Text>
      )}

      {/* Cover hint — truthful mechanism note: the first photo is the cover,
          and it's also the image visual search matches on (POST
          /visual-search scores the first listing_images row). Shown only
          while reorder is live — the clause it ends on names the gesture. */}
      {reorderEnabled && !lockedNote ? (
        <Text style={styles.mediaHint}>
          The first photo is your cover, and the image visual search matches
          on. Drag to reorder.
        </Text>
      ) : null}

      {/* ── Quiet action row ── */}
      {/* Photo-count affordance (eBay `photo %1$d of %2$d`): the cap is a
          product fact the seller should see before they hit it — a muted
          counter pinned to the row's trailing edge. When the cap is reached,
          "Add more" retires and the hint below states the remedy, matching
          eBay's "Delete a photo to add more" limit copy. */}
      <View style={styles.studioActions}>
        {items.length < maxCount && onPickFromLibrary && (
          <Pressable
            style={styles.studioActionBtn}
            onPress={handlePickLibrary}
            hitSlop={{ top: HitSlop.around(IconSize.sm), bottom: HitSlop.around(IconSize.sm), left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel={tListing('studio.addMoreA11y')}
          >
            <AppIcon name="images" size={IconSize.sm} color="textMuted" accessible={false} />
            <Text style={styles.studioActionText}>{tListing('studio.addMore')}</Text>
          </Pressable>
        )}
        {onPickFromCamera && (
          <Pressable
            style={styles.studioActionBtn}
            onPress={handlePickCamera}
            hitSlop={{ top: HitSlop.around(IconSize.sm), bottom: HitSlop.around(IconSize.sm), left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel={tListing('studio.takePhotoA11y')}
          >
            <AppIcon name="camera" size={IconSize.sm} color="textMuted" accessible={false} />
            <Text style={styles.studioActionText}>{tListing('studio.takePhoto')}</Text>
          </Pressable>
        )}
        <View style={styles.studioActionsSpacer} />
        <Text
          style={styles.photoCount}
          accessibilityLabel={t('listingMedia.photoCountA11y', { count: items.length, max: maxCount })}
        >
          {t('listingMedia.photoCount', { count: items.length, max: maxCount })}
        </Text>
      </View>

      {items.length >= maxCount ? (
        <Text style={styles.mediaHint}>{t('listingMedia.limitReached')}</Text>
      ) : null}

      {/* Overall media validation error (not asset-specific) */}
      {errorText ? (
        <Text style={styles.errorText}>{errorText}</Text>
      ) : null}

      {cropSourceError ? (
        <Text style={styles.errorText} accessibilityRole="alert">
          Couldn’t open this photo for editing. Try again or choose another photo.
        </Text>
      ) : null}

      {/* ── Crop sheet ── */}
      {cropSheetUri && cropTarget && (
        <CreatorCropSheet
          visible
          imageUri={cropSheetUri}
          focalPoint={cropTarget.focalPoint}
          onClose={() => {
            // A prior sheet may finish manipulating after a newer edit opens.
            // Its close callback must not dismiss the newer session.
            if (cropSessionId !== cropRequestRef.current) return;
            cropRequestRef.current += 1;
            setCropSheetUri(null);
            setCropTargetId(null);
            setCropSourceUri(null);
            setCropSessionId(null);
          }}
          onCropComplete={handleCropComplete}
        />
      )}
    </View>
  );
}

function createStyles(colors: ThemeColors, screenWidth: number, coverHeight: number) {
  return StyleSheet.create({
  container: {
    width: screenWidth },
  /* ── empty state ── */
  emptySurface: {
    width: screenWidth,
    height: coverHeight,
    borderRadius: Radius.lg,
    backgroundColor: colors.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center' },
  emptyGlyph: {
    marginBottom: Space.xs },
  emptyLabel: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textMuted },
  emptyActions: {
    paddingHorizontal: Space.md,
    marginTop: Space.xs },
  emptyCameraBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    minHeight: Control.row,
    paddingHorizontal: Space.xs },
  emptyCameraText: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textSecondary },
  /* ── cover ── */
  coverWrap: {
    width: screenWidth,
    height: coverHeight,
    position: 'relative',
    overflow: 'hidden',
    backgroundColor: colors.surfaceAlt },
  coverImage: {
    width: screenWidth,
    height: coverHeight },
  mediaDimmed: {
    opacity: 0.4 },
  /* Transparent 44pt targets — glyph-only, legible via text shadow
     (same grammar as MediaStage controlIcon). No circles, no pills. */
  coverRemoveBtn: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: Control.hit,
    height: Control.hit,
    alignItems: 'center',
    justifyContent: 'center' },
  coverEditBtn: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: Control.hit,
    height: Control.hit,
    alignItems: 'center',
    justifyContent: 'center' },
  mediaGlyph: {
    textShadowColor: colors.mediaOverlayShadow,
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4 },
  /* Cover tag — small scrim-backed label (the media-contrast grammar used
     for the play badge), bottom-left so it never fights the remove/edit
     controls on the right edge. */
  coverTag: {
    position: 'absolute',
    bottom: Space.sm,
    left: Space.sm,
    borderRadius: Radius.sm,
    backgroundColor: colors.overlay,
    paddingHorizontal: Space.xs,
    paddingVertical: Space.xxs },
  coverTagText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.scrimTextPrimary },
  /* ── thumbnails (inside SortablePhotoStrip) ── */
  thumbContent: {
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    borderRadius: Radius.md,
    overflow: 'hidden',
    position: 'relative' },
  thumbImage: {
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    borderRadius: Radius.md },
  thumbVideoTile: {
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    borderRadius: Radius.md,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center' },
  /* Play glyph over a real poster frame — scrim circle is the sanctioned
     circular exception (decorative; aria-hidden). */
  thumbPlayBadge: {
    width: 22,
    height: 22,
    borderRadius: Radius.full,
    backgroundColor: colors.overlay,
    alignItems: 'center',
    justifyContent: 'center' },
  thumbRemoveBtn: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: Control.hit,
    height: Control.hit,
    alignItems: 'center',
    justifyContent: 'center' },
  /* Set-as-cover — top-left corner, same 44pt target and scrim grammar as
     the remove button on the opposite corner. */
  thumbSetCoverBtn: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: Control.hit,
    height: Control.hit,
    alignItems: 'center',
    justifyContent: 'center' },
  /* Edit affordance — 28pt glyph on a media-contrast scrim circle,
     44pt hit target (bottom-right). */
  thumbEditBtn: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: Control.hit,
    height: Control.hit,
    alignItems: 'center',
    justifyContent: 'center' },
  editScrim: {
    width: 36,
    height: 36,
    borderRadius: Radius.full,
    backgroundColor: 'rgba(0,0,0,0.35)',
    alignItems: 'center',
    justifyContent: 'center' },
  /* ── quiet action row ── */
  studioActions: {
    flexDirection: 'row',
    paddingHorizontal: Space.md,
    gap: Space.md },
  studioActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    minHeight: Control.row,
    paddingHorizontal: Space.xs },
  studioActionText: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textSecondary },
  studioActionsSpacer: {
    flex: 1 },
  /* Trailing photo counter — meta weight, tabular numerals so the count
     doesn't jitter as it climbs. */
  photoCount: {
    alignSelf: 'center',
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'],
    color: colors.textMuted },
  errorText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.dangerText,
    paddingHorizontal: Space.md,
    paddingTop: Space.xs },
  lockedNote: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    paddingHorizontal: Space.md,
    paddingTop: Space.xs,
    textAlign: 'center' },
  mediaHint: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    paddingHorizontal: Space.md,
    paddingTop: Space.xs } });
}
