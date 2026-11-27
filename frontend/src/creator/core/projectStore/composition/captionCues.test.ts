import { describe, it, expect } from 'vitest';
import {
  isCaptionTextLayer,
  listDocumentCaptionCues,
  normalizeCaptionCueRange,
  defaultCaptionCueTimeRange,
  buildCaptionCueLayer,
  addCaptionCueToDocument,
  captionCueTextUpdates,
  captionCueTimingUpdates,
  captionHighlightUpdates,
  removeCaptionCueFromDocument,
  splitCaptionText,
  splitCaptionCueInDocument,
  CAPTION_CUE_DEFAULT_DURATION_MS,
  CAPTION_CUE_MAX_TEXT_LENGTH,
  type CaptionCue,
} from './captionCues';
import { highlightModeFor } from './textAppearance';
import { pageSpanMs, pageStartMsById } from './timelineDocOps';
import type {
  CreatorDocument,
  CreatorLayer,
  CreatorPage,
  TextLayer,
} from './index';

// ── Factories ────────────────────────────────────────────────────────
// Same structural-fixture approach as timelineDocOps.test.ts: the doc ops
// don't run schema validation, so only the fields they read/write need to
// be real. A media page projects a 10s clip; a text-only page holds its
// authored durationMs.

function makeMediaLayer(id: string, overrides: Record<string, unknown> = {}): CreatorLayer {
  return {
    id,
    type: 'media',
    x: 0, y: 0, width: 1, height: 1,
    scale: 1, rotation: 0, zIndex: 1,
    locked: false, hidden: false, opacity: 1,
    payload: {
      mediaUri: `file:///media/${id}.mp4`,
      mediaType: 'video',
      videoDurationMs: 10000,
      trimStartMs: 0,
      trimEndMs: 10000,
      speed: 1,
      volume: 1,
      ...overrides,
    },
  } as CreatorLayer;
}

function makeTextLayer(id: string, overrides: Record<string, unknown> = {}): CreatorLayer {
  return {
    id,
    type: 'text',
    x: 0.5, y: 0.5, width: 0.5, height: 0.1,
    scale: 1, rotation: 0, zIndex: 2,
    locked: false, hidden: false, opacity: 1,
    payload: { text: 'hello' },
    ...overrides,
  } as CreatorLayer;
}

/** A caption cue the way compositionContract recognizes one: flagged
 *  `isCaption`, or a legacy `caption_` id prefix. */
function makeCaptionLayer(id: string, overrides: Record<string, unknown> = {}): CreatorLayer {
  const { payload, ...rest } = overrides;
  return {
    id,
    type: 'text',
    x: 0.5, y: 0.78, width: 0.88, height: 0.14,
    scale: 1, rotation: 0, zIndex: 3,
    locked: false, hidden: false, opacity: 1,
    payload: {
      text: 'a caption',
      isCaption: true,
      ...(payload as Record<string, unknown> | undefined),
    },
    ...rest,
  } as CreatorLayer;
}

function makePage(id: string, layers: CreatorLayer[], extra: Partial<CreatorPage> = {}): CreatorPage {
  return { id, layers, durationMs: 5000, ...extra };
}

function makeDoc(pages: CreatorPage[]): CreatorDocument {
  return {
    id: 'doc-1',
    type: 'poster',
    canvas: { width: 1080, height: 1920, fps: 30 },
    pages,
    metadata: {},
    updatedAt: '2026-01-01T00:00:00.000Z',
  } as unknown as CreatorDocument;
}

/** Merge an updates patch the way updateLayerInPage does. */
function applyPatch(layer: CreatorLayer, patch: Partial<CreatorLayer>): CreatorLayer {
  return { ...layer, ...patch } as CreatorLayer;
}

// ── isCaptionTextLayer ───────────────────────────────────────────────

describe('isCaptionTextLayer', () => {
  it('accepts a flagged text layer and a legacy caption_ id', () => {
    expect(isCaptionTextLayer(makeCaptionLayer('cue_1'))).toBe(true);
    const legacy = makeTextLayer('caption_legacy_1', {
      payload: { text: 'old cue' },
    });
    expect(isCaptionTextLayer(legacy)).toBe(true);
  });

  it('rejects plain text and non-text layers', () => {
    expect(isCaptionTextLayer(makeTextLayer('t1'))).toBe(false);
    expect(isCaptionTextLayer(makeMediaLayer('m1'))).toBe(false);
    // A caption_ prefix on a non-text layer is not a cue.
    const media = { ...makeMediaLayer('caption_media'), type: 'media' } as CreatorLayer;
    expect(isCaptionTextLayer(media)).toBe(false);
  });
});

