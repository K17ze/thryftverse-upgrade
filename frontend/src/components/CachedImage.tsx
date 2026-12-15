import React, { useState } from 'react';
import { View, StyleSheet, ViewStyle, StyleProp, ImageStyle, Image as NativeImage, PixelRatio } from 'react-native';
import { Image as ExpoImage, ImageContentFit } from 'expo-image';
import { Video, ResizeMode } from './compat/Video';
import Reanimated, {
  cancelAnimation,
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withRepeat,
  withSequence,
  Easing,
} from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { Motion } from '../theme/motionTokens';
import { isVideoUri } from '../utils/media';
import type { ListingMediaDerivative } from '../contracts/listingMedia';
import { ImageEmptyGraphic } from './ImageEmptyGraphic';
import { ImageFailureState } from './ui/ImageFailureState';
import { AppIcon } from './common/AppIcon';
import { useAppTheme } from '../theme/ThemeContext';
import { Radius, Stroke} from '../theme/designTokens';

interface CachedImageProps {
  uri: string;
  /**
   * Authoritative media contract kind when available. Overrides URI-based
   * video detection, which cannot identify opaque video delivery URLs.
   */
  mediaKind?: 'image' | 'video';
  previewUri?: string;
  style?: StyleProp<ImageStyle>;
  containerStyle?: StyleProp<ViewStyle>;
  contentFit?: ImageContentFit;
  transition?: number;
  blurhash?: string;
  priority?: 'low' | 'normal' | 'high';
  isVisible?: boolean;
  cacheBuster?: string;
  emptyLabel?: string;
  emptyIcon?: string;
  onError?: () => void;
  /**
   * Stable media identity used for the failed-media frame and recycling key.
   * Defaults to the canonical `uri`; pass an asset id when the same media can
   * appear behind a rotating signed URL. Never derived from `emptyLabel`.
   */
  mediaId?: string;
  /**
   * Fired when the user taps Retry on a terminal failed image. The component
   * owns the real re-request; this is for analytics only.
   */
  onRetry?: () => void;
  /** Hide Retry when a decorative image has another recovery owner. */
  retryEnabled?: boolean;
  /**
   * Authored presentation for media that cannot be shown, replacing this
   * component's shared failure frame. The decode state machine — candidate
   * fallback, error detection, reset on a new source, retry — stays owned here;
   * only the drawing is delegated, so a surface that needs a quiet,
   * shape-preserving fallback (a feed tile that must keep its title context)
   * does not have to grow a second, weaker image component.
   */
  fallback?: React.ReactNode;
  onLoad?: (event: { source: { width: number; height: number } }) => void;
  /**
   * Phase 6: Focal point for art-directed crops.
   * Values 0-1 for both x and y. Used with contentFit='cover' to
   * preserve the most important part of the image (e.g. fashion
   * objects, shoe silhouettes, jewellery centres).
   *
   * Source §15: "Do not rely on `cover` blindly. Use category-sensitive
   * focal positioning when supported safely."
   */
  focalPoint?: { x: number; y: number };
  /**
   * Video playback control. For video sources, when true the video plays
   * (muted, looped); when false it shows the poster frame / placeholder.
   * Defaults to false so cards/thumbnails never autoplay — pass true from a
   * viewability-driven surface (e.g. MediaPreview) to play when visible.
   */
  shouldPlay?: boolean;
  /** Loop video playback (default true for ambient preview surfaces). */
  isLooping?: boolean;
  /** Show a small play glyph over video poster frames (default false). */
  showPlayBadge?: boolean;
  /**
   * Image resolution policy: target display width in logical dp (layout points).
   *
   * When set, the component converts to physical pixels using PixelRatio,
   * snaps to a derivative bucket, and appends CDN resize parameters for
   * supported providers (Cloudinary, Imgix, Supabase Storage, CloudFront)
   * so grid thumbnails do not download full-resolution images.
   *
   * Pass the layout width of the tile/card in dp (e.g. `downscaleWidth={180}`).
   * The component handles DPR conversion internally — callers always pass
   * logical dp, never physical pixels.
   *
   * Leave undefined for detail/gallery surfaces that need full resolution.
   *
   * For providers not in the supported list, the prop is a no-op and the
   * original URI is used as-is — unless `derivatives` is supplied, which
   * takes precedence over CDN-param rewriting on any host.
   */
  downscaleWidth?: number;
  /**
   * Pre-rendered rendition ladder from the listing media contract
   * (`media[].derivatives`). When `downscaleWidth` is set, the component
   * serves the smallest rendition that covers the physical pixel target
   * (largest available when the target exceeds the ladder). This works on
   * plain S3/MinIO origins where CDN resize parameters are a no-op.
   *
   * Format preference is jpeg → webp → png → avif → other so the chosen
   * rendition stays decodable on every supported platform.
   */
  derivatives?: ListingMediaDerivative[];
  /**
   * Optional Reanimated shared-element transition tag. When set, the
   * image's animated wrapper participates in a shared-element transition
   * (e.g. card → PDP hero). Allows focal-point art-directed images to
   * retain the transition that `SharedTransitionImage` provides.
   */
  sharedTransitionTag?: string;
  /** Accessibility role for screen readers (e.g. 'image'). */
  accessibilityRole?: 'image' | 'button' | 'link' | 'none';
  /** Accessibility label describing the image for screen readers. */
  accessibilityLabel?: string;
  /** When true, hides this element and its descendants from the screen reader. */
  accessibilityElementsHidden?: boolean;
  /** When false, removes this element from the accessibility tree. */
  accessible?: boolean;
}

