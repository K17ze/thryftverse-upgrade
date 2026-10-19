/**
 * exportability — the pre-render gate.
 *
 * What is under test is the grammar the benchmark states: invalid
 * compositions are refused up front with a named reason, before any
 * render work — not discovered mid-render. The gate is synchronous and
 * document-only, so the answer an interface gets before offering the
 * control is the same answer the export paths get.
 */
import { describe, it, expect } from 'vitest';

import {
  getExportability,
  exportabilityBlockCopy,
  isExportRefusal,
  exportRefusal,
  MAX_EXPORT_CLIP_DURATION_MS,
} from '../exportability';
import type { CreatorDocument, CreatorLayer, CreatorPage } from '../../core/projectStore/composition';

function mediaLayer(overrides: Record<string, unknown> = {}): CreatorLayer {
  return {
    id: 'media_1',
    type: 'media',
    x: 0.5, y: 0.5, width: 1, height: 1,
    scale: 1, rotation: 0, zIndex: 0,
    locked: false, hidden: false, opacity: 1,
    payload: {
      mediaUri: 'file:///cache/clip.mp4',
      mediaType: 'video',
      contentFit: 'cover',
      opacity: 1,
      ...overrides,
    },
  } as CreatorLayer;
}

function imageLayer(overrides: Record<string, unknown> = {}): CreatorLayer {
  return {
    id: 'media_1',
    type: 'media',
    x: 0.5, y: 0.5, width: 1, height: 1,
    scale: 1, rotation: 0, zIndex: 0,
    locked: false, hidden: false, opacity: 1,
    payload: {
      mediaUri: 'file:///cache/photo.jpg',
      mediaType: 'image',
      contentFit: 'cover',
      opacity: 1,
      ...overrides,
    },
  } as CreatorLayer;
}

function textLayer(): CreatorLayer {
  return {
    id: 'text_1', type: 'text',
    x: 0.5, y: 0.2, width: 0.8, height: 0.1,
    scale: 1, rotation: 0, zIndex: 10,
    locked: false, hidden: false, opacity: 1,
    payload: { text: 'Hello', textColor: '#ffffff', alignment: 'center', opacity: 1 },
  } as CreatorLayer;
}

function doc(pages: CreatorPage[]): CreatorDocument {
  return {
    id: 'doc_1', type: 'poster', version: 1,
    canvas: { aspectRatio: 9 / 16, background: { type: 'color', value: 'transparent' } },
    pages,
    metadata: {},
    updatedAt: new Date().toISOString(),
  } as unknown as CreatorDocument;
}

function page(id: string, layers: CreatorLayer[], durationMs?: number): CreatorPage {
  return { id, layers, ...(durationMs != null ? { durationMs } : {}) } as CreatorPage;
}

describe('getExportability — image target', () => {
  it('refuses a document with no pages', () => {
    expect(getExportability(doc([]), { kind: 'image', pageId: 'page_1' })).toEqual({
      exportable: false,
      block: { reason: 'no_pages' },
    });
  });

  it('refuses a page that is not part of the composition, naming it', () => {
    const d = doc([page('page_1', [imageLayer()])]);
    expect(getExportability(d, { kind: 'image', pageId: 'gone' })).toEqual({
      exportable: false,
      block: { reason: 'page_not_found', pageId: 'gone' },
    });
  });

  it('accepts a page that exists — a still has no duration axis', () => {
    const d = doc([page('page_1', [mediaLayer({ videoDurationMs: 120_000 })])]);
    // Even a 120s clip's page is exportable as a still — duration validity
    // applies to the video render, not to a frame of it.
    expect(getExportability(d, { kind: 'image', pageId: 'page_1' }).exportable).toBe(true);
  });

  it('accepts a text-only page — the background renders', () => {
    const d = doc([page('page_1', [textLayer()])]);
    expect(getExportability(d, { kind: 'image', pageId: 'page_1' }).exportable).toBe(true);
  });
});