// ── listDocumentCaptionCues ──────────────────────────────────────────

describe('listDocumentCaptionCues', () => {
  it('lists flagged and legacy cues, resolves untimed cues to the page window, sorts by start', () => {
    const doc = makeDoc([
      makePage('p1', [
        makeMediaLayer('m1'),
        makeCaptionLayer('cue_a', { timeRange: { startMs: 5000, endMs: 7000 } }),
        makeCaptionLayer('cue_untimed'),
        makeTextLayer('caption_legacy', { payload: { text: 'legacy' } }),
        makeTextLayer('plain_text'),
      ]),
      makePage('p2', [
        makeMediaLayer('m2'),
        makeCaptionLayer('cue_b', { timeRange: { startMs: 15000, endMs: 16000 } }),
      ]),
    ]);
    const cues = listDocumentCaptionCues(doc);
    expect(cues.map((c) => c.layer.id)).toEqual([
      // Untimed cues resolve to their page window: p1 [0,10000] sorts
      // before the timed [5000,7000] cue, then p2's [15000,16000].
      'cue_untimed',
      'caption_legacy',
      'cue_a',
      'cue_b',
    ]);

    const untimed = cues.find((c) => c.layer.id === 'cue_untimed')!;
    expect(untimed.timed).toBe(false);
    expect(untimed.startMs).toBe(0);
    expect(untimed.endMs).toBe(10000);
    expect(untimed.pageIndex).toBe(0);

    const timed = cues.find((c) => c.layer.id === 'cue_a')!;
    expect(timed.timed).toBe(true);
    expect(timed.startMs).toBe(5000);
    expect(timed.endMs).toBe(7000);

    const onPage2 = cues.find((c) => c.layer.id === 'cue_b')!;
    expect(onPage2.pageIndex).toBe(1);
    expect(onPage2.pageId).toBe('p2');
    expect(onPage2.startMs).toBe(15000);
  });

  it('returns an empty list for a document with no cues', () => {
    const doc = makeDoc([makePage('p1', [makeMediaLayer('m1'), makeTextLayer('t1')])]);
    expect(listDocumentCaptionCues(doc)).toEqual([]);
  });
});

// ── normalizeCaptionCueRange ─────────────────────────────────────────

describe('normalizeCaptionCueRange', () => {
  it('rounds a valid range and clamps it into bounds', () => {
    expect(normalizeCaptionCueRange(1000.4, 3000.6)).toEqual({ startMs: 1000, endMs: 3001 });
    expect(normalizeCaptionCueRange(-500, 20000, { minMs: 0, maxMs: 10000 }))
      .toEqual({ startMs: 0, endMs: 10000 });
    // Inverted bounds are normalized (min/max swapped) before clamping.
    expect(normalizeCaptionCueRange(-500, 20000, { minMs: 10000, maxMs: 0 }))
      .toEqual({ startMs: 0, endMs: 10000 });
    expect(normalizeCaptionCueRange(500, 9000, { minMs: 10000, maxMs: 0 }))
      .toEqual({ startMs: 500, endMs: 9000 });
  });

  it('rejects empty, inverted and non-finite ranges', () => {
    expect(normalizeCaptionCueRange(1000, 1000)).toBeNull();
    expect(normalizeCaptionCueRange(2000, 1000)).toBeNull();
    expect(normalizeCaptionCueRange(Number.NaN, 1000)).toBeNull();
    expect(normalizeCaptionCueRange(0, Number.POSITIVE_INFINITY)).toBeNull();
    // Sub-millisecond spans collapse below the 1ms floor.
    expect(normalizeCaptionCueRange(0, 0.5)).toBeNull();
  });
});

// ── defaultCaptionCueTimeRange ───────────────────────────────────────

