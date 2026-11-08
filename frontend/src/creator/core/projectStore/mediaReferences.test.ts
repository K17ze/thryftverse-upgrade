import { describe, expect, it } from 'vitest';
import { CreatorDocumentSchema, createEmptyDocument, type CreatorLayer } from './composition';
import { isLocalUri, walkMediaReferences } from './mediaReferenceWalker';
import { replaceMediaReference } from './mediaReferenceReplacement';
import { backgroundImageUri } from '../../../../modules/thryft-media-export/src/imageResources';
import { serialiseToLookPayload, serialiseToPosterPayload, validateForPublish } from './compositionContract';
import { createMediaLayer } from '../../studio/context/mediaBuilders';
import { hasLocalUris } from '../upload/mediaUploadPipeline';
import { buildPublishCommand, humanizeUploadError } from '../../publish/publishWorkflowShared';

describe('media receipt paths', () => {
  it('recognizes local URI schemes regardless of case', () => {
    expect(isLocalUri('BLOB:https://app.example/id')).toBe(true);
    expect(isLocalUri('DaTa:image/png;base64,AA==')).toBe(true);
    expect(isLocalUri('HTTPS://cdn.example/image.png')).toBe(false);
  });

  it('treats browser blob URLs as uploadable local media until finalized', () => {
    const uri = 'blob:https://app.example/4a1d7e';
    const document = createEmptyDocument('look');
    document.pages[0].layers = [createMediaLayer({ uri, kind: 'image' })];

    expect(isLocalUri(uri)).toBe(true);
    expect(hasLocalUris(document)).toBe(true);
    expect(validateForPublish(document).errors).toEqual(
      expect.arrayContaining([expect.stringContaining('mediaUri is a local URI')]),
    );
    expect(humanizeUploadError('Could not determine file size. The file may be inaccessible.'))
      .toBe('This media is no longer available. Choose it again before publishing.');
  });

  it('resolves local background and mask assets and replaces them with finalized URLs', () => {
    const document = createEmptyDocument('look');
    document.assetRegistry = { background: { uri: 'file:///background.png', type: 'image', width: 100, height: 100 },
      mask: { uri: 'file:///mask.png', type: 'image', width: 100, height: 100 } };
    document.canvas.background = { type: 'blur', value: '#1a1a1a', blurAssetId: 'background', blurRadius: 12 };
    document.pages[0].layers = [{ id: 'photo', type: 'media', x: 0.5, y: 0.5, width: 1, height: 1,
      rotation: 0, scale: 1, zIndex: 0, hidden: false, locked: false, opacity: 1, maskRef: 'mask',
      payload: { mediaUri: 'file:///photo.jpg', mediaType: 'image', contentFit: 'cover', opacity: 1 } }];
    expect(walkMediaReferences(document).map((ref) => [ref.role, ref.uri])).toEqual([
      ['canvas-background', 'file:///background.png'], ['mask', 'file:///mask.png'], ['primary', 'file:///photo.jpg'],
    ]);
    const background = replaceMediaReference(document, '__canvas__', 'backgroundValue', 'https://cdn.example/bg.png',
      { finalizationId: 'bg-final', mediaAssetId: 'bg-asset' });
    const result = replaceMediaReference(background, 'photo', 'maskRef', 'https://cdn.example/mask.png',
      { finalizationId: 'mask-final', mediaAssetId: 'mask-asset' });
    expect(backgroundImageUri(result)).toBe('https://cdn.example/bg.png');
    expect(result.canvas.background).toMatchObject({ type: 'blur', blurRadius: 12, mediaFinalizationId: 'bg-final' });
    expect(walkMediaReferences(result).slice(0, 2)).toMatchObject([
      { uri: 'https://cdn.example/bg.png', finalizationId: 'bg-final', mediaAssetId: 'bg-asset' },
      { uri: 'https://cdn.example/mask.png', finalizationId: 'mask-final', mediaAssetId: 'mask-asset' },
    ]);
    expect(document.pages[0].layers[0].maskRef).toBe('mask');
    expect(validateForPublish(document).errors).toEqual(expect.arrayContaining([
      expect.stringContaining('backgroundValue is a local URI'), expect.stringContaining('maskRef is a local URI'),
    ]));
    const uploaded = replaceMediaReference(result, 'photo', 'mediaUri', 'https://cdn.example/photo.jpg');
    expect(validateForPublish(uploaded).valid).toBe(true);
    expect(serialiseToLookPayload(uploaded).payload.compositionDocument).toMatchObject({
      canvas: { background: { type: 'blur', value: 'https://cdn.example/bg.png' } },
      pages: [{ layers: [{ maskRef: 'https://cdn.example/mask.png' }] }],
    });
  });

  it('keeps a single photo mask and authored geometry in the publication composition', () => {
    const doc = createEmptyDocument('look');
    doc.pages[0].layers = [{ id: 'photo', type: 'media', x: 0.5, y: 0.5, width: 1, height: 1,
      rotation: 0, scale: 1, zIndex: 0, hidden: false, locked: false, opacity: 1, maskRef: 'https://cdn.example/mask.png',
      payload: { mediaUri: 'https://cdn.example/photo.jpg', mediaType: 'image', contentFit: 'cover', opacity: 1 } }];
    expect(serialiseToLookPayload(doc).payload.compositionDocument).toMatchObject({
      pages: [{ layers: [{ maskRef: 'https://cdn.example/mask.png' }] }],
    });
    doc.pages[0].layers[0].maskRef = undefined;
    doc.pages[0].layers[0].rotation = 15;
    expect(serialiseToLookPayload(doc).payload.compositionDocument).toMatchObject({ pages: [{ layers: [{ rotation: 15 }] }] });
  });

  it('binds a secondary photo overlay receipt into the canonical Look publish manifest', () => {
    const doc = createEmptyDocument('look');
    doc.pages[0].layers = [
      { id: 'hero', type: 'media', x: 0.5, y: 0.5, width: 1, height: 1,
        rotation: 0, scale: 1, zIndex: 0, hidden: false, locked: false, opacity: 1,
        payload: { mediaUri: 'https://cdn.example/hero.jpg', mediaType: 'image', contentFit: 'cover', opacity: 1 } },
      { id: 'photo_overlay', type: 'media', x: 0.6, y: 0.6, width: 0.5, height: 0.4,
        rotation: 0, scale: 1, zIndex: 1, hidden: false, locked: false, opacity: 1,
        payload: { mediaUri: 'file:///overlay.png', mediaType: 'image', contentFit: 'cover', opacity: 1 } },
    ];
    const finalized = replaceMediaReference(doc, 'photo_overlay', 'mediaUri', 'https://cdn.example/overlay.png',
      { finalizationId: 'overlay-final', mediaAssetId: 'overlay-asset' });
    expect(walkMediaReferences(finalized)).toContainEqual(expect.objectContaining({
      layerId: 'photo_overlay', field: 'mediaUri', uri: 'https://cdn.example/overlay.png',
      mediaType: 'image', finalizationId: 'overlay-final', mediaAssetId: 'overlay-asset',
    }));
    expect(validateForPublish(finalized).valid).toBe(true);
    const command = buildPublishCommand(finalized, {
      documentId: finalized.id, lockVersion: 1, documentHash: 'hash', headRevision: 1, updatedAt: new Date(0).toISOString(),
    }, 'light');
    expect(command.expectedMedia).toContainEqual(expect.objectContaining({
      layerId: 'photo_overlay', finalizationId: 'overlay-final', assetId: 'overlay-asset',
      mediaType: 'image', suppliedUrl: 'https://cdn.example/overlay.png',
    }));
  });

  it('retains GIF still receipts through validation and publication replacement', () => {
    const document = createEmptyDocument('poster');
    document.pages[0].layers = [{ id: 'gif', type: 'gif', x: 0.5, y: 0.5, width: 0.4, height: 0.4,
      rotation: 0, scale: 1, zIndex: 1, hidden: false, locked: false, opacity: 1,
      payload: { gifUrl: 'file:///sticker.gif', stillUrl: 'file:///still.png', altText: 'Sticker', opacity: 1 } } as CreatorLayer];
    const replaced = replaceMediaReference(document, 'gif', 'stillUrl', 'https://cdn.example/still.png',
      { finalizationId: 'still-final', mediaAssetId: 'still-asset' });
    const validated = CreatorDocumentSchema.parse(replaced);
    expect(walkMediaReferences(validated)).toMatchObject([{ role: 'gif-still', uri: 'https://cdn.example/still.png',
      finalizationId: 'still-final', mediaAssetId: 'still-asset' }]);
  });

  it('walks music preview/artwork assets and binds their upload receipts', () => {
    const document = createEmptyDocument('poster');
    document.pages[0].layers = [
      { id: 'photo', type: 'media', x: 0.5, y: 0.5, width: 1, height: 1,
        rotation: 0, scale: 1, zIndex: 0, hidden: false, locked: false, opacity: 1,
        payload: { mediaUri: 'https://cdn.example/photo.jpg', mediaType: 'image', contentFit: 'cover', opacity: 1 } },
      { id: 'music_1', type: 'music', x: 0.5, y: 0.5, width: 0.5, height: 0.1,
        rotation: 0, scale: 1, zIndex: 1, hidden: false, locked: false, opacity: 1,
        payload: { trackName: 'Slow Burn', artistName: 'The Lanes',
          previewUrl: 'file:///track.m4a', artworkUrl: 'file:///cover.png' } } as CreatorLayer,
    ];

    // Both music assets are media-bearing: the audio track and the cover art.
    expect(walkMediaReferences(document).map((ref) => [ref.role, ref.uri, ref.mediaType])).toEqual([
      ['primary', 'https://cdn.example/photo.jpg', 'image'],
      ['music-audio', 'file:///track.m4a', 'audio'],
      ['music-artwork', 'file:///cover.png', 'image'],
    ]);

    // Upload substitution binds a receipt per field.
    const withAudio = replaceMediaReference(document, 'music_1', 'previewUrl', 'https://cdn.example/track.m4a',
      { finalizationId: 'audio-final', mediaAssetId: 'audio-asset' });
    const replaced = replaceMediaReference(withAudio, 'music_1', 'artworkUrl', 'https://cdn.example/cover.png',
      { finalizationId: 'art-final', mediaAssetId: 'art-asset' });
    const validated = CreatorDocumentSchema.parse(replaced);
    expect(walkMediaReferences(validated)).toMatchObject([
      { role: 'primary', uri: 'https://cdn.example/photo.jpg' },
      { role: 'music-audio', uri: 'https://cdn.example/track.m4a',
        finalizationId: 'audio-final', mediaAssetId: 'audio-asset' },
      { role: 'music-artwork', uri: 'https://cdn.example/cover.png',
        finalizationId: 'art-final', mediaAssetId: 'art-asset' },
    ]);
    expect(validateForPublish(validated).valid).toBe(true);
  });

  it('publishes link/location/hashtag/music layers as poster sticker rows', () => {
    const document = createEmptyDocument('poster');
    const chip = (type: string, id: string, payload: Record<string, unknown>) =>
      ({ id, type, x: 0.5, y: 0.5, width: 0.4, height: 0.1,
        rotation: 0, scale: 1, zIndex: 1, hidden: false, locked: false, opacity: 1, payload }) as CreatorLayer;
    document.pages[0].layers = [
      { id: 'photo', type: 'media', x: 0.5, y: 0.5, width: 1, height: 1,
        rotation: 0, scale: 1, zIndex: 0, hidden: false, locked: false, opacity: 1,
        payload: { mediaUri: 'https://cdn.example/photo.jpg', mediaType: 'image', contentFit: 'cover', opacity: 1 } },
      chip('link', 'link_1', { url: 'https://example.com/shop', ctaText: 'Shop' }),
      chip('location', 'loc_1', { placeName: 'Kyoto' }),
      chip('hashtag', 'tag_1', { tag: 'thryft' }),
      chip('music', 'music_1', { trackName: 'Slow Burn', artistName: 'The Lanes' }),
    ];

    // All four publish — no 'not supported for publication' rejection.
    const validated = validateForPublish(document);
    expect(validated.errors).toEqual([]);
    expect(validated.valid).toBe(true);

    // …and each maps to its own poster_stickers wire type.
    const frame = serialiseToPosterPayload(document).payload.frames[0];
    expect(frame.stickers.map((s) => [s.id, s.type])).toEqual([
      ['link_1', 'link'], ['loc_1', 'location'], ['tag_1', 'hashtag'], ['music_1', 'music'],
    ]);
  });
});
