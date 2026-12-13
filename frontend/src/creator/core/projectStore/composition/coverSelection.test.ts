import { describe, expect, it } from 'vitest';

import {
  remapCoverForInsertion,
  remapCoverForRemoval,
  remapCoverForReorder,
  resolveCoverPage,
  resolveCoverPageIndex,
} from './coverSelection';
import { createEmptyDocument } from './operations';
import type { CreatorPage } from './pages';

// ── Fixtures ──────────────────────────────────────────────────────────

function page(id: string): CreatorPage {
  return { id, layers: [] };
}

function docWithPages(count: number, coverPageIndex?: number) {
  const doc = createEmptyDocument('poster');
  doc.pages = Array.from({ length: count }, (_, i) => page(`p${i}`));
  if (coverPageIndex !== undefined) doc.metadata.coverPageIndex = coverPageIndex;
  return doc;
}

// ── Remap: removal ────────────────────────────────────────────────────

describe('remapCoverForRemoval', () => {
  it('clears the cover when the cover page itself is removed', () => {
    expect(remapCoverForRemoval(2, 2)).toBeUndefined();
  });

  it('shifts a later cover left by one', () => {
    expect(remapCoverForRemoval(3, 1)).toBe(2);
    expect(remapCoverForRemoval(4, 2)).toBe(3);
  });

  it('keeps an earlier cover unchanged', () => {
    expect(remapCoverForRemoval(1, 3)).toBe(1);
    expect(remapCoverForRemoval(0, 2)).toBe(0);
  });

  it('leaves an unset cover unset', () => {
    expect(remapCoverForRemoval(undefined, 1)).toBeUndefined();
  });
});

// ── Remap: insertion ──────────────────────────────────────────────────

describe('remapCoverForInsertion', () => {
  it('shifts a cover at or after the insertion point right by one', () => {
    expect(remapCoverForInsertion(2, 2)).toBe(3);
    expect(remapCoverForInsertion(0, 0)).toBe(1);
  });

  it('keeps a cover before the insertion point unchanged', () => {
    expect(remapCoverForInsertion(1, 3)).toBe(1);
  });

  it('never invents a cover', () => {
    expect(remapCoverForInsertion(undefined, 0)).toBeUndefined();
  });
});

// ── Remap: reorder ────────────────────────────────────────────────────

describe('remapCoverForReorder', () => {
  it('follows the moved page', () => {
    // [A,B,C,D] cover=D(3), move A(0)→2: D stays at 3.
    expect(remapCoverForReorder(3, 0, 2)).toBe(3);
    // cover=B(1), move A(0)→2: B shifts to 0.
    expect(remapCoverForReorder(1, 0, 2)).toBe(0);
    // cover=C(2), move D(3)→0: C shifts to 3.
    expect(remapCoverForReorder(2, 3, 0)).toBe(3);
  });

  it('maps the moved page to its destination', () => {
    expect(remapCoverForReorder(0, 0, 2)).toBe(2);
    expect(remapCoverForReorder(3, 3, 0)).toBe(0);
  });

  it('keeps untouched pages stable', () => {
    // Moving within the span between cover and destination leaves the
    // cover's index alone.
    expect(remapCoverForReorder(3, 0, 2)).toBe(3);
    expect(remapCoverForReorder(0, 2, 3)).toBe(0);
  });

  it('leaves an unset cover unset', () => {
    expect(remapCoverForReorder(undefined, 0, 2)).toBeUndefined();
  });

  it('is a no-op for a same-position move', () => {
    expect(remapCoverForReorder(1, 2, 2)).toBe(1);
  });
});

// ── Read-side resolution ──────────────────────────────────────────────

describe('resolveCoverPageIndex', () => {
  it('defaults to the first page when no cover is stored', () => {
    expect(resolveCoverPageIndex(docWithPages(3))).toBe(0);
  });

  it('returns the stored cover when in range', () => {
    expect(resolveCoverPageIndex(docWithPages(3, 2))).toBe(2);
  });

  it('clamps a stale out-of-range index into bounds', () => {
    expect(resolveCoverPageIndex(docWithPages(2, 5))).toBe(1);
  });

  it('treats a negative or fractional index as unset', () => {
    expect(resolveCoverPageIndex(docWithPages(3, -1))).toBe(0);
    expect(resolveCoverPageIndex(docWithPages(3, 1.5))).toBe(0);
  });
});

describe('resolveCoverPage', () => {
  it('returns the chosen page', () => {
    const doc = docWithPages(3, 2);
    expect(resolveCoverPage(doc)?.id).toBe('p2');
  });

  it('falls back to the first page when unset', () => {
    expect(resolveCoverPage(docWithPages(3))?.id).toBe('p0');
  });

  it('clamps a stale index instead of crashing', () => {
    expect(resolveCoverPage(docWithPages(2, 9))?.id).toBe('p1');
  });

  it('returns null only for a page-less document', () => {
    const doc = createEmptyDocument('poster');
    doc.pages = [];
    expect(resolveCoverPage(doc)).toBeNull();
  });
});