const AnimatedLinearGradient = Reanimated.createAnimatedComponent(LinearGradient);

// Image resolution policy: physical-pixel buckets the CDN / derivative
// ladder can cache efficiently. `downscaleWidth` callers pass logical dp;
// the policy multiplies by PixelRatio and snaps to the nearest bucket.
const DERIVATIVE_BUCKETS = [160, 240, 360, 540, 720, 1080, 1440, 2048, 2560];

// Format preference keeps the chosen rendition decodable on every
// supported platform: jpeg → webp → png → avif → other.
const DERIVATIVE_FORMAT_RANK: Record<string, number> = {
  jpeg: 0, jpg: 0, webp: 1, png: 2, avif: 3,
};

/**
 * Resolve the delivery URI `CachedImage` will request for a source.
 *
 * Resolution order when `downscaleWidth` is set:
 *   1. `media[].derivatives` — the pre-rendered rendition ladder from the
 *      listing media contract. The smallest rendition covering the
 *      physical pixel target wins (largest available when the target
 *      exceeds the ladder). These are real processed files (correct EXIF
 *      orientation, preserved ICC) and work on plain S3/MinIO origins
 *      where CDN resize parameters are a silent no-op. The `lqip` variant
 *      is a 20px placeholder, never a delivery source, so it is excluded.
 *   2. CDN resize parameters for supported providers — Cloudinary
 *      (`/upload/` → `/upload/w_<w>,f_auto,q_auto/`), Imgix (`?w=`),
 *      Supabase Storage (`?width=`), CloudFront (`?w=`).
 *   3. The original URI unchanged for unsupported hosts.
 *
 * Exported so prefetch schedulers (e.g. PinterestMasonryGrid's
 * viewability prefetch) can warm the exact disk-cache key the rendered
 * image will use — warming the raw `uri` misses the cache entirely when
 * the render path swaps in a derivative rendition or appends CDN resize
 * parameters.
 */
