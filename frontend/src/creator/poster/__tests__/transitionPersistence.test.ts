/**
 * transitionPersistence — serialization contract tests for the page
 * transition fields: zod schema round-trip, salvage's field-level
 * independence (a corrupt duration must not discard the page), and doc-op
 * propagation (split moves the boundary, duplicate clones it).
 */
import { describe, it, expect } from 'vitest';
import { CreatorPageSchema } from '../../core/projectStore/composition/pages';
import { CreatorDocumentSchema } from '../../core/projectStore/composition/document';
import { parseCreatorDocument } from '../../core/projectStore/composition/salvage';
import { splitPageClip, duplicateClipPage } from '../../core/projectStore/composition/timelineDocOps';
import type {
  CreatorDocument,
  CreatorLayer,
  CreatorPage,
} from '../../core/projectStore/composition';

// ── Factories ────────────────────────────────────────────────────────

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

// ── Schema ───────────────────────────────────────────────────────────

describe('CreatorPageSchema — transition fields', () => {
  it('round-trips transitionId and transitionDurationMs', () => {
    const parsed = CreatorPageSchema.parse({
      id: 'p1',
      layers: [],
      transitionId: 'wipe-up',
      transitionDurationMs: 700,
    });
    expect(parsed.transitionId).toBe('wipe-up');
    expect(parsed.transitionDurationMs).toBe(700);
  });

  it('accepts a page with no transition fields (legacy docs)', () => {
    const parsed = CreatorPageSchema.parse({ id: 'p1', layers: [] });
    expect(parsed.transitionId).toBeUndefined();
    expect(parsed.transitionDurationMs).toBeUndefined();
  });

  it('rejects a transitionDurationMs outside the authorable band', () => {
    expect(
      CreatorPageSchema.safeParse({ id: 'p1', layers: [], transitionDurationMs: 10 }).success,
    ).toBe(false);
    expect(
      CreatorPageSchema.safeParse({ id: 'p1', layers: [], transitionDurationMs: 90000 }).success,
    ).toBe(false);
  });
});

// ── Salvage ──────────────────────────────────────────────────────────

describe('parseCreatorDocument — transition fields', () => {
  const rawDoc = (page: Record<string, unknown>) => ({
    id: 'doc-1',
    type: 'poster',
    canvas: { aspectRatio: 0.8, background: { type: 'color', value: '#000' } },
    pages: [page],
    metadata: {},
    updatedAt: '2026-01-01T00:00:00.000Z',
  });

  it('preserves both transition fields on a healthy page', () => {
    const result = parseCreatorDocument(
      rawDoc({ id: 'p1', layers: [], transitionId: 'fade', transitionDurationMs: 500 }),
    );
    expect(result.status).toBe('success');
    expect(result.document!.pages[0].transitionId).toBe('fade');
    expect(result.document!.pages[0].transitionDurationMs).toBe(500);
  });

  it('keeps a valid transitionId when the duration is corrupt (field-level independence)', () => {
    const result = parseCreatorDocument(
      rawDoc({ id: 'p1', layers: [], transitionId: 'fade', transitionDurationMs: 'soon' }),
    );
    expect(result.document).toBeDefined();
    expect(result.document!.pages[0].id).toBe('p1');
    expect(result.document!.pages[0].transitionId).toBe('fade');
    expect(result.document!.pages[0].transitionDurationMs).toBeUndefined();
  });

  it('keeps a valid duration when the transitionId is corrupt', () => {
    const result = parseCreatorDocument(
      rawDoc({ id: 'p1', layers: [], transitionId: 42, transitionDurationMs: 500 }),
    );
    expect(result.document).toBeDefined();
    expect(result.document!.pages[0].transitionId).toBeUndefined();
    expect(result.document!.pages[0].transitionDurationMs).toBe(500);
  });
});

// ── Document ops propagation ─────────────────────────────────────────

describe('doc ops — transition boundary propagation', () => {
  it('split moves the transition AND its authored duration to the second-half page', () => {
    const doc = makeDoc([
      makePage('p1', [makeMediaLayer('m1')], {
        transitionId: 'wipe',
        transitionDurationMs: 800,
      }),
      makePage('p2', [makeMediaLayer('m2')]),
    ]);
    const result = splitPageClip(doc, 0, 'm1', 4000)!;
    expect(result).not.toBeNull();
    const next = result.document;
    // First half: boundary cleared.
    expect(next.pages[0].transitionId).toBeUndefined();
    expect(next.pages[0].transitionDurationMs).toBeUndefined();
    // Second half carries the authored boundary verbatim.
    expect(next.pages[1].id).toBe(result.newPageId);
    expect(next.pages[1].transitionId).toBe('wipe');
    expect(next.pages[1].transitionDurationMs).toBe(800);
  });

  it('duplicate clones the boundary fields with the page', () => {
    const doc = makeDoc([
      makePage('p1', [makeMediaLayer('m1')], {
        transitionId: 'fade',
        transitionDurationMs: 400,
      }),
      makePage('p2', [makeMediaLayer('m2')]),
    ]);
    const result = duplicateClipPage(doc, 0, 'm1', 'fix')!;
    const clone = result.document.pages[1];
    expect(clone.id).toBe(result.newPageId);
    expect(clone.transitionId).toBe('fade');
    expect(clone.transitionDurationMs).toBe(400);
  });
});

// ── Full-document round-trip ─────────────────────────────────────────

describe('CreatorDocumentSchema — page transition fields survive parse', () => {
  it('a parsed document keeps transition fields on its pages', () => {
    const parsed = CreatorDocumentSchema.parse({
      id: 'doc-1',
      type: 'poster',
      canvas: { aspectRatio: 0.8, background: { type: 'color', value: '#000' } },
      pages: [
        { id: 'p1', layers: [], transitionId: 'scanner', transitionDurationMs: 600 },
        { id: 'p2', layers: [] },
      ],
      metadata: {},
    });
    expect(parsed.pages[0].transitionId).toBe('scanner');
    expect(parsed.pages[0].transitionDurationMs).toBe(600);
    expect(parsed.pages[1].transitionId).toBeUndefined();
  });
});
