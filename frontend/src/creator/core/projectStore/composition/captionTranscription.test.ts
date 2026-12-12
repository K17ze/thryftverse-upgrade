import { describe, it, expect } from 'vitest';
import {
  isTranscribableVideoLayer,
  findTranscribableVideoLayer,
  applyCaptionCuesToDocument,
  patchTranscriptionCueText,
  hasTranscriptionCueTextEdits,
  type TranscriptionCueInput,
} from './captionTranscription';
import { listDocumentCaptionCues } from './captionCues';
import type {
  CreatorDocument,
  CreatorLayer,
  CreatorPage,
} from './index';

// ── Factories (same structural-fixture approach as captionCues.test.ts) ──

function makeMediaLayer(id: string, overrides: Record<string, unknown> = {}): CreatorLayer {
  return {
    id,
    type: 'media',
    x: 0, y: 0, width: 1, height: 1,
    scale: 1, rotation: 0, zIndex: 1,
    locked: false, hidden: false, opacity: 1,
    payload: {
      mediaUri: `https://cdn.example/${id}.mp4`,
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

function makeTextLayer(id: string): CreatorLayer {
  return {
    id,
    type: 'text',
    x: 0.5, y: 0.5, width: 0.5, height: 0.1,
    scale: 1, rotation: 0, zIndex: 2,
    locked: false, hidden: false, opacity: 1,
    payload: { text: 'hello' },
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

// ── isTranscribableVideoLayer ────────────────────────────────────────

describe('isTranscribableVideoLayer', () => {
  it('accepts a visible, audible video with a trim window and a media reference', () => {
    expect(isTranscribableVideoLayer(makeMediaLayer('m1'))).toBe(true);
    // A finalization receipt alone (no mediaUri) also qualifies.
    expect(isTranscribableVideoLayer(makeMediaLayer('m2', {
      mediaUri: undefined,
      mediaFinalizationId: 'fin_1',
    }))).toBe(true);
  });

  it('rejects hidden, muted, image, receipt-less and degenerate-window layers', () => {
    // hidden/opacity are layer-level fields, not payload — set them on the layer.
    expect(isTranscribableVideoLayer({ ...makeMediaLayer('m'), hidden: true })).toBe(false);
    expect(isTranscribableVideoLayer({ ...makeMediaLayer('m'), opacity: 0 })).toBe(false);
    expect(isTranscribableVideoLayer(makeMediaLayer('m', { volume: 0 }))).toBe(false);
    expect(isTranscribableVideoLayer(makeMediaLayer('m', { mediaType: 'image' }))).toBe(false);
    expect(isTranscribableVideoLayer(makeMediaLayer('m', {
      mediaUri: undefined, mediaFinalizationId: undefined,
    }))).toBe(false);
    expect(isTranscribableVideoLayer(makeMediaLayer('m', {
      trimStartMs: 5000, trimEndMs: 5000,
    }))).toBe(false);
    expect(isTranscribableVideoLayer(makeTextLayer('t'))).toBe(false);
  });
});

// ── findTranscribableVideoLayer ──────────────────────────────────────

describe('findTranscribableVideoLayer', () => {
  it('picks the first transcribable video layer in document order', () => {
    const page = makePage('p1', [
      makeTextLayer('t1'),
      makeMediaLayer('muted', { volume: 0 }),
      makeMediaLayer('good'),
      makeMediaLayer('second'),
    ]);
    const check = findTranscribableVideoLayer(page);
    expect(check.ok).toBe(true);
    if (check.ok) expect(check.layer.id).toBe('good');
  });

  it('distinguishes no-media, image-only and muted pages', () => {
    const reasonOf = (check: ReturnType<typeof findTranscribableVideoLayer>): string =>
      check.ok ? '<ok>' : check.reason;
    expect(reasonOf(findTranscribableVideoLayer(makePage('p', [makeTextLayer('t')])))).toBe('noMediaLayer');
    expect(reasonOf(findTranscribableVideoLayer(undefined))).toBe('noMediaLayer');
    expect(
      reasonOf(findTranscribableVideoLayer(makePage('p', [makeMediaLayer('img', { mediaType: 'image' })]))),
    ).toBe('notVideo');
    expect(
      reasonOf(findTranscribableVideoLayer(makePage('p', [makeMediaLayer('v', { volume: 0 })]))),
    ).toBe('muted');
  });
});

// ── applyCaptionCuesToDocument ───────────────────────────────────────

describe('applyCaptionCuesToDocument', () => {
  const cue = (pageId: string | null, startMs: number, endMs: number, text: string): TranscriptionCueInput =>
    ({ pageId, startMs, endMs, text });

  it('applies cues as timed caption-cue layers on their matching pages', () => {
    const doc = makeDoc([
      makePage('p1', [makeMediaLayer('m1')]),
      makePage('p2', [makeMediaLayer('m2')]),
    ]);
    const result = applyCaptionCuesToDocument(doc, [
      cue('p1', 1000, 2500, 'first words'),
      cue('p2', 12000, 14000, 'second page words'),
      cue('p1', 3000, 4500, 'more words'),
    ]);
    expect(result.appliedCount).toBe(3);
    expect(result.skippedCount).toBe(0);
    const cues = listDocumentCaptionCues(result.document);
    expect(cues).toHaveLength(3);
    // Every applied cue keeps its absolute transcript window.
    const p2Cue = cues.find((c) => c.pageId === 'p2');
    expect(p2Cue?.startMs).toBe(12000);
    expect(p2Cue?.endMs).toBe(14000);
    expect(p2Cue?.layer.payload.isCaption).toBe(true);
    // The source document is untouched (immutability).
    expect(listDocumentCaptionCues(doc)).toHaveLength(0);
  });

  it('skips cues with empty text, degenerate ranges, or unknown pages — never re-homes them', () => {
    const doc = makeDoc([makePage('p1', [makeMediaLayer('m1')])]);
    const result = applyCaptionCuesToDocument(doc, [
      cue('p1', 0, 1000, '   '),
      cue('p1', 2000, 2000, 'zero span'),
      cue('ghost-page', 0, 1000, 'orphan'),
      cue(null, 0, 1000, 'null page'),
    ]);
    expect(result.appliedCount).toBe(0);
    expect(result.skippedCount).toBe(4);
    expect(result.document).toBe(doc); // untouched — caller commits nothing
  });

  it('trims cue text to the caption length cap', () => {
    const doc = makeDoc([makePage('p1', [makeMediaLayer('m1')])]);
    const long = 'x'.repeat(600);
    const result = applyCaptionCuesToDocument(doc, [cue('p1', 0, 1000, long)]);
    expect(result.appliedCount).toBe(1);
    const cues = listDocumentCaptionCues(result.document);
    expect(cues[0].layer.payload.text).toHaveLength(500);
  });
});

// ── patchTranscriptionCueText / hasTranscriptionCueTextEdits ──────────
// The pre-apply draft-edit invariants the cue-review step depends on: an
// immutable text patch, a no-op on a bad index, wire-field preservation, and
// honest edit detection for the "Reset edits" affordance.

describe('pre-apply draft edits', () => {
  const cue = (text: string): TranscriptionCueInput => ({ pageId: 'p1', startMs: 0, endMs: 1000, text });

  it('patches one cue text immutably, leaving the source list and siblings intact', () => {
    const original = [cue('hello'), cue('world')];
    const patched = patchTranscriptionCueText(original, 0, 'hello there');
    expect(patched).not.toBe(original);
    expect(patched[0].text).toBe('hello there');
    expect(patched[1].text).toBe('world');
    expect(original[0].text).toBe('hello');
  });

  it('is a content no-op for an out-of-range index, leaving the source intact', () => {
    const original = [cue('only')];
    expect(patchTranscriptionCueText(original, -1, 'x')).toStrictEqual(original);
    expect(patchTranscriptionCueText(original, 1, 'x')).toStrictEqual(original);
    expect(original[0].text).toBe('only');
  });

  it('preserves extra wire fields through a patch so React keys stay stable', () => {
    const withId = [{ ...cue('a'), id: 'cue-1' }];
    const patched = patchTranscriptionCueText(withId, 0, 'b');
    expect((patched[0] as { id?: string }).id).toBe('cue-1');
    expect(patched[0].text).toBe('b');
  });

  it('detects edits against the transcript and ignores identical drafts', () => {
    const original = [cue('hello'), cue('world')];
    expect(hasTranscriptionCueTextEdits(original, original)).toBe(false);
    expect(hasTranscriptionCueTextEdits(original, [cue('hello'), cue('world')])).toBe(false);
    expect(hasTranscriptionCueTextEdits(original, [cue('HELLO'), cue('world')])).toBe(true);
    expect(hasTranscriptionCueTextEdits(original, [cue('hello')])).toBe(true);
  });
});