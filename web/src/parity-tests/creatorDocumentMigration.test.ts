import { describe, expect, it } from 'vitest';
import { canonicalDocumentFromLegacyDraft } from '../lib/creator/migrateLegacyDraft';
import type { CreatorDraft } from '../lib/api/services/creator';

describe('legacy creator draft migration', () => {
  it('keeps the stable look ID, finalized media identity and every legacy tag position', () => {
    const draft: CreatorDraft = {
      kind: 'look', id: 'look_existing_7', title: 'Archive outfit', caption: 'Saved text',
      visibility: 'followers', mediaUrl: 'https://cdn.example/look.jpg', mediaType: 'image',
      mediaFinalizationId: 'receipt-7', mediaAssetId: 'asset-7',
      tags: [
        { id: 'linked', listingId: 'listing-42', label: 'Jacket', x: 0.31, y: 0.64 },
        { id: 'visual-only', label: 'Vintage find', x: 0.7, y: 0.2 },
        { id: 'unlabeled', x: 0.4, y: 0.4 },
      ],
    };

    const migrated = canonicalDocumentFromLegacyDraft(draft);
    expect(canonicalDocumentFromLegacyDraft(draft)).toEqual(migrated);
    const layers = migrated.pages[0]!.layers;
    expect(migrated.id).toBe(draft.id);
    expect(migrated.metadata).toMatchObject({ title: 'Archive outfit', caption: 'Saved text', visibility: 'followers' });
    expect(layers.find((layer) => layer.type === 'media')?.payload).toMatchObject({ mediaUri: draft.mediaUrl, mediaFinalizationId: 'receipt-7', mediaAssetId: 'asset-7' });
    expect(layers.find((layer) => layer.type === 'product')).toMatchObject({ x: 0.31, y: 0.64, payload: { listingId: 'listing-42', legacyTagId: 'linked' } });
    expect(layers.find((layer) => layer.type === 'text')).toMatchObject({ x: 0.7, y: 0.2, payload: { text: 'Vintage find', legacyTagId: 'visual-only' } });
    expect(layers.some((layer) => layer.type === 'product' && layer.payload?.listingId === '')).toBe(false);
  });

  it('preserves poster caption and stable identity while marking missing receipt for reselect', () => {
    const draft: CreatorDraft = {
      kind: 'poster', id: 'poster_saved_3', caption: 'My saved story', expiryHours: 24,
      mediaUrl: 'https://cdn.example/story.mp4', mediaType: 'video', createdAt: '2026-10-01T00:00:00.000Z',
    };
    const migrated = canonicalDocumentFromLegacyDraft(draft);
    expect(migrated.id).toBe(draft.id);
    expect(migrated.metadata).toMatchObject({ expiresInHours: 24 });
    expect(migrated.pages[0]?.layers).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'media', payload: expect.objectContaining({ mediaUri: draft.mediaUrl, mediaType: 'video', legacyDraftNeedsReupload: true }) }),
      expect.objectContaining({ id: expect.stringContaining('caption'), type: 'text', payload: expect.objectContaining({ text: 'My saved story', legacyDraftCaption: true }) }),
    ]));
  });
});
