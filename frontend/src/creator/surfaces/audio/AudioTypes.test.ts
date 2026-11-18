import { describe, expect, it } from 'vitest';
import { resolveAudioContentType, titleFromAudioFileName, trackFromAudioUpload } from './AudioTypes';

describe('native audio upload contracts', () => {
  it('accepts only audio containers supported by the existing upload backend', () => {
    expect(resolveAudioContentType('audio/x-m4a', 'song.m4a')).toBe('audio/m4a');
    expect(resolveAudioContentType('audio/mp4', 'song.mp4')).toBe('audio/mp4');
    expect(resolveAudioContentType('application/octet-stream', 'voice.ogg')).toBe('audio/ogg');
    expect(resolveAudioContentType('audio/mpeg', 'song.mp3')).toBeNull();
    expect(resolveAudioContentType('audio/wav', 'voice.wav')).toBeNull();
    expect(resolveAudioContentType('image/png', 'cover.png')).toBeNull();
  });

  it('derives a bounded user-editable title from the chosen filename', () => {
    expect(titleFromAudioFileName('C:\\Music\\Sunset Theme.m4a')).toBe('Sunset Theme');
    expect(titleFromAudioFileName(' .ogg')).toBe('Uploaded audio');
    expect(titleFromAudioFileName(`${'a'.repeat(130)}.aac`)).toHaveLength(120);
  });

  it('creates a track only from the uploaded canonical URL and receipt', () => {
    expect(trackFromAudioUpload({
      publicUrl: 'https://cdn.example/audio/track.m4a',
      finalizationId: 'final-audio',
      mediaAssetId: 'asset-audio',
      durationMs: 18_400,
    }, 'Untitled.m4a')).toEqual({
      id: 'asset-audio',
      title: 'Untitled',
      durationMs: 18_400,
      uri: 'https://cdn.example/audio/track.m4a',
      sourceType: 'upload',
      finalizationId: 'final-audio',
      mediaAssetId: 'asset-audio',
    });
  });
});