describe('defaultCaptionCueTimeRange', () => {
  it('places the default-length cue at the playhead inside the page window', () => {
    const range = defaultCaptionCueTimeRange(0, 10000, 4000)!;
    expect(range).toEqual({ startMs: 4000, endMs: 4000 + CAPTION_CUE_DEFAULT_DURATION_MS });
  });

  it('shifts a cue authored near the end back inside the window', () => {
    const range = defaultCaptionCueTimeRange(0, 10000, 9500)!;
    expect(range!.startMs).toBe(10000 - 500); // CAPTION_CUE_MIN_GAP_MS keeps a real cue
    expect(range!.endMs).toBe(10000);
    expect(range!.endMs - range!.startMs).toBeGreaterThanOrEqual(1);
  });

  it('shortens to the page span when the page is shorter than the default', () => {
    // Playhead at the page start: the whole 1s page is the cue window —
    // shorter than CAPTION_CUE_DEFAULT_DURATION_MS.
    const range = defaultCaptionCueTimeRange(2000, 3000, 2000)!;
    expect(range).toEqual({ startMs: 2000, endMs: 3000 });
    // Playhead mid-page: the cue anchors at the playhead and is cut off
    // by the page end — it never spills past the page window.
    const anchored = defaultCaptionCueTimeRange(2000, 3000, 2500)!;
    expect(anchored).toEqual({ startMs: 2500, endMs: 3000 });
  });

  it('clamps a playhead outside the page window and rejects a degenerate page', () => {
    const range = defaultCaptionCueTimeRange(1000, 6000, 99999)!;
    expect(range!.endMs).toBeLessThanOrEqual(6000);
    expect(range!.startMs).toBeGreaterThanOrEqual(1000);
    expect(defaultCaptionCueTimeRange(5000, 5000, 5000)).toBeNull();
    expect(defaultCaptionCueTimeRange(5000, 4000, 4500)).toBeNull();
  });
});

// ── buildCaptionCueLayer ─────────────────────────────────────────────

describe('buildCaptionCueLayer', () => {
  it('builds a flagged text layer at the lower-third caption anchor', () => {
    const layer = buildCaptionCueLayer({ text: '  hello world  ', id: 'caption_test' });
    expect(layer.type).toBe('text');
    expect(layer.id).toBe('caption_test');
    expect(layer.payload.isCaption).toBe(true);
    expect(layer.payload.text).toBe('hello world');
    expect(layer.y).toBeGreaterThan(0.5); // lower third, not centered body text
    expect(layer.timeRange).toBeUndefined();
  });

  it('writes the highlight silhouette and carries a provided timeRange', () => {
    const layer = buildCaptionCueLayer({
      text: 'timed',
      timeRange: { startMs: 100, endMs: 200 },
    });
    expect(layer.timeRange).toEqual({ startMs: 100, endMs: 200 });
    const text = layer as TextLayer;
    expect(text.payload.background?.style).toBe('highlight');
    expect(highlightModeFor(text.payload)).toBe('semi');
  });

  it('trims and caps text at the schema limit', () => {
    const long = 'x'.repeat(CAPTION_CUE_MAX_TEXT_LENGTH + 50);
    const layer = buildCaptionCueLayer({ text: long });
    expect(layer.payload.text).toHaveLength(CAPTION_CUE_MAX_TEXT_LENGTH);
  });
});

// ── addCaptionCueToDocument ──────────────────────────────────────────

