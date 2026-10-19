import { describe, expect, it } from 'vitest';

import { createEmptyDocument } from '../projectStore/composition';
import type { CreatorDocument, CreatorLayer } from '../projectStore/composition';
import {
  documentRecoveryMediaUris,
  recoveryMediaMatches,
} from '../projectStore/mediaReferenceWalker';

// Media-identity validation (snap_editor_recovery: "Recovery media
// doesn't match incoming media"): a recovery model is restored only
// onto a session built from the same source media — a stale model can
// never hijack an unrelated acquisition.

const mediaLayer = (id: string, mediaUri: string): Extract<CreatorLayer, { type: 'media' }> => ({
  id,
  type: 'media',
  x: 0.5,
  y: 0.5,
  width: 1,
  height: 1,
  scale: 1,
  rotation: 0,
  zIndex: 0,
  locked: false,
  hidden: false,
  opacity: 1,
  payload: { mediaUri, mediaType: 'image', contentFit: 'cover', opacity: 1 },
});

const docWith = (...layers: CreatorLayer[]): CreatorDocument => {
  const doc = createEmptyDocument('look');
  doc.pages[0].layers = layers;
  return doc;
};

describe('documentRecoveryMediaUris', () => {
  it('collects only acquisition-level media — primary layers and the canvas background', () => {
    const doc = docWith(
      mediaLayer('a', 'file:///in/photo.jpg'),
      {
        ...mediaLayer('b', 'file:///in/clip.mp4'),
        payload: {
          mediaUri: 'file:///in/clip.mp4',
          mediaType: 'video' as const,
          contentFit: 'cover' as const,
          opacity: 1,
          thumbnailUri: 'file:///derived/poster.jpg',
        },
      },
    );
    doc.canvas.background = { type: 'image', value: 'file:///in/background.png' };
    expect([...documentRecoveryMediaUris(doc)].sort()).toEqual([
      'file:///in/background.png',
      'file:///in/clip.mp4',
      'file:///in/photo.jpg',
    ]);
  });
});

describe('recoveryMediaMatches', () => {
  it('accepts a model whose identity covers every incoming uri', () => {
    const doc = docWith(mediaLayer('a', 'file:///cam/1.jpg'), mediaLayer('b', 'file:///cam/2.jpg'));
    expect(recoveryMediaMatches(doc, ['file:///cam/1.jpg', 'file:///cam/2.jpg'])).toBe(true);
  });

  it('allows media added during editing — the model grew beyond acquisition', () => {
    const doc = docWith(
      mediaLayer('a', 'file:///cam/1.jpg'),
      mediaLayer('sticker-photo', 'file:///edit/added.jpg'),
    );
    expect(recoveryMediaMatches(doc, ['file:///cam/1.jpg'])).toBe(true);
  });

  it('rejects a model that never saw the incoming media', () => {
    const doc = docWith(mediaLayer('a', 'file:///cam/1.jpg'));
    expect(recoveryMediaMatches(doc, ['file:///cam/1.jpg', 'file:///other/9.jpg'])).toBe(false);
    expect(recoveryMediaMatches(doc, ['file:///other/9.jpg'])).toBe(false);
  });

  it('is vacuously true with no incoming media (draft-list opens)', () => {
    const doc = docWith(mediaLayer('a', 'file:///cam/1.jpg'));
    expect(recoveryMediaMatches(doc, [])).toBe(true);
  });

  it('resolves project-owned uris back to their acquisition uri', () => {
    // Persisted drafts rewrite layer uris into project storage; the
    // resolver maps them back so both spellings identify the same media.
    const owned = 'file:///documents/creator_projects/proj_a/assets/asset_1.jpg';
    const doc = docWith(mediaLayer('a', owned));
    const resolve = (uri: string) =>
      uri === owned ? 'file:///cam/original.jpg' : undefined;
    expect(recoveryMediaMatches(doc, ['file:///cam/original.jpg'], resolve)).toBe(true);
    expect(recoveryMediaMatches(doc, ['file:///cam/different.jpg'], resolve)).toBe(false);
  });
});
