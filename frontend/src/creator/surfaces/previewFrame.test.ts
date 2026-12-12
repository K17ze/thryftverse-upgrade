import { describe, expect, it } from 'vitest';

import { evaluateScene } from '../engine/evaluateScene';
import { getRenderProfile } from '../engine/renderProfiles';
import { goldenPosterFixture } from '../core/projectStore/composition/fixtures';
import { resolveCreatorPreviewFrame } from './previewFrame';

describe('resolveCreatorPreviewFrame', () => {
  it('uses a page timestamp so timed layers do not all appear in a still preview', () => {
    const document = goldenPosterFixture();
    const page = document.pages[0];
    const media = page.layers.find((layer) => layer.type === 'media');
    const text = page.layers.find((layer) => layer.type === 'text');
    if (!media || media.type !== 'media' || !text || text.type !== 'text') throw new Error('fixture layers missing');
    text.timeRange = { startMs: 1_000, endMs: 3_000 };

    const frame = resolveCreatorPreviewFrame(document, 0);
    const scene = evaluateScene({
      document,
      page,
      timeMs: frame.currentTimeMs,
      clipTimeMs: frame.currentTimeMs - frame.activeClip!.timelineStartMs,
      viewport: { width: 360, height: 640 },
      profile: getRenderProfile('viewer'),
    });

    expect(frame.currentTimeMs).toBe(0);
    expect(scene.layers.some((layer) => layer.layer.id === text.id)).toBe(false);
    expect(evaluateScene({
      document,
      page,
      timeMs: 2_000,
      viewport: { width: 360, height: 640 },
      profile: getRenderProfile('viewer'),
    }).layers.some((layer) => layer.layer.id === text.id)).toBe(true);
  });

  it('uses the saved playhead when it falls within the previewed clip', () => {
    const document = goldenPosterFixture();
    document.metadata.playheadMs = 2_000;

    const frame = resolveCreatorPreviewFrame(document, 0);

    expect(frame.currentTimeMs).toBe(2_000);
    expect(frame.activeClip?.pageId).toBe(document.pages[0].id);
  });
});
