/**
 * resolveStoryCover — the story's cover resolution.
 *
 *  - The creator's chosen cover (composition document metadata.
 *    coverPageIndex) resolves to the frame whose id is that page's id —
 *    the publication projection keys every frame row by the page id.
 *  - A stale index falls back positionally, then to the lead frame.
 *  - An unparseable document, a missing page, or a bad index never
 *    fabricates a cover: the lead frame is the honest default.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { resolveStoryCover } from './posterStories.js';

const frames = [
  { id: 'page_a', mediaUrl: 'https://cdn.test/a.mp4', posterUrl: 'https://cdn.test/a.jpg' },
  { id: 'page_b', mediaUrl: 'https://cdn.test/b.mp4', posterUrl: null },
  { id: 'page_c', mediaUrl: '', posterUrl: null },
];

const doc = (coverPageIndex: number | undefined, pages: Array<{ id: string }>) => ({
  metadata: coverPageIndex === undefined ? {} : { coverPageIndex },
  pages,
});

test('resolves the cover by page identity', () => {
  const cover = resolveStoryCover(
    doc(1, [{ id: 'page_a' }, { id: 'page_b' }, { id: 'page_c' }]),
    frames,
  );
  assert.equal(cover.coverFrameId, 'page_b');
  // The cover URL prefers the still poster; a video frame without one
  // falls back to its media URL.
  assert.equal(cover.coverUrl, 'https://cdn.test/b.mp4');
});

test('prefers the poster still for a video cover', () => {
  const cover = resolveStoryCover(doc(0, [{ id: 'page_a' }]), frames);
  assert.equal(cover.coverFrameId, 'page_a');
  assert.equal(cover.coverUrl, 'https://cdn.test/a.jpg');
});

test('falls back positionally when frame ids do not match page ids', () => {
  const cover = resolveStoryCover(
    doc(2, [{ id: 'legacy_1' }, { id: 'legacy_2' }, { id: 'legacy_3' }]),
    frames,
  );
  assert.equal(cover.coverFrameId, 'page_c');
});

test('a stale out-of-range index resolves to the lead frame', () => {
  const cover = resolveStoryCover(doc(9, [{ id: 'page_a' }]), frames);
  assert.equal(cover.coverFrameId, 'page_a');
});

test('an unset cover resolves to the lead frame', () => {
  const cover = resolveStoryCover(doc(undefined, [{ id: 'page_a' }]), frames);
  assert.equal(cover.coverFrameId, 'page_a');
});

test('a bad index type resolves to the lead frame', () => {
  const cover = resolveStoryCover(
    { metadata: { coverPageIndex: '1' }, pages: [{ id: 'page_b' }] },
    frames,
  );
  assert.equal(cover.coverFrameId, 'page_a');
  const fractional = resolveStoryCover(
    { metadata: { coverPageIndex: 1.5 }, pages: [{ id: 'page_b' }] },
    frames,
  );
  assert.equal(fractional.coverFrameId, 'page_a');
});

test('an unparseable document resolves to the lead frame', () => {
  for (const bad of [null, undefined, 'string', 42, {}]) {
    const cover = resolveStoryCover(bad, frames);
    assert.equal(cover.coverFrameId, 'page_a');
  }
  const noMetadata = resolveStoryCover({ pages: [{ id: 'page_b' }] }, frames);
  assert.equal(noMetadata.coverFrameId, 'page_a');
});

test('an empty frame list yields no cover at all', () => {
  const cover = resolveStoryCover(doc(0, [{ id: 'page_a' }]), []);
  assert.equal(cover.coverFrameId, null);
  assert.equal(cover.coverUrl, null);
});