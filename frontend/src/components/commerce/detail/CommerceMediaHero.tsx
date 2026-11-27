import { type SharedValue } from 'react-native-reanimated';
import { CommerceMediaStage } from '../../commerce';
import { CommerceDetailMediaRail } from './CommerceDetailMediaRail';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import type { ProductMediaItem } from '../../../platform/product';

/**
 * Media hero — the media stage + thumbnail rail.
 *
 * Zone A of the product detail: CommerceMediaStage handles
 * paging/zoom/fullscreen only. CommerceDetailMediaRail overlays the
 * max-3-visible-controls (Back, Share, Save) + overflow (Fav, Watch,
 * Report). Reanimated shared values stay in the orchestrator and are
 * passed as props; this component forwards them to the media stage.
 */
export interface CommerceMediaHeroProps {
  /**
   * Canonical typed media — `ProductMediaItem[]` built once in the
   * derived layer from `listing.media` records (kind, focal point,
   * blurhash/LQIP, poster, derivatives) or, when absent, the flat
   * `images` array. Kind is never re-sniffed from URLs down here.
   */
  media: ProductMediaItem[];
  category: string | null | undefined;
  objectId: string;
  isFav: boolean;
  isSaved: boolean;
  savePending?: boolean;
  isSold: boolean;
  topInset: number;
  scrollY: SharedValue<number>;
  onBack: () => void;
  onShare: () => void;
  onSave: () => void;
  /** Long-press on the save affordance — the "file to board" tier
   *  (opens the collection picker). Tap stays instant quick-save. */
  onSaveLongPress?: () => void;
  onToggleFav: () => void;
  onDoubleTap: () => void;
  /** Long-press on a still media page — opens the media action tier
   *  (search-this-image etc.). Receives the pressed ProductMediaItem. */
  onMediaLongPress?: (item: ProductMediaItem) => void;
  onZoomStart: () => void;
  onOpenFullscreen: (index: number) => void;
  heightFraction: number;
  initialIndex: number;
  onActiveIndexChange: (index: number) => void;
  bigHeartOpacity: SharedValue<number>;
  bigHeartScale: SharedValue<number>;
  showThumbnailStrip: boolean;
  onRailSave: () => void;
  onOverflow: () => void;
  playbackSuspended?: boolean;
  mediaLabel?: string;
}

export function CommerceMediaHero({
  media,
  category,
  objectId,
  isFav,
  isSaved,
  savePending,
  isSold,
  topInset,
  scrollY,
  onBack,
  onShare,
  onSave,
  onSaveLongPress,
  onToggleFav,
  onDoubleTap,
  onMediaLongPress,
  onZoomStart,
  onOpenFullscreen,
  heightFraction,
  initialIndex,
  onActiveIndexChange,
  bigHeartOpacity,
  bigHeartScale,
  showThumbnailStrip,
  onRailSave,
  onOverflow,
  playbackSuspended,
  mediaLabel,
}: CommerceMediaHeroProps) {
  const { t: tt } = useAppTranslation('listing');
  return (
    <>
      {/* ── Zone A — Media stage ──
          CommerceMediaStage handles paging/zoom/fullscreen only.
          CommerceDetailMediaRail overlays the max-3-visible-controls
          (Back, Share, Save) + overflow (Fav, Watch, Report). */}
      <CommerceMediaStage
        media={media}
        category={category ?? undefined}
        objectId={objectId}
        isFav={isFav}
        isSaved={isSaved}
        isSold={isSold}
        topInset={topInset}
        scrollY={scrollY}
        onBack={onBack}
        onShare={onShare}
        onSave={onSave}
        onSaveLongPress={onSaveLongPress}
        onToggleFav={onToggleFav}
        onDoubleTap={onDoubleTap}
        onMediaLongPress={onMediaLongPress}
        onZoomStart={onZoomStart}
        onOpenFullscreen={onOpenFullscreen}
        playbackSuspended={playbackSuspended}
        mediaLabel={mediaLabel}
        heightFraction={heightFraction}
        capIntrinsicHeight
        initialIndex={initialIndex}
        onActiveIndexChange={onActiveIndexChange}
        bigHeartOpacity={bigHeartOpacity}
        bigHeartScale={bigHeartScale}
        showDefaultControls={false}
        // The stage already draws the position cue that matters here: an
        // unconditional "1/8" count badge under the rail cluster
        // (CommerceMediaStage.tsx:1094-1108, with an "Image n of m" label). The
        // dot indicator is a *second* cue for the same fact, which is why it is
        // suppressed on both detail surfaces. Leaving it off is not the gap it
        // looked like from the call site alone.
        showPageIndicator={false}
        showThumbnailStrip={showThumbnailStrip}
        thumbnailPlacement="below"
      />
      <CommerceDetailMediaRail
        onBack={onBack}
        topInset={topInset}
        rightActions={[
          {
            icon: 'share-outline',
            label: tt('detail.media.share'),
            onPress: onShare,
          },
          {
            // 'bookmark' is a state-grammar pair — `isActive` resolves its
            // outline/filled members via AppIcon's `focused` in the rail.
            icon: 'bookmark',
            label: savePending ? tt('detail.media.savePending') : isSaved ? tt('detail.media.saved') : tt('detail.media.save'),
            busy: savePending,
            accessibilityHint: onSaveLongPress ? tt('detail.media.saveHint') : undefined,
            onPress: onRailSave,
            onLongPress: onSaveLongPress,
            isActive: isSaved,
          },
        ]}
        onOverflow={onOverflow}
        showOverflow
      />
    </>
  );
}
