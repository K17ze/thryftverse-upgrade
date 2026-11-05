import { describe, expect, it, vi } from 'vitest';
import type { UploadedMedia } from '../../../services/mediaUpload';
import { MAX_CREATOR_AUDIO_UPLOAD_BYTES } from './AudioTypes';
import { uploadAudioSelection } from './audioUpload';
import { audioConfigToMusicPayload } from './audioPayload';

describe('audio file upload adapter', () => {
  it('uploads only the user-selected audio and returns canonical URL plus its receipts', async () => {
    const uploader = vi.fn(async () => ({
      publicUrl: 'https://cdn.example/audio/theme.m4a',
      finalizationId: 'final-1',
      mediaAssetId: 'asset-1',
      durationMs: 24_500,
    } as UploadedMedia));

    const track = await uploadAudioSelection({
      uri: 'file:///cache/theme.m4a',
      name: 'Theme.m4a',
      mimeType: 'audio/x-m4a',
      sizeBytes: 1024,
    }, uploader);

    expect(uploader).toHaveBeenCalledWith('file:///cache/theme.m4a', 'posters', {
      fileName: 'Theme.m4a',
      contentType: 'audio/m4a',
    });
    expect(track).toMatchObject({
      title: 'Theme',
      uri: 'https://cdn.example/audio/theme.m4a',
      durationMs: 24_500,
      finalizationId: 'final-1',
      mediaAssetId: 'asset-1',
    });
  });

  it('does not attempt to upload unsupported audio formats', async () => {
    const uploader = vi.fn();
    await expect(uploadAudioSelection({ uri: 'file:///song.mp3', name: 'song.mp3', mimeType: 'audio/mpeg', sizeBytes: 1024 }, uploader))
      .rejects.toThrow('Choose an M4A/MP4, AAC, OGG, or WebM audio file.');
    expect(uploader).not.toHaveBeenCalled();
  });

  it('enforces the shared 16 MiB audio upload limit before upload', async () => {
    const uploader = vi.fn();
    await expect(uploadAudioSelection({
      uri: 'file:///large.m4a',
      name: 'large.m4a',
      mimeType: 'audio/m4a',
      sizeBytes: MAX_CREATOR_AUDIO_UPLOAD_BYTES + 1,
    }, uploader)).rejects.toThrow('Choose an audio file smaller than 16 MiB.');
    expect(uploader).not.toHaveBeenCalled();
  });

  it('keeps audio and cover finalization receipts on the canonical music layer payload', () => {
    const payload = audioConfigToMusicPayload({
      trackId: null,
      trackName: 'Sunset Theme',
      artistName: 'Mira Lane',
      previewUrl: 'https://cdn.example/audio/theme.m4a',
      previewFinalizationId: 'audio-final',
      previewMediaAssetId: 'audio-asset',
      artworkUrl: 'https://cdn.example/images/cover.jpg',
      artworkFinalizationId: 'cover-final',
      artworkMediaAssetId: 'cover-asset',
      durationMs: 24_500,
      volume: 0.8,
      startOffsetMs: 120,
      originalVolume: 0.4,
      fadeInMs: 500,
      fadeOutMs: 700,
    });
    expect(payload).toMatchObject({
      trackName: 'Sunset Theme',
      artistName: 'Mira Lane',
      previewUrl: 'https://cdn.example/audio/theme.m4a',
      previewFinalizationId: 'audio-final',
      previewMediaAssetId: 'audio-asset',
      artworkUrl: 'https://cdn.example/images/cover.jpg',
      artworkFinalizationId: 'cover-final',
      artworkMediaAssetId: 'cover-asset',
      volume: 0.8,
      originalVolume: 0.4,
      fadeInMs: 500,
      fadeOutMs: 700,
    });
  });
});
