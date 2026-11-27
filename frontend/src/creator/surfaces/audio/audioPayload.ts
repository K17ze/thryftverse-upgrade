import type { CreatorLayer } from '../../core/projectStore/composition';
import type { AudioConfig } from './AudioTypes';
import { namespaceT } from '../../../i18n/i18n';

export type MusicLayerPayload = Extract<CreatorLayer, { type: 'music' }>['payload'];

/** Convert the confirmed uploaded source and authored mix into canonical music-layer fields. */
export function audioConfigToMusicPayload(config: AudioConfig): MusicLayerPayload {
  return {
    trackName: config.trackName ?? (config.previewUrl ? namespaceT('creator')('audio.uploadedAudio') : namespaceT('creator')('audio.originalAudio')),
    artistName: config.artistName ?? '',
    previewUrl: config.previewUrl,
    previewFinalizationId: config.previewFinalizationId,
    previewMediaAssetId: config.previewMediaAssetId,
    artworkUrl: config.artworkUrl,
    artworkFinalizationId: config.artworkFinalizationId,
    artworkMediaAssetId: config.artworkMediaAssetId,
    trackId: config.trackId ?? undefined,
    startOffsetMs: config.startOffsetMs,
    durationMs: config.durationMs,
    opacity: 1,
    volume: config.volume,
    originalVolume: config.originalVolume,
    fadeInMs: config.fadeInMs,
    fadeOutMs: config.fadeOutMs,
    trimStartMs: config.trimStartMs,
    trimEndMs: config.trimEndMs,
    duckingEnabled: config.duckingEnabled,
    duckingLevel: config.duckingLevel,
  };
}
