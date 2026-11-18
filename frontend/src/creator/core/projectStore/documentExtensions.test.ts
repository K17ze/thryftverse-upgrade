import { describe, expect, it } from 'vitest';
import { createEmptyDocument, createMediaLayer, CreatorDocumentSchema } from './composition';

// GAP-EDIT-04a residual: `audioMix` (document root, consumed by the server
// video exporter) and `legacyDraftNeedsReupload` (media payload, set by web
// legacy-draft migration) live in the API contract but were absent from both
// authoring schemas — every parse→resave silently stripped them. These tests
// pin the preservation contract on the native surface; the static drift gate
// (packages/domain/creatorCompositionSchema.test.cjs) pins web↔native field
// parity so the pair cannot drift apart again.

describe('document extension fields survive authoring parse', () => {
  it('preserves audioMix through CreatorDocumentSchema.parse', () => {
    const document = createEmptyDocument('poster');
    const withMix = {
      ...document,
      audioMix: {
        masterVolume: 0.8,
        originalVolume: 0.72,
        trackVolumes: { 'music-1': 0.4 },
      },
    };
    const parsed = CreatorDocumentSchema.parse(withMix);
    expect(parsed.audioMix).toEqual({
      masterVolume: 0.8,
      originalVolume: 0.72,
      trackVolumes: { 'music-1': 0.4 },
    });
  });

  it('preserves an absent audioMix as absent (no fabricated defaults)', () => {
    const parsed = CreatorDocumentSchema.parse(createEmptyDocument('poster'));
    expect(parsed.audioMix).toBeUndefined();
  });

  it('enforces the audioMix volume bounds the server exporter applies', () => {
    const document = {
      ...createEmptyDocument('poster'),
      audioMix: { masterVolume: 1.5 },
    };
    expect(CreatorDocumentSchema.safeParse(document).success).toBe(false);
  });

  it('preserves legacyDraftNeedsReupload on a media payload', () => {
    const document = createEmptyDocument('poster');
    const media = createMediaLayer({ uri: 'https://cdn.example/photo.jpg', kind: 'image' });
    document.pages[0].layers = [
      { ...media, payload: { ...media.payload, legacyDraftNeedsReupload: true } },
    ];
    const parsed = CreatorDocumentSchema.parse(document);
    const layer = parsed.pages[0].layers[0];
    expect(layer?.type).toBe('media');
    expect(
      layer?.type === 'media' ? layer.payload.legacyDraftNeedsReupload : undefined,
    ).toBe(true);
  });
});