describe('addCaptionCueToDocument', () => {
  it('inserts a valid caption text layer through addLayerToPage', () => {
    const doc = makeDoc([makePage('p1', [makeMediaLayer('m1'), makeTextLayer('t1')])]);
    const result = addCaptionCueToDocument(doc, 0, {
      text: 'first caption',
      timeRange: { startMs: 1000, endMs: 3500 },
    });
    expect(result).not.toBeNull();
    const { document: next, layerId } = result!;
    expect(layerId).toMatch(/^caption_/);

    const page = next.pages[0];
    const added = page.layers.find((l) => l.id === layerId)!;
    expect(added.type).toBe('text');
    if (added.type === 'text') {
      expect(added.payload.isCaption).toBe(true);
      expect(added.payload.text).toBe('first caption');
      // addLayerToPage authors typography on insert.
      expect(added.payload.fontReferenceWidth).toBeDefined();
    }
    expect(added.timeRange).toEqual({ startMs: 1000, endMs: 3500 });
    // Inserted on top of the existing stack.
    expect(added.zIndex).toBe(Math.max(...page.layers.map((l) => l.zIndex)));
    // Source document untouched.
    expect(doc.pages[0].layers).toHaveLength(2);
  });

  it('adds an untimed cue when no timeRange is given', () => {
    const doc = makeDoc([makePage('p1', [makeMediaLayer('m1')])]);
    const result = addCaptionCueToDocument(doc, 0, { text: 'untimed' })!;
    const added = result.document.pages[0].layers.at(-1)!;
    expect(added.timeRange).toBeUndefined();
    expect(listDocumentCaptionCues(result.document)).toHaveLength(1);
  });

  it('returns null for a missing page, empty text or invalid range', () => {
    const doc = makeDoc([makePage('p1', [makeMediaLayer('m1')])]);
    expect(addCaptionCueToDocument(doc, 4, { text: 'x' })).toBeNull();
    expect(addCaptionCueToDocument(doc, 0, { text: '   ' })).toBeNull();
    expect(addCaptionCueToDocument(doc, 0, {
      text: 'x',
      timeRange: { startMs: 5000, endMs: 1000 },
    })).toBeNull();
  });
});

// ── captionCueTextUpdates ────────────────────────────────────────────

describe('captionCueTextUpdates', () => {
  it('produces a payload patch that rewrites cue text', () => {
    const layer = makeCaptionLayer('cue_1', { payload: { text: 'old' } });
    const patch = captionCueTextUpdates(layer, '  new text  ')!;
    expect(patch).not.toBeNull();
    const merged = applyPatch(layer, patch) as TextLayer;
    expect(merged.payload.text).toBe('new text');
    expect(merged.payload.isCaption).toBe(true);
  });

  it('returns null for non-cue layers and empty text', () => {
    expect(captionCueTextUpdates(makeTextLayer('t1'), 'hi')).toBeNull();
    const cue = makeCaptionLayer('cue_1');
    expect(captionCueTextUpdates(cue, '   ')).toBeNull();
  });
});

// ── captionCueTimingUpdates ──────────────────────────────────────────

describe('captionCueTimingUpdates', () => {
  it('writes a clamped timeRange patch and materializes untimed cues', () => {
    const timed = makeCaptionLayer('cue_t', { timeRange: { startMs: 1000, endMs: 3000 } });
    const patch = captionCueTimingUpdates(timed, { startMs: -100, endMs: 99999 }, { minMs: 0, maxMs: 10000 })!;
    expect(patch).toEqual({ timeRange: { startMs: 0, endMs: 10000 } });

    const untimed = makeCaptionLayer('cue_u');
    const materialized = captionCueTimingUpdates(untimed, { startMs: 500, endMs: 2000 })!;
    expect(materialized).toEqual({ timeRange: { startMs: 500, endMs: 2000 } });
  });

  it('returns null for non-cue layers, invalid ranges and no-op writes', () => {
    expect(captionCueTimingUpdates(makeTextLayer('t1'), { startMs: 0, endMs: 100 })).toBeNull();
    const cue = makeCaptionLayer('cue_1', { timeRange: { startMs: 1000, endMs: 3000 } });
    expect(captionCueTimingUpdates(cue, { startMs: 3000, endMs: 1000 })).toBeNull();
    // Identical to the stored range — a redundant commit earns no history.
    expect(captionCueTimingUpdates(cue, { startMs: 1000, endMs: 3000 })).toBeNull();
  });
});

// ── captionHighlightUpdates ──────────────────────────────────────────

describe('captionHighlightUpdates', () => {
  it('switches highlight mode and keeps the per-line silhouette', () => {
    const cue = buildCaptionCueLayer({ text: 'styled' });
    expect(highlightModeFor(cue.payload)).toBe('semi');

    const solidPatch = captionHighlightUpdates(cue, 'solid')!;
    expect(solidPatch).not.toBeNull();
    const solid = applyPatch(cue, solidPatch) as TextLayer;
    expect(highlightModeFor(solid.payload)).toBe('solid');
    expect(solid.payload.background?.style).toBe('highlight');

    const nonePatch = captionHighlightUpdates(solid, 'none')!;
    const none = applyPatch(solid, nonePatch) as TextLayer;
    expect(highlightModeFor(none.payload)).toBe('none');
    expect(none.payload.background).toBeUndefined();
  });

  it('returns null for non-cue layers and the already-active mode', () => {
    expect(captionHighlightUpdates(makeTextLayer('t1'), 'semi')).toBeNull();
    const cue = buildCaptionCueLayer({ text: 'x' });
    expect(captionHighlightUpdates(cue, 'semi')).toBeNull();
  });
});

