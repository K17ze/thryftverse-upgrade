import { describe, expect, it } from 'vitest';
import { CreatorDocumentSchema, createEmptyDocument, type CreatorLayer } from './composition';
import { walkMediaReferences } from './mediaReferenceWalker';
import { replaceMediaReference } from './mediaReferenceReplacement';
import { backgroundImageUri } from '../../../../modules/thryft-media-export/src/imageResources';
import { serialiseToLookPayload, validateForPublish } from './compositionContract';

describe('media receipt paths', () => {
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
});