export function resolveCachedImageSourceUri(
  uri: string,
  options: {
    downscaleWidth?: number;
    derivatives?: ListingMediaDerivative[];
    cacheBuster?: string;
    mediaKind?: 'image' | 'video';
  } = {},
): string {
  const { downscaleWidth, derivatives, cacheBuster, mediaKind } = options;
  if (!uri) return uri;
  let result = uri;

  const isVideoSource = mediaKind === 'video' || (mediaKind == null && isVideoUri(uri));
  if (!isVideoSource && downscaleWidth && downscaleWidth > 0) {
    // Convert logical dp → physical pixels with a small overscan factor
    // (1.1×) to handle minor scale changes without a re-request.
    const physicalWidth = Math.ceil(downscaleWidth * PixelRatio.get() * 1.1);
    const bucketWidth = DERIVATIVE_BUCKETS.find((b) => b >= physicalWidth) ?? physicalWidth;

    if (derivatives && derivatives.length > 0) {
      const candidates = derivatives
        .filter(
          (d) => typeof d.url === 'string' && d.url.length > 0
            && d.variant !== 'lqip'
            && typeof d.width === 'number' && d.width > 0,
        )
        .sort((a, b) => {
          const dw = (a.width ?? 0) - (b.width ?? 0);
          if (dw !== 0) return dw;
          return (DERIVATIVE_FORMAT_RANK[a.format] ?? 4) - (DERIVATIVE_FORMAT_RANK[b.format] ?? 4);
        });
      const covering = candidates.find((d) => (d.width ?? 0) >= bucketWidth);
      if (covering) {
        result = covering.url;
      } else if (candidates.length > 0) {
        // Target exceeds the ladder — serve the widest rendition in the
        // most broadly decodable format (candidates are sorted by width,
        // then format rank, so the first of the widest entries is the
        // preferred format at maximum width).
        const maxWidth = candidates[candidates.length - 1].width ?? 0;
        const widest = candidates.find((d) => (d.width ?? 0) === maxWidth);
        if (widest) result = widest.url;
      }
    }
    // Cloudinary: /upload/ → /upload/w_<width>,f_auto,q_auto/
    else if (/cloudinary\.com|res\.cloudinary\.com/i.test(uri)) {
      result = uri.replace(
        /\/upload\//i,
        `/upload/w_${bucketWidth},f_auto,q_auto/`,
      );
    }
    // Imgix: append ?w=<width>&auto=format,compress
    else if (/imgix\.net/i.test(uri)) {
      const sep = uri.includes('?') ? '&' : '?';
      result = `${uri}${sep}w=${bucketWidth}&auto=format,compress`;
    }
    // Supabase Storage: append ?width=<width>
    else if (/supabase\.co\/storage/i.test(uri)) {
      const sep = uri.includes('?') ? '&' : '?';
      result = `${uri}${sep}width=${bucketWidth}`;
    }
    // AWS CloudFront with Lambda edge: append ?w=<width> (common pattern)
    else if (/cloudfront\.net/i.test(uri) && !uri.includes('?w=')) {
      const sep = uri.includes('?') ? '&' : '?';
      result = `${uri}${sep}w=${bucketWidth}`;
    }
  }

  // Apply cache buster
  if (cacheBuster) {
    const separator = result.includes('?') ? '&' : '?';
    result = `${result}${separator}cb=${encodeURIComponent(cacheBuster)}`;
  }

  return result;
}

function appendCacheBuster(uri: string, cacheBuster?: string): string {
  if (!cacheBuster || !uri) return uri;
  const separator = uri.includes('?') ? '&' : '?';
  return `${uri}${separator}cb=${encodeURIComponent(cacheBuster)}`;
}

/**
 * Distinct delivery sources for one media item, in fallback order. The first
 * entry is exactly what `resolveCachedImageSourceUri` returns, so prefetch
 * schedulers and the rendered image still share one cache key. Later entries
 * are real, different renditions: on a 404 the image layer can advance to the
 * next source instead of declaring a terminal failure after one bad URL.
 */
export function resolveCachedImageSourceCandidates(
  uri: string,
  options: {
    downscaleWidth?: number;
    derivatives?: ListingMediaDerivative[];
    cacheBuster?: string;
    mediaKind?: 'image' | 'video';
  } = {},
): string[] {
  const { downscaleWidth, derivatives, cacheBuster, mediaKind } = options;
  const candidates: string[] = [];
  const add = (value?: string) => {
    if (typeof value === 'string' && value.length > 0 && !candidates.includes(value)) {
      candidates.push(value);
    }
  };
  add(resolveCachedImageSourceUri(uri, options));

  const isVideoSource = mediaKind === 'video' || (mediaKind == null && isVideoUri(uri));
  if (!isVideoSource && downscaleWidth && downscaleWidth > 0 && derivatives && derivatives.length > 0) {
    const ladder = derivatives
      .filter((d) => typeof d.url === 'string' && d.url.length > 0
        && d.variant !== 'lqip' && typeof d.width === 'number' && d.width > 0)
      .sort((a, b) => {
        const dw = (a.width ?? 0) - (b.width ?? 0);
        if (dw !== 0) return dw;
        return (DERIVATIVE_FORMAT_RANK[a.format] ?? 4) - (DERIVATIVE_FORMAT_RANK[b.format] ?? 4);
      });
    for (const derivative of ladder) {
      add(appendCacheBuster(derivative.url, cacheBuster));
    }
  }
  // The original URI is always the last honest fallback.
  add(appendCacheBuster(uri, cacheBuster));
  return candidates;
}