// ── removeCaptionCueFromDocument ─────────────────────────────────────

describe('removeCaptionCueFromDocument', () => {
  it('removes only the cue layer', () => {
    const doc = makeDoc([
      makePage('p1', [
        makeMediaLayer('m1'),
        makeCaptionLayer('cue_1'),
        makeTextLayer('t1'),
      ]),
    ]);
    const next = removeCaptionCueFromDocument(doc, 0, 'cue_1')!;
    expect(next).not.toBeNull();
    expect(next.pages[0].layers.map((l) => l.id)).toEqual(['m1', 't1']);
    expect(doc.pages[0].layers).toHaveLength(3);
  });

  it('returns null for missing targets, non-cue layers and locked cues', () => {
    const doc = makeDoc([
      makePage('p1', [makeCaptionLayer('cue_1'), makeTextLayer('t1'), makeCaptionLayer('cue_locked', { locked: true })]),
    ]);
    expect(removeCaptionCueFromDocument(doc, 9, 'cue_1')).toBeNull();
    expect(removeCaptionCueFromDocument(doc, 0, 'nope')).toBeNull();
    expect(removeCaptionCueFromDocument(doc, 0, 't1')).toBeNull();
    expect(removeCaptionCueFromDocument(doc, 0, 'cue_locked')).toBeNull();
  });
});

// ── splitCaptionText ─────────────────────────────────────────────────

describe('splitCaptionText', () => {
  it('wraps at word boundaries under the limit', () => {
    const chunks = splitCaptionText('one two three four five six seven', 10);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) expect(chunk.length).toBeLessThanOrEqual(10);
    expect(chunks.join(' ')).toBe('one two three four five six seven');
  });

  it('keeps an over-long word whole and returns [] for empty input', () => {
    const chunks = splitCaptionText('supercalifragilistic short', 10);
    expect(chunks).toContain('supercalifragilistic');
    expect(splitCaptionText('   ')).toEqual([]);
  });
});

// ── splitCaptionCueInDocument ────────────────────────────────────────

