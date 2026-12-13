import { type SharedValue } from 'react-native-reanimated';
import { CommerceMediaStage } from '../../commerce';
import type { ProductMediaItem } from '../../../platform/product';

export interface CommerceMediaHeroProps {
  media: ProductMediaItem[];
  category: string | null | undefined;
  objectId: string;
  isSold: boolean;
  scrollY: SharedValue<number>;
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
  playbackSuspended?: boolean;
  mediaLabel?: string;
}

export function CommerceMediaHero({
  media, category, objectId, isSold, scrollY, onDoubleTap, onMediaLongPress, onZoomStart,
  onOpenFullscreen, heightFraction, initialIndex, onActiveIndexChange, bigHeartOpacity,
  bigHeartScale, showThumbnailStrip, playbackSuspended, mediaLabel,
}: CommerceMediaHeroProps) {
  return (
    <CommerceMediaStage
      media={media}
      category={category ?? undefined}
      objectId={objectId}
      isSold={isSold}
      topInset={0}
      scrollY={scrollY}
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
      showPageIndicator={false}
      showThumbnailStrip={showThumbnailStrip}
      thumbnailPlacement="below"
    />
  );
}