function CachedImageComponent({
  uri,
  mediaKind,
  previewUri,
  style,
  containerStyle,
  contentFit = 'cover',
  transition = Motion.transitions.mediaLoad.duration,
  blurhash,
  priority = 'normal',
  isVisible = true,
  cacheBuster,
  emptyLabel,
  emptyIcon,
  onError,
  mediaId,
  onRetry,
  retryEnabled = true,
  fallback,
  onLoad,
  focalPoint,
  shouldPlay = false,
  isLooping = true,
  showPlayBadge = false,
  downscaleWidth,
  derivatives,
  sharedTransitionTag,
  accessibilityRole,
  accessibilityLabel,
  accessibilityElementsHidden,
  accessible,
}: CachedImageProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [sourceCursor, setSourceCursor] = useState(0);
  const [retryNonce, setRetryNonce] = useState(0);
  const reducedMotionEnabled = useReducedMotion();
  const shimmerX = useSharedValue(-1);
  const imageOpacity = useSharedValue(0);
  const previewOpacity = useSharedValue(previewUri ? 1 : 0);

  /* Reset only when the media itself changes. The shared values are stable
     objects in Reanimated and are written here, not read, so they must not be
     dependency-array members: including them makes this effect re-run after every
     render under any harness where the shared-value identity is not stable, which
     silently wipes the decode state (a failed image would never stay failed). */
  React.useEffect(() => {
    setLoaded(false);
    setFailed(false);
    setSourceCursor(0);
    setRetryNonce(0);
    imageOpacity.value = 0;
    previewOpacity.value = previewUri ? 1 : 0;
  }, [uri, mediaId, previewUri]);

  React.useEffect(() => {
    if (loaded || reducedMotionEnabled) {
      cancelAnimation(shimmerX);
      shimmerX.value = -1;
      return;
    }

    shimmerX.value = withRepeat(
      withSequence(
        withTiming(1, { duration: Motion.duration.crawl, easing: Easing.inOut(Easing.ease) }),
        withTiming(-1, { duration: Motion.duration.instant })
      ),
      -1,
      false
    );
  }, [loaded, reducedMotionEnabled, shimmerX]);

  const imageStyle = useAnimatedStyle(() => ({
    opacity: imageOpacity.value,
  }));

  const previewStyle = useAnimatedStyle(() => ({
    opacity: previewOpacity.value,
  }));

  const shimmerStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: shimmerX.value * 120 }],
    opacity: loaded ? 0 : 0.55,
  }));

  const effectivePriority = isVisible ? priority : 'low';
  const effectiveTransition = reducedMotionEnabled ? 0 : transition;
  const isVideoSource = mediaKind == null ? isVideoUri(uri) : mediaKind === 'video';
  const useNativeImage = !isVideoSource && /^content:\/\//i.test(uri);

  // Phase 6: focal point → contentPosition for Expo Image
  const contentPosition = focalPoint
    ? { top: `${Math.round(focalPoint.y * 100)}%`, left: `${Math.round(focalPoint.x * 100)}%` }
    : undefined;

  // Image resolution policy — resolved through the shared
  // `resolveCachedImageSourceUri` so the rendered source and any prefetch
  // scheduler agree on the exact disk-cache key. The `downscaleWidth` prop
  // is logical dp; the resolver handles dp → physical px conversion, the
  // `media[].derivatives` ladder, and CDN-param fallback.
  // Media identity is the canonical URI (or an explicit stable asset id),
  // never the display label. It keys recycling and the failed frame's tone so
  // the same asset looks identical on every screen and after recycling.
  const mediaIdentity = mediaId || uri;

  // Real recovery ladder: the first candidate is the exact prefetch cache key;
  // later candidates are distinct renditions tried only after a real error.
  const sourceCandidates = React.useMemo(
    () => resolveCachedImageSourceCandidates(uri, { downscaleWidth, derivatives, cacheBuster, mediaKind }),
    [uri, cacheBuster, downscaleWidth, derivatives, mediaKind],
  );
  const activeSource = sourceCandidates[Math.min(sourceCursor, sourceCandidates.length - 1)] ?? uri;
  // A URL fragment is never sent to the server, so signed/presigned sources
  // stay valid, while expo-image sees a distinct cache key and truly
  // re-requests on a user retry. No success is asserted until onLoad fires.
  const sourceUri = retryNonce > 0 ? `${activeSource}#ci-retry-${retryNonce}` : activeSource;

  // Video resize follows the media contract's `fit`, forwarded by callers
  // via `contentFit` — a media item that declares 'contain' must not be
  // force-cropped to COVER.
  const videoResizeMode = React.useMemo(() => {
    switch (contentFit) {
      case 'fill':
        return ResizeMode.STRETCH;
      case 'contain':
      case 'none':
      case 'scale-down':
        return ResizeMode.CONTAIN;
      case 'cover':
      default:
        return ResizeMode.COVER;
    }
  }, [contentFit]);

  const nativeResizeMode = React.useMemo(() => {
    switch (contentFit) {
      case 'contain':
        return 'contain';
      case 'fill':
        return 'stretch';
      case 'none':
        return 'center';
      case 'scale-down':
        return 'contain';
      case 'cover':
      default:
        return 'cover';
    }
  }, [contentFit]);

  const handleLoad = React.useCallback((e?: any) => {
    setLoaded(true);
    imageOpacity.value = withTiming(1, { duration: reducedMotionEnabled ? Motion.duration.instant : Motion.duration.railSwap });
    previewOpacity.value = withTiming(0, { duration: reducedMotionEnabled ? Motion.duration.instant : Motion.duration.normal });
    // Normalize decoded source geometry across the three render paths:
    // expo-image emits `e.source`, RN Image emits `e.nativeEvent.source`,
    // expo-av Video emits `e.naturalSize` (with an orientation field).
    // Consumers use this to feed real measured aspect ratios back into
    // masonry tiles (utils/measuredMediaRatio).
    const src = e?.source ?? e?.nativeEvent?.source ?? e?.naturalSize;
    if (
      onLoad &&
      src &&
      typeof src.width === 'number' &&
      typeof src.height === 'number'
    ) {
      onLoad({ source: { width: src.width, height: src.height } });
    }
  }, [imageOpacity, previewOpacity, reducedMotionEnabled, onLoad]);

  const handleError = React.useCallback(() => {
    // A single bad rendition is not a terminal failure. Advance to the next
    // distinct source, which is a real network request, and keep waiting for
    // a real onLoad/onError. `onError` fires only when all sources fail.
    const nextIndex = sourceCursor + 1;
    if (nextIndex < sourceCandidates.length) {
      setSourceCursor(nextIndex);
      setLoaded(false);
      imageOpacity.value = 0;
      previewOpacity.value = previewUri ? 1 : 0;
      return;
    }
    setFailed(true);
    setLoaded(true);
    imageOpacity.value = withTiming(1, { duration: Motion.duration.instant });
    previewOpacity.value = withTiming(0, { duration: Motion.duration.touch });
    onError?.();
  }, [imageOpacity, previewOpacity, onError, sourceCursor, sourceCandidates, previewUri]);

  const handleRetry = React.useCallback(() => {
    // Go back to the first rendition and force a fresh request. Never set
    // `loaded` here — only a real decoded onLoad may claim success.
    setFailed(false);
    setLoaded(false);
    setSourceCursor(0);
    setRetryNonce((nonce) => nonce + 1);
    imageOpacity.value = 0;
    previewOpacity.value = previewUri ? 1 : 0;
    onRetry?.();
  }, [imageOpacity, previewOpacity, previewUri, onRetry]);

  // Honest placeholder for missing images — no blank rectangles
  if (!uri) {
    return (
      <View
        style={[styles.container, style as StyleProp<ViewStyle>, { backgroundColor: colors.surface }, containerStyle]}
        accessibilityRole={accessibilityRole}
        accessibilityLabel={accessibilityLabel}
        accessibilityElementsHidden={accessibilityElementsHidden}
        accessible={accessible}
      >
        {fallback ?? (
          <ImageEmptyGraphic
            label={emptyLabel}
            icon={emptyIcon}
            style={[styles.image, style]}
          />
        )}
      </View>
    );
  }

  return (
    <View
      style={[styles.container, style as StyleProp<ViewStyle>, { backgroundColor: colors.surface }, containerStyle]}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel}
      accessibilityElementsHidden={accessibilityElementsHidden}
      accessible={accessible}
    >
      {/* Premium fallback for failed loads (404, network error, etc.) —
          never leaves a broken/blank image rectangle. */}
      {failed ? (
        /* A surface that authors its own unavailable-media drawing keeps using
           this component's decode and recovery state machine instead of
           duplicating the image component. */
        fallback ?? (
          <ImageFailureState
            mediaId={mediaIdentity}
            caption={emptyLabel}
            icon={emptyIcon}
            onRetry={retryEnabled ? handleRetry : undefined}
            style={[styles.image, style]}
            accessibilityElementsHidden={accessibilityElementsHidden}
          />
        )
      ) : (
      <>
      {/* Placeholder first paint. The sweep sits directly on the container's
          own tone — `colors.surface`, or the caller's canvas via
          `containerStyle` — because the container already owns the backdrop
          this placeholder covers. A hardcoded `surfaceAlt` fill here flashed
          a light panel over a fullscreen dark stage in light theme (the
          stage paints its canvas through `containerStyle`), breaking both
          first-paint honesty and light/dark parity (AGENTS §4, §15;
          Pinterest ships `animated_pin_placeholder` /
          `grid_placeholder_loading_gradient` rather than a flat panel). */}
      {!loaded && (
        <View style={StyleSheet.absoluteFill}>
          <AnimatedLinearGradient
            colors={['transparent', 'rgba(255,255,255,0.06)', 'transparent']}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={[StyleSheet.absoluteFill, shimmerStyle]}
          />
        </View>
      )}

      {previewUri && !loaded && (
        <Reanimated.View pointerEvents="none" style={[StyleSheet.absoluteFill, previewStyle]}>
          <ExpoImage
            source={{ uri: previewUri }}
            style={[styles.image, style]}
            contentFit={contentFit}
            // Match the main image's focal crop so the LQIP → full-res
            // crossfade doesn't visibly shift the framing.
            contentPosition={contentPosition}
            transition={Motion.duration.instant}
            cachePolicy="memory-disk"
            priority={effectivePriority}
            recyclingKey={`preview-${mediaIdentity}`}
            enforceEarlyResizing
          />
        </Reanimated.View>
      )}

      <Reanimated.View
        style={[StyleSheet.absoluteFill, imageStyle]}
        sharedTransitionTag={sharedTransitionTag}
      >
        {isVideoSource ? (
          <Video
            key={`video-${retryNonce}`}
            source={{ uri: sourceUri }}
            style={[styles.image, style as StyleProp<ViewStyle>]}
            resizeMode={videoResizeMode}
            shouldPlay={shouldPlay && isVisible}
            isMuted
            isLooping={isLooping}
            usePoster={!!previewUri}
            posterSource={previewUri ? { uri: previewUri } : undefined}
            onLoad={handleLoad}
            onReadyForDisplay={handleLoad}
            onError={handleError}
          />
        ) : useNativeImage ? (
          <NativeImage
            key={`native-${retryNonce}`}
            source={{ uri: sourceUri }}
            style={[styles.image, style]}
            resizeMode={nativeResizeMode}
            onLoad={handleLoad}
            onError={handleError}
          />
        ) : (
          <ExpoImage
            key={`image-${retryNonce}`}
            source={{ uri: sourceUri }}
            style={[styles.image, style]}
            contentFit={contentFit}
            contentPosition={contentPosition}
            transition={effectiveTransition}
            placeholder={blurhash ? { blurhash } : undefined}
            cachePolicy="memory-disk"
            priority={effectivePriority}
            onLoad={handleLoad}
            onError={handleError}
            recyclingKey={mediaIdentity}
            enforceEarlyResizing
          />
        )}
      </Reanimated.View>

      {/* Subtle play badge for video poster frames in tiny cards — no native
          video chrome (audit §Media pipeline / AGENTS §15). */}
      {isVideoSource && showPlayBadge && !shouldPlay && (
        <View pointerEvents="none" style={styles.playBadge}>
          <View style={[styles.playBadgeCircle, { backgroundColor: colors.overlay }]}>
            <AppIcon concept="play" variant="filled" size="xs" color={colors.surfaceElevated} decorative />
          </View>
        </View>
      )}
      </>
      )}
    </View>
  );
}