describe('getExportability — video target', () => {
  it('refuses a document with no pages', () => {
    expect(getExportability(doc([]), { kind: 'video' })).toEqual({
      exportable: false,
      block: { reason: 'no_pages' },
    });
  });

  it('refuses a composition with no media clips', () => {
    const d = doc([page('page_1', [textLayer()], 5000)]);
    expect(getExportability(d, { kind: 'video' })).toEqual({
      exportable: false,
      block: { reason: 'no_media' },
    });
  });

  it('accepts a normal trimmed clip', () => {
    const d = doc([page('page_1', [mediaLayer({ videoDurationMs: 8000, trimStartMs: 500, trimEndMs: 4000 })])]);
    expect(getExportability(d, { kind: 'video' }).exportable).toBe(true);
  });

  it('accepts a clip at exactly the ceiling', () => {
    const d = doc([page('page_1', [mediaLayer({ videoDurationMs: MAX_EXPORT_CLIP_DURATION_MS })])]);
    expect(getExportability(d, { kind: 'video' }).exportable).toBe(true);
  });

  it('refuses a clip whose projected output exceeds the ceiling, naming the page and the bound', () => {
    const d = doc([page('page_1', [mediaLayer({ videoDurationMs: 120_000 })])]);
    expect(getExportability(d, { kind: 'video' })).toEqual({
      exportable: false,
      block: {
        reason: 'duration_too_long',
        pageId: 'page_1',
        durationMs: 120_000,
        limitMs: MAX_EXPORT_CLIP_DURATION_MS,
      },
    });
  });

  it('refuses a clip whose trim window collapses to nothing', () => {
    const d = doc([page('page_1', [mediaLayer({ videoDurationMs: 8000, trimStartMs: 3000, trimEndMs: 3000 })])]);
    const gate = getExportability(d, { kind: 'video' });
    expect(gate.exportable).toBe(false);
    if (!gate.exportable) expect(gate.block.reason).toBe('duration_too_short');
  });

  it('checks every clip, not just the first — a long clip on a later page still refuses', () => {
    const d = doc([
      page('page_1', [mediaLayer({ videoDurationMs: 4000 })]),
      page('page_2', [{ ...mediaLayer({ videoDurationMs: 90_000 }), id: 'media_2' } as CreatorLayer]),
    ]);
    const gate = getExportability(d, { kind: 'video' });
    expect(gate.exportable).toBe(false);
    if (!gate.exportable) {
      expect(gate.block.reason).toBe('duration_too_long');
      expect(gate.block.pageId).toBe('page_2');
    }
  });

  it('speed-adjusted duration is what is judged — a sped-up clip that fits is exportable', () => {
    // 90s source at 2x projects to 45s of output — inside the ceiling.
    const d = doc([page('page_1', [mediaLayer({ videoDurationMs: 90_000, speed: 2 })])]);
    expect(getExportability(d, { kind: 'video' }).exportable).toBe(true);
  });
});

describe('ExportRefusal — the typed failure', () => {
  it('round-trips through the guard', () => {
    const refusal = exportRefusal({ reason: 'duration_too_long', pageId: 'p', durationMs: 90_000, limitMs: 60_000 });
    expect(isExportRefusal(refusal)).toBe(true);
  });

  it('does not mistake other typed errors for a refusal', () => {
    expect(isExportRefusal({ type: 'cancelled' })).toBe(false);
    expect(isExportRefusal({ type: 'not_supported', cause: 'multi_page' })).toBe(false);
    expect(isExportRefusal(new Error('nope'))).toBe(false);
    expect(isExportRefusal(null)).toBe(false);
  });
});

describe('exportabilityBlockCopy — the alert presenter copy', () => {
  it.each([
    'no_pages',
    'page_not_found',
    'no_media',
    'duration_too_short',
    'duration_too_long',
  ] as const)('has honest copy for %s', (reason) => {
    const copy = exportabilityBlockCopy({ reason, limitMs: 60_000 });
    expect(copy.length).toBeGreaterThan(0);
  });

  it('names the limit for a too-long clip', () => {
    const copy = exportabilityBlockCopy({ reason: 'duration_too_long', durationMs: 90_000, limitMs: 60_000 });
    expect(copy).toContain('60');
  });
});