describe('splitCaptionCueInDocument', () => {
  const longText = 'alpha beta gamma delta epsilon zeta eta theta';

  it('splits a timed cue into consecutive equal slices covering its window', () => {
    const doc = makeDoc([
      makePage('p1', [
        makeMediaLayer('m1'),
        makeCaptionLayer('cue_1', {
          payload: { text: longText },
          timeRange: { startMs: 2000, endMs: 8000 },
        }),
      ]),
    ]);
    const next = splitCaptionCueInDocument(doc, 0, 'cue_1', { maxChars: 12 })!;
    expect(next).not.toBeNull();
    const layers = next.pages[0].layers;
    const cues = layers.filter((l) => isCaptionTextLayer(l));
    expect(cues.length).toBeGreaterThan(1);
    expect(cues.length).toBe(splitCaptionText(longText, 12).length);

    // Consecutive, gapless coverage of the original window.
    const first = cues[0].timeRange!;
    const last = cues[cues.length - 1].timeRange!;
    expect(first.startMs).toBe(2000);
    expect(last.endMs).toBe(8000);
    for (let i = 1; i < cues.length; i++) {
      expect(cues[i].timeRange!.startMs).toBe(cues[i - 1].timeRange!.endMs);
    }
    // Each child carries its chunk of the text and stays a cue.
    for (const cue of cues) {
      expect((cue as TextLayer).payload.isCaption).toBe(true);
      expect((cue as TextLayer).payload.text.length).toBeLessThanOrEqual(12);
    }
    // The media layer and page are untouched; the source layer is gone.
    expect(layers.some((l) => l.id === 'cue_1')).toBe(false);
    expect(layers[0].id).toBe('m1');
  });

  it('divides an untimed cue across the page window and materializes ranges', () => {
    const doc = makeDoc([
      makePage('p1', [
        makeMediaLayer('m1'),
        makeCaptionLayer('cue_u', { payload: { text: longText } }),
      ]),
    ]);
    const next = splitCaptionCueInDocument(doc, 0, 'cue_u', { maxChars: 12 })!;
    const cues = next.pages[0].layers.filter((l) => isCaptionTextLayer(l));
    const first = cues[0].timeRange!;
    const last = cues[cues.length - 1].timeRange!;
    expect(first.startMs).toBe(0);
    expect(last.endMs).toBe(10000); // the media page's projected span
    for (const cue of cues) expect(cue.timeRange).toBeDefined();
  });

  it('re-anchors keyframes to the fresh child layer ids', () => {
    const doc = makeDoc([
      makePage('p1', [
        makeCaptionLayer('cue_k', {
          payload: { text: longText },
          timeRange: { startMs: 0, endMs: 4000 },
          keyframes: [
            { id: 'kf1', layerId: 'cue_k', property: 'opacity', timeMs: 1000, value: 0.5, easing: 'linear' },
          ],
        }),
      ]),
    ]);
    const next = splitCaptionCueInDocument(doc, 0, 'cue_k', { maxChars: 12 })!;
    const cues = next.pages[0].layers.filter((l) => isCaptionTextLayer(l));
    expect(cues.length).toBeGreaterThan(1);
    for (const cue of cues) {
      expect(cue.keyframes).toHaveLength(1);
      const kf = cue.keyframes![0];
      expect(kf.layerId).toBe(cue.id);
      expect(kf.id).not.toBe('kf1');
      expect(kf.timeMs).toBe(1000);
      expect(kf.property).toBe('opacity');
    }
    // Every keyframe id is unique across children.
    const kfIds = cues.flatMap((c) => c.keyframes!.map((k) => k.id));
    expect(new Set(kfIds).size).toBe(kfIds.length);
  });

  it('keeps the cue\'s z-order slot between its neighbors', () => {
    const doc = makeDoc([
      makePage('p1', [
        makeTextLayer('before', { zIndex: 1 }),
        makeCaptionLayer('cue_z', {
          payload: { text: longText },
          timeRange: { startMs: 0, endMs: 4000 },
          zIndex: 2,
        }),
        makeTextLayer('after', { zIndex: 3 }),
      ]),
    ]);
    const next = splitCaptionCueInDocument(doc, 0, 'cue_z', { maxChars: 12 })!;
    const ids = next.pages[0].layers.map((l) => l.id);
    expect(ids[0]).toBe('before');
    expect(ids[ids.length - 1]).toBe('after');
    expect(ids.slice(1, -1).every((id) => id.startsWith('caption_'))).toBe(true);
  });

  it('returns null for short text, locked cues, non-cues and missing layers', () => {
    const doc = makeDoc([
      makePage('p1', [
        makeCaptionLayer('cue_short', { payload: { text: 'too short' } }),
        makeCaptionLayer('cue_locked', { locked: true, payload: { text: longText } }),
        makeTextLayer('plain'),
      ]),
    ]);
    expect(splitCaptionCueInDocument(doc, 0, 'cue_short')).toBeNull();
    expect(splitCaptionCueInDocument(doc, 0, 'cue_locked')).toBeNull();
    expect(splitCaptionCueInDocument(doc, 0, 'plain')).toBeNull();
    expect(splitCaptionCueInDocument(doc, 0, 'nope')).toBeNull();
    expect(splitCaptionCueInDocument(doc, 7, 'cue_short')).toBeNull();
  });
});

// ── Cross-checks against the timeline projector ──────────────────────

describe('cue windows agree with the projected page span', () => {
  it('untimed cue endMs equals pageStart + pageSpanMs', () => {
    const doc = makeDoc([
      makePage('p1', [makeMediaLayer('m1', { speed: 2 })]), // 10s source → 5s page
      makePage('p2', [makeCaptionLayer('cue_p2')]),
    ]);
    const cues = listDocumentCaptionCues(doc);
    const cue = cues.find((c) => c.layer.id === 'cue_p2') as CaptionCue;
    const starts = pageStartMsById(doc);
    const p2 = doc.pages[1];
    expect(cue.startMs).toBe(starts.get('p2'));
    expect(cue.endMs).toBe((starts.get('p2') ?? 0) + pageSpanMs(p2));
    expect(cue.endMs - cue.startMs).toBe(5000); // p2 durationMs fallback
  });
});