/**
 * Custom comparator for React.memo — checks the props that actually affect
 * the rendered output, skipping `style`/`containerStyle` when they are
 * StyleSheet references (referentially stable). This prevents the 565
 * CachedImage instances from re-rendering on every parent update (research
 * doc §5: "76 React.memo usages for 565 CachedImage usages").
 */
function cachedImagePropsEqual(prev: CachedImageProps, next: CachedImageProps): boolean {
  if (
    prev.uri !== next.uri ||
    prev.mediaKind !== next.mediaKind ||
    prev.previewUri !== next.previewUri ||
    prev.contentFit !== next.contentFit ||
    prev.transition !== next.transition ||
    prev.blurhash !== next.blurhash ||
    prev.priority !== next.priority ||
    prev.isVisible !== next.isVisible ||
    prev.cacheBuster !== next.cacheBuster ||
    prev.downscaleWidth !== next.downscaleWidth ||
    prev.derivatives !== next.derivatives ||
    prev.sharedTransitionTag !== next.sharedTransitionTag ||
    prev.shouldPlay !== next.shouldPlay ||
    prev.isLooping !== next.isLooping ||
    prev.showPlayBadge !== next.showPlayBadge ||
    prev.emptyLabel !== next.emptyLabel ||
    prev.emptyIcon !== next.emptyIcon ||
    prev.accessibilityRole !== next.accessibilityRole ||
    prev.accessibilityLabel !== next.accessibilityLabel ||
    prev.accessibilityElementsHidden !== next.accessibilityElementsHidden ||
    prev.accessible !== next.accessible ||
    prev.onError !== next.onError ||
    prev.mediaId !== next.mediaId ||
    prev.onRetry !== next.onRetry ||
    prev.retryEnabled !== next.retryEnabled ||
    /* A fallback is JSX, so its object identity changes on every parent render —
       comparing it by identity would undo this memo everywhere it is used. Only
       switching a surface between "uses the shared failure frame" and "authors
       its own" is a real render change; the drawing itself is static per
       surface, and anything it depends on is already compared above. */
    Boolean(prev.fallback) !== Boolean(next.fallback) ||
    prev.onLoad !== next.onLoad
  ) {
    return false;
  }
  // Focal point is an object — shallow compare
  const pf = prev.focalPoint;
  const nf = next.focalPoint;
  if (pf && nf) {
    if (pf.x !== nf.x || pf.y !== nf.y) return false;
  } else if (pf !== nf) {
    return false;
  }
  // Skip style comparison when both are StyleSheet references (numbers —
  // StyleSheet.create returns opaque numeric IDs that are referentially
  // stable). Only deep-check when at least one side is a dynamic object.
  if (prev.style !== next.style) {
    // If either is a number (StyleSheet ID), they're stable — only
    // re-render if the reference actually changed, which the !== above
    // already caught. For dynamic style objects/arrays we let React's
    // default shallow compare handle it by returning false.
    if (typeof prev.style !== 'number' && typeof next.style !== 'number') {
      return false;
    }
  }
  if (prev.containerStyle !== next.containerStyle) {
    if (typeof prev.containerStyle !== 'number' && typeof next.containerStyle !== 'number') {
      return false;
    }
  }
  return true;
}

/**
 * Memoized CachedImage — prevents unnecessary re-renders across the 565
 * usage sites. The custom comparator checks content-affecting props and
 * skips style comparison when styles are StyleSheet references (research
 * doc §6: "Wrap CachedImage in React.memo with a custom comparator").
 */
export const CachedImage = React.memo(CachedImageComponent, cachedImagePropsEqual);

const createStyles = (colors: ReturnType<typeof useAppTheme>['colors']) => StyleSheet.create({
  container: {
    overflow: 'hidden',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  playBadge: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playBadgeCircle: {
    width: 36,
    height: 36,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: Stroke.standard,
    borderColor: colors.surfaceElevated,
  },
});
