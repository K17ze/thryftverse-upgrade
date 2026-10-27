import type { CreatorLayer } from './layers';

type MediaLayer = Extract<CreatorLayer, { type: 'media' }>;

/** Replace a media source while retaining the layer's authored composition and edits. */
export function buildReplacedMediaLayer(editingLayer: MediaLayer, layer: MediaLayer): MediaLayer {
  const changed = editingLayer.payload.mediaUri !== layer.payload.mediaUri;
  const newVideoDuration = layer.payload.mediaType === 'video'
    ? layer.payload.videoDurationMs
    : undefined;
  let trimStartMs = editingLayer.payload.trimStartMs;
  let trimEndMs = editingLayer.payload.trimEndMs;

  if (newVideoDuration != null && newVideoDuration > 0) {
    if (trimStartMs != null && trimStartMs >= newVideoDuration) trimStartMs = 0;
    if (trimEndMs != null && trimEndMs > newVideoDuration) trimEndMs = newVideoDuration;
    if (trimStartMs != null && trimEndMs != null && trimEndMs <= trimStartMs) {
      trimStartMs = 0;
      trimEndMs = newVideoDuration;
    }
  } else if (layer.payload.mediaType !== 'video') {
    trimStartMs = undefined;
    trimEndMs = undefined;
  }

  const isStillImage = layer.payload.mediaType !== 'video';
  return {
    ...editingLayer,
    id: editingLayer.id,
    ...(changed ? {
      maskRef: undefined,
      maskFinalizationId: undefined,
      maskMediaAssetId: undefined,
    } : {}),
    payload: {
      ...editingLayer.payload,
      mediaUri: layer.payload.mediaUri,
      mediaType: layer.payload.mediaType,
      videoDurationMs: layer.payload.videoDurationMs,
      trimStartMs,
      trimEndMs,
      freezeFrameMs: changed ? undefined : editingLayer.payload.freezeFrameMs,
      freezeDurationMs: changed ? undefined : editingLayer.payload.freezeDurationMs,
      focalPoint: changed ? layer.payload.focalPoint : editingLayer.payload.focalPoint,
      speed: isStillImage ? undefined : editingLayer.payload.speed,
      speedCurve: isStillImage ? undefined : editingLayer.payload.speedCurve,
      reversed: isStillImage ? undefined : editingLayer.payload.reversed,
      volume: isStillImage ? undefined : editingLayer.payload.volume,
      fadeInMs: isStillImage ? undefined : editingLayer.payload.fadeInMs,
      fadeOutMs: isStillImage ? undefined : editingLayer.payload.fadeOutMs,
      mediaFinalizationId: undefined,
      mediaAssetId: undefined,
      thumbnailFinalizationId: undefined,
      thumbnailMediaAssetId: undefined,
      thumbnailUri: undefined,
    },
  };
}
